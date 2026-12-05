// 板塊地函模擬器 — WebGL2 globe renderer (no external libraries).
// World frame: unit sphere, y = north, lon 0 / lat 0 faces +z, east = +x.

const R_EARTH = 6371000;
const DEG = Math.PI / 180;

export function sph(lonDeg, latDeg, r = 1) {
  const lo = lonDeg * DEG, la = latDeg * DEG, c = Math.cos(la);
  return [r * c * Math.sin(lo), r * Math.sin(la), r * c * Math.cos(lo)];
}

// ---------------------------------------------------------------- small math
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
function lookAt(eye, target, up) {
  const z = norm(sub(eye, target)), x = norm(cross(up, z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
}
function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

// half-float -> float
export function decodeF16(u16) {
  const out = new Float32Array(u16.length);
  for (let i = 0; i < u16.length; i++) {
    const h = u16[i], s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
    out[i] = e === 0 ? s * m * 5.960464477539063e-8 : e === 31 ? s * Infinity : s * (1 + m / 1024) * Math.pow(2, e - 15);
  }
  return out;
}

// ---------------------------------------------------------------- GLSL
const COMMON = `
uniform sampler2D uH;
uniform vec4 uHGrid;   // lon0, lat0, dlon, dlat (deg)
uniform vec2 uHSize;
uniform float uK;      // exaggeration / earth radius (per metre)
vec2 hUV(vec2 ll){ return vec2(((ll.x-uHGrid.x)/uHGrid.z+0.5)/uHSize.x, ((ll.y-uHGrid.y)/uHGrid.w+0.5)/uHSize.y); }
float H(vec2 ll){ return texture(uH, hUV(ll)).r; }
vec3 sph(vec2 ll){ vec2 r = radians(ll); float c = cos(r.y); return vec3(c*sin(r.x), sin(r.y), c*cos(r.x)); }
`;
// plate-motion lookup: for a point x on the moved globe, find the plate slot whose
// inverse rotation brings x back onto that same plate in the present-day id map.
const MOTION = `
uniform sampler2D uId;
uniform highp sampler2D uMot;   // 4 x 64 RGBA32F: rows of inverse rotation, then (plateId)
uniform highp int uNMot;
uniform float uAnim;
const float NEW_CRUST_H = -2700.0;
int plateAt(vec2 ll){ return int(textureLod(uId, vec2((ll.x+180.0)/360.0, (90.0-ll.y)/180.0), 0.0).r*255.0+0.5); }
vec2 toLL(vec3 p){ return vec2(degrees(atan(p.x, p.z)), degrees(asin(clamp(p.y,-1.0,1.0)))); }
int locate(vec3 x, out vec2 src, out mat3 M){
  for (int s = 0; s < 64; s++) {
    if (s >= uNMot) break;
    vec3 r0 = texelFetch(uMot, ivec2(0,s), 0).xyz, r1 = texelFetch(uMot, ivec2(1,s), 0).xyz, r2 = texelFetch(uMot, ivec2(2,s), 0).xyz;
    vec3 q = vec3(dot(r0,x), dot(r1,x), dot(r2,x));
    vec2 ll = toLL(normalize(q));
    if (plateAt(ll) == int(texelFetch(uMot, ivec2(3,s), 0).x + 0.5)) { src = ll; M = transpose(mat3(r0,r1,r2)); return s; }
  }
  src = toLL(x); M = mat3(1.0); return -1;
}
`;

const TERRAIN_VS = `#version 300 es
precision highp float;
in vec2 aUV;
uniform mat4 uVP;
${COMMON}
${MOTION}
out vec2 vLL;
void main(){
  vec2 ll = vec2(aUV.x*360.0-180.0, 90.0-aUV.y*180.0);
  vLL = ll;
  float h;
  if (uAnim > 0.5) { vec2 src; mat3 M; int s = locate(sph(ll), src, M); h = s < 0 ? NEW_CRUST_H : H(src); }
  else h = H(ll);
  vec3 p = sph(ll) * (1.0 + h*uK);
  gl_Position = uVP * vec4(p,1.0);
}`;

const TERRAIN_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vLL;
${COMMON}
${MOTION}
uniform sampler2D uPal;
uniform vec3 uLight;
uniform float uFill, uCoast, uSelActive, uShade, uAlpha;
out vec4 outColor;

const int NO = 7;
const float OH[NO] = float[](-11000.0,-6500.0,-4500.0,-3000.0,-1500.0,-200.0,0.0);
const vec3 OC[NO] = vec3[](vec3(.035,.063,.20),vec3(.07,.15,.37),vec3(.11,.25,.52),vec3(.16,.37,.64),vec3(.24,.50,.73),vec3(.34,.62,.80),vec3(.47,.74,.86));
const int NL = 8;
const float LH[NL] = float[](0.0,250.0,700.0,1400.0,2300.0,3300.0,4500.0,6000.0);
const vec3 LC[NL] = vec3[](vec3(.20,.40,.24),vec3(.32,.52,.29),vec3(.55,.63,.36),vec3(.74,.70,.48),vec3(.63,.51,.36),vec3(.52,.41,.33),vec3(.74,.70,.67),vec3(.96,.96,.97));

vec3 ramp(float h){
  if (h < 0.0) {
    if (h <= OH[0]) return OC[0];
    for (int i=1;i<NO;i++) if (h <= OH[i]) return mix(OC[i-1],OC[i],(h-OH[i-1])/(OH[i]-OH[i-1]));
    return OC[NO-1];
  }
  for (int i=1;i<NL;i++) if (h <= LH[i]) return mix(LC[i-1],LC[i],(h-LH[i-1])/(LH[i]-LH[i-1]));
  return LC[NL-1];
}

void main(){
  vec2 ll = vLL;
  vec2 src = ll; mat3 M = mat3(1.0); int slot = 0; bool gap = false;
  if (uAnim > 0.5) { slot = locate(sph(ll), src, M); gap = slot < 0; }
  float h = gap ? NEW_CRUST_H : H(src);
  float dl = uHGrid.z, dp = abs(uHGrid.w);
  vec3 up = sph(ll);
  vec3 n = up;
  if (!gap) {
    float gx = (H(src+vec2(dl,0.0)) - H(src-vec2(dl,0.0))) / (2.0*radians(dl)*6371000.0*max(cos(radians(src.y)),0.03));
    float gy = (H(src+vec2(0.0,dp)) - H(src-vec2(0.0,dp))) / (2.0*radians(dp)*6371000.0);
    vec2 r = radians(src);
    vec3 east = vec3(cos(r.x), 0.0, -sin(r.x));
    vec3 north = vec3(-sin(r.y)*sin(r.x), cos(r.y), -sin(r.y)*cos(r.x));
    float k = uK * 6371000.0 * uShade;
    n = normalize(M * normalize(sph(src) - (east*gx + north*gy)*k));
  }

  vec3 col = gap ? vec3(0.10,0.30,0.36) : ramp(h);

  // plate fill
  int id = gap ? 0 : plateAt(src);
  vec4 pc = texelFetch(uPal, ivec2(id,0), 0);
  bool sel = pc.a > 0.75;
  float fill = gap ? 0.0 : uFill * (uSelActive > 0.5 ? (sel ? 1.25 : 0.35) : 1.0);
  col = mix(col, pc.rgb, clamp(fill,0.0,0.9));
  if (uSelActive > 0.5 && !sel && !gap) col *= 0.62;
  if (gap) {
    // newly formed ocean crust: faint stripes parallel to the spreading ridge are not modelled; keep it plain
    col = mix(col, vec3(0.16,0.42,0.48), 0.4);
  }

  // relief shading relative to the flat surface, so the globe stays evenly lit
  float d = max(dot(n, uLight), 0.0), d0 = max(dot(up, uLight), 0.25);
  float rel = clamp(d / d0, 0.5, 1.35);
  float limb = 0.6 + 0.4*d0;
  col *= mix(1.0, rel, 0.75) * limb;

  // coastline: zero contour of the bilinear elevation
  if (uCoast > 0.5) {
    float w = fwidth(h);
    float a = 1.0 - smoothstep(0.35, 1.1, abs(h)/max(w,1e-3));
    col = mix(col, vec3(0.90,0.95,1.0), a*0.6);
  }
  // moving plates: outline where the owning plate changes
  if (uAnim > 0.5 && fwidth(float(slot)) > 0.0) col = mix(col, vec3(0.02,0.03,0.06), 0.7);
  outColor = vec4(col*uAlpha, uAlpha);
}`;

const ATMO_VS = `#version 300 es
precision highp float;
in vec2 aUV;
uniform mat4 uVP;
out vec3 vN;
void main(){
  vec2 ll = vec2(aUV.x*360.0-180.0, 90.0-aUV.y*180.0);
  vec2 r = radians(ll); float c = cos(r.y);
  vN = vec3(c*sin(r.x), sin(r.y), c*cos(r.x));
  gl_Position = uVP * vec4(vN*1.045,1.0);
}`;
const ATMO_FS = `#version 300 es
precision highp float;
in vec3 vN;
uniform vec3 uEye;
out vec4 outColor;
void main(){
  vec3 p = vN*1.045;
  vec3 v = normalize(uEye - p);
  float f = -dot(normalize(vN), v);         // back faces: 0 at the shell's outer edge
  float a = smoothstep(0.0, 0.42, f) * 0.5;
  outColor = vec4(vec3(0.35,0.62,1.0)*a, a);
}`;

// screen-space ribbons for plate boundaries (drawn without depth test,
// hemisphere-faded so lines never disappear inside exaggerated relief)
const LINE_VS = `#version 300 es
precision highp float;
in vec2 aA; in vec2 aB; in float aSide; in float aEnd; in vec4 aCol;
uniform mat4 uVP; uniform vec2 uVPort; uniform float uWidth; uniform vec3 uEye;
${COMMON}
out vec4 vCol; out float vFace; out float vAcross;
vec3 surf(vec2 ll){ return sph(ll) * (1.0 + max(H(ll),-2000.0)*uK + 0.0015); }
void main(){
  vec3 pa = surf(aA), pb = surf(aB);
  vec4 ca = uVP*vec4(pa,1.0), cb = uVP*vec4(pb,1.0);
  vec2 sa = ca.xy/ca.w*uVPort*0.5, sb = cb.xy/cb.w*uVPort*0.5;
  vec2 dir = sb-sa; float L = length(dir); dir = L>1e-4 ? dir/L : vec2(1.0,0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  vec4 c = aEnd > 0.5 ? cb : ca;
  vec3 p = aEnd > 0.5 ? pb : pa;
  // extend half a width along the segment to close joints
  vec2 off = nrm*aSide*uWidth*0.5 + dir*(aEnd>0.5?1.0:-1.0)*uWidth*0.35;
  c.xy += off / (uVPort*0.5) * c.w;
  gl_Position = c;
  vFace = dot(normalize(p), normalize(uEye - p));
  vCol = aCol; vAcross = aSide;
}`;
const LINE_FS = `#version 300 es
precision highp float;
in vec4 vCol; in float vFace; in float vAcross;
uniform float uAlpha;
out vec4 outColor;
void main(){
  float f = smoothstep(0.02, 0.16, vFace);
  float edge = 1.0 - smoothstep(0.7, 1.0, abs(vAcross));
  float a = vCol.a * f * mix(0.6, 1.0, edge) * uAlpha;
  if (a < 0.01) discard;
  outColor = vec4(vCol.rgb*a, a);
}`;

const TOOTH_VS = `#version 300 es
precision highp float;
in vec2 aP; in float aAz; in float aSide; in float aLevel; in float aCorner; in vec4 aCol;
uniform mat4 uVP; uniform vec2 uVPort; uniform float uSize; uniform float uMaxLevel; uniform float uGap; uniform vec3 uEye;
${COMMON}
out vec4 vCol; out float vFace;
void main(){
  vec2 r = radians(aP);
  vec3 up = sph(aP);
  vec3 east = vec3(cos(r.x), 0.0, -sin(r.x));
  vec3 north = vec3(-sin(r.y)*sin(r.x), cos(r.y), -sin(r.y)*cos(r.x));
  float az = radians(aAz);
  vec3 t = north*cos(az) + east*sin(az);
  float rr = 1.0 + max(H(aP),-2000.0)*uK + 0.0015;
  vec3 p = up*rr;
  vec4 c0 = uVP*vec4(p,1.0), c1 = uVP*vec4(normalize(up + t*0.002)*rr,1.0);
  vec2 s0 = c0.xy/c0.w*uVPort*0.5, s1 = c1.xy/c1.w*uVPort*0.5;
  vec2 d = normalize(s1-s0 + vec2(1e-6,0.0));
  vec2 n = vec2(-d.y, d.x) * aSide;
  vec2 base = n*uGap;
  vec2 off = aCorner < 0.5 ? base - d*uSize : (aCorner < 1.5 ? base + d*uSize : base + n*uSize*1.3);
  vec4 c = c0;
  c.xy += off/(uVPort*0.5)*c.w;
  gl_Position = aLevel > uMaxLevel ? vec4(2.0,2.0,2.0,1.0) : c;
  vFace = dot(up, normalize(uEye - p));
  vCol = aCol;
}`;
const TOOTH_FS = `#version 300 es
precision highp float;
in vec4 vCol; in float vFace;
uniform float uAlpha;
out vec4 outColor;
void main(){
  float a = vCol.a * smoothstep(0.02, 0.16, vFace) * uAlpha;
  if (a < 0.01) discard;
  outColor = vec4(vCol.rgb*a, a);
}`;

// interior: shaded spheres (cores)
const BALL_VS = `#version 300 es
precision highp float;
in vec2 aUV;
uniform mat4 uVP; uniform float uR;
out vec3 vN;
void main(){
  vec2 ll = vec2(aUV.x*360.0-180.0, 90.0-aUV.y*180.0);
  vec2 r = radians(ll); float c = cos(r.y);
  vN = vec3(c*sin(r.x), sin(r.y), c*cos(r.x));
  gl_Position = uVP * vec4(vN*uR, 1.0);
}`;
const BALL_FS = `#version 300 es
precision highp float;
in vec3 vN;
uniform vec3 uColor; uniform vec3 uLight; uniform vec3 uEye; uniform float uA; uniform float uR;
out vec4 outColor;
void main(){
  vec3 n = normalize(vN);
  float d = max(dot(n, uLight), 0.0);
  float rim = pow(1.0 - max(dot(n, normalize(uEye - n*uR)), 0.0), 2.0);
  vec3 col = uColor * (0.45 + 0.65*d) + rim*0.35*uColor;
  outColor = vec4(col*uA, uA);
}`;
// interior: lit triangle meshes (plumes, slabs) with per-vertex colour
const MESH_VS = `#version 300 es
precision highp float;
in vec3 aPos; in vec3 aNrm; in vec4 aCol;
uniform mat4 uVP;
out vec3 vN; out vec4 vCol; out vec3 vP;
void main(){ vN = aNrm; vCol = aCol; vP = aPos; gl_Position = uVP * vec4(aPos,1.0); }`;
const MESH_FS = `#version 300 es
precision highp float;
in vec3 vN; in vec4 vCol; in vec3 vP;
uniform vec3 uLight; uniform vec3 uEye; uniform float uDim;
out vec4 outColor;
void main(){
  vec3 n = normalize(vN);
  if (dot(n, uEye - vP) < 0.0) n = -n;          // two-sided
  float d = max(dot(n, uLight), 0.0);
  vec3 col = vCol.rgb * (0.42 + 0.7*d) * uDim;
  outColor = vec4(col*vCol.a, vCol.a);
}`;
// interior: hypocentres as round points
const PTS_VS = `#version 300 es
precision highp float;
in vec3 aPos; in float aSize; in vec4 aCol;
uniform mat4 uVP; uniform float uScale;
out vec4 vCol;
void main(){ vCol = aCol; gl_Position = uVP * vec4(aPos,1.0); gl_PointSize = aSize*uScale; }`;
const PTS_FS = `#version 300 es
precision highp float;
in vec4 vCol;
out vec4 outColor;
void main(){
  vec2 q = gl_PointCoord*2.0-1.0; float r = dot(q,q);
  if (r > 1.0) discard;
  float edge = smoothstep(0.62, 0.95, r);
  vec3 col = mix(vCol.rgb, vCol.rgb*0.25, edge);
  outColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- GL helpers
function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error('Shader: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'aUV');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('Link: ' + gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

function gridMesh(gl, nx, ny) {
  const uv = new Float32Array((nx + 1) * (ny + 1) * 2);
  let k = 0;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { uv[k++] = i / nx; uv[k++] = j / ny; }
  const idx = new Uint32Array(nx * ny * 6); k = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
  }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, count: idx.length, dispose() { gl.deleteBuffer(vb); gl.deleteBuffer(ib); gl.deleteVertexArray(vao); } };
}

// interleaved float buffer -> VAO, given [name, size] attribute layout
function attribVAO(gl, prog, data, layout) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const stride = layout.reduce((s, l) => s + l[1], 0) * 4;
  let off = 0;
  for (const [name, size] of layout) {
    const loc = gl.getAttribLocation(prog, name);
    if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); }
    off += size * 4;
  }
  gl.bindVertexArray(null);
  return { vao, count: data.length / (stride / 4), dispose() { gl.deleteBuffer(vb); gl.deleteVertexArray(vao); } };
}

// ---------------------------------------------------------------- globe
export function createGlobe(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  if (!gl) throw Error('NO_WEBGL2');
  gl.getExtension('OES_texture_float_linear');

  const terrain = compile(gl, TERRAIN_VS, TERRAIN_FS);
  const atmo = compile(gl, ATMO_VS, ATMO_FS);
  const line = compile(gl, LINE_VS, LINE_FS);
  const tooth = compile(gl, TOOTH_VS, TOOTH_FS);
  const ball = compile(gl, BALL_VS, BALL_FS);
  const meshP = compile(gl, MESH_VS, MESH_FS);
  const pts = compile(gl, PTS_VS, PTS_FS);

  const st = {
    hTex: null, hMeta: null, hData: null, mesh: null, atmoMesh: gridMesh(gl, 96, 48),
    idTex: null, idData: null, idW: 0, idH: 0, palTex: gl.createTexture(),
    lines: null, linesDark: null, teeth: null,
    exag: 40, fill: 0.30, coast: true, selActive: false, linesOn: true, teethLevel: 2, lineAlpha: 1,
    interior: false, surfAlpha: 0.15, outerCore: true, innerCore: true, meshes: [], points: null, pointsOn: true,
    ballMesh: gridMesh(gl, 128, 64),
    cam: { lon: 121, lat: 20, dist: 3.2 }, fov: 32 * DEG, vp: null, eye: [0, 0, 3], w: 1, h: 1, dpr: 1,
  };

  st.motTex = gl.createTexture(); st.nMot = 0; st.anim = false;
  gl.bindTexture(gl.TEXTURE_2D, st.motTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, 64, 0, gl.RGBA, gl.FLOAT, new Float32Array(4 * 64 * 4));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  gl.bindTexture(gl.TEXTURE_2D, st.palTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(1024));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  function setTerrain(f16, meta, meshRes) {
    if (st.hTex) gl.deleteTexture(st.hTex);
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, meta.w, meta.h, 0, gl.RED, gl.HALF_FLOAT, f16);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    st.hTex = t; st.hMeta = meta; st.hData = decodeF16(f16);
    if (st.mesh) st.mesh.dispose();
    st.mesh = gridMesh(gl, meshRes[0], meshRes[1]);
  }

  function setPlateIds(u8, w, h) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, u8);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    st.idTex = t; st.idData = u8; st.idW = w; st.idH = h;
  }

  // f32: Float32Array(4*64*4) rows of inverse rotations + plate id; n slots; on/off
  function setMotion(f32, n, on) {
    gl.bindTexture(gl.TEXTURE_2D, st.motTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, 64, gl.RGBA, gl.FLOAT, f32);
    st.nMot = n; st.anim = on;
  }

  // rgba: Uint8Array(256*4), alpha 255 = normal/selected, 0 = dimmed
  function setPalette(rgba) {
    gl.bindTexture(gl.TEXTURE_2D, st.palTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  }

  // segs: [[lonA,latA,lonB,latB,[r,g,b,a]], ...]
  function setLines(segs) {
    const build = (width, dark) => {
      const f = new Float32Array(segs.length * 6 * 10); let k = 0;
      for (const s of segs) {
        let [a0, a1, b0, b1, c] = s;
        if (b0 - a0 > 180) b0 -= 360; else if (a0 - b0 > 180) b0 += 360;
        const col = dark ? [0.02, 0.03, 0.06, 0.75] : c;
        for (const [side, end] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
          f[k++] = a0; f[k++] = a1; f[k++] = b0; f[k++] = b1; f[k++] = side; f[k++] = end;
          f[k++] = col[0]; f[k++] = col[1]; f[k++] = col[2]; f[k++] = col[3];
        }
      }
      return attribVAO(gl, line.p, f, [['aA', 2], ['aB', 2], ['aSide', 1], ['aEnd', 1], ['aCol', 4]]);
    };
    if (st.lines) { st.lines.dispose(); st.linesDark.dispose(); }
    st.lines = build(1, false); st.linesDark = build(1, true);
  }

  // teeth: [[lon,lat,az,side,level,[r,g,b,a]], ...]
  function setTeeth(list) {
    const f = new Float32Array(list.length * 3 * 10); let k = 0;
    for (const t of list) for (let c = 0; c < 3; c++) {
      f[k++] = t[0]; f[k++] = t[1]; f[k++] = t[2]; f[k++] = t[3]; f[k++] = t[4]; f[k++] = c;
      f[k++] = t[5][0]; f[k++] = t[5][1]; f[k++] = t[5][2]; f[k++] = t[5][3];
    }
    if (st.teeth) st.teeth.dispose();
    st.teeth = attribVAO(gl, tooth.p, f, [['aP', 2], ['aAz', 1], ['aSide', 1], ['aLevel', 1], ['aCorner', 1], ['aCol', 4]]);
  }

  // interior meshes: list of {id, data:Float32Array [pos3,nrm3,col4]*, visible, dim}
  function setMesh(id, data) {
    const old = st.meshes.find(m => m.id === id);
    if (old) { old.vao.dispose(); st.meshes.splice(st.meshes.indexOf(old), 1); }
    if (!data) return;
    st.meshes.push({ id, vao: attribVAO(gl, meshP.p, data, [['aPos', 3], ['aNrm', 3], ['aCol', 4]]), visible: true, dim: 1 });
  }
  function meshOpt(id, o) { const m = st.meshes.find(m => m.id === id); if (m) Object.assign(m, o); }
  // points: Float32Array [pos3, size, col4]*
  function setPoints(data) {
    if (st.points) st.points.dispose();
    st.points = data && data.length ? attribVAO(gl, pts.p, data, [['aPos', 3], ['aSize', 1], ['aCol', 4]]) : null;
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, st.maxDpr || 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    st.w = w; st.h = h; st.dpr = dpr;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }

  // effective exaggeration falls gently when zoomed in (as on the reference)
  function effExag() {
    const d = st.cam.dist, t = Math.min(1, Math.max(0, (d - 1.25) / (3.0 - 1.25)));
    const s = t * t * (3 - 2 * t);
    return st.exag * (0.72 + 0.28 * s);
  }

  function heightAt(lon, lat) {
    const m = st.hMeta; if (!m) return 0;
    let x = (lon - m.lon0) / m.dlon, y = (lat - m.lat0) / m.dlat;
    x = ((Math.round(x) % m.w) + m.w) % m.w; y = Math.min(m.h - 1, Math.max(0, Math.round(y)));
    return st.hData[y * m.w + x];
  }
  function plateIdAt(lon, lat) {
    const x = Math.floor(((lon + 180) / 360) * st.idW) % st.idW, y = Math.min(st.idH - 1, Math.max(0, Math.floor(((90 - lat) / 180) * st.idH)));
    return st.idData[y * st.idW + ((x + st.idW) % st.idW)];
  }

  function updateMatrices() {
    const c = st.cam;
    st.eye = sph(c.lon, c.lat, c.dist);
    const aspect = st.w / st.h;
    const near = Math.max(0.01, (c.dist - 1.12) * 0.6), far = c.dist + 1.5;
    st.view = lookAt(st.eye, [0, 0, 0], [0, 1, 0]);
    st.proj = perspective(st.fov, aspect, near, far);
    st.vp = mul(st.proj, st.view);
  }

  // world point -> CSS pixel; also returns facing (cos of view angle)
  function project(lon, lat, lift = 0.004, hOverride = null) {
    const k = effExag() / R_EARTH;
    const hh = hOverride === null ? heightAt(lon, lat) : hOverride;
    const p = sph(lon, lat, 1 + Math.max(hh, -2000) * k + lift);
    const m = st.vp;
    const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
    const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    const n = norm(p), v = norm(sub(st.eye, p));
    return { x: (x / w * 0.5 + 0.5) * st.w, y: (0.5 - y / w * 0.5) * st.h, facing: dot(n, v) };
  }

  // world point -> CSS pixel
  function projectXYZ(p) {
    const m = st.vp;
    const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
    const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return { x: (x / w * 0.5 + 0.5) * st.w, y: (0.5 - y / w * 0.5) * st.h };
  }
  function camBasis() { const f = norm(st.eye), r = norm(cross([0, 1, 0], f)); return { f, r, u: cross(f, r) }; }

  // CSS pixel -> lon/lat on the sphere (or null)
  function pick(px, py) {
    const f = norm(sub([0, 0, 0], st.eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
    const th = Math.tan(st.fov / 2), aspect = st.w / st.h;
    const nx = (px / st.w) * 2 - 1, ny = 1 - (py / st.h) * 2;
    const d = norm([f[0] + r[0] * nx * th * aspect + u[0] * ny * th, f[1] + r[1] * nx * th * aspect + u[1] * ny * th, f[2] + r[2] * nx * th * aspect + u[2] * ny * th]);
    const b = dot(st.eye, d), c = dot(st.eye, st.eye) - 1, disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    const p = [st.eye[0] + d[0] * t, st.eye[1] + d[1] * t, st.eye[2] + d[2] * t];
    return { lon: Math.atan2(p[0], p[2]) / DEG, lat: Math.asin(Math.max(-1, Math.min(1, p[1]))) / DEG };
  }

  function bindHeight(prog, unit) {
    const m = st.hMeta;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, st.hTex);
    gl.uniform1i(prog.u.uH, unit);
    gl.uniform4f(prog.u.uHGrid, m.lon0, m.lat0, m.dlon, m.dlat);
    gl.uniform2f(prog.u.uHSize, m.w, m.h);
    gl.uniform1f(prog.u.uK, effExag() / R_EARTH);
  }

  function render() {
    if (!st.mesh || !st.idTex) return;
    updateMatrices();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const f = norm(st.eye), rgt = norm(cross([0, 1, 0], f)), upv = cross(f, rgt);
    const L = norm([f[0] + upv[0] * 0.7 - rgt[0] * 0.6, f[1] + upv[1] * 0.7 - rgt[1] * 0.6, f[2] + upv[2] * 0.7 - rgt[2] * 0.6]);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW);

    if (st.interior) {
      const drawBall = (r, col, a) => {
        gl.useProgram(ball.p);
        gl.uniformMatrix4fv(ball.u.uVP, false, st.vp); gl.uniform1f(ball.u.uR, r);
        gl.uniform3fv(ball.u.uColor, col); gl.uniform3fv(ball.u.uLight, L); gl.uniform3fv(ball.u.uEye, st.eye); gl.uniform1f(ball.u.uA, a);
        gl.bindVertexArray(st.ballMesh.vao); gl.drawElements(gl.TRIANGLES, st.ballMesh.count, gl.UNSIGNED_INT, 0);
      };
      if (st.innerCore) drawBall(1221 / 6371, [1.0, 0.9, 0.62], 1);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(meshP.p);
      gl.uniformMatrix4fv(meshP.u.uVP, false, st.vp); gl.uniform3fv(meshP.u.uLight, L); gl.uniform3fv(meshP.u.uEye, st.eye);
      for (const m of st.meshes) if (m.visible) {
        gl.uniform1f(meshP.u.uDim, m.dim);
        gl.bindVertexArray(m.vao.vao); gl.drawArrays(gl.TRIANGLES, 0, m.vao.count);
      }
      if (st.points && st.pointsOn) {
        gl.useProgram(pts.p);
        gl.uniformMatrix4fv(pts.u.uVP, false, st.vp); gl.uniform1f(pts.u.uScale, st.dpr * Math.min(1.6, Math.max(0.8, 2.6 / st.cam.dist)));
        gl.bindVertexArray(st.points.vao); gl.drawArrays(gl.POINTS, 0, st.points.count);
      }
      gl.enable(gl.CULL_FACE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      if (st.outerCore) drawBall(3480 / 6371, [0.95, 0.55, 0.22], 0.42);
    }

    // terrain
    gl.useProgram(terrain.p);
    gl.uniform1f(terrain.u.uAlpha, st.interior ? st.surfAlpha : 1);
    gl.uniformMatrix4fv(terrain.u.uVP, false, st.vp);
    bindHeight(terrain, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, st.idTex); gl.uniform1i(terrain.u.uId, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, st.palTex); gl.uniform1i(terrain.u.uPal, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, st.motTex); gl.uniform1i(terrain.u.uMot, 3);
    gl.uniform1i(terrain.u.uNMot, st.nMot);
    gl.uniform1f(terrain.u.uAnim, st.anim ? 1 : 0);
    gl.uniform3fv(terrain.u.uLight, L);
    gl.uniform1f(terrain.u.uFill, st.fill);
    gl.uniform1f(terrain.u.uCoast, st.coast ? 1 : 0);
    gl.uniform1f(terrain.u.uSelActive, st.selActive ? 1 : 0);
    gl.uniform1f(terrain.u.uShade, 0.32);
    if (!st.interior || st.surfAlpha > 0.005) {
      gl.bindVertexArray(st.mesh.vao);
      gl.drawElements(gl.TRIANGLES, st.mesh.count, gl.UNSIGNED_INT, 0);
    }

    // atmosphere rim
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.cullFace(gl.FRONT); gl.depthMask(false);
    gl.useProgram(atmo.p);
    gl.uniformMatrix4fv(atmo.u.uVP, false, st.vp);
    gl.uniform3fv(atmo.u.uEye, st.eye);
    gl.bindVertexArray(st.atmoMesh.vao);
    gl.drawElements(gl.TRIANGLES, st.atmoMesh.count, gl.UNSIGNED_INT, 0);
    gl.disable(gl.CULL_FACE);

    // overlays
    gl.disable(gl.DEPTH_TEST);
    const vpw = canvas.width, vph = canvas.height, px = st.dpr;
    if (st.linesOn && st.lines && !st.anim) {
      gl.useProgram(line.p);
      gl.uniformMatrix4fv(line.u.uVP, false, st.vp);
      gl.uniform2f(line.u.uVPort, vpw, vph);
      gl.uniform3fv(line.u.uEye, st.eye);
      gl.uniform1f(line.u.uAlpha, st.lineAlpha);
      bindHeight(line, 0);
      gl.uniform1f(line.u.uWidth, 4.6 * px);
      gl.bindVertexArray(st.linesDark.vao); gl.drawArrays(gl.TRIANGLES, 0, st.linesDark.count);
      gl.uniform1f(line.u.uWidth, 2.4 * px);
      gl.bindVertexArray(st.lines.vao); gl.drawArrays(gl.TRIANGLES, 0, st.lines.count);
      if (st.teeth) {
        gl.useProgram(tooth.p);
        gl.uniformMatrix4fv(tooth.u.uVP, false, st.vp);
        gl.uniform2f(tooth.u.uVPort, vpw, vph);
        gl.uniform3fv(tooth.u.uEye, st.eye);
        gl.uniform1f(tooth.u.uAlpha, st.lineAlpha);
        bindHeight(tooth, 0);
        gl.uniform1f(tooth.u.uSize, 3.5 * px);
        gl.uniform1f(tooth.u.uGap, 1.1 * px);
        gl.uniform1f(tooth.u.uMaxLevel, st.teethLevel);
        gl.bindVertexArray(st.teeth.vao); gl.drawArrays(gl.TRIANGLES, 0, st.teeth.count);
      }
    }
    gl.bindVertexArray(null);
  }

  // approximate km per CSS pixel at the view centre
  function kmPerPixel() {
    const d = st.cam.dist - 1;
    return (2 * d * Math.tan(st.fov / 2) * 6371) / st.h;
  }

  return { gl, st, setTerrain, setPlateIds, setPalette, setMotion, setMesh, meshOpt, setPoints, projectXYZ, camBasis, setLines, setTeeth, resize, render, project, pick, effExag, kmPerPixel, plateIdAt, heightAt };
}

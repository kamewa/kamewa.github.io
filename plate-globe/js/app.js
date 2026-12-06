"use strict";
const __M = {};
__M['hazards.js'] = (function () {
// Earthquakes (USGS) and Holocene volcanoes (Smithsonian GVP) on the 2D overlay.
const FEED = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson';
const DAY = 86400000;

const DEPTH_CLASSES = [
  { max: 70, color: '#ff4b3e', name: '淺源（0–70 公里）' },
  { max: 300, color: '#ffc23a', name: '中源（70–300 公里）' },
  { max: 1e9, color: '#5aa8ff', name: '深源（300 公里以上）' },
];
const AGE_CLASSES = [
  { days: 1, color: '#ff3b3b', name: '24 小時內' },
  { days: 7, color: '#ff8a3d', name: '7 天內' },
  { days: 30, color: '#ffd23f', name: '30 天內' },
  { days: 1e9, color: '#cfd8e6', name: '更早' },
];
const VTYPES = [
  [/strato/i, '層狀火山'], [/shield/i, '盾狀火山'], [/caldera/i, '破火山口'], [/volcanic field/i, '火山群'],
  [/submarine/i, '海底火山'], [/lava dome/i, '熔岩穹丘'], [/complex/i, '複式火山'], [/pyroclastic cone|cinder|scoria/i, '火山渣錐'],
  [/fissure/i, '裂隙噴發口'], [/maar/i, '低平火山口（瑪珥）'], [/tuff/i, '凝灰岩錐'], [/lava cone/i, '熔岩錐'],
];
const vtypeZh = t => { for (const [re, zh] of VTYPES) if (re.test(t || '')) return zh; return t || '—'; };

const r = m => Math.max(1.6, 1.25 * Math.pow(1.85, m - 5) + 1.1);   // marker radius (px) by magnitude
const quakeRadius = r;

function createHazards() {
  const H = {
    quakes: [], volcs: [], seedUntil: 0, liveAt: 0, liveOk: null, drawn: [],
    opt: { quakes: false, range: 1825, minMag: 5, color: 'depth', volc: false, volcRange: 'all' },
  };

  async function loadSeed(v) {
    const [q, vo] = await Promise.all([
      fetch(`data/quakes.json?v=${v}`).then(r => r.json()),
      fetch(`data/volcanoes.json?v=${v}`).then(r => r.json()),
    ]);
    H.seedUntil = q.until;
    H.quakes = q.items.map(a => ({ id: a[0], lon: a[1], lat: a[2], depth: a[3], mag: a[4], time: a[5] * 1000, place: a[6] }));
    H.volcs = vo.items.map(a => ({ vn: a[0], name: a[1], country: a[2], type: a[3], elev: a[4], last: a[5], year: a[6], lon: a[7], lat: a[8] }));
    H.volcVersion = vo.version || '';
    sortQuakes();
  }

  function sortQuakes() { H.quakes.sort((a, b) => a.time - b.time || a.mag - b.mag); }

  // merge the live USGS feed (works once published on an ordinary web host)
  async function refreshLive() {
    try {
      const res = await fetch(FEED, { cache: 'no-store' });
      if (!res.ok) throw Error(res.status);
      const js = await res.json();
      const byId = new Map(H.quakes.map(q => [q.id, q]));
      for (const f of js.features) {
        const p = f.properties;
        if (p.type && p.type !== 'earthquake') continue;
        const [lon, lat, depth] = f.geometry.coordinates;
        byId.set(f.id, { id: f.id, lon, lat, depth, mag: p.mag, time: p.time, place: p.place || '' });
      }
      H.quakes = [...byId.values()]; sortQuakes();
      H.liveAt = js.metadata?.generated || Date.now(); H.liveOk = true;
    } catch (e) { H.liveOk = false; }
    return H.liveOk;
  }

  const now = () => (H.liveOk ? Date.now() : Math.max(H.seedUntil * 1000, ...H.quakes.slice(-1).map(q => q.time)));
  function visibleQuakes() {
    const t0 = now() - H.opt.range * DAY;
    return H.quakes.filter(q => q.time >= t0 && q.mag >= H.opt.minMag);
  }
  function quakeColor(q, tNow) {
    if (H.opt.color === 'depth') return DEPTH_CLASSES.find(c => q.depth < c.max).color;
    const d = (tNow - q.time) / DAY;
    return AGE_CLASSES.find(c => d <= c.days).color;
  }
  function visibleVolcs() {
    const y = H.opt.volcRange === 'all' ? -1e9 : +H.opt.volcRange;
    return H.volcs.filter(v => v.year !== null && v.year >= y || H.opt.volcRange === 'all');
  }

  // draw on a 2D context; project(lon,lat) -> {x,y,facing}
  function draw(ctx, project, W, Hh) {
    H.drawn = [];
    if (H.opt.volc) {
      for (const v of visibleVolcs()) {
        const p = project(v.lon, v.lat); if (p.facing < 0.15 || p.x < -10 || p.y < -10 || p.x > W + 10 || p.y > Hh + 10) continue;
        const recent = v.year !== null && v.year >= 2000;
        const s = recent ? 5.2 : 4.0;
        ctx.globalAlpha = Math.min(1, (p.facing - 0.15) / 0.2) * (recent ? 1 : 0.85);
        ctx.beginPath(); ctx.moveTo(p.x, p.y - s * 1.15); ctx.lineTo(p.x + s, p.y + s * 0.75); ctx.lineTo(p.x - s, p.y + s * 0.75); ctx.closePath();
        ctx.fillStyle = recent ? '#ff5a36' : '#c9864f'; ctx.fill();
        ctx.lineWidth = 1.1; ctx.strokeStyle = 'rgba(10,6,4,.85)'; ctx.stroke();
        H.drawn.push({ kind: 'volc', f: v, x: p.x, y: p.y, r: s + 2 });
      }
    }
    if (H.opt.quakes && !H.interior) {
      const tNow = now();
      for (const q of visibleQuakes()) {
        const p = project(q.lon, q.lat); if (p.facing < 0.15 || p.x < -20 || p.y < -20 || p.x > W + 20 || p.y > Hh + 20) continue;
        const rad = r(q.mag);
        ctx.globalAlpha = Math.min(1, (p.facing - 0.15) / 0.2) * 0.88;
        ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, 7);
        ctx.fillStyle = quakeColor(q, tNow); ctx.fill();
        ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(5,8,16,.75)'; ctx.stroke();
        if (tNow - q.time < DAY) {   // ring for the last 24 hours
          ctx.beginPath(); ctx.arc(p.x, p.y, rad + 4, 0, 7); ctx.lineWidth = 1.6; ctx.strokeStyle = '#ffffff'; ctx.stroke();
        }
        H.drawn.push({ kind: 'quake', f: q, x: p.x, y: p.y, r: rad + 2 });
      }
    }
    ctx.globalAlpha = 1;
  }

  function pick(x, y) {
    let best = null, bd = 1e9;
    for (let i = H.drawn.length - 1; i >= 0; i--) {
      const d = H.drawn[i], dist = Math.hypot(d.x - x, d.y - y);
      if (dist <= Math.max(d.r, 7) && dist < bd) { best = d; bd = dist; }
    }
    return best;
  }

  function status() {
    const fmt = t => new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    if (H.liveOk) return `地震：USGS 即時資料，更新於 ${fmt(H.liveAt)}（台灣時間）`;
    return `地震：內建 USGS 資料，截至 ${fmt(H.seedUntil * 1000)}；發布到一般網站後會自動更新`;
  }
  const count = () => visibleQuakes().length;

  return { H, loadSeed, refreshLive, draw, pick, status, count, now, visible: visibleQuakes };
}

return { DEPTH_CLASSES, AGE_CLASSES, vtypeZh, quakeRadius, createHazards };
})();
__M['motion.js'] = (function () {
// Plate kinematics: Euler-pole rotations in the globe's world frame.
// Geographic Cartesian (X toward 0°E, Y toward 90°E, Z north) maps to the
// world frame as (Y, Z, X); a cyclic permutation, so rotation sense is kept.
const DEG = Math.PI / 180;
const R_KM = 6371;

const toWorld = g => [g[1], g[2], g[0]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);

function unit(lon, lat) {
  const lo = lon * DEG, la = lat * DEG, c = Math.cos(la);
  return [c * Math.sin(lo), Math.sin(la), c * Math.cos(lo)];
}
function lonlat(p) {
  const l = len(p);
  return [Math.atan2(p[0], p[2]) / DEG, Math.asin(Math.max(-1, Math.min(1, p[1] / l))) / DEG];
}

// rotation matrix (row-major 3x3) about world vector w (deg/Myr) for t Myr
function rotation(w, t) {
  const a = len(w) * t * DEG;
  if (a < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const k = w.map(v => v / len(w)), c = Math.cos(a), s = Math.sin(a), C = 1 - c;
  const [x, y, z] = k;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s,
    y * x * C + z * s, c + y * y * C, y * z * C - x * s,
    z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}
const mulMV = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const transpose = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
function mulMM(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}

function createKinematics(motion, plates) {
  const codes = plates.codes;
  const pa = motion.paHotspot;
  // absolute (hotspot-frame) angular velocities in world coordinates, deg/Myr
  const wAbs = {};
  for (const c of codes) wAbs[c] = toWorld(add(motion.omegaRelPA[c], pa));
  // slot order: plates with more continental area win where moved plates overlap
  const order = [...codes].sort((a, b) => motion.land[b] - motion.land[a]);

  // frame: null = hotspots, otherwise the code of the plate held fixed
  function state(t, ref) {
    const wRef = ref ? wAbs[ref] : [0, 0, 0];
    const Rref = rotation(wRef, t), RrefT = transpose(Rref);
    const fwd = {}, omega = {};
    for (const c of codes) {
      fwd[c] = mulMM(RrefT, rotation(wAbs[c], t));        // present -> time t, seen from the frame
      omega[c] = mulMV(RrefT, sub(wAbs[c], wRef));        // instantaneous angular velocity in the frame
    }
    return { t, ref, fwd, omega, RrefT };
  }

  // texture rows for the shader: inverse rotation (= transpose of forward), then plate id
  function texture(st) {
    const f = new Float32Array(4 * 64 * 4);
    order.forEach((c, s) => {
      const inv = transpose(st.fwd[c]);
      for (let r = 0; r < 3; r++) f.set([inv[r * 3], inv[r * 3 + 1], inv[r * 3 + 2], 0], (s * 4 + r) * 4);
      f.set([plates.plates[c].i, 0, 0, 0], (s * 4 + 3) * 4);
    });
    return f;
  }

  // velocity (cm/yr, azimuth deg from north) of plate c at world position x
  function velocity(st, c, x) {
    const w = st.omega[c].map(v => v * DEG);            // rad/Myr
    const r = x.map(v => v * R_KM);
    const v = cross(w, r);                               // km/Myr = mm/yr
    const [lon, lat] = lonlat(x);
    const lo = lon * DEG, la = lat * DEG;
    const east = [Math.cos(lo), 0, -Math.sin(lo)];
    const north = [-Math.sin(la) * Math.sin(lo), Math.cos(la), -Math.sin(la) * Math.cos(lo)];
    const ve = v[0] * east[0] + v[1] * east[1] + v[2] * east[2];
    const vn = v[0] * north[0] + v[1] * north[1] + v[2] * north[2];
    return { cm: Math.hypot(ve, vn) / 10, az: (Math.atan2(ve, vn) / DEG + 360) % 360, dir: len(v) > 0 ? v.map(q => q / len(v)) : [0, 0, 0] };
  }

  return { wAbs, order, state, texture, velocity };
}

const DIRS = ['北', '北北東', '東北', '東北東', '東', '東南東', '東南', '南南東', '南', '南南西', '西南', '西南西', '西', '西北西', '西北', '北北西'];
const dirName = az => DIRS[Math.round(az / 22.5) % 16];

return { R_KM, add, sub, cross, unit, lonlat, rotation, mulMV, transpose, mulMM, createKinematics, dirName };
})();
__M['interior.js'] = (function () {
// Interior models built in the browser: schematic mantle plumes and 3D hypocentres.
const { DEPTH_CLASSES } = __M['hazards.js'];
const R = 6371, CMB = 3480 / R;
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const unit = (lon, lat) => { const a = lon * Math.PI / 180, b = lat * Math.PI / 180, c = Math.cos(b); return [c * Math.sin(a), Math.sin(b), c * Math.cos(a)]; };
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// hotspots often described as fed by deep-mantle plumes (schematic only)
const PLUME_NAMES = ['夏威夷', '冰島', '阿法爾', '留尼旺', '路易斯維爾', '復活節島', '特里斯坦'];

// a tapered tube from the core-mantle boundary to the base of the lithosphere, with a head
function plumeMesh(hotspots, names = PLUME_NAMES) {
  const out = [];
  const push = (p, n, c) => out.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c[3]);
  const SEG = 18, RINGS = 40;
  for (const nm of names) {
    const hs = hotspots.find(h => h.zh === nm); if (!hs) continue;
    const ax = unit(hs.lon, hs.lat);
    const t1 = norm(cross(ax, Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(ax, t1);
    const rings = [];
    for (let i = 0; i <= RINGS; i++) {
      const f = i / RINGS;
      const rr = CMB + 0.002 + f * (1 - 100 / R - CMB);        // radial position
      // width (km): broad root, thin conduit, mushroom head near the top
      const conduit = 80 + 90 * Math.exp(-f * 16);                      // broad root at the CMB, thin stem
      const head = f > 0.74 ? 430 * Math.sqrt(Math.max(0, 1 - Math.pow((f - 0.875) / 0.125, 2))) : 0;   // closed dome
      const w = (f >= 1 ? 0 : Math.max(conduit * (f > 0.97 ? 0 : 1), head)) / R;
      const ring = [];
      for (let k = 0; k <= SEG; k++) {
        const a = k / SEG * Math.PI * 2, d = [t1[0] * Math.cos(a) + t2[0] * Math.sin(a), t1[1] * Math.cos(a) + t2[1] * Math.sin(a), t1[2] * Math.cos(a) + t2[2] * Math.sin(a)];
        ring.push({ p: ax.map((v, j) => v * rr + d[j] * w), n: d });
      }
      const heat = 0.55 + 0.45 * f;
      rings.push({ ring, col: [1.0, 0.42 + 0.25 * heat, 0.12, 1] });
    }
    for (let i = 0; i < RINGS; i++) for (let k = 0; k < SEG; k++) {
      const a = rings[i].ring[k], b = rings[i].ring[k + 1], c = rings[i + 1].ring[k], d = rings[i + 1].ring[k + 1];
      const ca = rings[i].col, cc = rings[i + 1].col;
      push(a.p, a.n, ca); push(c.p, c.n, cc); push(b.p, b.n, ca);
      push(b.p, b.n, ca); push(c.p, c.n, cc); push(d.p, d.n, cc);
    }
  }
  return new Float32Array(out);
}

// hypocentres at their true depth (no exaggeration inside the Earth)
function quakePoints(quakes, sizeOf) {
  const f = new Float32Array(quakes.length * 8); let k = 0;
  for (const q of quakes) {
    const r = (R - q.depth) / R, p = unit(q.lon, q.lat), c = hex(DEPTH_CLASSES.find(d => q.depth < d.max).color);
    f[k++] = p[0] * r; f[k++] = p[1] * r; f[k++] = p[2] * r; f[k++] = sizeOf(q.mag); f[k++] = c[0]; f[k++] = c[1]; f[k++] = c[2]; f[k++] = 1;
  }
  return f;
}

// Slab2 slab-surface meshes, true depth; colour runs from pale (shallow) to deep violet-blue
const SLAB_STOPS = [[0, [0.66, 0.90, 1.0]], [150, [0.36, 0.66, 1.0]], [350, [0.25, 0.42, 0.95]], [700, [0.30, 0.20, 0.70]]];
function slabColor(d) {
  for (let i = 1; i < SLAB_STOPS.length; i++) if (d <= SLAB_STOPS[i][0]) {
    const [d0, c0] = SLAB_STOPS[i - 1], [d1, c1] = SLAB_STOPS[i], t = (d - d0) / (d1 - d0);
    return c0.map((v, k) => v + (c1[k] - v) * t);
  }
  return SLAB_STOPS[SLAB_STOPS.length - 1][1];
}
function slabMesh(s) {
  const { nx, ny, d } = s;
  const P = new Array(nx * ny).fill(null);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = d[j * nx + i]; if (v === null) continue;
    const u = unit(s.lon0 + i * s.step, s.lat0 + j * s.step), r = (R - v) / R;
    P[j * nx + i] = u.map(x => x * r);
  }
  const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny) ? null : P[j * nx + i];
  const N = P.map((p, k) => {
    if (!p) return null;
    const i = k % nx, j = (k / nx) | 0;
    const a = at(i + 1, j) || p, b = at(i - 1, j) || p, c = at(i, j + 1) || p, e = at(i, j - 1) || p;
    const n = cross([a[0] - b[0], a[1] - b[1], a[2] - b[2]], [c[0] - e[0], c[1] - e[1], c[2] - e[2]]);
    return Math.hypot(...n) > 1e-12 ? norm(n) : norm(p);
  });
  const out = [];
  const push = k => { const p = P[k], n = N[k], c = slabColor(d[k]); out.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], 1); };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, e = c + 1;
    const ok = [a, b, c, e].map(k => !!P[k]);
    if (ok[0] && ok[1] && ok[2] && ok[3]) { push(a); push(c); push(b); push(b); push(c); push(e); }
    else if (ok[0] && ok[1] && ok[2]) { push(a); push(c); push(b); }
    else if (ok[1] && ok[2] && ok[3]) { push(b); push(c); push(e); }
    else if (ok[0] && ok[2] && ok[3]) { push(a); push(c); push(e); }
    else if (ok[0] && ok[1] && ok[3]) { push(a); push(e); push(b); }
  }
  // centre for "move to model"
  let sx = 0, sy = 0, sz = 0;
  for (const p of P) if (p) { sx += p[0]; sy += p[1]; sz += p[2]; }
  const c = norm([sx, sy, sz]);
  return { data: new Float32Array(out), lon: Math.atan2(c[0], c[2]) * 180 / Math.PI, lat: Math.asin(c[1]) * 180 / Math.PI };
}

return { PLUME_NAMES, plumeMesh, quakePoints, slabMesh };
})();
__M['section.js'] = (function () {
// Great-circle depth section: hypocentres, Slab2 slab tops, schematic plumes, topography.
const { DEPTH_CLASSES } = __M['hazards.js'];
const R = 6371, DEG = Math.PI / 180;
const unit = (lon, lat) => { const a = lon * DEG, b = lat * DEG, c = Math.cos(b); return [c * Math.sin(a), Math.sin(b), c * Math.cos(a)]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const lonlat = p => [Math.atan2(p[0], p[2]) / DEG, Math.asin(Math.max(-1, Math.min(1, p[1]))) / DEG];

const PRESETS = [
  { id: 'japan', name: '日本東北（日本海溝）', a: [147, 38.3], b: [127, 40.5] },
  { id: 'ryukyu', name: '台灣東北（琉球隱沒帶）', a: [127.8, 22.8], b: [122.5, 28.8] },
  { id: 'chile', name: '南美洲（祕魯－智利海溝）', a: [-76.5, -21.5], b: [-59, -23] },
  { id: 'tonga', name: '東加（深源地震帶）', a: [-169.5, -20.5], b: [176, -17] },
  { id: 'mariana', name: '馬里亞納海溝', a: [150, 17.5], b: [140, 18.5] },
];

function greatCircle(a, b) {
  const A = unit(...a), B = unit(...b);
  const c = cross(A, B), ang = Math.atan2(Math.hypot(...c), dot(A, B));
  if (ang * R < 50) throw Error('剖面太短，請拉長一點（至少 50 公里）');
  if (Math.PI - ang < 1e-3) throw Error('兩端點幾乎在地球兩側，請換一個位置');
  const n = norm(c), t = cross(n, A);
  return { a, b, A, B, n, t, len: ang * R };
}
const along = (s, km, off = 0) => {
  const x = km / R, h = off / R, ca = Math.cos(x), sa = Math.sin(x), ch = Math.cos(h), sh = Math.sin(h);
  return [0, 1, 2].map(i => s.A[i] * ca * ch + s.t[i] * sa * ch + s.n[i] * sh);
};
function project(s, p) {
  const x = dot(p, s.A), y = dot(p, s.t);
  return { km: R * Math.atan2(y, x), off: R * Math.asin(Math.max(-1, Math.min(1, dot(p, s.n)))) };
}

// Slab2 depth at lon/lat by bilinear interpolation of the 0.5 degree grids
function slabDepth(sl, lon, lat) {
  const L = ((lon - sl.lon0) % 360 + 360) % 360;
  const fi = L / sl.step, fj = (lat - sl.lat0) / sl.step;
  const i = Math.floor(fi), j = Math.floor(fj);
  if (i < 0 || j < 0 || i >= sl.nx - 1 || j >= sl.ny - 1) return null;
  const g = (ii, jj) => sl.d[jj * sl.nx + ii];
  const v = [g(i, j), g(i + 1, j), g(i, j + 1), g(i + 1, j + 1)];
  if (v.some(x => x === null)) return null;
  const u = fi - i, w = fj - j;
  return (v[0] * (1 - u) + v[1] * u) * (1 - w) + (v[2] * (1 - u) + v[3] * u) * w;
}

function computeSection(s, opt, quakes, slabs, hotspots, plumeNames, heightAt) {
  const width = opt.width, step = Math.max(5, s.len / 400);
  const events = [];
  for (const q of quakes) {
    const p = project(s, unit(q.lon, q.lat));
    if (Math.abs(p.off) <= width && p.km >= 0 && p.km <= s.len && q.depth <= opt.maxDepth) events.push({ ...q, km: p.km, off: p.off });
  }
  events.sort((a, b) => a.mag - b.mag);
  const topo = [], slabLines = [];
  for (let km = 0; km <= s.len + 1e-6; km += step) {
    const [lo, la] = lonlat(along(s, Math.min(km, s.len)));
    topo.push([km, heightAt(lo, la)]);
  }
  if (opt.slab) for (const [code, sl] of Object.entries(slabs)) {
    let cur = null;
    for (let km = 0; km <= s.len + 1e-6; km += step) {
      const [lo, la] = lonlat(along(s, Math.min(km, s.len)));
      const d = slabDepth(sl, lo, la);
      if (d === null) { if (cur && cur.pts.length > 1) slabLines.push(cur); cur = null; continue; }
      if (!cur) cur = { code, name: sl.zh, pts: [] };
      cur.pts.push([km, d]);
    }
    if (cur && cur.pts.length > 1) slabLines.push(cur);
  }
  const plumes = [];
  if (opt.plume) for (const nm of plumeNames) {
    const h = hotspots.find(x => x.zh === nm); if (!h) continue;
    const p = project(s, unit(h.lon, h.lat));
    if (Math.abs(p.off) <= Math.max(width, 300) && p.km >= 0 && p.km <= s.len) plumes.push({ name: nm, km: p.km });
  }
  return { s, opt, events, topo, slabLines, plumes };
}

const fmt = n => Math.round(n).toLocaleString();

// draw on a canvas sized in CSS px (w, h), device pixel ratio dpr
function drawSection(cv, sec, w, h, dpr = 1) {
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#070c18'; ctx.fillRect(0, 0, w, h);
  const L = { l: 58, r: 18, t: 44, b: 30 };
  const X = km => L.l + (km / sec.s.len) * (w - L.l - L.r);
  const maxD = sec.opt.maxDepth;
  const Y = d => L.t + (d / maxD) * (h - L.t - L.b);
  const font = (sz, wt = 500) => `${wt} ${sz}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;

  // mantle shading and reference depths
  const grd = ctx.createLinearGradient(0, Y(0), 0, Y(maxD));
  grd.addColorStop(0, '#1a2236'); grd.addColorStop(1, '#2a1c1c');
  ctx.fillStyle = grd; ctx.fillRect(X(0), Y(0), X(sec.s.len) - X(0), Y(maxD) - Y(0));
  ctx.font = font(11); ctx.textBaseline = 'middle';
  for (const [d, label] of [[70, '70 公里（淺源／中源）'], [300, '300 公里（中源／深源）'], [410, '410 公里'], [660, '660 公里（上、下地函交界）']]) {
    if (d >= maxD) continue;
    ctx.strokeStyle = 'rgba(200,215,235,.18)'; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.moveTo(X(0), Y(d)); ctx.lineTo(X(sec.s.len), Y(d)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(200,215,235,.55)'; ctx.textAlign = 'right'; ctx.fillText(label, X(sec.s.len) - 4, Y(d) - 7);
  }

  // plumes (schematic)
  for (const p of sec.plumes) {
    const x = X(p.km);
    const g2 = ctx.createLinearGradient(x - 14, 0, x + 14, 0);
    g2.addColorStop(0, 'rgba(255,120,40,0)'); g2.addColorStop(0.5, 'rgba(255,130,50,.55)'); g2.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = g2; ctx.fillRect(x - 14, Y(0), 28, Y(maxD) - Y(0));
    ctx.fillStyle = '#ffb27a'; ctx.font = font(12, 700); ctx.textAlign = 'center';
    ctx.fillText(p.name + '地函柱（示意）', x, Y(maxD) - 12);
  }

  // Slab2 slab tops
  for (const sl of sec.slabLines) {
    ctx.strokeStyle = 'rgba(90,168,255,.95)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath(); sl.pts.forEach(([km, d], i) => { const x = X(km), y = Y(Math.min(d, maxD)); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
    const last = sl.pts.reduce((a, b) => (b[1] > a[1] ? b : a));
    if (last[1] < maxD) { ctx.fillStyle = '#9fd0ff'; ctx.font = font(11.5, 600); ctx.textAlign = 'left'; ctx.fillText(sl.name + '板片', Math.min(X(last[0]) + 6, w - 120), Y(last[1]) + 12); }
  }

  // hypocentres
  for (const q of sec.events) {
    const r = Math.max(1.8, 1.2 * Math.pow(1.8, q.mag - 5) + 1);
    ctx.beginPath(); ctx.arc(X(q.km), Y(q.depth), r, 0, 7);
    ctx.fillStyle = DEPTH_CLASSES.find(c => q.depth < c.max).color; ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1;
    ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.stroke();
  }

  // topography band above the surface line (its own vertical scale)
  const band = 34, topY = Y(0);
  const ey = e => topY - band * (Math.max(-11000, Math.min(6500, e)) + 11000) / 17500;
  const seaY = ey(0);
  ctx.fillStyle = '#2f6fa8'; ctx.fillRect(X(0), seaY, X(sec.s.len) - X(0), topY - seaY);
  ctx.beginPath(); ctx.moveTo(X(0), topY);
  for (const [km, e] of sec.topo) ctx.lineTo(X(km), ey(e));
  ctx.lineTo(X(sec.s.len), topY); ctx.closePath();
  ctx.fillStyle = '#6d5b47'; ctx.fill();
  ctx.strokeStyle = '#e8dcc6'; ctx.lineWidth = 1.2; ctx.beginPath();
  sec.topo.forEach(([km, e], i) => { const y = ey(e); i ? ctx.lineTo(X(km), y) : ctx.moveTo(X(km), y); });
  ctx.stroke();
  ctx.fillStyle = '#93a3ba'; ctx.font = font(10.5); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText('地形', X(0) - 6, (topY + ey(6500)) / 2);

  // axes
  ctx.strokeStyle = 'rgba(220,230,245,.7)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(sec.s.len), Y(0)); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(0), Y(maxD)); ctx.stroke();
  ctx.fillStyle = '#c9d6e8'; ctx.font = font(11);
  ctx.textAlign = 'right';
  const dStep = maxD <= 300 ? 50 : 100;
  for (let d = 0; d <= maxD; d += dStep) { ctx.fillText(d, X(0) - 6, Y(d)); ctx.beginPath(); ctx.moveTo(X(0) - 3, Y(d)); ctx.lineTo(X(0), Y(d)); ctx.stroke(); }
  ctx.save(); ctx.translate(14, (Y(0) + Y(maxD)) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('深度（公里）', 0, 0); ctx.restore();
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const kStep = [100, 200, 250, 500, 1000, 2000].find(k => sec.s.len / k <= 8) || 2000;
  for (let k = 0; k <= sec.s.len; k += kStep) ctx.fillText(fmt(k), X(k), Y(maxD) + 6);
  ctx.textAlign = 'right'; ctx.fillText('距 A 點（公里）', X(sec.s.len), Y(maxD) + 17);
  ctx.textBaseline = 'middle'; ctx.font = font(15, 800); ctx.fillStyle = '#ffd23f';
  ctx.textAlign = 'left'; ctx.fillText('A', X(0) + 4, 14); ctx.textAlign = 'right'; ctx.fillText('B', X(sec.s.len) - 4, 14);
  ctx.font = font(11); ctx.fillStyle = '#93a3ba'; ctx.textAlign = 'center';
  ctx.fillText(`地表線上方為地形（另有垂直比例）・圓點為震源（兩側 ±${sec.opt.width} 公里內，共 ${sec.events.length.toLocaleString()} 筆）`, (X(0) + X(sec.s.len)) / 2, 14);
}

function sectionCSV(sec) {
  const rows = [['id', 'time_utc', 'latitude', 'longitude', 'depth_km', 'magnitude', 'distance_from_A_km', 'offset_km', 'place']];
  for (const q of [...sec.events].sort((a, b) => a.km - b.km))
    rows.push([q.id, new Date(q.time).toISOString(), q.lat, q.lon, q.depth, q.mag, q.km.toFixed(1), q.off.toFixed(1), '"' + String(q.place || '').replace(/"/g, '""') + '"']);
  return '﻿' + rows.map(r => r.join(',')).join('\n');
}

return { PRESETS, greatCircle, along, computeSection, drawSection, sectionCSV };
})();
__M['terrain.js'] = (function () {
// Tiled level-of-detail terrain (quadtree over lon/lat), loaded from JS bundles so the
// same code works on a web host and from a USB drive opened with file://.
//   tile (L,x,y): span 90/2^L deg, west = -180 + x*span, north = 90 - y*span
//   259 x 259 int16 samples incl. a one-sample apron (see tools/tiles.py)

const S = 259, N = 256, GRID = 32, DEG = Math.PI / 180, R_KM = 6371;

const TILE_VS = `#version 300 es
precision highp float;
in vec3 aUV;                      // u, v in 0..1 across the tile, z = 1 on the skirt
uniform mat4 uVP;
uniform vec3 uTile;               // west lon, north lat, span (deg)
uniform highp sampler2D uT;
uniform float uK, uSkirt;
out vec2 vLL; out vec2 vST;
vec3 sph(vec2 ll){ vec2 r = radians(ll); float c = cos(r.y); return vec3(c*sin(r.x), sin(r.y), c*cos(r.x)); }
float th(vec2 st){
  vec2 f = floor(st), t = st - f; ivec2 i = clamp(ivec2(f), ivec2(0), ivec2(${S - 2}));
  float a = texelFetch(uT, i, 0).r, b = texelFetch(uT, i + ivec2(1,0), 0).r;
  float c = texelFetch(uT, i + ivec2(0,1), 0).r, d = texelFetch(uT, i + ivec2(1,1), 0).r;
  return mix(mix(a,b,t.x), mix(c,d,t.x), t.y);
}
void main(){
  vec2 ll = vec2(uTile.x + aUV.x*uTile.z, clamp(uTile.y - aUV.y*uTile.z, -89.999, 89.999));
  vec2 st = vec2(1.0 + aUV.x*${N}.0, 1.0 + aUV.y*${N}.0);
  float h = th(st);
  vLL = ll; vST = st;
  gl_Position = uVP * vec4(sph(ll) * (1.0 + h*uK - aUV.z*uSkirt), 1.0);
}`;

const TILE_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vLL; in vec2 vST;
uniform highp sampler2D uT;
uniform sampler2D uId, uPal;
uniform vec3 uTile; uniform vec3 uLight;
uniform float uK, uShadeK, uFill, uCoast, uSelActive, uAlpha, uContour;
uniform int uMask;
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
vec3 sph(vec2 ll){ vec2 r = radians(ll); float c = cos(r.y); return vec3(c*sin(r.x), sin(r.y), c*cos(r.x)); }
float th(vec2 st){
  vec2 f = floor(st), t = st - f; ivec2 i = clamp(ivec2(f), ivec2(0), ivec2(${S - 2}));
  float a = texelFetch(uT, i, 0).r, b = texelFetch(uT, i + ivec2(1,0), 0).r;
  float c = texelFetch(uT, i + ivec2(0,1), 0).r, d = texelFetch(uT, i + ivec2(1,1), 0).r;
  return mix(mix(a,b,t.x), mix(c,d,t.x), t.y);
}
void main(){
  int q = (vST.x < ${N / 2 + 1}.0 ? 0 : 1) + (vST.y < ${N / 2 + 1}.0 ? 0 : 2);
  if (((uMask >> q) & 1) == 1) discard;
  vec2 ll = vLL;
  float h = th(vST);
  float step = uTile.z / ${N}.0;                     // deg per sample
  float mx = radians(step) * 6371000.0 * max(cos(radians(ll.y)), 0.03), my = radians(step) * 6371000.0;
  float gx = (th(vST + vec2(1.0,0.0)) - th(vST - vec2(1.0,0.0))) / (2.0*mx);
  float gy = (th(vST - vec2(0.0,1.0)) - th(vST + vec2(0.0,1.0))) / (2.0*my);
  vec2 r = radians(ll);
  vec3 up = sph(ll);
  vec3 east = vec3(cos(r.x), 0.0, -sin(r.x));
  vec3 north = vec3(-sin(r.y)*sin(r.x), cos(r.y), -sin(r.y)*cos(r.x));
  vec3 n = normalize(up - (east*gx + north*gy)*uShadeK);
  vec3 col = ramp(h);
  int id = int(texture(uId, vec2((ll.x+180.0)/360.0, (90.0-ll.y)/180.0)).r*255.0+0.5);
  vec4 pc = texelFetch(uPal, ivec2(id,0), 0);
  bool sel = pc.a > 0.75;
  float fill = uFill * (uSelActive > 0.5 ? (sel ? 1.25 : 0.35) : 1.0);
  col = mix(col, pc.rgb, clamp(fill,0.0,0.9));
  if (uSelActive > 0.5 && !sel) col *= 0.62;
  float d = max(dot(n, uLight), 0.0), d0 = max(dot(up, uLight), 0.25);
  float rel = clamp(d / d0, 0.35, 1.45);
  col *= mix(1.0, rel, 0.85) * (0.6 + 0.4*d0);
  float w = fwidth(h);
  if (uContour > 0.0) {
    float c = h / uContour, cw = fwidth(c);
    float ln = 1.0 - smoothstep(0.4, 1.2, abs(fract(c - 0.5) - 0.5) / max(cw, 1e-4));
    float major = 1.0 - smoothstep(0.4, 1.2, abs(fract(c/5.0 - 0.5) - 0.5) / max(cw/5.0, 1e-4));
    col = mix(col, h >= 0.0 ? vec3(0.22,0.15,0.08) : vec3(0.75,0.88,1.0), max(ln*0.35, major*0.6) * (h >= 0.0 ? 1.0 : 0.35));
  }
  if (uCoast > 0.5) {
    float a = 1.0 - smoothstep(0.35, 1.1, abs(h)/max(w,1e-3));
    col = mix(col, vec3(0.90,0.95,1.0), a*0.6);
  }
  outColor = vec4(col*uAlpha, uAlpha);
}`;

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error('Tile shader: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'aUV');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('Tile link: ' + gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); }
  return { p, u };
}

// tile grid with a skirt ring (z = 1) hanging below every edge
function tileMesh(gl) {
  const v = [], idx = [], G = GRID, W = G + 3;      // ring index -1..G+1 -> 0..G+2
  for (let j = -1; j <= G + 1; j++) for (let i = -1; i <= G + 1; i++) {
    const skirt = (i < 0 || j < 0 || i > G || j > G) ? 1 : 0;
    v.push(Math.min(G, Math.max(0, i)) / G, Math.min(G, Math.max(0, j)) / G, skirt);
  }
  for (let j = 0; j < G + 2; j++) for (let i = 0; i < G + 2; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, count: idx.length };
}

const sph = (lon, lat) => { const a = lon * DEG, b = lat * DEG, c = Math.cos(b); return [c * Math.sin(a), Math.sin(b), c * Math.cos(a)]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function b64bytes(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

function createTerrain(gl, base) {
  const prog = compile(gl, TILE_VS, TILE_FS);
  const mesh = tileMesh(gl);
  const T = {
    ready: false, index: null, avail: {}, b64: new Map(), bundles: new Map(), tiles: new Map(),
    queue: [], decoding: 0, onload: null, lastDraw: [], frame: 0, maxTiles: 700, errors: 0,
  };

  // ---- bundle loading through <script> (works on http and file://)
  window.PG_TERRAIN_INDEX = idx => {
    T.index = idx;
    for (const [L, list] of Object.entries(idx.tiles || {})) T.avail[L] = new Set(list);
  };
  window.PG_TERRAIN_BUNDLE = (bid, tiles) => {
    for (const [k, v] of Object.entries(tiles)) T.b64.set(k, v);
    const b = T.bundles.get(bid); if (b) { b.state = 'done'; b.resolve?.(); }
    pump();
  };
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = () => res(); s.onerror = () => rej(Error('load ' + src));
      document.head.appendChild(s);
    });
  }
  function loadBundle(bid) {
    let b = T.bundles.get(bid);
    if (b) return b.promise;
    b = { state: 'loading' };
    b.promise = new Promise(res => { b.resolve = res; });
    T.bundles.set(bid, b);
    loadScript(`${base}b/${bid}.js`).catch(() => { b.state = 'error'; T.errors++; b.resolve(); });
    return b.promise;
  }
  const bundleOf = (L, x, y) => `${L}_${x >> 2}_${y >> 2}`;
  const exists = (L, x, y) => {
    if (L < 0 || y < 0 || y >= (2 << L)) return false;
    if (L <= T.index.globalMax) return true;
    return !!T.avail[L]?.has(`${x}/${y}`);
  };

  // ---- decoding: base64 PNG -> int16 heights -> R32F texture
  const scratch = document.createElement('canvas'); scratch.width = scratch.height = S;
  const sctx = scratch.getContext('2d', { willReadFrequently: true });
  function request(key) {
    const t = T.tiles.get(key);
    if (t) { t.used = T.frame; return; }
    T.tiles.set(key, { state: 'queued', used: T.frame });
    T.queue.push(key);
    pump();
  }
  async function decode(key) {
    const [L, x, y] = key.split('/').map(Number);
    const t = T.tiles.get(key);
    if (!T.b64.has(key)) { await loadBundle(bundleOf(L, x, y)); }
    const b64 = T.b64.get(key);
    if (!b64) { t.state = 'missing'; return; }
    const bmp = await createImageBitmap(new Blob([b64bytes(b64)], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    sctx.clearRect(0, 0, S, S); sctx.drawImage(bmp, 0, 0); bmp.close?.();
    const px = sctx.getImageData(0, 0, S, S).data;
    const h16 = new Int16Array(S * S), f32 = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) { const v = (px[i * 4] | (px[i * 4 + 1] << 8)) - 32768; h16[i] = v; f32[i] = v; }
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, S, S, 0, gl.RED, gl.FLOAT, f32);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    Object.assign(t, { state: 'ready', tex, h16, L, x, y });
  }
  function pump() {
    while (T.decoding < 4 && T.queue.length) {
      // newest requests first: they belong to the current view
      const key = T.queue.pop();
      const t = T.tiles.get(key); if (!t || t.state !== 'queued') continue;
      t.state = 'loading'; T.decoding++;
      decode(key).catch(() => { t.state = 'error'; T.errors++; }).finally(() => { T.decoding--; T.onload?.(); pump(); });
    }
  }
  function evict() {
    const ready = [...T.tiles.entries()].filter(([, t]) => t.state === 'ready');
    if (ready.length <= T.maxTiles) return;
    ready.sort((a, b) => a[1].used - b[1].used);
    for (const [k, t] of ready.slice(0, ready.length - T.maxTiles)) {
      if (t.L <= 1) continue;                     // keep the coarsest levels
      gl.deleteTexture(t.tex); T.tiles.delete(k);
    }
  }

  async function init(onProgress) {
    await loadScript(`${base}index.js`);
    if (!T.index) throw Error('terrain index missing');
    // preload levels 0..2 so the whole globe is available immediately
    const keys = [];
    for (let L = 0; L <= 2; L++) for (let y = 0; y < (2 << L); y++) for (let x = 0; x < (4 << L); x++) keys.push(`${L}/${x}/${y}`);
    let done = 0;
    await Promise.all(keys.map(async k => {
      T.tiles.set(k, { state: 'loading', used: 0 });
      try { await decode(k); } catch (e) { T.tiles.get(k).state = 'error'; }
      onProgress?.(++done / keys.length);
    }));
    T.ready = true;
  }

  // ---- level-of-detail selection
  function nodeInfo(L, x, y) {
    const sp = 90 / (1 << L), w = -180 + x * sp, n = 90 - y * sp;
    const c = sph(w + sp / 2, n - sp / 2);
    const corners = [[w, n], [w + sp, n], [w, n - sp], [w + sp, n - sp], [w + sp / 2, n], [w + sp / 2, n - sp], [w, n - sp / 2], [w + sp, n - sp / 2]].map(p => sph(p[0], Math.max(-89.999, Math.min(89.999, p[1]))));
    let rad = 0; for (const p of corners) rad = Math.max(rad, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
    return { sp, w, n, c, corners, rad };
  }

  // cam: { eye, vp(16), fovy, hpx, relief (max radial relief in unit radii) }
  function select(cam) {
    T.frame++;
    const out = [];
    const eye = cam.eye, D = Math.hypot(...eye), eN = eye.map(v => v / D);
    const horizon = Math.acos(Math.min(1, 1 / D));
    const focal = cam.hpx / (2 * Math.tan(cam.fovy / 2));
    const planes = frustumPlanes(cam.vp);
    const visit = (L, x, y) => {
      const key = `${L}/${x}/${y}`;
      const t = T.tiles.get(key);
      if (!t || t.state !== 'ready') { request(key); return false; }
      t.used = T.frame;
      const ni = nodeInfo(L, x, y);
      // horizon: angle between tile centre and the sub-camera point minus the tile's angular radius
      const ang = Math.acos(Math.max(-1, Math.min(1, dot(ni.c, eN)))) - Math.asin(Math.min(1, ni.rad / 2)) * 2;
      if (ang > horizon + 0.04 + cam.relief) return true;
      if (!sphereInFrustum(planes, ni.c, ni.rad + cam.relief)) return true;
      // screen size of one sample at the tile's nearest distance
      const dist = Math.max(1e-6, Math.hypot(eye[0] - ni.c[0], eye[1] - ni.c[1], eye[2] - ni.c[2]) - ni.rad);
      const sampleKm = ni.sp / N * 111.32;
      const px = sampleKm / (dist * R_KM) * focal;
      let mask = 0;
      if (px > cam.detail && out.length < 600) {
        const kids = [[2 * x, 2 * y, 0], [2 * x + 1, 2 * y, 1], [2 * x, 2 * y + 1, 2], [2 * x + 1, 2 * y + 1, 3]];
        for (const [kx, ky, q] of kids) {
          if (!exists(L + 1, kx, ky)) continue;
          if (visit(L + 1, kx, ky)) mask |= 1 << q;
        }
      }
      if (mask !== 15) out.push({ key, t, ni, mask });
      return true;
    };
    for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) visit(0, x, y);
    T.lastDraw = out;
    evict();
    return out;
  }

  function draw(u) {
    gl.useProgram(prog.p);
    const P = prog.u;
    gl.uniformMatrix4fv(P.uVP, false, u.vp);
    gl.uniform1f(P.uK, u.k); gl.uniform1f(P.uShadeK, u.shadeK);
    gl.uniform3fv(P.uLight, u.light);
    gl.uniform1f(P.uFill, u.fill); gl.uniform1f(P.uCoast, u.coast); gl.uniform1f(P.uSelActive, u.selActive);
    gl.uniform1f(P.uAlpha, u.alpha); gl.uniform1f(P.uContour, u.contour);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, u.idTex); gl.uniform1i(P.uId, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, u.palTex); gl.uniform1i(P.uPal, 2);
    gl.uniform1i(P.uT, 0);
    gl.bindVertexArray(mesh.vao);
    for (const d of T.lastDraw) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, d.t.tex);
      gl.uniform3f(P.uTile, d.ni.w, d.ni.n, d.ni.sp);
      gl.uniform1i(P.uMask, d.mask);
      gl.uniform1f(P.uSkirt, Math.max(0.00004, d.ni.sp * DEG * 0.02));
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.bindVertexArray(null);
  }

  // finest loaded height (metres) at lon/lat, or null
  function heightAt(lon, lat) {
    lon = ((lon + 540) % 360) - 180;
    for (let L = 9; L >= 0; L--) {
      const sp = 90 / (1 << L), x = Math.floor((lon + 180) / sp), y = Math.floor((90 - lat) / sp);
      const t = T.tiles.get(`${L}/${x}/${y}`);
      if (!t || t.state !== 'ready') continue;
      const fx = 1 + (lon - (-180 + x * sp)) / sp * N, fy = 1 + ((90 - y * sp) - lat) / sp * N;
      const i = Math.min(S - 2, Math.floor(fx)), j = Math.min(S - 2, Math.floor(fy)), a = fx - i, b = fy - j;
      const H = t.h16, g = (ii, jj) => H[jj * S + ii];
      return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
    }
    return null;
  }
  // finest data level available at a point (for the resolution readout)
  function levelAt(lon, lat) {
    let best = 0;
    for (const d of T.lastDraw) {
      const ni = d.ni;
      if (lon >= ni.w && lon <= ni.w + ni.sp && lat <= ni.n && lat >= ni.n - ni.sp) best = Math.max(best, d.t.L);
    }
    return best;
  }
  return { T, init, select, draw, heightAt, levelAt, regions: () => T.index?.regions || [] };
}

function frustumPlanes(m) {
  // rows of the column-major matrix
  const r = i => [m[i], m[4 + i], m[8 + i], m[12 + i]];
  const r0 = r(0), r1 = r(1), r2 = r(2), r3 = r(3);
  const P = [
    r3.map((v, i) => v + r0[i]), r3.map((v, i) => v - r0[i]),
    r3.map((v, i) => v + r1[i]), r3.map((v, i) => v - r1[i]),
    r3.map((v, i) => v + r2[i]), r3.map((v, i) => v - r2[i]),
  ];
  return P.map(p => { const l = Math.hypot(p[0], p[1], p[2]); return p.map(v => v / l); });
}
function sphereInFrustum(P, c, r) {
  for (const p of P) if (p[0] * c[0] + p[1] * c[1] + p[2] * c[2] + p[3] < -r) return false;
  return true;
}

return { createTerrain };
})();
__M['globe.js'] = (function () {
// 板塊地函模擬器 — WebGL2 globe renderer (no external libraries).
// World frame: unit sphere, y = north, lon 0 / lat 0 faces +z, east = +x.

const R_EARTH = 6371000;
const DEG = Math.PI / 180;

function sph(lonDeg, latDeg, r = 1) {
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
function decodeF16(u16) {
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
function createGlobe(canvas) {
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
  // full exaggeration for the whole globe, easing to a near value close to the ground
  function effExag() {
    const alt = Math.max(1e-5, st.cam.dist - 1), a1 = 1.2, a0 = 0.006;
    let t = (Math.log(alt) - Math.log(a0)) / (Math.log(a1) - Math.log(a0));
    t = Math.min(1, Math.max(0, t)); t = t * t * (3 - 2 * t);
    const near = Math.min(st.exagNear || 2, st.exag);
    return near + (st.exag - near) * t;
  }

  function heightAt(lon, lat) {
    if (st.tiles && st.tiles.T.ready) { const h = st.tiles.heightAt(lon, lat); if (h !== null) return h; }
    return coarseHeight(lon, lat);
  }
  function coarseHeight(lon, lat) {
    const m = st.hMeta; if (!m) return 0;
    let x = (lon - m.lon0) / m.dlon, y = (lat - m.lat0) / m.dlat;
    x = ((Math.round(x) % m.w) + m.w) % m.w; y = Math.min(m.h - 1, Math.max(0, Math.round(y)));
    return st.hData[y * m.w + x];
  }
  function plateIdAt(lon, lat) {
    const x = Math.floor(((lon + 180) / 360) * st.idW) % st.idW, y = Math.min(st.idH - 1, Math.max(0, Math.floor(((90 - lat) / 180) * st.idH)));
    return st.idData[y * st.idW + ((x + st.idW) % st.idW)];
  }

  // tilt is limited by altitude: none from far away, up to 78 degrees close to the ground
  function maxTilt(alt) {
    if (alt >= 1.2) return 0;
    if (alt <= 0.02) return 78;
    const t = (Math.log(1.2) - Math.log(alt)) / (Math.log(1.2) - Math.log(0.02));
    return 78 * Math.min(1, Math.max(0, t));
  }
  function updateMatrices() {
    const c = st.cam;
    const alt = Math.max(1e-5, c.dist - 1);
    const tilt = Math.min(c.tilt || 0, maxTilt(alt)) * DEG, hd = (c.heading || 0) * DEG;
    st.tiltNow = tilt / DEG;
    const lo = c.lon * DEG, la = c.lat * DEG;
    const up = sph(c.lon, c.lat, 1);
    const east = [Math.cos(lo), 0, -Math.sin(lo)];
    const north = [-Math.sin(la) * Math.sin(lo), Math.cos(la), -Math.sin(la) * Math.cos(lo)];
    const fwd = [0, 1, 2].map(i => north[i] * Math.cos(hd) + east[i] * Math.sin(hd));
    let eye = [0, 1, 2].map(i => up[i] + alt * (up[i] * Math.cos(tilt) - fwd[i] * Math.sin(tilt)));
    // keep the camera above the (exaggerated) ground
    const er = Math.hypot(...eye), eL = [Math.atan2(eye[0], eye[2]) / DEG, Math.asin(eye[1] / er) / DEG];
    const g = 1 + Math.max(0, heightAt(eL[0], eL[1])) * effExag() / R_EARTH + 0.0004;
    if (er < g) eye = eye.map(v => v * g / er);
    st.eye = eye; st.target = up;
    const camUp = [0, 1, 2].map(i => fwd[i] * Math.cos(tilt) + up[i] * Math.sin(tilt));
    const aspect = st.w / st.h;
    const dEye = Math.hypot(...eye), dT = Math.hypot(eye[0] - up[0], eye[1] - up[1], eye[2] - up[2]);
    const near = Math.max(2e-6, Math.min(dT * 0.25, (dEye - 1.02) * 0.6));
    const far = Math.sqrt(Math.max(0, dEye * dEye - 1)) + 0.35;
    st.view = lookAt(eye, up, camUp);
    st.proj = perspective(st.fov, aspect, Math.max(near, 2e-6), far);
    st.vp = mul(st.proj, st.view);
    st.camF = norm(sub(up, eye)); st.camR = norm(cross(st.camF, camUp)); st.camU = cross(st.camR, st.camF);
    st.dTarget = dT;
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
  function camBasis() { return { f: st.camF.map(v => -v), r: st.camR, u: st.camU }; }

  // CSS pixel -> lon/lat on the sphere (or null)
  function pick(px, py) {
    const f = st.camF, r = st.camR, u = st.camU;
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
    const useTiles = st.tiles && st.tiles.T.ready && !st.anim && st.useTiles !== false;
    if (useTiles && (!st.interior || st.surfAlpha > 0.005)) {
      const eff = effExag();
      st.tiles.select({ eye: st.eye, vp: st.vp, fovy: st.fov, hpx: st.h * st.dpr, relief: 9000 * eff / R_EARTH, detail: st.detail || 1.3 });
      const alt = st.cam.dist - 1;
      st.tiles.draw({
        vp: st.vp, k: eff / R_EARTH, shadeK: Math.max(eff, 14) * 0.3, light: L,
        fill: st.fill * Math.min(1, Math.max(0, (alt - 0.04) / 0.26)),   // fade out below ~1,900 km: the plate map is ~10 km per pixel
        coast: st.coast ? 1 : 0, selActive: st.selActive ? 1 : 0, alpha: st.interior ? st.surfAlpha : 1,
        contour: st.contour ? contourInterval() : 0, idTex: st.idTex, palTex: st.palTex,
      });
    } else if (!st.interior || st.surfAlpha > 0.005) {
      gl.useProgram(terrain.p);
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

  function contourInterval() {
    const km = kmPerPixel() * 60;            // aim for contour spacing of ~60 px on flat-ish slopes
    for (const v of [20, 50, 100, 200, 500, 1000, 2000]) if (v / 1000 * 25 > km) return v;
    return 2000;
  }

  // approximate km per CSS pixel at the view centre
  function kmPerPixel() {
    const d = st.dTarget || (st.cam.dist - 1);
    return (2 * d * Math.tan(st.fov / 2) * 6371) / st.h;
  }

  return { gl, st, contourInterval, maxTilt, coarseHeight, setTerrain, setPlateIds, setPalette, setMotion, setMesh, meshOpt, setPoints, projectXYZ, camBasis, setLines, setTeeth, resize, render, project, pick, effExag, kmPerPixel, plateIdAt, heightAt };
}

return { sph, decodeF16, createGlobe };
})();
__M['main.js'] = (function () {
const { createGlobe } = __M['globe.js'];
const { createTerrain } = __M['terrain.js'];
const { createHazards, DEPTH_CLASSES, AGE_CLASSES, quakeRadius, vtypeZh } = __M['hazards.js'];
const { plumeMesh, quakePoints, slabMesh } = __M['interior.js'];
const { PRESETS, greatCircle, along, computeSection, drawSection, sectionCSV } = __M['section.js'];
const { createKinematics, unit, lonlat, mulMV, transpose, dirName, R_KM } = __M['motion.js'];
const $ = id => document.getElementById(id);
const VERSION = '13';
const PX_PER_CM = 6;   // arrow length on screen per cm/yr

// ---------------------------------------------------------------- palettes
const GROUP_COLORS = {
  EU: '#d9a441', AF: '#d2643c', IN: '#6fbf73', AU: '#3fa7a0', PA: '#4f7fd8', NA: '#9a6fd6',
  SA: '#e07fb0', NZ: '#58b6e0', CO: '#e6d05a', CA: '#ef8a5a', AR: '#c5c86a', PS: '#ff6f7d',
  JF: '#7fe0c5', AN: '#a7b4c8', IA: '#5fb39a',
};
const CLASS3 = { SUB: 0, OCB: 0, CCB: 0, OSR: 1, CRB: 1, OTF: 2, CTF: 2 };
const C3 = [[1.0, 0.30, 0.30, 1], [1.0, 0.82, 0.24, 1], [0.78, 0.45, 1.0, 1]];
const C3_NAMES = ['聚合型邊界', '張裂型邊界', '錯動型邊界'];
const C7 = {
  SUB: [1.0, 0.24, 0.24, 1], OCB: [1.0, 0.55, 0.25, 1], CCB: [1.0, 0.42, 0.68, 1],
  OSR: [1.0, 0.84, 0.25, 1], CRB: [0.98, 0.66, 0.18, 1], OTF: [0.55, 0.45, 1.0, 1], CTF: [0.86, 0.45, 1.0, 1],
};
const C7_NAMES = {
  SUB: '隱沒帶', OCB: '海洋聚合', CCB: '大陸聚合（碰撞）', OSR: '中洋脊', CRB: '大陸張裂',
  OTF: '海洋轉形斷層', CTF: '大陸轉形斷層',
};
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// ---------------------------------------------------------------- scenes
const SCENES = [
  { id: 'taiwan', name: '台灣周邊', lon: 123, lat: 23.5, dist: 1.95, mode: '14',
    text: '台灣位在歐亞板塊與菲律賓海板塊的交界。台灣東北方，菲律賓海板塊向北隱沒到歐亞板塊之下（琉球海溝）；台灣南方，歐亞板塊向東隱沒到菲律賓海板塊之下（馬尼拉海溝）。兩塊板塊在台灣碰撞擠壓，陸上以花東縱谷為界：縱谷以西屬歐亞板塊，海岸山脈、綠島、蘭嶼屬菲律賓海板塊。碰撞造就了高山與頻繁的地震。' },
  { id: 'ring', name: '環太平洋火環', lon: -175, lat: 8, dist: 3.3, mode: '14', select: 'PA', quakes: true, volc: true,
    text: '太平洋周圍大多是隱沒帶（紅色鋸齒線）。海洋板塊隱沒的地方形成海溝、火山（三角形）與地震（圓點）帶，連成環狀分布，稱為環太平洋火環。' },
  { id: 'atlantic', name: '大西洋中洋脊', lon: -32, lat: 8, dist: 2.9, mode: '14',
    text: '大西洋中洋脊是張裂型邊界（黃線）。板塊在這裡向兩側分離，岩漿上湧形成新的海洋地殼。中洋脊被許多錯動型的轉形斷層（紫線）切成一段一段。' },
  { id: 'eafrica', name: '東非裂谷', lon: 38, lat: 3, dist: 2.1, mode: '52',
    text: '非洲大陸正沿著東非裂谷慢慢分裂，每年約張開 0.5 公分。裂谷分成東支（肯亞裂谷）與西支（坦干依喀湖、馬拉威湖一帶），兩支之間是維多利亞板塊，東側是索馬利亞板塊。這是發生在大陸上的張裂型邊界。（本場景切換為 53 板塊顯示）' },
  { id: 'himalaya', name: '喜馬拉雅山', lon: 84, lat: 26, dist: 2.1, mode: '14',
    text: '印度板塊向北移動，與歐亞板塊碰撞。兩塊大陸地殼互相擠壓，抬升出喜馬拉雅山與青藏高原。' },
  { id: 'twrelief', name: '台灣地形（斜看）', lon: 120.95, lat: 23.55, dist: 1 + 420 / 6371, tilt: 52, heading: 0, mode: '14',
    text: '從台灣南方往北斜看：中央山脈縱貫全島，東側是狹長的花東縱谷（兩板塊的交界）與海岸山脈，西側由丘陵、台地漸漸降到平原。台灣東部海底地形陡降，西部的台灣海峽則是淺淺的大陸棚。' },
  { id: 'sanandreas', name: '聖安德魯斯斷層', lon: -122, lat: 36, dist: 1.9, mode: '14',
    text: '太平洋板塊與北美洲板塊沿著聖安德魯斯斷層水平錯動，是陸地上著名的錯動型（轉形）邊界。' },
];
const HOME = { lon: 121, lat: 15, dist: 3.9, tilt: 0, heading: 0 };

// ---------------------------------------------------------------- state
const S = {
  data: null, globe: null, mode: '14', classMode: 3, labels: true, english: false,
  view: 'now', sec: { open: false, pick: null, a: null, b: null, s: null, data: null }, sel: null, feature: null, teeth: true, dirty: true, HZ: createHazards(), K: null, mstate: null, click: null,
  mo: { arrows: false, ref: null, hot: false, sim: false, t: 0, playing: false, speed: 2 }, auto: false, anim: null, present: false, quality: 'auto',
  vel: { lon: 0, lat: 0 },
};

function isTablet() {
  return (navigator.maxTouchPoints || 0) > 0 && Math.min(screen.width, screen.height) < 1100;
}

// ---------------------------------------------------------------- loading
// decode a PNG exactly (no colour conversion / premultiplication)
async function pngPixels(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  return { px: ctx.getImageData(0, 0, bmp.width, bmp.height).data, w: bmp.width, h: bmp.height };
}

async function loadIds(url) {
  const { px, w, h } = await pngPixels(url);
  const u8 = new Uint8Array(w * h);
  for (let i = 0; i < u8.length; i++) u8[i] = px[i * 4];
  return { u8, w, h };
}

async function loadTerrain(q) {
  const half = q === 'standard';
  setLoad(0.3, '下載地形資料…');
  const { px, w, h } = await pngPixels(`data/terrain-${half ? 'h' : 'q'}.png?v=${VERSION}`);
  const f16 = new Uint16Array(w * h);
  for (let i = 0; i < f16.length; i++) f16[i] = px[i * 4] | (px[i * 4 + 1] << 8);
  const meta = half ? S.data.metaHalf : S.data.meta;
  S.globe.setTerrain(f16, meta, half ? [720, 360] : [1440, 720]);
}

function setLoad(p, msg) {
  $('load-bar').style.width = Math.round(p * 100) + '%';
  if (msg) $('load-msg').textContent = msg;
}

// ---------------------------------------------------------------- plate logic
const groupOf = code => S.mode === '52' ? code : S.mode === '14' ? S.data.plates[code].g14 : S.data.plates[code].g7;
function groupName(g, en = false) {
  if (S.mode === '52') return en ? S.data.plates[g].en : S.data.plates[g].zh;
  return en ? S.data.groups[g].en : S.data.groups[g].zh;
}
function colorFor(g) {
  if (S.mode !== '52') return hex(GROUP_COLORS[g]);
  // 52 plates: derive from parent 14-group hue, varied by index
  const p = S.data.plates[g], base = hex(GROUP_COLORS[p.g14]);
  const k = ((p.i * 37) % 7) / 6 - 0.5;
  return base.map(v => Math.max(0, Math.min(255, Math.round(v + k * 90))));
}

function applyPalette() {
  const pal = new Uint8Array(256 * 4);
  for (const code of S.data.codes) {
    const p = S.data.plates[code], g = groupOf(code), c = colorFor(g);
    pal.set([...c, S.sel ? (g === S.sel ? 255 : 0) : 255], p.i * 4);
  }
  S.globe.setPalette(pal);
  S.globe.st.selActive = !!S.sel;
}

function applyLines() {
  const D = S.data, segs = [];
  for (const s of D.steps) {
    const A = D.codes[s[5] - 1], B = D.codes[s[6] - 1];
    if (!A || !B || groupOf(A) === groupOf(B)) continue;
    const cl = D.classes[s[4]];
    segs.push([s[0], s[1], s[2], s[3], S.classMode === 3 ? C3[CLASS3[cl]] : C7[cl]]);
  }
  S.globe.setLines(segs);
  // teeth: only where the two sides belong to different groups
  const teeth = [];
  for (const t of D.teeth) {
    const cl = D.classes[t[5]];
    if (!S.teeth || cl !== 'SUB') continue;
    const lo = t[0], la = t[1];
    // look up the plates either side of the tooth position
    const id = S.globe.plateIdAt(lo, la);
    const code = D.codes[id - 1];
    // a tooth is shown if any boundary group change exists nearby (cheap test: 4 probes)
    let differ = false;
    for (const [dx, dy] of [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) {
      const c2 = D.codes[S.globe.plateIdAt(lo + dx, la + dy) - 1];
      if (c2 && code && groupOf(c2) !== groupOf(code)) { differ = true; break; }
    }
    if (!differ) continue;
    teeth.push([lo, la, t[2], t[3], t[4], S.classMode === 3 ? C3[0] : C7[cl]]);
  }
  S.globe.setTeeth(teeth);
  renderLegend();
  S.dirty = true;
}

function renderLegend() {
  const el = $('legend-lines');
  const rows = S.classMode === 3
    ? C3_NAMES.map((n, i) => [C3[i], n + (i === 0 && S.teeth ? '（隱沒帶加三角齒，齒朝向上覆板塊）' : '')])
    : Object.keys(C7).map(k => [C7[k], C7_NAMES[k]]);
  el.innerHTML = rows.map(([c, n]) => `<li><i style="background:rgb(${c.slice(0, 3).map(v => v * 255).join(',')})"></i>${n}</li>`).join('');
}

function setMode(m, keepSel = false) {
  S.mode = m;
  $('sel-mode').value = m;
  if (!keepSel) S.sel = null;
  fillPlateSelect(); fillRefSelect();
  applyPalette(); applyLines(); applyMotion(); updateInfo(); updateTimeline();
  S.dirty = true;
}

function fillPlateSelect() {
  const groups = Object.entries(S.data.modes[S.mode]).sort((a, b) => b[1].area - a[1].area);
  $('sel-plate').innerHTML = '<option value="">選擇觀察板塊…</option>' +
    groups.map(([g]) => `<option value="${g}">${groupName(g)}</option>`).join('');
  $('sel-plate').value = S.sel || '';
}

function select(g, fly = false) {
  if (g) S.feature = null;
  if (!g || (S.click && groupOf(S.click.code) !== g)) S.click = null;
  S.sel = g || null;
  $('sel-plate').value = S.sel || '';
  applyPalette(); updateInfo();
  if (fly && S.sel) {
    const a = S.data.modes[S.mode][S.sel].anchor[0];
    flyTo({ lon: a[0], lat: a[1], dist: Math.max(1.8, Math.min(3.4, 1.6 + Math.sqrt(S.data.modes[S.mode][S.sel].area) * 4)) });
  }
  S.dirty = true;
}

function speedRow(g) {
  const c = S.click;
  if (!c || groupOf(c.code) !== g) return '';
  if (S.mo.ref === g) return `<dt>運動</dt><dd>目前設為固定的參考板塊</dd>`;
  const v = S.K.velocity(motionState(), c.code, c.x);
  return `<dt>點選處速度</dt><dd>約 ${v.cm.toFixed(1)} 公分／年，向${dirName(v.az)}<br><span style="color:var(--muted);font-size:12px">（${frameText()}）</span></dd>`;
}
const narrow = () => matchMedia('(max-width:820px)').matches;
function updateInfo() {
  const box = $('info');
  if (S.feature && !S.sel) {
    box.innerHTML = `<button class="x" id="info-x" aria-label="關閉">×</button>` + featureHTML(S.feature);
    box.hidden = false;
    if (narrow()) $('scene-card').classList.add('collapsed');
    $('info-x').onclick = () => { S.feature = null; updateInfo(); S.dirty = true; };
    return;
  }
  if (!S.sel) { box.hidden = true; return; }
  const D = S.data, g = S.sel, info = D.modes[S.mode][g];
  const nb = new Set();
  for (const c of info.members) for (const n of D.plates[c].nb) { const gn = groupOf(n); if (gn !== g) nb.add(gn); }
  const modeLabel = { '7': '7 大板塊（教學分組）', '14': '14 板塊（教學分組）', '52': '53 板塊（PB2002＋維多利亞）' }[S.mode];
  const members = info.members.length > 1
    ? `<dt>包含的 PB2002 板塊</dt><dd>${info.members.map(c => D.plates[c].zh.replace('板塊', '')).join('、')}</dd>` : '';
  box.innerHTML = `
    <button class="x" id="info-x" aria-label="關閉">×</button>
    <h3><span class="sw" style="background:rgb(${colorFor(g).join(',')})"></span>${groupName(g)}</h3>
    <p class="en">${groupName(g, true)}</p>
    <dl><dt>分類</dt><dd>${modeLabel}</dd>${members}
    <dt>相鄰板塊</dt><dd>${[...nb].map(n => `<a href="#" data-g="${n}">${groupName(n).replace('板塊', '')}</a>`).join('、') || '—'}</dd>
    <dt>面積比例</dt><dd>約占地表 ${(info.area * 100).toFixed(info.area < 0.01 ? 2 : 1)}%</dd>${speedRow(g)}</dl>
    <div class="row"><button id="info-go">轉到這裡</button><button id="info-clear">取消選取</button></div>`;
  box.hidden = false;
  if (narrow()) $('scene-card').classList.add('collapsed');
  $('info-x').onclick = $('info-clear').onclick = () => select(null);
  $('info-go').onclick = () => select(g, true);
  box.querySelectorAll('a[data-g]').forEach(a => a.onclick = e => { e.preventDefault(); select(a.dataset.g, true); });
}

// ---------------------------------------------------------------- motion
const refCode = () => S.mo.ref ? (S.data.codes.includes(S.mo.ref) ? S.mo.ref : 'AU') : null;   // 7-group 'IA' -> Australia
const animOn = () => S.mo.sim && S.mo.t > 0.001;
function motionState() {
  const key = S.mo.t.toFixed(3) + '|' + refCode();
  if (!S.mstate || S.mstate.key !== key) { S.mstate = S.K.state(S.mo.t, refCode()); S.mstate.key = key; }
  return S.mstate;
}
function applyMotion() {
  const st = motionState();
  if (animOn()) S.globe.setMotion(S.K.texture(st), S.K.order.length, true);
  else S.globe.setMotion(new Float32Array(4 * 64 * 4), 0, false);
  S.dirty = true;
}
// which plate (code) is under world point x right now, plus its present-day position
function plateUnder(x) {
  const st = motionState();
  if (!animOn()) { const [lo, la] = lonlat(x); return { code: S.data.codes[S.globe.plateIdAt(lo, la) - 1], x0: x }; }
  for (const c of S.K.order) {
    const x0 = mulMV(transpose(st.fwd[c]), x), [lo, la] = lonlat(x0);
    if (S.globe.plateIdAt(lo, la) === S.data.plates[c].i) return { code: c, x0 };
  }
  return { code: null, x0: x };
}
const frameText = () => S.mo.ref ? `相對於固定的${groupName(S.mo.ref)}` : '熱點參考系';
function fillRefSelect() {
  const groups = Object.entries(S.data.modes[S.mode]).sort((a, b) => b[1].area - a[1].area);
  if (S.mo.ref && !S.data.modes[S.mode][S.mo.ref]) S.mo.ref = null;
  $('sel-ref').innerHTML = '<option value="">熱點參考系（絕對運動）</option>' +
    groups.map(([g]) => `<option value="${g}">固定：${groupName(g)}</option>`).join('');
  $('sel-ref').value = S.mo.ref || '';
}
function setRef(g) {
  S.mo.ref = g || null; $('sel-ref').value = S.mo.ref || '';
  applyMotion(); updateInfo(); updateTimeline();
}

function drawArrows() {
  const cv = $('arrows'), g = S.globe, dpr = g.st.dpr;
  if (cv.width !== Math.round(g.st.w * dpr) || cv.height !== Math.round(g.st.h * dpr)) { cv.width = Math.round(g.st.w * dpr); cv.height = Math.round(g.st.h * dpr); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, g.st.w, g.st.h);
  $('arrow-scale').hidden = !S.mo.arrows || S.present;
  if (!animOn()) S.HZ.draw(ctx, (lo, la) => g.project(lo, la, 0.006), g.st.w, g.st.h);
  else S.HZ.H.drawn = [];
  const st = motionState();
  const kmpp = g.kmPerPixel();
  if (S.view === 'interior') { drawInteriorLabels(ctx); }
  drawSectionLine(ctx);
  if (S.mo.arrows && S.view !== 'interior') {
    // densest sample set whose spacing is still >= ~92 px (longer than a 10 cm/yr arrow)
    const spacing = [11.3, 5.6, 2.8];
    let level = 0; for (let l = 0; l < 3; l++) if (spacing[l] * 111.2 / kmpp >= 92) level = l;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const p of S.data2.arrows) {
      if (p[3] !== level) continue;
      const code = S.data.codes[p[2] - 1];
      const grp = groupOf(code);
      const x = mulMV(st.fwd[code], unit(p[0], p[1]));
      const [lo, la] = lonlat(x);
      const h0 = g.heightAt(p[0], p[1]);
      const a = g.project(lo, la, 0.006, h0);
      if (a.facing < 0.18 || a.x < -40 || a.y < -40 || a.x > g.st.w + 40 || a.y > g.st.h + 40) continue;
      const v = S.K.velocity(st, code, x);
      if (v.cm < 0.25) continue;
      const Lpx = v.cm * PX_PER_CM, D = Lpx * kmpp / R_KM;
      const xe = [x[0] + v.dir[0] * D, x[1] + v.dir[1] * D, x[2] + v.dir[2] * D];
      const [le, ae] = lonlat(xe);
      const b = g.project(le, ae, 0.006, h0);
      const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
      if (L < 3) continue;
      const fade = Math.min(1, (a.facing - 0.18) / 0.2);
      const isSel = S.sel && grp === S.sel, dim = S.sel && !isSel;
      ctx.globalAlpha = fade * (dim ? 0.35 : 1);
      const ux = dx / L, uy = dy / L, hs = Math.min(7, 3 + L * 0.18);
      const path = () => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x - ux * hs * 0.6, b.y - uy * hs * 0.6); };
      const head = () => { ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - ux * hs * 1.5 - uy * hs, b.y - uy * hs * 1.5 + ux * hs); ctx.lineTo(b.x - ux * hs * 1.5 + uy * hs, b.y - uy * hs * 1.5 - ux * hs); ctx.closePath(); };
      ctx.strokeStyle = 'rgba(3,6,14,.8)'; ctx.lineWidth = 4.2; path(); ctx.stroke();
      ctx.fillStyle = 'rgba(3,6,14,.8)'; head(); ctx.lineWidth = 2.4; ctx.stroke();
      const col = isSel ? '#ffe26a' : '#f5f8ff';
      ctx.strokeStyle = col; ctx.lineWidth = 2; path(); ctx.stroke();
      ctx.fillStyle = col; head(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (S.mo.hot) {
    const near = g.st.cam.dist < 3.1;
    ctx.font = '600 12px "Noto Sans TC","Microsoft JhengHei",sans-serif';
    ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const hs of S.data2.hotspots) {
      const x = mulMV(st.RrefT, unit(hs.lon, hs.lat)), [lo, la] = lonlat(x);
      const pr = g.project(lo, la, 0.006);
      if (pr.facing < 0.15) continue;
      ctx.globalAlpha = Math.min(1, (pr.facing - 0.15) / 0.2);
      const grd = ctx.createRadialGradient(pr.x, pr.y, 0, pr.x, pr.y, 11);
      grd.addColorStop(0, 'rgba(255,140,40,.75)'); grd.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(pr.x, pr.y, 11, 0, 7); ctx.fill();
      ctx.fillStyle = '#ff7a2f'; ctx.strokeStyle = '#fff3e6'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, 4.2, 0, 7); ctx.fill(); ctx.stroke();
      if (near) {
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(4,8,18,.85)'; ctx.fillStyle = '#ffd9bf';
        ctx.strokeText(hs.zh + '熱點', pr.x + 8, pr.y); ctx.fillText(hs.zh + '熱點', pr.x + 8, pr.y);
      }
    }
    ctx.globalAlpha = 1;
  }
}

function updateTimeline() {
  const t = S.mo.t;
  $('tl-t').value = t;
  $('tl-label').textContent = t < 0.001 ? '現今' : `${Math.round(t * 100).toLocaleString()} 萬年後`;
  $('tl-play').textContent = S.mo.playing ? '❚❚ 暫停' : '▶ 播放';
  $('tl-note').textContent = `參考架構：${frameText()}・假設板塊以現今速度等速移動，僅為示意`;
}
function setSim(on) {
  S.mo.sim = on; S.mo.playing = false;
  document.body.classList.toggle('sim', on);
  $('timeline').hidden = !on; $('btn-sim').classList.toggle('on', on);
  if (!on) S.mo.t = 0;
  else if (!S.mo.arrows) { S.mo.arrows = true; $('chk-arrows').checked = true; }
  applyMotion(); updateTimeline(); S.dirty = true;
}
function setT(t) { S.mo.t = Math.max(0, Math.min(20, t)); applyMotion(); updateTimeline(); }

// ---------------------------------------------------------------- earthquakes & volcanoes
function setHaz(key, on) {
  S.HZ.H.opt[key] = on;
  const box = { quakes: 'chk-quakes', volc: 'chk-volc' }[key]; if (box) $(box).checked = on;
  if (key === 'quakes' && on) startLive();
  renderHazLegend(); S.dirty = true;
}
let liveTimer = null;
function startLive() {
  if (liveTimer) return;
  const tick = async () => { await S.HZ.refreshLive(); renderHazLegend(); rebuildQ3D(); S.dirty = true; };
  tick(); liveTimer = setInterval(() => { if (S.HZ.H.opt.quakes && !document.hidden) tick(); }, 300000);
}
function renderHazLegend() {
  const o = S.HZ.H.opt;
  const rows = o.color === 'depth' ? DEPTH_CLASSES : AGE_CLASSES;
  $('legend-quakes').innerHTML = rows.map(c => `<li><i class="dot" style="background:${c.color}"></i>${c.name}</li>`).join('') +
    (o.color === 'age' ? '' : '<li><i class="dot" style="background:transparent;box-shadow:0 0 0 1.6px #fff"></i>白圈：24 小時內</li>');
  $('qsize').innerHTML = [5, 6, 7, 8].map(m => { const d = quakeRadius(m) * 2; return `<span><i style="width:${d}px;height:${d}px"></i>${m}</span>`; }).join('');
  $('haz-status').textContent = S.HZ.status() + (o.quakes ? `。目前顯示 ${S.HZ.count().toLocaleString()} 筆地震。` : '');
}
function showFeature(d) {
  S.sel = null; S.click = null; applyPalette();
  S.feature = d; updateInfo(); S.dirty = true;
}
function featureHTML(d) {
  const f = d.f;
  const fmt = t => new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const ll = `${Math.abs(f.lat).toFixed(2)}°${f.lat >= 0 ? 'N' : 'S'}，${Math.abs(f.lon).toFixed(2)}°${f.lon >= 0 ? 'E' : 'W'}`;
  if (d.kind === 'quake') {
    const dc = DEPTH_CLASSES.find(c => f.depth < c.max).name.split('（')[0];
    return `<h3><span class="sw" style="background:#ff4b3e;border-radius:50%"></span>規模 ${f.mag.toFixed(1)} 地震</h3>
      <p class="en">${f.place || ''}</p>
      <dl><dt>時間</dt><dd>${fmt(f.time)}（台灣時間）</dd>
      <dt>震源深度</dt><dd>${f.depth.toFixed(0)} 公里（${dc}）</dd>
      <dt>位置</dt><dd>${ll}</dd>
      <dt>資料</dt><dd><a class="lnk" href="https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(f.id)}" target="_blank" rel="noopener">USGS 詳細資料 ↗</a></dd></dl>`;
  }
  return `<h3><span class="sw" style="background:#ff5a36;clip-path:polygon(50% 0,100% 100%,0 100%);border-radius:0"></span>${f.name}</h3>
    <p class="en">${f.country}</p>
    <dl><dt>類型</dt><dd>${vtypeZh(f.type)}<br><span style="color:var(--muted);font-size:12px">${f.type || ''}</span></dd>
    <dt>海拔</dt><dd>${f.elev === null ? '—' : f.elev.toLocaleString() + ' 公尺'}</dd>
    <dt>最近一次噴發</dt><dd>${f.last || '不詳'}</dd>
    <dt>位置</dt><dd>${ll}</dd>
    <dt>資料</dt><dd><a class="lnk" href="https://volcano.si.edu/volcano.cfm?vn=${encodeURIComponent(f.vn)}" target="_blank" rel="noopener">GVP 火山資料 ↗</a></dd></dl>`;
}

// ---------------------------------------------------------------- interior view
const q3dSize = m => 2.6 + 2.0 * Math.pow(1.7, m - 5);
function rebuildQ3D() {
  if (S.view !== 'interior') return;
  S.globe.setPoints(quakePoints(S.HZ.visible(), q3dSize)); S.dirty = true;
}
function setView(v) {
  S.view = v;
  const inner = v === 'interior';
  if (inner && S.mo.sim) setSim(false);
  S.globe.st.interior = inner; S.HZ.H.interior = inner;
  document.body.classList.toggle('interior', inner);
  $('tab-now').classList.toggle('on', !inner); $('tab-interior').classList.toggle('on', inner);
  if (inner) { rebuildQ3D(); if (S.globe.st.cam.dist < 2.6) flyTo({ ...S.globe.st.cam, dist: 3.2 }); }
  S.dirty = true;
}
function drawInteriorLabels(ctx) {
  const g = S.globe, B = g.camBasis();
  const lab = (p, text, col, align = 'left') => {
    const s = g.projectXYZ(p);
    ctx.textAlign = align; ctx.font = '700 15px "Noto Sans TC","Microsoft JhengHei",sans-serif';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(4,8,18,.9)'; ctx.fillStyle = col;
    ctx.strokeText(text, s.x, s.y); ctx.fillText(text, s.x, s.y);
  };
  const at = (r, k = 1) => B.r.map((v, i) => v * r + B.u[i] * r * 0.35 * k);
  if (S.globe.st.innerCore) lab(B.r.map((v, i) => v * 0.05 - B.u[i] * 0.03), '內核', '#fff1c4', 'center');
  if (S.globe.st.outerCore) lab(at(3480 / 6371 + 0.02), '外核', '#ffc38a');
  lab(at(0.8), '地函', '#c9d6e8');
  if ($('chk-plume').checked) {
    for (const nm of ['夏威夷', '冰島', '阿法爾', '留尼旺', '路易斯維爾', '復活節島', '特里斯坦']) {
      const hs = S.data2.hotspots.find(h => h.zh === nm); if (!hs) continue;
      const pr = g.project(hs.lon, hs.lat, 0.02);
      if (pr.facing < 0.2) continue;
      ctx.textAlign = 'center'; ctx.font = '600 12.5px "Noto Sans TC","Microsoft JhengHei",sans-serif';
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(4,8,18,.9)'; ctx.fillStyle = '#ffb27a';
      ctx.strokeText(nm + '地函柱', pr.x, pr.y - 12); ctx.fillText(nm + '地函柱', pr.x, pr.y - 12);
    }
  }
}

function setupModels() {
  S.models = [];
  for (const [code, sl] of Object.entries(S.slabs)) {
    const m = slabMesh(sl);
    S.globe.setMesh('slab:' + code, m.data);
    S.models.push({ id: 'slab:' + code, name: sl.zh + '隱沒板片', lon: m.lon, lat: m.lat, kind: 'slab' });
  }
  S.models.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  const plumeOpts = PLUME_LIST.map(n => `<option value="plume">${n}地函柱（示意）</option>`);
  $('sel-model').innerHTML = '<option value="">全部模型</option><optgroup label="隱沒板片">' +
    S.models.map(m => `<option value="${m.id}">${m.name.replace('隱沒板片', '')}</option>`).join('') + '</optgroup>';
  S.solo = false;
  applyModelVis();
}
const PLUME_LIST = ['夏威夷', '冰島', '阿法爾', '留尼旺', '路易斯維爾', '復活節島', '特里斯坦'];
function applyModelVis() {
  const sel = $('sel-model').value, slabsOn = $('chk-slab').checked;
  for (const m of S.models) {
    const isSel = m.id === sel;
    S.globe.meshOpt(m.id, { visible: slabsOn && (!S.solo || isSel || !sel), dim: sel && !isSel && !S.solo ? 0.45 : 1 });
  }
  S.globe.meshOpt('plumes', { visible: $('chk-plume').checked && !(S.solo && sel), dim: sel ? 0.5 : 1 });
  $('btn-solo').textContent = S.solo ? '取消單獨觀察' : '單獨觀察';
  $('btn-solo').classList.toggle('on', S.solo);
  S.dirty = true;
}

// ---------------------------------------------------------------- depth section
function openSection(on = true) {
  S.sec.open = on;
  document.body.classList.toggle('sec', on);
  $('section').hidden = !on; $('btn-sec').classList.toggle('on', on);
  if (on) { if (S.mo.sim) setSim(false); if (!S.sec.s) startPick(); else renderSection(); }
  else { S.sec.pick = null; document.body.classList.remove('picking'); }
  S.dirty = true;
}
function startPick() {
  S.sec.pick = 'A'; S.sec.a = S.sec.b = null; S.sec.s = null; S.sec.data = null;
  document.body.classList.add('picking');
  $('sec-hint').hidden = false;
  $('sec-hint').textContent = '在地球上點選剖面的起點 A，再點選終點 B；也可以從左上方選一條預設剖面。';
  $('sec-title').textContent = '地底剖面'; $('sec-preset').value = '';
  S.dirty = true;
}
function setSection(a, b) {
  try { S.sec.s = greatCircle(a, b); }
  catch (e) { toast(e.message); startPick(); return; }
  S.sec.a = a; S.sec.b = b; S.sec.pick = null; document.body.classList.remove('picking');
  buildSection();
}
function buildSection() {
  if (!S.sec.s) return;
  const opt = { width: +$('sec-width').value, maxDepth: +$('sec-depth').value, slab: $('sec-slab').checked, plume: $('sec-plume').checked };
  S.sec.data = computeSection(S.sec.s, opt, S.HZ.visible(), S.slabs, S.data2.hotspots, PLUME_LIST, (lo, la) => S.globe.heightAt(lo, la));
  $('sec-title').textContent = `地底剖面 A–B（長 ${Math.round(S.sec.s.len).toLocaleString()} 公里）`;
  $('sec-hint').hidden = true;
  renderSection(); S.dirty = true;
}
function renderSection() {
  if (!S.sec.data) return;
  const cv = $('sec-canvas');
  drawSection(cv, S.sec.data, cv.clientWidth, cv.clientHeight, Math.min(2, window.devicePixelRatio || 1));
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function drawSectionLine(ctx) {
  if (!S.sec.open) return;
  const g = S.globe;
  const mark = (ll, label) => {
    const p = g.project(ll[0], ll[1], 0.008); if (p.facing < 0.05) return;
    ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, 7); ctx.fillStyle = '#ffd23f'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#1a1400'; ctx.stroke();
    ctx.font = '800 15px "Noto Sans TC",sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(4,8,18,.9)'; ctx.strokeText(label, p.x + 9, p.y - 9); ctx.fillStyle = '#ffd23f'; ctx.fillText(label, p.x + 9, p.y - 9);
  };
  const s = S.sec.s;
  if (s) {
    const n = 120, w = +$('sec-width').value;
    const path = (off, dash, col, lw) => {
      ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
      let pen = false;
      for (let i = 0; i <= n; i++) {
        const p3 = along(s, s.len * i / n, off), lo = Math.atan2(p3[0], p3[2]) * 180 / Math.PI, la = Math.asin(p3[1]) * 180 / Math.PI;
        const p = g.project(lo, la, 0.008);
        if (p.facing < 0.05) { pen = false; continue; }
        pen ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); pen = true;
      }
      ctx.stroke(); ctx.setLineDash([]);
    };
    path(w, [5, 5], 'rgba(255,210,63,.6)', 1.4); path(-w, [5, 5], 'rgba(255,210,63,.6)', 1.4);
    path(0, [], 'rgba(4,8,18,.8)', 5); path(0, [], '#ffd23f', 2.6);
  }
  if (S.sec.a) mark(S.sec.a, 'A');
  if (S.sec.b) mark(S.sec.b, 'B');
}

// ---------------------------------------------------------------- labels
const lctx = () => $('labels').getContext('2d');
function drawLabels() {
  const cv = $('labels'), g = S.globe, dpr = g.st.dpr;
  if (cv.width !== Math.round(g.st.w * dpr) || cv.height !== Math.round(g.st.h * dpr)) {
    cv.width = Math.round(g.st.w * dpr); cv.height = Math.round(g.st.h * dpr);
  }
  const ctx = lctx();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, g.st.w, g.st.h);
  if (!S.labels || g.st.cam.dist - 1 < 0.063) return;    // plate names only above ~400 km
  const groups = Object.entries(S.data.modes[S.mode]).sort((a, b) => b[1].area - a[1].area);
  const placed = [];
  const zoom = Math.min(1.6, Math.max(0.85, 2.6 / g.st.cam.dist));
  const base = g.st.w < 700 ? 0.85 : 1;
  const anim = animOn(), mst = motionState();
  const screen = anim ? null : screenAnchors();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const [key, info] of groups) {
    let pr = null;
    if (screen) {
      const sp = screen.get(key); if (!sp) continue;
      pr = { x: sp.x, y: sp.y, facing: 1 };
    } else {
      const prim = S.data.codes.includes(key) ? key : 'AU';
      const proj = a => {
        if (!anim) return g.project(a[0], a[1]);
        const [lo, la] = lonlat(mulMV(mst.fwd[prim], unit(a[0], a[1])));
        return g.project(lo, la, 0.004, g.heightAt(a[0], a[1]));
      };
      const q0 = proj(info.anchor[0]);
      if (q0.facing > 0.4) pr = q0;
      else for (const a of info.anchor) { const q = proj(a); if (!pr || q.facing > pr.facing) pr = q; }
      if (pr.facing < 0.12) continue;
    }
    const alpha = screen ? 1 : Math.min(1, (pr.facing - 0.12) / 0.2);
    const size = Math.round(Math.min(26, Math.max(12, 11 + Math.sqrt(info.area) * 34)) * zoom * base);
    const fixed = S.mo.ref === key && (S.mo.arrows || S.mo.sim);
    const zh = groupName(key) + (fixed ? '（固定）' : ''), en = S.english ? groupName(key, true) : null;
    ctx.font = `600 ${size}px "Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif`;
    const w = Math.max(ctx.measureText(zh).width, en ? ctx.measureText(en).width * 0.62 : 0);
    const h = size * (en ? 1.9 : 1.15);
    pr.x = Math.max(w / 2 + 8, Math.min(g.st.w - w / 2 - 8, pr.x));
    pr.y = Math.max(72, Math.min(g.st.h - 40, pr.y));
    const box = [pr.x - w / 2 - 4, pr.y - size * 0.6 - 2, pr.x + w / 2 + 4, pr.y - size * 0.6 + h + 2];
    if (placed.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    placed.push(box);
    const isSel = S.sel === key, dim = S.sel && !isSel;
    ctx.globalAlpha = alpha * (dim ? 0.55 : 1);
    ctx.lineWidth = Math.max(3, size * 0.22); ctx.strokeStyle = 'rgba(4,8,18,0.85)';
    ctx.fillStyle = isSel ? '#fff6c8' : '#f3f7fc';
    ctx.strokeText(zh, pr.x, pr.y); ctx.fillText(zh, pr.x, pr.y);
    if (en) {
      const s2 = Math.round(size * 0.58);
      ctx.font = `500 ${s2}px "Segoe UI",Roboto,sans-serif`;
      ctx.lineWidth = Math.max(2.5, s2 * 0.25);
      ctx.strokeText(en, pr.x, pr.y + size * 0.85); ctx.fillStyle = '#c9d6e8'; ctx.fillText(en, pr.x, pr.y + size * 0.85);
    }
  }
  ctx.globalAlpha = 1;
}

// When zoomed in, place each label at the most interior visible point of its
// plate, found on a coarse screen grid (avoids labels whose anchor is off-screen).
function screenAnchors() {
  const g = S.globe, W = g.st.w, Hh = g.st.h;
  if (g.st.cam.dist > 2.7) return null;
  const step = 34, nx = Math.floor(W / step), ny = Math.floor(Hh / step);
  const cell = new Array(nx * ny).fill(null);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = (i + 0.5) * step, y = (j + 0.5) * step;
    const ll = g.pick(x, y); if (!ll) continue;
    const code = S.data.codes[g.plateIdAt(ll.lon, ll.lat) - 1];
    if (code) cell[j * nx + i] = groupOf(code);
  }
  // keep the bottom-left control area and top bar free
  const blocked = (i, j) => j < 2 || (i < 11 && j > ny - 8);
  const best = new Map();
  for (let k = 0; k < cell.length; k++) {
    const gk = cell[k]; if (!gk) continue;
    const i = k % nx, j = (k / nx) | 0;
    if (blocked(i, j)) continue;
    // distance (in cells) to screen edge or a cell of another group / space
    let d = Math.min(i + 1, j + 1, nx - i, ny - j);
    for (let r = 1; r < d; r++) {
      let hit = false;
      for (let dj = -r; dj <= r && !hit; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const c = cell[(j + dj) * nx + (i + di)];
        if (c !== gk) { hit = true; break; }
      }
      if (hit) { d = r; break; }
    }
    const score = d - 0.002 * Math.hypot(i - nx / 2, j - ny / 2);
    const b = best.get(gk);
    if (!b || score > b.score) best.set(gk, { score, d, x: (i + 0.5) * step, y: (j + 0.5) * step });
  }
  for (const [k, v] of best) if (v.d < 2) best.delete(k);
  return best;
}

// ---------------------------------------------------------------- camera
const clampLat = v => Math.max(-82, Math.min(82, v));
const wrap = v => ((v + 540) % 360) - 180;
const DMIN = 1 + 6 / 6371, DMAX = 6;     // closest: about 6 km above sea level

function flyTo(target, ms = 1500) {
  const c = S.globe.st.cam;
  const from = { tilt: 0, heading: 0, ...c };
  const dLon = wrap(target.lon - from.lon);
  const span = Math.hypot(dLon, target.lat - from.lat);
  const peak = Math.min(DMAX, Math.max(from.dist, target.dist) + span / 90);
  const to = { lon: from.lon + dLon, lat: clampLat(target.lat), dist: target.dist,
    tilt: target.tilt ?? 0, heading: from.heading + wrap((target.heading ?? 0) - from.heading) };
  S.anim = { t0: performance.now(), ms, from, to, peak };
  S.vel = { lon: 0, lat: 0 };
}

function stepAnim(now) {
  const a = S.anim; if (!a) return;
  let t = Math.min(1, (now - a.t0) / a.ms);
  const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const c = S.globe.st.cam;
  c.lon = wrap(a.from.lon + (a.to.lon - a.from.lon) * e);
  c.lat = a.from.lat + (a.to.lat - a.from.lat) * e;
  const lin = a.from.dist + (a.to.dist - a.from.dist) * e;
  const bump = Math.sin(Math.PI * e) * Math.max(0, a.peak - Math.max(a.from.dist, a.to.dist));
  c.dist = lin + bump;
  // tilt eases out first and in last, so long flights happen looking straight down
  const tt = e < 0.5 ? a.from.tilt * (1 - Math.min(1, e * 3)) : a.to.tilt * Math.max(0, e * 3 - 2);
  c.tilt = tt; c.heading = wrap(a.from.heading + (a.to.heading - a.from.heading) * e);
  S.dirty = true; updateCamUI();
  if (t >= 1) S.anim = null;
}

function zoomBy(f) {
  const c = S.globe.st.cam;
  S.anim = null;
  c.dist = 1 + Math.max(DMIN - 1, Math.min(DMAX - 1, (c.dist - 1) * f));
  S.dirty = true; updateExagReadout(); updateCamUI();
}

function rotateBy(dLon, dLat) {
  const c = S.globe.st.cam; S.anim = null;
  c.lon = wrap(c.lon + dLon); c.lat = clampLat(c.lat + dLat); S.dirty = true;
}
function setTilt(v) { const c = S.globe.st.cam; c.tilt = Math.max(0, Math.min(78, v)); S.anim = null; S.dirty = true; updateCamUI(); }
function setHeading(v) { const c = S.globe.st.cam; c.heading = wrap(v); S.anim = null; S.dirty = true; updateCamUI(); }
function updateCamUI() {
  const c = S.globe.st.cam, mt = S.globe.maxTilt(c.dist - 1);
  if (document.activeElement !== $('rng-tilt')) $('rng-tilt').value = Math.round(c.tilt || 0);
  $('tilt-val').textContent = mt < 1 ? '請先放大' : `${Math.round(Math.min(c.tilt || 0, mt))}°`;
  $('btn-north').style.setProperty('--hd', `${-(c.heading || 0)}deg`);
  const altKm = (c.dist - 1) * 6371;
  $('alt-val').textContent = altKm >= 1000 ? `${Math.round(altKm).toLocaleString()} 公里` : `${altKm.toFixed(altKm < 100 ? 1 : 0)} 公里`;
}

// screen drag -> move the view target, respecting the heading
function panBy(dx, dy) {
  const c = S.globe.st.cam, g = S.globe.st;
  const k = (2 * (g.dTarget || (c.dist - 1)) * Math.tan(g.fov / 2) / g.h) * 57.3 * 0.95;
  const h = (c.heading || 0) * Math.PI / 180;
  const dE = (-dx * Math.cos(h) + dy * Math.sin(h)) * k, dN = (dx * Math.sin(h) + dy * Math.cos(h)) * k;
  const dLon = dE / Math.max(0.35, Math.cos(c.lat * Math.PI / 180)), dLat = dN;
  rotateBy(dLon, dLat);
  return { dLon, dLat };
}

function setupPointer() {
  const el = $('globe');
  const pts = new Map();
  let last = null, moved = 0, pinch0 = null, lastT = 0, mode = 'pan';
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('pointerdown', e => {
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    last = { x: e.clientX, y: e.clientY }; moved = 0; lastT = performance.now();
    mode = (e.button === 2 || e.ctrlKey || e.shiftKey) ? 'orbit' : 'pan';
    S.anim = null; S.vel = { lon: 0, lat: 0 };
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: S.globe.st.cam.dist, my: (a.y + b.y) / 2, tilt: S.globe.st.cam.tilt || 0 };
    }
  });
  el.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) { hoverReadout(e); return; }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && pinch0) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), my = (a.y + b.y) / 2;
      const c = S.globe.st.cam;
      // two fingers: spread = zoom, move together up/down = tilt
      if (Math.abs(d - pinch0.d) > Math.abs(my - pinch0.my) * 0.6) c.dist = 1 + Math.max(DMIN - 1, Math.min(DMAX - 1, (pinch0.dist - 1) * pinch0.d / Math.max(d, 1)));
      else setTilt(pinch0.tilt + (pinch0.my - my) * 0.3);
      S.dirty = true; updateExagReadout(); updateCamUI(); moved += 10; return;
    }
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    last = { x: e.clientX, y: e.clientY }; moved += Math.abs(dx) + Math.abs(dy);
    if (mode === 'orbit') {
      const c = S.globe.st.cam;
      setHeading((c.heading || 0) + dx * 0.35);
      setTilt((c.tilt || 0) - dy * 0.3);
      return;
    }
    const { dLon, dLat } = panBy(dx, dy);
    const now = performance.now(), dt = Math.max(8, now - lastT); lastT = now;
    S.vel = { lon: dLon / dt * 16, lat: dLat / dt * 16 };
  });
  const end = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch0 = null;
    if (pts.size === 0 && moved < 6 && e.type === 'pointerup' && mode === 'pan') clickAt(e.clientX, e.clientY);
    if (performance.now() - lastT > 90 || mode === 'orbit') S.vel = { lon: 0, lat: 0 };
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', () => { $('readout').hidden = true; });
  el.addEventListener('wheel', e => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
}

// elevation / position readout under the cursor
let hoverRaf = 0;
function hoverReadout(e) {
  if (hoverRaf) return;
  hoverRaf = requestAnimationFrame(() => {
    hoverRaf = 0;
    const r = $('globe').getBoundingClientRect();
    const ll = S.globe.pick(e.clientX - r.left, e.clientY - r.top);
    const box = $('readout');
    if (!ll) { box.hidden = true; return; }
    const h = S.globe.heightAt(ll.lon, ll.lat);
    const L = S.globe.st.tiles?.levelAt(ll.lon, ll.lat) ?? 0;
    const res = 90 / (1 << L) / 256 * 111.32;
    const f = (v, p, n) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? p : n}`;
    box.innerHTML = `<b>${h >= 0 ? '海拔' : '水深'} ${Math.round(Math.abs(h)).toLocaleString()} 公尺</b><span>${f(ll.lat, 'N', 'S')}　${f(ll.lon, 'E', 'W')}</span><span>地形解析度約 ${res >= 1 ? res.toFixed(1) + ' 公里' : Math.round(res * 1000) + ' 公尺'}</span>`;
    box.hidden = false;
  });
}

function clickAt(x, y) {
  const r = $('globe').getBoundingClientRect();
  if (S.sec.open && S.sec.pick) {
    const ll = S.globe.pick(x - r.left, y - r.top); if (!ll) return;
    if (S.sec.pick === 'A') { S.sec.a = [ll.lon, ll.lat]; S.sec.pick = 'B'; $('sec-hint').textContent = '已選起點 A，請再點選終點 B。'; S.dirty = true; }
    else setSection(S.sec.a, [ll.lon, ll.lat]);
    return;
  }
  if (!animOn()) {
    const hit = S.HZ.pick(x - r.left, y - r.top);
    if (hit) { showFeature(hit); return; }
  }
  S.feature = null;
  const ll = S.globe.pick(x - r.left, y - r.top);
  if (!ll) { select(null); return; }
  const xw = unit(ll.lon, ll.lat);
  const { code } = plateUnder(xw);
  if (!code) { select(null); return; }
  const g = groupOf(code);
  S.click = { x: xw, code };
  select(S.sel === g && !S.mo.arrows ? null : g);
}

// ---------------------------------------------------------------- UI
function updateExagReadout() {
  const g = S.globe;
  $('exag-val').textContent = `基準 ${g.st.exag}× → 目前 ${g.effExag().toFixed(1)}×`;
}

function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, ms);
}

function showScene(sc) {
  if (S.mo.sim) setSim(false);
  if (S.view !== 'now') setView('now');
  if (S.sec.open) openSection(false);
  S.auto = false; $('btn-auto').classList.remove('on');
  $('scene-card').classList.remove('collapsed');
  if (sc.mode !== S.mode) setMode(sc.mode);
  select(sc.select || null);
  flyTo(sc);
  if (sc.quakes) setHaz('quakes', true);
  if (sc.volc) setHaz('volc', true);
  $('scene-title').textContent = sc.name;
  $('scene-text').textContent = sc.text;
  $('scene-card').hidden = false;
  document.querySelectorAll('#scenes button').forEach(b => b.classList.toggle('on', b.dataset.id === sc.id));
}

function setPresent(on) {
  S.present = on;
  document.body.classList.toggle('present', on);
  if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  setTimeout(onResize, 60);
}

function setupUI() {
  $('menu-btn').onclick = () => document.body.classList.toggle('drawer-open');
  $('sel-mode').onchange = e => setMode(e.target.value);
  $('btn-sec').onclick = () => openSection(!S.sec.open);
  $('sec-x').onclick = () => openSection(false);
  $('sec-draw').onclick = () => startPick();
  $('sec-preset').innerHTML = '<option value="">預設剖面…</option>' + PRESETS.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
  $('sec-preset').onchange = e => {
    const p = PRESETS.find(x => x.id === e.target.value); if (!p) return;
    setSection(p.a, p.b); $('sec-preset').value = p.id;
    const m = along(S.sec.s, S.sec.s.len / 2);
    flyTo({ lon: Math.atan2(m[0], m[2]) * 180 / Math.PI, lat: Math.asin(m[1]) * 180 / Math.PI, dist: Math.max(1.6, Math.min(2.6, 1.3 + S.sec.s.len / 2500)) });
  };
  for (const id of ['sec-width', 'sec-depth', 'sec-slab', 'sec-plume']) $(id).onchange = () => buildSection();
  $('sec-png').onclick = () => { if (!S.sec.data) return toast('請先畫出剖面'); $('sec-canvas').toBlob(b => download(b, '地底剖面.png')); };
  $('sec-csv').onclick = () => { if (!S.sec.data) return toast('請先畫出剖面'); download(new Blob([sectionCSV(S.sec.data)], { type: 'text/csv;charset=utf-8' }), '地底剖面震源.csv'); };
  new ResizeObserver(() => renderSection()).observe($('sec-canvas'));
  $('tab-now').onclick = () => setView('now');
  $('tab-interior').onclick = () => setView('interior');
  $('rng-surf').oninput = e => { S.globe.st.surfAlpha = +e.target.value / 100; $('surf-val').textContent = e.target.value + '%'; S.dirty = true; };
  $('chk-outer').onchange = e => { S.globe.st.outerCore = e.target.checked; S.dirty = true; };
  $('chk-inner').onchange = e => { S.globe.st.innerCore = e.target.checked; S.dirty = true; };
  $('chk-q3d').onchange = e => { S.globe.st.pointsOn = e.target.checked; S.dirty = true; };
  $('chk-plume').onchange = () => applyModelVis();
  $('chk-slab').onchange = () => applyModelVis();
  $('sel-model').onchange = () => { if (!$('sel-model').value) S.solo = false; applyModelVis(); };
  $('btn-goto').onclick = () => {
    const m = S.models.find(x => x.id === $('sel-model').value);
    if (m) flyTo({ lon: m.lon, lat: m.lat, dist: 2.2 }); else toast('請先從「選取模型」選一個板片');
  };
  $('btn-solo').onclick = () => {
    if (!$('sel-model').value) { toast('請先從「選取模型」選一個板片'); return; }
    S.solo = !S.solo; applyModelVis();
  };
  $('chk-quakes').onchange = e => setHaz('quakes', e.target.checked);
  $('chk-volc').onchange = e => setHaz('volc', e.target.checked);
  $('sel-qrange').onchange = e => { S.HZ.H.opt.range = +e.target.value; renderHazLegend(); S.dirty = true; rebuildQ3D(); buildSection(); };
  $('sel-qmag').onchange = e => { S.HZ.H.opt.minMag = +e.target.value; renderHazLegend(); S.dirty = true; rebuildQ3D(); buildSection(); };
  $('sel-qcolor').onchange = e => { S.HZ.H.opt.color = e.target.value; renderHazLegend(); S.dirty = true; };
  $('sel-vrange').onchange = e => { S.HZ.H.opt.volcRange = e.target.value; S.dirty = true; };
  $('chk-arrows').onchange = e => { S.mo.arrows = e.target.checked; S.dirty = true; };
  $('chk-hot').onchange = e => { S.mo.hot = e.target.checked; S.dirty = true; };
  $('sel-ref').onchange = e => setRef(e.target.value);
  $('btn-sim').onclick = () => setSim(!S.mo.sim);
  $('btn-sim2').onclick = () => { setSim(true); document.body.classList.remove('drawer-open'); };
  $('tl-x').onclick = () => setSim(false);
  $('tl-play').onclick = () => { if (S.mo.t >= 19.999) setT(0); S.mo.playing = !S.mo.playing; updateTimeline(); };
  $('tl-t').oninput = e => { S.mo.playing = false; setT(+e.target.value); };
  $('tl-speed').onchange = e => { S.mo.speed = +e.target.value; };
  $('tl-reset').onclick = () => { S.mo.playing = false; setT(0); };
  $('scale-bar').style.width = (5 * PX_PER_CM) + 'px';
  $('sel-teeth').onchange = e => { S.teeth = e.target.value === '1'; applyLines(); };
  $('sel-class').onchange = e => { S.classMode = +e.target.value; applyLines(); };
  $('chk-fill').onchange = e => { S.globe.st.fill = e.target.checked ? +$('rng-fill').value / 100 : 0; S.dirty = true; };
  $('rng-fill').oninput = e => { if ($('chk-fill').checked) S.globe.st.fill = +e.target.value / 100; $('fill-val').textContent = e.target.value + '%'; S.dirty = true; };
  $('chk-lines').onchange = e => { S.globe.st.linesOn = e.target.checked; S.dirty = true; };
  $('chk-labels').onchange = e => { S.labels = e.target.checked; S.dirty = true; };
  $('chk-en').onchange = e => { S.english = e.target.checked; S.dirty = true; };
  $('chk-coast').onchange = e => { S.globe.st.coast = e.target.checked; S.dirty = true; };
  $('rng-exag').oninput = e => { S.globe.st.exag = +e.target.value; updateExagReadout(); S.dirty = true; };
  $('sel-plate').onchange = e => select(e.target.value, true);
  $('sel-quality').onchange = async e => {
    S.quality = e.target.value;
    const q = S.quality === 'auto' ? (isTablet() ? 'standard' : 'high') : S.quality;
    toast('切換畫質中…'); await loadTerrain(q); S.dirty = true;
  };
  $('rng-tilt').oninput = e => setTilt(+e.target.value);
  $('btn-north').onclick = () => { const c = S.globe.st.cam; flyTo({ lon: c.lon, lat: c.lat, dist: c.dist, tilt: 0, heading: 0 }, 700); };
  $('rng-exagn').oninput = e => { S.globe.st.exagNear = +e.target.value; $('exagn-val').textContent = e.target.value + '×'; updateExagReadout(); S.dirty = true; };
  $('chk-contour').onchange = e => { S.globe.st.contour = e.target.checked; S.dirty = true; };
  $('btn-in').onclick = () => zoomBy(0.75);
  $('btn-out').onclick = () => zoomBy(1 / 0.75);
  $('btn-home').onclick = () => { flyTo(HOME); $('scene-card').hidden = true; document.querySelectorAll('#scenes button').forEach(b => b.classList.remove('on')); };
  $('btn-auto').onclick = () => { S.auto = !S.auto; $('btn-auto').classList.toggle('on', S.auto); };
  $('btn-present').onclick = () => setPresent(true);
  $('present-exit').onclick = () => setPresent(false);
  $('scene-title').onclick = () => { if (narrow()) $('scene-card').classList.toggle('collapsed'); };
  $('scene-x').onclick = () => { $('scene-card').hidden = true; };
  $('src-btn').onclick = () => $('sources').showModal();
  $('src-close').onclick = () => $('sources').close();
  $('scenes').innerHTML = SCENES.map(s => `<button data-id="${s.id}">${s.name}</button>`).join('');
  $('scenes').querySelectorAll('button').forEach(b => b.onclick = () => showScene(SCENES.find(s => s.id === b.dataset.id)));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.present) setPresent(false); });
  window.addEventListener('keydown', e => {
    if (e.target.closest('input,select,textarea')) return;
    const k = e.key;
    if (k === 'Escape' && S.present) setPresent(false);
    else if (k === 'PageUp') setTilt((S.globe.st.cam.tilt || 0) + 8);
    else if (k === 'PageDown') setTilt((S.globe.st.cam.tilt || 0) - 8);
    else if (k === 'n' || k === 'N') $('btn-north').click();
    else if (k === 'ArrowLeft') rotateBy(-8, 0);
    else if (k === 'ArrowRight') rotateBy(8, 0);
    else if (k === 'ArrowUp') rotateBy(0, 6);
    else if (k === 'ArrowDown') rotateBy(0, -6);
    else if (k === '+' || k === '=') zoomBy(0.8);
    else if (k === '-') zoomBy(1.25);
    else if (k === 'p' || k === 'P') setPresent(!S.present);
    else if (k === 's' || k === 'S') openSection(!S.sec.open);
    else if (k === 'Escape' && S.sec.open) openSection(false);
    else if (k === 'i' || k === 'I') setView(S.view === 'interior' ? 'now' : 'interior');
    else if (k === ' ' && S.mo.sim) $('tl-play').click();
    else if (k >= '1' && k <= String(SCENES.length)) showScene(SCENES[+k - 1]);
    else return;
    e.preventDefault();
  });
  new ResizeObserver(onResize).observe($('globe'));
}

function onResize() { S.globe.resize(); S.dirty = true; }

// ---------------------------------------------------------------- loop
let lastFrame = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000); lastFrame = now;
  if (S.mo.sim && S.mo.playing) {
    setT(S.mo.t + dt * S.mo.speed);
    if (S.mo.t >= 20) { S.mo.playing = false; updateTimeline(); }
  }
  stepAnim(now);
  if (S.auto && !S.anim) { const c = S.globe.st.cam; c.lon = wrap(c.lon - 0.06); S.dirty = true; }  // Earth turns west -> east
  if (!S.anim && (Math.abs(S.vel.lon) > 0.002 || Math.abs(S.vel.lat) > 0.002) && !document.querySelector('#globe:active')) {
    rotateBy(S.vel.lon, S.vel.lat); S.vel.lon *= 0.9; S.vel.lat *= 0.9;
  }
  if (S.dirty) {
    S.dirty = false;
    const g = S.globe;
    // thin out teeth when zoomed out
    // keep teeth at least ~34 px apart on screen (spacing 110 / 220 / 440 km)
    const kmpp = g.kmPerPixel();
    g.st.teethLevel = 110 / kmpp >= 34 ? 2 : 220 / kmpp >= 34 ? 1 : 0;
    g.render(); drawArrows(); drawLabels(); updateExagReadout(); updateCamUI();
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot
async function boot() {
  try {
    S.globe = createGlobe($('globe'));
  } catch (e) {
    console.error(e);
    $('load-msg').textContent = e.message === 'NO_WEBGL2'
      ? '這台裝置的瀏覽器不支援 WebGL2，無法顯示 3D 地球。請改用新版 Chrome、Edge 或 Safari。'
      : '3D 繪圖初始化失敗：' + e.message.slice(0, 200);
    $('load-bar').parentElement.hidden = true; return;
  }
  if (isTablet()) S.globe.st.maxDpr = 1.5;
  S.globe.resize();
  setLoad(0.05, '讀取板塊資料…');
  S.data = await (await fetch(`data/plates.json?v=${VERSION}`)).json();
  S.data2 = await (await fetch(`data/motion.json?v=${VERSION}`)).json();
  S.K = createKinematics(S.data2, S.data);
  await S.HZ.loadSeed(VERSION);
  S.globe.setMesh('plumes', plumeMesh(S.data2.hotspots));
  S.slabs = (await (await fetch(`data/slab2.json?v=${VERSION}`)).json()).slabs;
  setupModels();
  setLoad(0.15, '讀取板塊範圍…');
  const ids = await loadIds(`data/plate-id.png?v=${VERSION}`);
  S.globe.setPlateIds(ids.u8, ids.w, ids.h);
  await loadTerrain(isTablet() ? 'standard' : 'high');
  setLoad(0.86, '載入高解析地形…');
  try {
    const base = (window.PG_CONFIG && window.PG_CONFIG.terrainBase) || 'terrain/';
    const tiles = createTerrain(S.globe.gl, base);
    await tiles.init(p => setLoad(0.86 + p * 0.09, '載入高解析地形…'));
    tiles.T.onload = () => { S.dirty = true; };
    S.globe.st.tiles = tiles; S.globe.st.exagNear = 2;
  } catch (e) { console.warn('高解析地形未載入，改用基本地形', e); }
  setLoad(0.95, '準備畫面…');
  Object.assign(S.globe.st.cam, HOME);
  setupUI(); setupPointer();
  setMode('14');
  $('fill-val').textContent = $('rng-fill').value + '%';
  renderHazLegend(); updateCamUI();
  setLoad(1);
  $('loading').classList.add('done');
  setTimeout(() => $('loading').remove(), 700);
  requestAnimationFrame(frame);
  window.__app = S;
}
boot().catch(e => { console.error(e); $('load-msg').textContent = '載入失敗：' + e.message + '（請重新整理頁面）'; });

return {  };
})();
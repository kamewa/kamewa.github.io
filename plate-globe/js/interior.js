// Interior models built in the browser: schematic mantle plumes and 3D hypocentres.
import { DEPTH_CLASSES } from './hazards.js';

const R = 6371, CMB = 3480 / R;
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const unit = (lon, lat) => { const a = lon * Math.PI / 180, b = lat * Math.PI / 180, c = Math.cos(b); return [c * Math.sin(a), Math.sin(b), c * Math.cos(a)]; };
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// hotspots often described as fed by deep-mantle plumes (schematic only)
export const PLUME_NAMES = ['夏威夷', '冰島', '阿法爾', '留尼旺', '路易斯維爾', '復活節島', '特里斯坦'];

// a tapered tube from the core-mantle boundary to the base of the lithosphere, with a head
export function plumeMesh(hotspots, names = PLUME_NAMES) {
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
export function quakePoints(quakes, sizeOf) {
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
export function slabMesh(s) {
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

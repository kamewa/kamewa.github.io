// Great-circle depth section: hypocentres, Slab2 slab tops, schematic plumes, topography.
import { DEPTH_CLASSES } from './hazards.js';

const R = 6371, DEG = Math.PI / 180;
const unit = (lon, lat) => { const a = lon * DEG, b = lat * DEG, c = Math.cos(b); return [c * Math.sin(a), Math.sin(b), c * Math.cos(a)]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const lonlat = p => [Math.atan2(p[0], p[2]) / DEG, Math.asin(Math.max(-1, Math.min(1, p[1]))) / DEG];

export const PRESETS = [
  { id: 'japan', name: '日本東北（日本海溝）', a: [147, 38.3], b: [127, 40.5] },
  { id: 'ryukyu', name: '台灣東北（琉球隱沒帶）', a: [127.8, 22.8], b: [122.5, 28.8] },
  { id: 'chile', name: '南美洲（祕魯－智利海溝）', a: [-76.5, -21.5], b: [-59, -23] },
  { id: 'tonga', name: '東加（深源地震帶）', a: [-169.5, -20.5], b: [176, -17] },
  { id: 'mariana', name: '馬里亞納海溝', a: [150, 17.5], b: [140, 18.5] },
];

export function greatCircle(a, b) {
  const A = unit(...a), B = unit(...b);
  const c = cross(A, B), ang = Math.atan2(Math.hypot(...c), dot(A, B));
  if (ang * R < 50) throw Error('剖面太短，請拉長一點（至少 50 公里）');
  if (Math.PI - ang < 1e-3) throw Error('兩端點幾乎在地球兩側，請換一個位置');
  const n = norm(c), t = cross(n, A);
  return { a, b, A, B, n, t, len: ang * R };
}
export const along = (s, km, off = 0) => {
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

export function computeSection(s, opt, quakes, slabs, hotspots, plumeNames, heightAt) {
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
export function drawSection(cv, sec, w, h, dpr = 1) {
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

export function sectionCSV(sec) {
  const rows = [['id', 'time_utc', 'latitude', 'longitude', 'depth_km', 'magnitude', 'distance_from_A_km', 'offset_km', 'place']];
  for (const q of [...sec.events].sort((a, b) => a.km - b.km))
    rows.push([q.id, new Date(q.time).toISOString(), q.lat, q.lon, q.depth, q.mag, q.km.toFixed(1), q.off.toFixed(1), '"' + String(q.place || '').replace(/"/g, '""') + '"']);
  return '﻿' + rows.map(r => r.join(',')).join('\n');
}

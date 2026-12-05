import { createGlobe } from './globe.js';
import { createHazards, DEPTH_CLASSES, AGE_CLASSES, quakeRadius, vtypeZh } from './hazards.js';
import { plumeMesh, quakePoints, slabMesh } from './interior.js';
import { PRESETS, greatCircle, along, computeSection, drawSection, sectionCSV } from './section.js';
import { createKinematics, unit, lonlat, mulMV, transpose, dirName, R_KM } from './motion.js';

const $ = id => document.getElementById(id);
const VERSION = '6';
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
    text: '台灣位在歐亞板塊與菲律賓海板塊的交界。台灣東北方，菲律賓海板塊向北隱沒到歐亞板塊之下（琉球海溝）；台灣南方，歐亞板塊向東隱沒到菲律賓海板塊之下（馬尼拉海溝）。兩塊板塊在台灣碰撞擠壓，造就高山與頻繁的地震。' },
  { id: 'ring', name: '環太平洋火環', lon: -175, lat: 8, dist: 3.3, mode: '14', select: 'PA', quakes: true, volc: true,
    text: '太平洋周圍大多是隱沒帶（紅色鋸齒線）。海洋板塊隱沒的地方形成海溝、火山（三角形）與地震（圓點）帶，連成環狀分布，稱為環太平洋火環。' },
  { id: 'atlantic', name: '大西洋中洋脊', lon: -32, lat: 8, dist: 2.9, mode: '14',
    text: '大西洋中洋脊是張裂型邊界（黃線）。板塊在這裡向兩側分離，岩漿上湧形成新的海洋地殼。中洋脊被許多錯動型的轉形斷層（紫線）切成一段一段。' },
  { id: 'eafrica', name: '東非裂谷', lon: 38, lat: 3, dist: 2.1, mode: '52',
    text: '非洲大陸正沿著東非裂谷慢慢分裂，裂谷東側在 PB2002 模型中稱為索馬利亞板塊。這是發生在大陸上的張裂型邊界。（本場景切換為 52 板塊顯示）' },
  { id: 'himalaya', name: '喜馬拉雅山', lon: 84, lat: 26, dist: 2.1, mode: '14',
    text: '印度板塊向北移動，與歐亞板塊碰撞。兩塊大陸地殼互相擠壓，抬升出喜馬拉雅山與青藏高原。' },
  { id: 'sanandreas', name: '聖安德魯斯斷層', lon: -122, lat: 36, dist: 1.9, mode: '14',
    text: '太平洋板塊與北美洲板塊沿著聖安德魯斯斷層水平錯動，是陸地上著名的錯動型（轉形）邊界。' },
];
const HOME = { lon: 121, lat: 15, dist: 3.9 };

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
  const modeLabel = { '7': '7 大板塊（教學分組）', '14': '14 板塊（教學分組）', '52': '52 板塊（PB2002）' }[S.mode];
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
  if (!S.labels) return;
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
const DMIN = 1.22, DMAX = 6;

function flyTo(target, ms = 1500) {
  const c = S.globe.st.cam;
  const from = { ...c };
  const dLon = wrap(target.lon - from.lon);
  // zoom out a little mid-flight for long hops
  const span = Math.hypot(dLon, target.lat - from.lat);
  const peak = Math.min(DMAX, Math.max(from.dist, target.dist) + span / 90);
  S.anim = { t0: performance.now(), ms, from, to: { lon: from.lon + dLon, lat: clampLat(target.lat), dist: target.dist }, peak };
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
  S.dirty = true;
  if (t >= 1) S.anim = null;
}

function zoomBy(f) {
  const c = S.globe.st.cam;
  S.anim = null;
  c.dist = 1 + Math.max(DMIN - 1, Math.min(DMAX - 1, (c.dist - 1) * f));
  S.dirty = true; updateExagReadout();
}

function rotateBy(dLon, dLat) {
  const c = S.globe.st.cam; S.anim = null;
  c.lon = wrap(c.lon + dLon); c.lat = clampLat(c.lat + dLat); S.dirty = true;
}

function setupPointer() {
  const el = $('globe');
  const pts = new Map();
  let last = null, moved = 0, pinch0 = null, lastT = 0;
  const degPerPx = () => {
    const g = S.globe.st;
    return (2 * (g.cam.dist - 1) * Math.tan(g.fov / 2) / g.h) * 57.3 * 0.95;
  };
  el.addEventListener('pointerdown', e => {
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    last = { x: e.clientX, y: e.clientY }; moved = 0; lastT = performance.now();
    S.anim = null; S.vel = { lon: 0, lat: 0 };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: S.globe.st.cam.dist }; }
  });
  el.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && pinch0) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const c = S.globe.st.cam;
      c.dist = 1 + Math.max(DMIN - 1, Math.min(DMAX - 1, (pinch0.dist - 1) * pinch0.d / Math.max(d, 1)));
      S.dirty = true; updateExagReadout(); moved += 10; return;
    }
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    last = { x: e.clientX, y: e.clientY }; moved += Math.abs(dx) + Math.abs(dy);
    const k = degPerPx(), c = S.globe.st.cam;
    const dLon = -dx * k / Math.max(0.35, Math.cos(c.lat * Math.PI / 180)), dLat = dy * k;
    rotateBy(dLon, dLat);
    const now = performance.now(), dt = Math.max(8, now - lastT); lastT = now;
    S.vel = { lon: dLon / dt * 16, lat: dLat / dt * 16 };
  });
  const end = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch0 = null;
    if (pts.size === 0 && moved < 6 && e.type === 'pointerup') clickAt(e.clientX, e.clientY);
    if (performance.now() - lastT > 90) S.vel = { lon: 0, lat: 0 };
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', e => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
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
    else if (k >= '1' && k <= '6') showScene(SCENES[+k - 1]);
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
  if (S.auto && !S.anim) { const c = S.globe.st.cam; c.lon = wrap(c.lon + 0.06); S.dirty = true; }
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
    g.render(); drawArrows(); drawLabels(); updateExagReadout();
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
  setLoad(0.95, '準備畫面…');
  Object.assign(S.globe.st.cam, HOME);
  setupUI(); setupPointer();
  setMode('14');
  $('fill-val').textContent = $('rng-fill').value + '%';
  renderHazLegend();
  setLoad(1);
  $('loading').classList.add('done');
  setTimeout(() => $('loading').remove(), 700);
  requestAnimationFrame(frame);
  window.__app = S;
}
boot().catch(e => { console.error(e); $('load-msg').textContent = '載入失敗：' + e.message + '（請重新整理頁面）'; });

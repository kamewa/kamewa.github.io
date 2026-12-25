(function () {
'use strict';
var $ = function (s) { return document.querySelector(s); };
var D = Math.PI / 180, WARM = '#D03A26', COLD = '#1B5FC1', COOL = '#1B8038', KIND = { w: ['暖流', WARM], l: ['涼流', COOL], c: ['寒流', COLD] }, INK = '#1B2A33', PLAIN = '#41606E';
var app = $('#app'), box = $('#globe'), glc = $('#earth'), oc = $('#over'), card = $('#card');
var ctx = oc.getContext('2d', { willReadFrequently: true });
var byId = {}; CURRENTS.forEach(function (c) { byId[c.id] = c; });

/* ---------- 狀態 ---------- */
var S = { page: TOPICS[0], scene: false, belt: '', press: false, cell: '', spin: true, kind: '', cur: '', open: false, day: 172, year: false, dayGo: null };
var paused = matchMedia('(prefers-reduced-motion:reduce)').matches, clock = 0;
var cam = { lon: TOPICS[0].view[0], lat: TOPICS[0].view[1], k: 1 }, tween = null;
var W = 1, H = 1, R = 1, CX = 0, CY = 0, dpr = 1, dirty = true;

/* 圖層透明度：目前值慢慢接近目標值，切換時不會閃 */
var A = { wind: 1, press: 0, sun: 0, cells: 0, one: 0, ocean: 0, scene: 0 }, fade = {};
function goal() {
  var p = S.page.id, sp = p === 'spin';
  return {
    wind: p === 'wind' || p === 'season' ? 1 : p === 'cells' || sp && S.spin ? .95 : p === 'both' ? .8 : 0,
    press: S.press && p === 'wind' || p === 'cells' || p === 'season' ? 1 : 0,
    sun: p === 'season' ? 1 : 0,
    cells: p === 'cells' || sp && S.spin ? 1 : 0,
    one: sp && !S.spin ? 1 : 0,
    ocean: S.scene || p === 'ocean' || p === 'both' ? 1 : 0,
    scene: S.scene ? 1 : 0
  };
}
/* 個別線條的明暗：選了一條，其他變淡 */
function want(key) {
  var c = byId[key];
  if (c) {
    if (S.scene) return S.page.show.indexOf(key) >= 0 ? (S.cur && S.cur !== key ? .3 : 1) : .12;
    if (S.cur) return S.cur === key ? 1 : .25;
    return S.kind && S.kind !== c.t ? 0 : 1;
  }
  var b = S.page.id === 'cells' && S.cell ? CELLS[S.cell].belt : S.page.id === 'wind' ? S.belt : '';
  if (S.page.id === 'both' && key === 'polar') return 0;
  return b && b !== key ? .14 : 1;
}
function near(o, k, t, dt) {
  if (o[k] === undefined) o[k] = t;
  var d = t - o[k]; if (Math.abs(d) < .004) { o[k] = t; return; }
  o[k] += d * (1 - Math.exp(-dt * 3.2));
}

/* ---------- 路線 ---------- */
function pack(list) { return list.map(function (q) { return [q[0] * D, Math.sin(q[1] * D), Math.cos(q[1] * D)]; }); }
function smooth(p, n) {
  var o = [];
  for (var i = 0; i < p.length - 1; i++) {
    var a = p[i - 1] || p[i], b = p[i], c = p[i + 1], d = p[i + 2] || c;
    for (var j = 0; j < n; j++) {
      var t = j / n, u = t * t, v = u * t;
      o.push([0, 1].map(function (k) { return .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * v); }));
    }
  }
  o.push(p[p.length - 1]); return o;
}
CURRENTS.forEach(function (c) {
  c.pts = pack(smooth(c.p, 9)); c.color = KIND[c.t][1];
  c.mid = c.p[Math.floor(c.p.length / 2)];
});
SCENES.forEach(function (s) { (s.wind || (s.wind = [])).forEach(function (w, i) { s.wind[i] = pack(smooth(w, 10)); }); });
var winds = [], straight = [];
/* 季節位移：整條帶子一起移，靠近極點時逐漸減少，才不會超出 90 度 */
function moved(la) { return la + SEASON_SHIFT * Math.min(1, (90 - Math.abs(la)) / 30); }
function sunLat() { return 23.5 * Math.sin((S.day - 80) / 365 * 2 * Math.PI); }
function buildWinds() {
  winds = []; straight = [];
  Object.keys(BELTS).forEach(function (k) {
    var b = BELTS[k], step = k === 'polar' ? 45 : 30;
    [1, -1].forEach(function (h) {
      for (var lo = 0; lo < 360; lo += step) {
        var o = [];
        for (var i = 0; i <= 14; i++) {
          var s = i / 14;
          o.push([lo + (k === 'west' ? 0 : 15) + b.turn * Math.pow(s, 1.35), moved(h * (b.lat[0] + (b.lat[1] - b.lat[0]) * s))]);
        }
        winds.push({ k: k, pts: pack(o) });
      }
    });
  });
  for (var h = -1; h < 2; h += 2) for (var lo = 0; lo < 360; lo += 30) for (var g = 0; g < 3; g++) {
    var o = []; for (var i = 0; i <= 8; i++) o.push([lo, h * (82 - g * 27 - i / 8 * 22)]);
    straight.push(pack(o));
  }
}
buildWinds();

/* ---------- 投影 ---------- */
var s0, c0, l0;
function setCam() { s0 = Math.sin(cam.lat * D); c0 = Math.cos(cam.lat * D); l0 = cam.lon * D; R = Math.min(W, H) * .445 * cam.k; }
function proj(q) {
  var dl = q[0] - l0, cd = q[2] * Math.cos(dl);
  return [CX + R * q[2] * Math.sin(dl), CY - R * (c0 * q[1] - s0 * cd), s0 * q[1] + c0 * cd];
}
function P(lon, lat) { return proj([lon * D, Math.sin(lat * D), Math.cos(lat * D)]); }

/* ---------- 地球：逐點計算，不使用顯示卡的 3D 功能，顯示卡不穩的電腦也能用 ---------- */
var gx = glc.getContext('2d', { willReadFrequently: true }), ready = false, maps = [];
var pic = document.createElement('canvas'), px = pic.getContext('2d', { willReadFrequently: true });
var geo = { key: '' }, REST = 700000, MOVE = 230000, moving = 0;
function level(im, w) {
  var c = document.createElement('canvas'); c.width = w; c.height = w / 2;
  var x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, w, w / 2);
  return { w: w, h: w / 2, d: new Uint32Array(x.getImageData(0, 0, w, w / 2).data.buffer) };
}
(function () {
  var im = new Image();
  im.onload = function () {
    maps = [level(im, 1024), level(im, 2048)]; if (im.naturalWidth >= 4096) maps.push(level(im, 4096));
    window.MAP_SRC = ''; ready = dirty = true;
  };
  im.src = window.MAP_SRC;
})();
/* 每個點對應的緯度、相對經度和明暗。鏡頭只轉經度時不必重算 */
function geometry(q) {
  var x0 = Math.max(0, Math.floor((CX - R) * q) - 1), y0 = Math.max(0, Math.floor((CY - R) * q) - 1);
  var x1 = Math.min(Math.ceil(W * q), Math.ceil((CX + R) * q) + 1), y1 = Math.min(Math.ceil(H * q), Math.ceil((CY + R) * q) + 1);
  var w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), n = w * h, r = R * q;
  if (!geo.u || geo.u.length < n) { geo.u = new Float32Array(n); geo.v = new Float32Array(n); geo.s = new Uint8Array(n); geo.a = new Uint8Array(n); }
  var u = geo.u, v = geo.v, s = geo.s, a = geo.a, i = 0;
  for (var y = 0; y < h; y++) {
    var qy = (CY * q - (y + y0 + .5)) / r;
    for (var x = 0; x < w; x++, i++) {
      var X = (x + x0 + .5 - CX * q) / r, Y = qy, d2 = X * X + Y * Y;
      if (d2 > 1.02) { a[i] = 0; continue; }
      var d = Math.sqrt(d2), al = (1 - d) * r + .5; if (al <= 0) { a[i] = 0; continue; }
      a[i] = al >= 1 ? 255 : al * 255;
      if (d > .9995) { X *= .9995 / d; Y *= .9995 / d; d2 = .99900025; }
      var z = Math.sqrt(1 - d2), sl = Y * c0 + z * s0;
      u[i] = Math.atan2(X, z * c0 - Y * s0) / 6.283185307 + 2.5;
      v[i] = .5 - Math.asin(sl > 1 ? 1 : sl < -1 ? -1 : sl) / Math.PI;
      var t = Math.min(1, z / .55); s[i] = 204 + 51 * t * t * (3 - 2 * t);
    }
  }
  if (pic.width !== w || pic.height !== h) { pic.width = w; pic.height = h; geo.img = px.createImageData(w, h); geo.out = new Uint32Array(geo.img.data.buffer); }
  geo.x = x0; geo.y = y0; geo.n = n; geo.q = q;
}
var LUT = new Int32Array(1025 * 4);
function bands() {
  function st(a, b, x) { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
  function band(l, c, w) { return 1 - st(w * .55, w, Math.abs(l - c)); }
  for (var i = 0; i <= 1024; i++) {
    var la = 90 - i / 1024 * 180, L = la - SEASON_SHIFT * Math.min(1, (90 - Math.abs(la)) / 30), B = Math.abs(L);
    var hi = Math.max(band(B, 30, 6), st(77, 82, B)) * A.press * .62, lo = Math.max(band(L, 0, 6), band(B, 60, 5)) * A.press * .62, top = hi >= lo, k = i * 4;
    LUT[k] = 256 * Math.max(hi, lo); LUT[k + 1] = top ? 250 : 120; LUT[k + 2] = top ? 184 : 158; LUT[k + 3] = top ? 51 : 204;
  }
}
function drawEarth(fast) {
  var area = Math.min(W, 2 * R) * Math.min(H, 2 * R), q = Math.min(dpr, Math.sqrt((fast ? MOVE : REST) / area));
  var key = [q, R, CX, CY, W, H, cam.lat].join(); if (key !== geo.key) { geometry(q); geo.key = key; }
  bands();
  var need = 2 * Math.PI * R * q, m = maps[0]; for (var g = 1; g < maps.length; g++) if (need > maps[g].w * .62) m = maps[g];
  var D4 = m.d, tw = m.w, mk = tw - 1, th = m.h - 1, off = (((cam.lon / 360) % 1) + 1) % 1, u = geo.u, v = geo.v, s = geo.s, a = geo.a, out = geo.out;
  for (var i = 0, n = geo.n; i < n; i++) {
    var al = a[i]; if (!al) { out[i] = 0; continue; }
    var fx = (u[i] + off) * tw - .5, fy = v[i] * m.h - .5; if (fy < 0) fy = 0;
    var xi = fx | 0, yi = fy | 0, wx = (fx - xi) * 256 | 0, wy = (fy - yi) * 256 | 0;
    var r0 = yi * tw, r1 = (yi < th ? yi + 1 : th) * tw, xa = xi & mk, xb = (xi + 1) & mk;
    var A1 = D4[r0 + xa], B1 = D4[r0 + xb], C1 = D4[r1 + xa], E1 = D4[r1 + xb];
    var w3 = wx * wy >> 8, w1 = wx - w3, w2 = wy - w3, w0 = 256 - wx - wy + w3;
    var r = (A1 & 255) * w0 + (B1 & 255) * w1 + (C1 & 255) * w2 + (E1 & 255) * w3 >> 8;
    var gg = (A1 >> 8 & 255) * w0 + (B1 >> 8 & 255) * w1 + (C1 >> 8 & 255) * w2 + (E1 >> 8 & 255) * w3 >> 8;
    var b = (A1 >> 16 & 255) * w0 + (B1 >> 16 & 255) * w1 + (C1 >> 16 & 255) * w2 + (E1 >> 16 & 255) * w3 >> 8;
    var k = (v[i] * 1024 | 0) * 4, f = LUT[k];
    if (f) { r += (LUT[k + 1] - r) * f >> 8; gg += (LUT[k + 2] - gg) * f >> 8; b += (LUT[k + 3] - b) * f >> 8; }
    f = s[i] + 1; out[i] = al << 24 | (b * f >> 8) << 16 | (gg * f >> 8) << 8 | r * f >> 8;
  }
  px.putImageData(geo.img, 0, 0);
  gx.setTransform(1, 0, 0, 1, 0, 0); gx.clearRect(0, 0, glc.width, glc.height); gx.setTransform(dpr, 0, 0, dpr, 0, 0);
  var h = gx.createRadialGradient(CX, CY, R * .99, CX, CY, R * 1.09); h.addColorStop(0, 'rgba(255,255,255,.75)'); h.addColorStop(.5, 'rgba(255,255,255,.36)'); h.addColorStop(1, 'rgba(255,255,255,0)');
  gx.fillStyle = h; gx.beginPath(); gx.arc(CX, CY, R * 1.09, 0, 7); gx.fill();
  gx.imageSmoothingQuality = 'high'; gx.drawImage(pic, geo.x / q, geo.y / q, pic.width / q, pic.height / q);
}

/* ---------- 線條、箭頭、名稱 ---------- */
var hits = [], used = [];
function scale() { return Math.max(.72, Math.min(1.5, Math.min(W, H) / 560)); }
function flow(xy, color, w, alpha, o) {
  if (xy.length < 3 || alpha < .02) return;
  var n = xy.length - 1, e = xy[n], b = xy[Math.max(0, n - 2)], an = Math.atan2(e[1] - b[1], e[0] - b[0]), hd = w * 2.5;
  function line() { ctx.beginPath(); ctx.moveTo(xy[0][0], xy[0][1]); for (var i = 1; i < n; i++) ctx.lineTo(xy[i][0], xy[i][1]); if (!(o && o.nohead)) ctx.lineTo(e[0] - Math.cos(an) * hd * .6, e[1] - Math.sin(an) * hd * .6); else ctx.lineTo(e[0], e[1]); }
  function head(x, y, a, g) { ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * hd * .45, y + Math.sin(a) * hd * .45); ctx.lineTo(x + Math.cos(a + 2.5) * hd, y + Math.sin(a + 2.5) * hd); ctx.lineTo(x + Math.cos(a - 2.5) * hd, y + Math.sin(a - 2.5) * hd); ctx.closePath(); if (g) { ctx.lineWidth = g; ctx.stroke(); } else ctx.fill(); }
  ctx.globalAlpha = alpha; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff'; ctx.lineWidth = w + 3; line(); ctx.stroke(); if (!(o && o.nohead)) head(e[0], e[1], an, 3.5);
  ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = w; line(); ctx.stroke(); if (!(o && o.nohead)) head(e[0], e[1], an);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = w * .5; ctx.setLineDash([.1, 24]); ctx.lineDashOffset = -clock * 17; line(); ctx.stroke(); ctx.setLineDash([]);
  if (o && o.heads) o.heads.forEach(function (i) { var p = xy[i], q = xy[(i + 2) % xy.length], r = xy[(i - 2 + xy.length) % xy.length], a = Math.atan2(q[1] - r[1], q[0] - r[0]); ctx.strokeStyle = '#fff'; head(p[0], p[1], a, 3.5); ctx.fillStyle = color; head(p[0], p[1], a); });
  ctx.globalAlpha = 1;
}
/* 投影後只留正面的部分，靠近邊緣漸淡 */
function seen(pts) {
  var out = [], best = [], top = 0, n = 0;
  for (var i = 0; i < pts.length; i++) { var q = proj(pts[i]); if (q[2] > .04) { out.push(q); top += q[2]; n++; } else { if (out.length > best.length) best = out; out = []; } }
  if (out.length > best.length) best = out;
  best.a = n ? Math.min(1, top / n * 3.2) : 0; return best;
}
function text(s, x, y, size) { ctx.font = size + 'px Iansui,IansuiMore,"Microsoft JhengHei","PingFang TC",sans-serif'; ctx.textBaseline = 'middle'; return ctx.measureText(s).width; }
function pill(s, x, y, color, alpha, act, o) {
  alpha = Math.max(0, (alpha - .32) / .68); if (alpha < .03) return false; o = o || {};
  var z = (o.size || 20) * Math.max(.82, Math.min(1.25, scale())), w = text(s, x, y, z) + z * .9, h = z * 1.5;
  x = o.side === 'l' ? x - w : o.side === 'r' ? x : x - w / 2; y -= h / 2;
  if (!o.free) { x = Math.max(6, Math.min(W - w - 6, x)); }
  if (x < 0 || x + w > W || y < 0 || y + h > H) return false;
  var r = [x, y, w, h];
  if (!o.force) for (var i = 0; i < used.length; i++) { var u = used[i]; if (x < u[0] + u[2] + 3 && x + w + 3 > u[0] && y < u[1] + u[3] + 3 && y + h + 3 > u[1]) return false; }
  used.push(r); ctx.globalAlpha = alpha; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, 5); else ctx.rect(x, y, w, h);
  ctx.fillStyle = o.light ? '#fff' : color; ctx.fill();
  ctx.fillStyle = o.light ? color : '#fff'; ctx.textAlign = 'center'; ctx.fillText(s, x + w / 2, y + h / 2 + z * .04); ctx.globalAlpha = 1;
  if (act && alpha > .1) hits.push({ r: r, act: act }); return true;
}
function parallel(lat, color, w, dash) {
  var o = []; for (var i = -90; i <= 90; i += 5) o.push([(cam.lon + i) * D, Math.sin(lat * D), Math.cos(lat * D)]);
  var q = seen(o); if (q.length < 2) return; ctx.beginPath(); q.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
}
/* 剖面上的環流圈：畫在地球左側邊緣，厚度放大 */
function loop(lat, dir, h) {
  var o = [], a = (lat[1] + lat[0]) / 2, b = (lat[1] - lat[0]) / 2;
  for (var i = 0; i <= 56; i++) {
    var t = -Math.PI / 2 + i / 56 * 2 * Math.PI, f = function (v) { return Math.sign(v) * Math.pow(Math.abs(v), .62); };
    var la = (a - dir * b * f(Math.cos(t))) , r = 1.155 + .095 * f(Math.sin(t));
    if (dir < 0) la = a + b * f(Math.cos(t));
    la = h * la * D; o.push([CX - R * r * Math.cos(la), CY - R * r * Math.sin(la)]);
  }
  return o;
}
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); hits = []; used = [];
  var k = scale(), i;
  used.push(innerWidth <= 860 ? [W - 236, H - 60, 236, 60] : [W - 236, 0, 236, 60]);
  parallel(0, 'rgba(27,42,51,.55)', 1.6);
  if (S.page.id === 'season') [23.5, -23.5].forEach(function (l) { parallel(l, 'rgba(27,42,51,.5)', 1.3, [6, 6]); });
  else if (!S.scene) [30, -30, 60, -60].forEach(function (l) { parallel(l, 'rgba(27,42,51,.38)', 1.2, [6, 6]); });

  /* 風 */
  var ww = (S.page.id === 'both' ? 3.4 : 4.6) * k * Math.min(1, Math.sqrt(cam.k));
  winds.forEach(function (w) { var a = A.wind * fade[w.k]; if (a > .02) { var q = seen(w.pts); flow(q, BELTS[w.k].color, ww, a * q.a); } });
  if (A.one > .02) straight.forEach(function (w) { var q = seen(w); flow(q, PLAIN, ww, A.one * q.a); });

  /* 洋流 */
  if (A.ocean > .02) {
    CURRENTS.forEach(function (c) { var a = A.ocean * fade[c.id]; if (a > .02) { var q = seen(c.pts); c.xy = q; flow(q, c.color, (c.id === S.cur ? 8 : 6.2) * k * Math.min(1.15, Math.sqrt(cam.k)), a * q.a); if (a > .1) hits.push({ line: q, act: 'cur:' + c.id }); } });
  }
  /* 案例：地點與當地的風 */
  if (A.scene > .02 && S.scene) {
    S.page.wind.forEach(function (w) { var q = seen(w), b = S.page.id === 'andes' ? BELTS.trade : BELTS.west; flow(q, b.color, 5 * k, A.scene * q.a); });
    S.page.marks.forEach(function (m) {
      var q = P(m[0], m[1]); if (q[2] < .1) return; ctx.globalAlpha = A.scene; ctx.beginPath(); ctx.arc(q[0], q[1], 6 * k, 0, 7); ctx.fillStyle = INK; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.globalAlpha = 1;
      pill(m[2], q[0] + (m[3] === 'l' ? -11 : 11) * k, q[1], INK, A.scene, '', { side: m[3], light: 1, force: 1, size: 22 });
    });
    if (S.page.windName) { var n = S.page.windName, q = P(n[1], n[2]); if (q[2] > .1) pill(n[0], q[0], q[1], S.page.id === 'andes' ? BELTS.trade.color : BELTS.west.color, A.scene, '', { size: 20 }); }
  }
  /* 環流剖面 */
  var cy = Math.max(A.cells, A.one);
  if (cy > .02) {
    ctx.globalAlpha = cy; ctx.beginPath(); ctx.arc(CX, CY, R * 1.3, Math.PI / 2, Math.PI * 1.5); ctx.arc(CX, CY, R * 1.015, Math.PI * 1.5, Math.PI / 2, true); ctx.closePath(); ctx.fillStyle = 'rgba(255,255,255,.78)'; ctx.fill(); ctx.globalAlpha = 1;
    [1, -1].forEach(function (h) {
      if (A.cells > .02) Object.keys(CELLS).forEach(function (id) {
        var c = CELLS[id], q = loop(c.lat, c.dir, h), a = A.cells * (fade['cell' + id]); flow(q, BELTS[c.belt].color, 5 * k, a, { nohead: 1, heads: [0, 14, 28, 42] });
        hits.push({ line: q, act: 'cell:' + id });
      });
      if (A.one > .02) flow(loop([3, 85], 1, h), PLAIN, 5 * k, A.one, { nohead: 1, heads: [2, 14, 28, 42] });
    });
    var up = function (la, s, a) { var c = Math.cos(la * D), y = Math.sin(la * D); pill(s, CX - R * 1.34 * c - (Math.abs(la) > 80 ? 0 : 0), CY - R * (Math.abs(la) > 80 ? 1.37 : 1.34) * y, s === '上升' ? '#24606F' : '#7A5A1E', a, '', { side: Math.abs(la) > 80 ? 'm' : 'l', light: 1, size: 19, force: 1 }); };
    if (A.cells > .02) { up(0, '上升', A.cells); [30, -30, 90, -90].forEach(function (l) { up(l, '下沉', A.cells); }); [60, -60].forEach(function (l) { up(l, '上升', A.cells); }); }
    if (A.one > .02 && A.cells < .3) { up(0, '上升', A.one); [90, -90].forEach(function (l) { up(l, '下沉', A.one); }); }
  }
  /* 風帶季移：太陽直射的緯線、兩個地點 */
  if (A.sun > .02) {
    ctx.globalAlpha = A.sun; parallel(sunLat(), '#fff', 7 * k); parallel(sunLat(), '#E0670A', 3.6 * k); ctx.globalAlpha = 1;
    var sq = P(cam.lon + 50, sunLat()); if (sq[2] > .08) pill('太陽直射', sq[0], sq[1], '#B84F00', A.sun, '', { size: 19, force: 1 });
    PLACES.forEach(function (m) {
      var q = P(m.at[0], m.at[1]), sa = A.sun * Math.max(0, Math.min(1, (q[2] - .06) / .16)); if (sa < .02) return; /* 轉到背面就不畫，靠近邊緣漸淡 */
      var wet = placeWet(m), wc = wet > 0 ? COLD : wet < 0 ? '#8A5A00' : INK; ctx.globalAlpha = sa; ctx.beginPath(); ctx.arc(q[0], q[1], 7 * k, 0, 7); ctx.fillStyle = wc; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.globalAlpha = 1;
      pill(m.name + (wet > 0 ? '　多雨' : wet < 0 ? '　乾燥' : ''), q[0] + 12 * k, q[1], wc, .32 + sa * .68, '', { side: 'r', light: 1, force: 1, size: 20 });
    });
    [23.5, -23.5].forEach(function (l) { var q = P(cam.lon - 52, l); if (q[2] > .08) pill(l > 0 ? '北回歸線' : '南回歸線', q[0], q[1], INK, A.sun, '', { size: 17, light: 1 }); });
  }
  /* 名稱 */
  if (A.wind > .3 && S.page.id !== 'both') Object.keys(BELTS).forEach(function (b) {
    [1, -1].forEach(function (h) { var q = P(cam.lon + (S.page.id === 'season' ? -46 : 0), moved(h * BELTS[b].label)); if (q[2] > .2) pill(h > 0 ? BELTS[b].n : BELTS[b].s, q[0], q[1], BELTS[b].color, A.wind * fade[b], 'belt:' + b, { size: 21 }); });
  });
  if (S.page.id === 'both' && A.wind > .3) Object.keys(BELTS).forEach(function (b) {
    if (b === 'polar') return; [1, -1].forEach(function (h) { var la = h * (BELTS[b].label + (b === 'west' ? 5 : 5)), q = P(cam.lon - 38, la); if (q[2] > .2) pill(h > 0 ? BELTS[b].n : BELTS[b].s, q[0], q[1], BELTS[b].color, Math.min(1, A.wind * 1.25), 'belt:' + b, { size: 19 }); });
  });
  if (A.one > .3) [40, -40].forEach(function (l) { var q = P(cam.lon + 15, l); pill(l > 0 ? '北風' : '南風', q[0], q[1], PLAIN, A.one, '', { size: 21 }); });
  if (A.press > .03) PRESSURE.forEach(function (p) {
    /* 名稱放在這條緯線和地球右側邊緣相交的地方；整圈都在背面就不標 */
    var la = moved(p.lat) * D, sg = Math.sign(p.lat), x, y;
    if (Math.abs(p.lat) > 80) {
      if (sg * cam.lat < -4) return;
      if (Math.abs(cam.lat) < 25) { x = CX + R * .12; y = CY - sg * R * 1.2; } else { x = CX + 12; y = CY - sg * R * c0; }
    } else {
      var cd = -Math.tan(la) * s0 / c0;
      if (Math.abs(cd) <= 1) { x = CX + R * Math.cos(la) * Math.sqrt(1 - cd * cd) + 10; y = CY - R * Math.sin(la) / c0; }
      else if (Math.sin(la) * s0 > 0) { x = CX + R * Math.cos(la) + 10; y = CY - R * c0 * Math.sin(la); }
      else return;
    }
    pill(p.name, x, y, p.kind === 'H' ? '#8A5A00' : '#2C5078', A.press, '', { side: 'r', light: 1, size: 19 });
  });
  if (A.ocean > .3) {
    var list = CURRENTS.slice().sort(function (a, b) { return (b.id === S.cur) - (a.id === S.cur) || (S.scene ? (S.page.show.indexOf(b.id) >= 0) - (S.page.show.indexOf(a.id) >= 0) : 0) || (b.big || 0) - (a.big || 0); });
    list.forEach(function (c) {
      var a = A.ocean * fade[c.id], q = P(c.mid[0], c.mid[1]); if (c.id === 'wwd' && c.xy && c.xy.length > 8) q = c.xy[c.xy.length >> 1]; if (a < .2 || q[2] < .3 || !c.big && cam.k < 1.25 && c.id !== S.cur) return;
      var off = 24 * k, z = c.xy || [], d = [[0, -off], [0, off], [off * .7, 0, 'r'], [-off * .7, 0, 'l'], [0, -off * 1.9], [0, off * 1.9]]; if (c.at) d.unshift([(c.at === 'l' ? -1 : 1) * off * .7, 0, c.at]);
      for (var j = 0; j < d.length; j++) if (pill(c.n, q[0] + d[j][0], q[1] + d[j][1], c.color, a, 'cur:' + c.id, { size: c.id === S.cur ? 23 : 19, side: d[j][2], free: 1 })) break;
    });
  }
}

/* ---------- 動畫迴圈 ---------- */
var booted = false, last = 0, lastTilt = '', wasFast = false, slow = 0;
function ease(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
function fly(v, ms) {
  var d = ((v[0] - cam.lon) % 360 + 540) % 360 - 180;
  tween = { t: 0, ms: ms || 1700, a: [cam.lon, cam.lat, cam.k], b: [cam.lon + d, v[1], v[2]] };
}
function frame(now) {
  requestAnimationFrame(frame);
  if (now - last < 30) return; /* 每秒約 30 格，動作慢，已經夠順，也比較省電 */
  var dt = Math.min(.08, (now - last) / 1000 || 0); last = now;
  if (!paused) clock += dt;
  if (tween) {
    tween.t += dt * 1000 / tween.ms; var e = ease(Math.min(1, tween.t));
    cam.lon = tween.a[0] + (tween.b[0] - tween.a[0]) * e; cam.lat = tween.a[1] + (tween.b[1] - tween.a[1]) * e; cam.k = tween.a[2] + (tween.b[2] - tween.a[2]) * e;
    if (tween.t >= 1) tween = null; dirty = true;
  } else if (S.page.id === 'spin' && S.spin && !paused && !drag) { cam.lon -= dt * 4; dirty = true; }
  if (S.page.id === 'season') {
    if (S.dayGo !== null) { var dd = ((S.dayGo - S.day) % 365 + 547.5) % 365 - 182.5, st = Math.sign(dd) * Math.min(Math.abs(dd), dt * 62); S.day = (S.day + st + 365) % 365; if (Math.abs(dd) < .5) S.dayGo = null; }
    else if (S.year && !paused && !sliding) S.day = (S.day + dt * 13) % 365;
    seasonUI();
  }
  var sg = S.page.id === 'season' ? SEASON_MAX * sunLat() / 23.5 : 0;
  if (Math.abs(sg - SEASON_SHIFT) > .01) { SEASON_SHIFT += (sg - SEASON_SHIFT) * (1 - Math.exp(-dt * 5)); if (Math.abs(sg - SEASON_SHIFT) <= .01) SEASON_SHIFT = sg; buildWinds(); dirty = true; }
  var g = goal(), p = A.press; Object.keys(A).forEach(function (k) { near(A, k, g[k], dt); }); if (p !== A.press) dirty = true;
  Object.keys(BELTS).concat(Object.keys(byId)).forEach(function (k) { near(fade, k, want(k), dt); });
  Object.keys(CELLS).forEach(function (k) { near(fade, 'cell' + k, S.page.id === 'cells' && S.cell && S.cell !== k ? .16 : 1, dt); });
  setCam();
  /* 轉動鏡頭時先畫快一點，停下來再補成清楚的畫面 */
  var tilt = [R, cam.lat, W, H].join(); if (tilt !== lastTilt) { lastTilt = tilt; moving = now; dirty = true; }
  var fast = now - moving < 160; if (!fast && wasFast) dirty = true;
  if (dirty && ready) {
    var t0 = performance.now(); drawEarth(fast); dirty = false; wasFast = fast; t0 = performance.now() - t0;
    if (t0 > 26 && ++slow > 12) { slow = 0; REST = Math.max(160000, REST * .75); MOVE = Math.max(90000, MOVE * .75); }
  }
  draw();
}
function size() {
  var z = box.getBoundingClientRect(); W = box.clientWidth; H = box.clientHeight; dpr = Math.min(1.75, (window.devicePixelRatio || 1) * (z.width / W || 1));
  CX = W / 2; CY = H / 2 - (innerWidth <= 860 ? 24 : 0); [glc, oc].forEach(function (c) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }); dirty = true;
  if (booted) { setCam(); moving = performance.now(); if (ready) { drawEarth(true); wasFast = true; } draw(); } /* 立刻重畫，改變大小時才不會閃白 */
}
new ResizeObserver(size).observe(box); size();

/* ---------- 風帶季移的控制列 ---------- */
var ui = null, sliding = false, stamp = '';
/* 1 多雨、-1 乾燥、0 春秋過渡期 */
function placeWet(m) { var s = sunLat() / 23.5 * (m.wet === 'summer' ? 1 : -1); return s > .35 ? 1 : s < -.35 ? -1 : 0; }
function seasonUI() {
  if (!ui) return; var mo = Math.min(12, Math.floor(S.day / 30.42) + 1), s = sunLat() / 23.5;
  if (!sliding) ui.range.value = S.day;
  var t = mo + ' 月|' + (s > .5 ? '北半球夏季' : s < -.5 ? '北半球冬季' : S.day < 172 ? '北半球春季' : '北半球秋季') + '|' + (S.year && S.dayGo === null);
  if (t === stamp) return; stamp = t; t = t.split('|');
  ui.month.textContent = t[0]; ui.name.textContent = t[1]; ui.play.textContent = t[2] === 'true' ? '停在這裡' : '播放一年'; ui.play.setAttribute('aria-pressed', t[2]);
  ui.range.setAttribute('aria-valuetext', t[0] + '，' + t[1]);
}
function seasonRow(o) {
  ui = { play: btn('', false, function () { S.year = !(S.year && S.dayGo === null); S.dayGo = null; if (S.year && paused) setPause(false); }), range: el('input'), month: el('b'), name: el('span') }; stamp = '';
  ui.range.type = 'range'; ui.range.min = 0; ui.range.max = 364; ui.range.setAttribute('aria-label', '月份');
  ui.range.oninput = function () { S.day = +ui.range.value; S.year = false; S.dayGo = null; };
  ui.range.onpointerdown = function () { sliding = true; }; ui.range.onpointerup = ui.range.onpointercancel = ui.range.onchange = function () { sliding = false; };
  var w = el('div', 'month'); w.append(ui.month, ui.range, ui.name); o.append(ui.play, w);
  [['夏至', 172], ['冬至', 355]].forEach(function (q) { var b = btn(q[0], false, function () { S.year = false; S.dayGo = q[1]; }); b.removeAttribute('aria-pressed'); o.append(b); });
  seasonUI();
}

/* ---------- 介面 ---------- */
function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; }
function btn(name, on, fn) { var b = el('button', '', name); b.setAttribute('aria-pressed', !!on); b.onclick = fn; return b; }
var swap = 0;
function showCard() {
  clearTimeout(swap); card.classList.add('swap');
  swap = setTimeout(function () {
    card.textContent = ''; card.scrollTop = 0; var p = S.page, c = byId[S.cur], b, more = el('div', 'more');
    var add = function (list) { list.forEach(function (t) { more.append(el('p', 't', t)); }); };
    if (c) {
      b = el('span', 'tag', KIND[c.t][0]); b.style.background = c.color; card.append(el('h2', '', c.n), b); add([c.way, c.text]); card.append(more);
    } else if (S.belt || S.cell) {
      var x = S.belt ? BELTS[S.belt] : CELLS[S.cell]; card.append(el('h2', '', x.name)); add(x.text); card.append(more);
    } else {
      card.append(el('p', 'name', p.name), el('h2', '', p.ask));
      if (S.open) { add(p.text); card.append(more); }
      else { b = el('button', 'go', '看說明'); b.onclick = function () { S.open = true; if (p.id === 'ocean') fly([142, 28, 1.6]); showCard(); }; card.append(b); }
    }
    if (c || S.belt || S.cell) { b = el('button', 'back', '回到提問'); b.onclick = function () { S.cur = S.belt = S.cell = ''; refresh(); }; card.append(b); }
    card.classList.remove('swap');
  }, card.childNodes.length ? 480 : 0);
}
function options() {
  var o = $('#opts'), p = S.page.id; o.textContent = ''; ui = null; o.classList.toggle('many', p === 'ocean');
  if (p === 'season') seasonRow(o);
  else if (p === 'wind') {
    o.append(btn('全部', !S.belt, function () { S.belt = ''; refresh(); }));
    Object.keys(BELTS).forEach(function (k) { o.append(btn(BELTS[k].name, S.belt === k, function () { act('belt:' + k); })); });
    o.append(el('i'), btn('氣壓帶', S.press, function () { S.press = !S.press; options(); }));
  } else if (p === 'cells') {
    o.append(btn('全部', !S.cell, function () { S.cell = ''; refresh(); }));
    Object.keys(CELLS).forEach(function (k) { o.append(btn(CELLS[k].name, S.cell === k, function () { act('cell:' + k); })); });
  } else if (p === 'spin') {
    o.append(btn('有自轉', S.spin, function () { S.spin = true; options(); }), btn('沒有自轉', !S.spin, function () { S.spin = false; options(); }));
  } else if (p === 'ocean' || p === 'both') {
    if (p === 'ocean') {
      [['', '全部'], ['w', '暖流'], ['l', '涼流'], ['c', '寒流']].forEach(function (k) { o.append(btn(k[1], !S.cur && S.kind === k[0], function () { var had = S.cur; S.kind = k[0]; S.cur = ''; had ? refresh() : options(); })); });
      o.append(el('i'));
    }
    OCEANS.forEach(function (q) { var b = btn(q.name, false, function () { fly(q.view); }); b.removeAttribute('aria-pressed'); o.append(b); });
  } else S.page.show.slice(0, 3).forEach(function (k) { o.append(btn(byId[k].n, S.cur === k, function () { act('cur:' + k); })); });
  if (S.scene) o.prepend(btn('全部', !S.cur, function () { S.cur = ''; refresh(); }));
  var e = btn('結束投影', false, project); e.className = 'end'; o.append(e);
  var ks = $('#keys'); ks.textContent = '';
  if (A && (S.scene || p === 'ocean' || p === 'both')) ['w', 'l', 'c'].forEach(function (t) { var k = KIND[t], s = el('span', '', k[0]), i = el('i'); i.style.background = k[1]; s.prepend(i); ks.append(s); });
  $('#note').textContent = p === 'cells' || p === 'spin' ? '大氣厚度已放大' : p === 'season' ? '移動幅度為示意' : '';
}
function refresh() { options(); showCard(); }
function act(a) {
  var k = a.split(':'), same = false;
  if (k[0] === 'cur') { same = S.cur === k[1]; S.cur = same ? '' : k[1]; if (!same && !S.scene) { var c = byId[k[1]]; fly([c.mid[0], c.mid[1] * .75, Math.max(1.35, Math.min(cam.k, 2))]); } }
  if (k[0] === 'belt') { if (S.page.id === 'both') return; if (S.page.id !== 'wind') { var id = Object.keys(CELLS).filter(function (c) { return CELLS[c].belt === k[1]; })[0]; if (S.page.id === 'cells') return act('cell:' + id); return; } S.belt = S.belt === k[1] ? '' : k[1]; }
  if (k[0] === 'cell') { if (S.page.id !== 'cells') return; S.cell = S.cell === k[1] ? '' : k[1]; }
  refresh();
}
var ALL = TOPICS.concat(SCENES);
function go(id, still) {
  var p = ALL.filter(function (x) { return x.id === id; })[0] || TOPICS[0];
  S.page = p; S.scene = SCENES.indexOf(p) >= 0; S.belt = S.cell = S.cur = S.kind = ''; S.press = false; S.open = false; S.spin = true; S.day = 172; S.year = p.id === 'season'; S.dayGo = null; sliding = false;
  if (still) { cam.lon = p.view[0]; cam.lat = p.view[1]; cam.k = p.view[2]; } else fly(p.view);
  document.querySelectorAll('nav button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.id === p.id); });
  try { history.replaceState(null, '', '#' + p.id); } catch (e) {}
  refresh();
}
function nav(where, list) { list.forEach(function (p) { var b = btn(p.name, false, function () { go(p.id); }); b.dataset.id = p.id; $(where).append(b); }); }
nav('#topics', TOPICS); nav('#scenes', SCENES);
function setPause(v) { paused = v; var b = $('#pause'); b.textContent = v ? '播放' : '暫停'; b.setAttribute('aria-pressed', v); }
$('#pause').onclick = function () { setPause(!paused); };
function zoom(f) { fly([cam.lon, cam.lat, Math.max(.75, Math.min(3, cam.k * f))], 700); }
$('#in').onclick = function () { zoom(1.3); }; $('#out').onclick = function () { zoom(1 / 1.3); }; $('#home').onclick = function () { fly(S.page.view); };
function project() {
  var on = app.classList.toggle('showing');
  if (on) { if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {}); }
  else if (document.fullscreenElement) document.exitFullscreen();
}
$('#show').onclick = project;
document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement) app.classList.remove('showing'); });

/* 拖曳、滾輪、點選 */
var drag = null;
function locate(e) { var z = oc.getBoundingClientRect(); return [(e.clientX - z.left) * W / z.width, (e.clientY - z.top) * H / z.height]; }
function pick(m, slack) {
  for (var i = hits.length - 1; i >= 0; i--) { var r = hits[i].r; if (r && m[0] >= r[0] && m[0] <= r[0] + r[2] && m[1] >= r[1] && m[1] <= r[1] + r[3]) return hits[i].act; }
  var best = slack, a = '';
  hits.forEach(function (h) { if (h.line) h.line.forEach(function (q) { var d = Math.hypot(q[0] - m[0], q[1] - m[1]); if (d < best) { best = d; a = h.act; } }); });
  return a;
}
oc.addEventListener('pointerdown', function (e) { if (e.button) return; var m = locate(e); drag = { m: m, lon: cam.lon, lat: cam.lat, far: 0 }; try { oc.setPointerCapture(e.pointerId); } catch (x) {} });
oc.addEventListener('pointermove', function (e) {
  var m = locate(e); if (!drag) { oc.classList.toggle('hit', !!pick(m, 14)); return; }
  var dx = m[0] - drag.m[0], dy = m[1] - drag.m[1]; drag.far = Math.max(drag.far, Math.hypot(dx, dy)); if (drag.far < 5) return;
  tween = null; oc.classList.add('drag'); cam.lon = drag.lon - dx / R / D;
  if (S.page.id !== 'cells' && S.page.id !== 'spin') cam.lat = Math.max(-80, Math.min(80, drag.lat + dy / R / D)); dirty = true;
});
function up(e) { if (!drag) return; var far = drag.far; drag = null; oc.classList.remove('drag'); if (e.type === 'pointerup' && far < 5) { var a = pick(locate(e), e.pointerType === 'touch' ? 24 : 14); if (a) act(a); } }
oc.addEventListener('pointerup', up); oc.addEventListener('pointercancel', up);
oc.addEventListener('wheel', function (e) { if (innerWidth <= 860) return; e.preventDefault(); tween = null; cam.k = Math.max(.75, Math.min(3, cam.k * Math.exp(-e.deltaY * .0011))); dirty = true; }, { passive: false });

/* 用滑鼠按過按鈕後放開焦點，空白鍵才會固定是暫停 */
document.addEventListener('click', function (e) { var b = e.detail && e.target.closest && e.target.closest('main button'); if (b) b.blur(); });

/* 對話框與鍵盤 */
var from = null;
function openBox(id) { from = document.activeElement; $('#' + id).classList.add('on'); setTimeout(function () { $('#' + id + ' [data-close]').focus(); }, 60); }
function closeBox() { var b = $('.box.on'); if (!b) return false; b.classList.remove('on'); if (from) from.focus(); return true; }
document.querySelectorAll('[data-open]').forEach(function (b) { b.onclick = function () { openBox(b.dataset.open); }; });
document.querySelectorAll('.box').forEach(function (b) { b.addEventListener('click', function (e) { if (e.target === b || e.target.closest('[data-close]')) closeBox(); }); });
document.addEventListener('keydown', function (e) {
  if ($('.box.on')) { if (e.key === 'Escape') closeBox(); if (e.key === 'Tab') { e.preventDefault(); $('.box.on [data-close]').focus(); } return; }
  if (e.key === 'Escape' && app.classList.contains('showing')) project();
  if (e.target.type === 'range') return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { var i = ALL.indexOf(S.page) + (e.key === 'ArrowRight' ? 1 : -1); go(ALL[(i + ALL.length) % ALL.length].id); }
  if (e.key === ' ' && !e.target.closest('button,a')) { e.preventDefault(); setPause(!paused); }
});
window.addEventListener('hashchange', function () { var h = location.hash.slice(1); if (h !== S.page.id) go(h); });

setPause(paused); go(location.hash.slice(1), true);
if (document.fonts && document.fonts.load) document.fonts.load('20px Iansui', '黑潮');
booted = true; requestAnimationFrame(frame);
})();

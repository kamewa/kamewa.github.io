// Earthquakes (USGS) and Holocene volcanoes (Smithsonian GVP) on the 2D overlay.
const FEED = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson';
const DAY = 86400000;

export const DEPTH_CLASSES = [
  { max: 70, color: '#ff4b3e', name: '淺源（0–70 公里）' },
  { max: 300, color: '#ffc23a', name: '中源（70–300 公里）' },
  { max: 1e9, color: '#5aa8ff', name: '深源（300 公里以上）' },
];
export const AGE_CLASSES = [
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
export const vtypeZh = t => { for (const [re, zh] of VTYPES) if (re.test(t || '')) return zh; return t || '—'; };

const r = m => Math.max(1.6, 1.25 * Math.pow(1.85, m - 5) + 1.1);   // marker radius (px) by magnitude
export const quakeRadius = r;

export function createHazards() {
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

// Plate kinematics: Euler-pole rotations in the globe's world frame.
// Geographic Cartesian (X toward 0°E, Y toward 90°E, Z north) maps to the
// world frame as (Y, Z, X); a cyclic permutation, so rotation sense is kept.
const DEG = Math.PI / 180;
export const R_KM = 6371;

const toWorld = g => [g[1], g[2], g[0]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);

export function unit(lon, lat) {
  const lo = lon * DEG, la = lat * DEG, c = Math.cos(la);
  return [c * Math.sin(lo), Math.sin(la), c * Math.cos(lo)];
}
export function lonlat(p) {
  const l = len(p);
  return [Math.atan2(p[0], p[2]) / DEG, Math.asin(Math.max(-1, Math.min(1, p[1] / l))) / DEG];
}

// rotation matrix (row-major 3x3) about world vector w (deg/Myr) for t Myr
export function rotation(w, t) {
  const a = len(w) * t * DEG;
  if (a < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const k = w.map(v => v / len(w)), c = Math.cos(a), s = Math.sin(a), C = 1 - c;
  const [x, y, z] = k;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s,
    y * x * C + z * s, c + y * y * C, y * z * C - x * s,
    z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}
export const mulMV = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const transpose = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export function mulMM(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}

export function createKinematics(motion, plates) {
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
export const dirName = az => DIRS[Math.round(az / 22.5) % 16];

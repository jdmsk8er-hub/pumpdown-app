// Pressure-temperature, superheat and subcool math. Data: ptdata.js (see its header for the source).
import { PT_FLUIDS, PT_SOURCE, PT_SOURCES } from "./ptdata.js";

export { PT_FLUIDS, PT_SOURCE, PT_SOURCES };
export const P_STD = 14.696;           // psia at sea level (the basis of the published psig tables)
export const INHG_PER_PSI = 2.03602;

// US Standard Atmosphere. Good to about 36,000 ft. Real weather moves this by up to about +-0.5 psi.
export const atmPsia = (ft) => P_STD * Math.pow(1 - 6.8754e-6 * (Number(ft) || 0), 5.2559);
export const clampFt = (ft) => Math.max(-500, Math.min(15000, Number(ft) || 0));

export const fluidById = (id) => PT_FLUIDS.find((f) => f.id === id) || null;
// The published source for one fluid: { name, url, note, check }.
export const sourceFor = (id) => PT_SOURCES[fluidById(id)?.src] || PT_SOURCE;
// Match whatever the user typed on a case ("R448A", "r-404a", "404A", "R-448A (N40)") to a fluid in the table.
export function matchFluid(text) {
  const s = String(text || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!s) return null;
  for (const f of PT_FLUIDS) { const k = f.id.toUpperCase().replace(/[^A-Z0-9]/g, ""); if (s.includes(k)) return f.id; }
  for (const f of PT_FLUIDS) { const k = f.id.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^R/, ""); if (new RegExp("(^|[^0-9])" + k + "([^A-Z0-9]|$)").test(String(text).toUpperCase())) return f.id; }
  return null;
}

// Monotone cubic (Fritsch-Carlson) interpolation. Returns f(x) or null outside the data.
function pchip(xs, ys) {
  const n = xs.length, h = [], d = [];
  for (let i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
  const m = new Array(n);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  }
  return (x) => {
    if (!(x >= xs[0] - 1e-9 && x <= xs[n - 1] + 1e-9)) return null;
    let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

const cache = {};
function curves(id, side) {
  const k = id + "|" + side;
  if (cache[k]) return cache[k];
  const f = fluidById(id); if (!f) return null;
  const P = side === "dew" ? f.dew : f.bub;
  const lnP = P.map((p) => Math.log(p + P_STD));
  const o = { T2lnP: pchip(f.T, lnP), lnP2T: pchip(lnP, f.T), Tmin: f.T[0], Tmax: f.T[f.T.length - 1], pMinAbs: P[0] + P_STD, pMaxAbs: P[P.length - 1] + P_STD };
  return (cache[k] = o);
}

// Saturation temperature (deg F) at a gauge pressure read at this elevation. null when out of the table.
export function satTemp(id, side, psigLocal, ft) {
  const c = curves(id, side); if (!c) return null;
  const abs = Number(psigLocal) + atmPsia(ft);
  if (!(abs > 0)) return null;
  const t = c.lnP2T(Math.log(abs));
  return t == null ? null : t;
}
// Gauge pressure (psig, read at this elevation) at a saturation temperature. null when out of the table.
export function satPsig(id, side, tempF, ft) {
  const c = curves(id, side); if (!c) return null;
  const l = c.T2lnP(Number(tempF)); if (l == null) return null;
  return Math.exp(l) - atmPsia(ft);
}
export function range(id, side, ft) {
  const c = curves(id, side); if (!c) return null;
  return { tMin: c.Tmin, tMax: c.Tmax, pMin: c.pMinAbs - atmPsia(ft), pMax: c.pMaxAbs - atmPsia(ft) };
}

// Superheat uses the DEW (saturated vapor) temperature at the suction pressure.
export function superheat({ fluid, psig, lineF, ft }) {
  const sat = satTemp(fluid, "dew", psig, ft);
  if (sat == null) return { ok: false, reason: "That pressure is outside this refrigerant's table." };
  return { ok: true, sat, value: Number(lineF) - sat };
}
// Subcooling uses the BUBBLE (saturated liquid) temperature at the liquid-line pressure.
export function subcool({ fluid, psig, lineF, ft }) {
  const sat = satTemp(fluid, "bub", psig, ft);
  if (sat == null) return { ok: false, reason: "That pressure is outside this refrigerant's table." };
  return { ok: true, sat, value: sat - Number(lineF) };
}

// Rows for the on-screen chart. local=true: gauge psig as it reads at this elevation. local=false: sea-level psig as printed in charts.
export function chartRows(id, ft, local = true, step = 5, celsius = false) {
  const f = fluidById(id); if (!f) return [];
  const el = local ? ft : 0;                       // sea-level psig as printed, or the gauge reading at this elevation
  const out = (x) => (celsius ? (x - 32) / 1.8 : x), toF = (x) => (celsius ? x * 1.8 + 32 : x);   // rows land on round numbers in the unit shown
  const t0 = Math.ceil(out(f.T[f.ext]) / step - 1e-9) * step, t1 = Math.floor(out(f.T[f.T.length - 1]) / step + 1e-9) * step;
  const rows = [];
  for (let t = t0; t <= t1 + 1e-9; t += step) {
    const bub = satPsig(id, "bub", toF(t), el), dew = satPsig(id, "dew", toF(t), el);
    if (bub == null || dew == null) continue;
    rows.push({ t, tF: toF(t), bub, dew });
  }
  return rows;
}

// A pressure in psig; below atmosphere it is shown in inches of mercury vacuum, the way a gauge shows it.
export function fmtP(p) {
  if (p == null || !isFinite(p)) return "-";
  if (p < -0.05) return (-p * INHG_PER_PSI).toFixed(1) + " inHg vac";
  return (Math.abs(p) < 0.05 ? 0 : p).toFixed(1);
}

// --- elevation lookup (browser only; used only when the person taps the button) ---
export const ELEV_SOURCE = "US Geological Survey Elevation Point Query Service (3D Elevation Program, US locations only)";
export function getPosition(timeoutMs = 12000) {
  return new Promise((res, rej) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return rej(new Error("Location isn't available on this device."));
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lon: p.coords.longitude, alt: p.coords.altitude }),
      (e) => rej(new Error(e && e.code === 1 ? "Location permission was denied. You can type your elevation instead." : "Couldn't get your location. You can type your elevation instead.")),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 600000 }
    );
  });
}
export async function lookupElevationFt(lat, lon) {
  // Public-domain US government service. Coordinates are rounded to about 100 m first: that is all an elevation lookup needs.
  const no = () => new Error("Couldn't look up your elevation. The lookup covers US locations only. You can type your elevation instead.");
  let m;
  try {
    const r = await fetch(`https://epqs.nationalmap.gov/v1/json?x=${lon.toFixed(3)}&y=${lat.toFixed(3)}&units=Feet&wkid=4326&includeDate=false`, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw no();
    m = Number((await r.json())?.value ?? NaN);
  } catch (e) { throw no(); }
  if (!Number.isFinite(m) || m < -1000 || m > 21000) throw no();   // outside coverage the service answers with a huge negative number
  return Math.round(m);
}

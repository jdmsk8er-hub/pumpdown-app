// Units. Pumpdown stores and calculates everything in °F, psig and feet. This file only converts what people see and type,
// so switching units never changes saved data. The choice is kept on this device. No React in here: the server uses it too.
export const PSI_KPA = 6.894757293168, PSI_BAR = PSI_KPA / 100, FT_M = 0.3048, INHG_PSI = 2.03602;

export const TEMP_UNITS = [["F", "°F"], ["C", "°C"]];
export const PRESS_UNITS = [["psig", "psig"], ["psia", "psia"], ["kpag", "kPa gauge"], ["kpaa", "kPa abs"], ["barg", "bar gauge"], ["bara", "bar abs"]];
export const ELEV_UNITS = [["ft", "ft"], ["m", "m"]];
export const US = { temp: "F", press: "psig", elev: "ft" };
export const METRIC = { temp: "C", press: "kpag", elev: "m" };
const has = (list, v) => list.some(([k]) => k === v);
export const cleanUnits = (u) => ({
  temp: has(TEMP_UNITS, u?.temp) ? u.temp : US.temp, press: has(PRESS_UNITS, u?.press) ? u.press : US.press, elev: has(ELEV_UNITS, u?.elev) ? u.elev : US.elev,
});

// ---------- exact conversions ----------
export const fToC = (f) => (f - 32) / 1.8;
export const cToF = (c) => c * 1.8 + 32;
export const tempOut = (f, u) => (u === "C" ? fToC(f) : f);          // stored °F -> chosen unit
export const tempIn = (x, u) => (u === "C" ? cToF(x) : x);           // typed -> °F
export const diffOut = (d, u) => (u === "C" ? d / 1.8 : d);          // a temperature DIFFERENCE (superheat, degrees over setpoint): no 32
export const diffIn = (d, u) => (u === "C" ? d * 1.8 : d);
export const elevOut = (ft, u) => (u === "m" ? ft * FT_M : ft);
export const elevIn = (x, u) => (u === "m" ? x / FT_M : x);
export const isAbs = (u) => u === "psia" || u === "kpaa" || u === "bara";
const factor = (u) => (u.startsWith("kpa") ? PSI_KPA : u.startsWith("bar") ? PSI_BAR : 1);
// atm = local air pressure in psia. Gauge = absolute minus the air around you.
export const pressOut = (psig, u, atm) => (isAbs(u) ? psig + atm : psig) * factor(u);
export const pressIn = (x, u, atm) => x / factor(u) - (isAbs(u) ? atm : 0);
export const pressDp = (u) => (u.startsWith("bar") ? 2 : 1);
export const pressLabel = (u) => (PRESS_UNITS.find(([k]) => k === u) || PRESS_UNITS[0])[1];
export const psiFamily = (psi, u) => `${(psi * factor(u)).toFixed(pressDp(u))} ${u.startsWith("kpa") ? "kPa" : u.startsWith("bar") ? "bar" : "psi"}`;
// A pressure the way a gauge in that unit shows it. psig below atmosphere reads as inches of mercury; metric gauges go negative.
export function pressText(psig, u, atm) {
  if (psig == null || !isFinite(psig)) return "-";
  if (u === "psig" && psig < -0.05) return (-psig * INHG_PSI).toFixed(1) + " inHg vac";
  const v = pressOut(psig, u, atm), s = v.toFixed(pressDp(u));
  return Number(s) === 0 ? (0).toFixed(pressDp(u)) : s;
}

// ---------- the person's choice (browser) ----------
const KEY = "pd_units";
const read = () => { try { return cleanUnits(JSON.parse(globalThis.localStorage.getItem(KEY) || "null")); } catch (e) { return US; } };
let cur = read();
const subs = new Set();
export const getUnits = () => cur;
export const setUnits = (u) => {
  cur = cleanUnits({ ...cur, ...u });
  try { globalThis.localStorage.setItem(KEY, JSON.stringify(cur)); } catch (e) { /* storage can be unavailable */ }
  subs.forEach((f) => f());
};
export const subscribeUnits = (f) => { subs.add(f); return () => subs.delete(f); };

// ---------- short text for screens. °F shows exactly what the report said, as before; °C is marked so 5° is never ambiguous ----------
const r1 = (x) => { const v = Math.round(x * 10) / 10; return v === 0 ? 0 : v; };
const ok = (x) => x !== null && x !== "" && Number.isFinite(Number(x));
export const T = (f, u = cur) => (u.temp === "C" && ok(f) ? r1(fToC(Number(f))) : f);                       // number
export const t = (f, u = cur) => (u.temp === "C" ? `${T(f, u)}°C` : `${f}°`);
export const tU = (f, u = cur) => `${T(f, u)}°${u.temp}`;
export const dT = (d, u = cur) => (u.temp === "C" && ok(d) ? r1(Number(d) / 1.8) : d);
export const dt = (d, u = cur) => (u.temp === "C" ? `${dT(d, u)}°C` : `${d}°`);

// Alarm lines are saved as text in °F when a report is imported ("B06a Dairy — 41° vs 34° setpoint (7° over)"). Convert just those numbers.
export function alarmText(s, u = cur) {
  if (u.temp !== "C" || !s) return s;
  return String(s)
    .replace(/(-?\d+(?:\.\d+)?)° vs (-?\d+(?:\.\d+)?)° setpoint/g, (_, a, b) => `${t(a, u)} vs ${t(b, u)} setpoint`)
    .replace(/\((-?\d+(?:\.\d+)?)° over\)/g, (_, a) => `(${dt(a, u)} over)`);
}
// Rack suction / condenser are saved as the report printed them ("35 psi", "95°F", "240 kPa"). The site's elevation isn't known here,
// so these always stay gauge readings, even when the person picked an absolute unit for the calculator.
export function rackText(s, u = cur) {
  const m = String(s || "").match(/^\s*(-?\d+(?:\.\d+)?)\s*(psi|kPa|bar|°F|°C)\s*$/i);
  if (!m) return s;
  const n = Number(m[1]), k = m[2].toLowerCase();
  if (k[0] === "°") { const f = k === "°c" ? cToF(n) : n; return k === "°" + u.temp.toLowerCase() ? s : `${r1(tempOut(f, u.temp))}°${u.temp}`; }
  const fam = u.press.startsWith("kpa") ? "kpa" : u.press.startsWith("bar") ? "bar" : "psi";
  if (k === fam) return s;
  const psi = k === "kpa" ? n / PSI_KPA : k === "bar" ? n / PSI_BAR : n;
  return fam === "psi" ? `${psi.toFixed(1)} psi` : fam === "kpa" ? `${Math.round(psi * PSI_KPA)} kPa` : `${(psi * PSI_BAR).toFixed(2)} bar`;
}
export const unitsSentence = (u = cur) => `${u.temp === "C" ? "°C" : "°F"}, ${pressLabel(u.press)}, ${u.elev === "m" ? "meters" : "feet"}`;

// ---------- conversion table. Each unit is [label, how many base units in one]. Exact definitions. ----------
export const CONVERT = [
  { id: "press", name: "Pressure", note: "Converts like for like: gauge to gauge, or absolute to absolute. To go between gauge and absolute (psig to psia), use the Superheat & PT screen, which knows your elevation.",
    units: [["psi", 6894.757293168], ["kPa", 1000], ["bar", 100000], ["MPa", 1000000], ["kg/cm²", 98066.5], ["inH₂O (39°F / 4°C)", 249.08891]] },
  { id: "vac", name: "Vacuum", note: "Deep vacuum, read as absolute pressure on a micron gauge.",
    units: [["microns", 0.133322368421], ["Pa", 1], ["mbar", 100], ["Torr (mmHg)", 133.322368421], ["inHg", 3386.389]] },
  { id: "temp", name: "Temperature", units: [["°F"], ["°C"], ["K"]] },
  { id: "diff", name: "Temp difference", note: "Use this for superheat, subcooling, glide and TD. A difference has no 32 in it, and 1°C of difference is the same as 1 K.", units: [["°F", 1 / 1.8], ["°C (or K)", 1]] },
  { id: "len", name: "Length", units: [["ft", 0.3048], ["m", 1], ["in", 0.0254], ["mm", 0.001], ["cm", 0.01], ["yd", 0.9144]] },
  { id: "wt", name: "Weight / charge", units: [["lb", 0.45359237], ["oz", 0.028349523125], ["kg", 1], ["g", 0.001]] },
  { id: "cap", name: "Capacity", units: [["BTU/h", 0.29307107], ["kW", 1000], ["W", 1], ["tons", 3516.85284]] },
  { id: "air", name: "Airflow", units: [["CFM", 0.000471947443], ["m³/h", 1 / 3600], ["L/s", 0.001]] },
  { id: "vel", name: "Air speed", units: [["ft/min", 0.00508], ["m/s", 1]] },
  { id: "vol", name: "Volume", units: [["gal (US)", 0.003785411784], ["L", 0.001], ["ft³", 0.028316846592], ["m³", 1], ["fl oz (US)", 0.0000295735295625]] },
];
export function convertAll(catId, unitIdx, x) {
  const c = CONVERT.find((z) => z.id === catId);
  if (catId === "temp") { const C = unitIdx === 0 ? fToC(x) : unitIdx === 1 ? x : x - 273.15; return [cToF(C), C, C + 273.15]; }
  const base = x * c.units[unitIdx][1];
  return c.units.map(([, k]) => base / k);
}

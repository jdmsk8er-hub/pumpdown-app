// Refrigerant saturation (pressure-temperature) calculator.
// Data: manufacturer PT charts generated with NIST REFPROP (Arkema Forane chart, CERN/REFPROP chart,
// Hudson R-449A chart). Each refrigerant is fitted to  ln(P_psia) = A - B / (T_F + 459.67 + C)  over -40..140 F.
// Fit error against the printed charts is under 0.8 F for every refrigerant (most are under 0.4 F).
// R-744 (CO2) uses the Span-Wagner vapor-pressure equation (matches the printed chart within 0.2%).
// This is for field estimates. Always confirm against the PT chart on the refrigerant label / manufacturer data.
//
// v26: refrigerants that are in the app's verified PT table (src/ptdata.js: Arkema Forane chart PPC/SDC 05-2025, generated
// with NIST REFPROP v10.0, cross-checked against Honeywell and Chemours charts) now use THAT table, the same numbers the
// Superheat & PT screen shows, so the chat and the screen always agree. The fits below are kept only for refrigerants the
// table does not cover (R-507A, R-407A, R-290, R-744), and those answers carry an "estimate" warning.
//
// v28: R-407A, R-507A, R-290, R-744, R-600a, R-454A and R-454C were added to the verified table (each with its own published
// source and cross-checks, see src/ptdata.js), so every fluid now routes through the table. The old curve fits below are
// no longer used for any supported refrigerant.
import { satTemp as ptSatTemp, satPsig as ptSatPsig, fluidById as ptFluid, range as ptRange, PT_FLUIDS, P_STD } from "../../../src/pt.js";

const FLUIDS = {
  "R-22": { bubble: [12.51298, 3738.503, -37.622], dew: [12.51298, 3738.503, -37.622], glide: false, aliases: ["r22", "22"] },
  "R-134a": { bubble: [12.51736, 3810.970, -57.091], dew: [12.51736, 3810.970, -57.091], glide: false, aliases: ["r134a", "134a"] },
  "R-410A": { bubble: [13.13193, 3942.101, -21.128], dew: [13.13193, 3942.101, -21.128], glide: false, aliases: ["r410a", "410a"] },
  "R-404A": { bubble: [12.79096, 3904.291, -20.849], dew: [12.69883, 3814.319, -27.362], glide: true, aliases: ["r404a", "404a", "404"] },
  "R-407C": { bubble: [12.64054, 3734.830, -37.852], dew: [12.89378, 3866.272, -46.875], glide: true, aliases: ["r407c", "407c"] },
  "R-448A": { bubble: [12.61688, 3695.173, -36.323], dew: [12.94126, 3919.772, -37.317], glide: true, aliases: ["r448a", "448a", "n40", "solstice n40"] },
  "R-449A": { bubble: [12.56100, 3656.546, -38.671], dew: [12.90513, 3897.986, -38.087], glide: true, aliases: ["r449a", "449a", "xp40", "opteon xp40"] },
};

const ALIAS = {};
Object.entries(FLUIDS).forEach(([k, v]) => { ALIAS[k.toLowerCase().replace(/[^a-z0-9]/g, "")] = k; v.aliases.forEach((a) => (ALIAS[a.replace(/[^a-z0-9]/g, "")] = k)); });
ALIAS["r744"] = "R-744"; ALIAS["744"] = "R-744"; ALIAS["co2"] = "R-744"; ALIAS["carbondioxide"] = "R-744";
ALIAS["r507"] = "R-507A"; ALIAS["507"] = "R-507A"; ALIAS["propane"] = "R-290"; ALIAS["isobutane"] = "R-600a"; ALIAS["xl40"] = "R-454A"; ALIAS["opteonxl40"] = "R-454A"; ALIAS["solstice454a"] = "R-454A"; ALIAS["solstice454c"] = "R-454C";

PT_FLUIDS.forEach((f) => { const k = f.id.toLowerCase().replace(/[^a-z0-9]/g, ""); ALIAS[k] = f.id; ALIAS[k.replace(/^r/, "")] = f.id; });
ALIAS["n40"] = "R-448A"; ALIAS["solsticen40"] = "R-448A"; ALIAS["xp40"] = "R-449A"; ALIAS["opteonxp40"] = "R-449A"; ALIAS["xp44"] = "R-452A"; ALIAS["xp10"] = "R-513A"; ALIAS["xl41"] = "R-454B";
export const SUPPORTED = [...new Set([...Object.keys(FLUIDS), ...PT_FLUIDS.map((f) => f.id), "R-744"])];
const inTable = (fluid) => !!ptFluid(fluid);
const hasGlide = (fluid) => (inTable(fluid) ? ptFluid(fluid).glide : !!FLUIDS[fluid]?.glide);

export function resolveFluid(name) {
  const k = String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return ALIAS[k] || ALIAS["r" + k] || null;
}

// Local atmospheric pressure (psia) at an elevation in feet (standard atmosphere)
export function patmPsia(elevFt) {
  const h = Number.isFinite(+elevFt) ? Math.max(-500, Math.min(15000, +elevFt)) : 0;
  return 14.696 * Math.pow(1 - 6.8755e-6 * h, 5.25588);
}

// CO2 (Span & Wagner 1996)
const CO2 = { Tc: 304.1282, pc: 7.3773e6, a: [-7.0602087, 1.9391218, -1.6463597, -3.2995634], e: [1, 1.5, 2, 4] };
const co2Psat = (tF) => {
  const T = (tF - 32) / 1.8 + 273.15, th = 1 - T / CO2.Tc;
  return (CO2.pc * Math.exp((CO2.Tc / T) * CO2.a.reduce((s, ai, i) => s + ai * Math.pow(th, CO2.e[i]), 0))) / 6894.757;
};
const CO2_CRIT_F = (CO2.Tc - 273.15) * 1.8 + 32;   // 87.8 F
const CO2_TRIPLE_F = -69.8;

// absolute saturation pressure (psia) at temperature tF for a branch ("bubble" | "dew")
export function satPsia(fluid, tF, branch) {
  if (fluid === "R-744") {
    if (tF > CO2_CRIT_F) throw new Error("CO2 is above its critical point (" + CO2_CRIT_F.toFixed(1) + " F). There is no saturation pressure; a transcritical gas cooler has no sat temp.");
    if (tF < CO2_TRIPLE_F) throw new Error("Below CO2's triple point (" + CO2_TRIPLE_F + " F).");
  }
  if (inTable(fluid)) {
    const p = ptSatPsig(fluid, branch === "bubble" ? "bub" : "dew", tF, 0);
    if (p == null) { const r = ptRange(fluid, "bub", 0); throw new Error("Temperature is outside the " + fluid + " PT table (" + Math.ceil(r.tMin) + " to " + Math.floor(r.tMax) + " F)."); }
    return p + P_STD;
  }
  const [A, B, C] = FLUIDS[fluid][branch];
  return Math.exp(A - B / (tF + 459.67 + C));
}

// saturation temperature (F) at absolute pressure (psia)
export function satTempF(fluid, pAbs, branch) {
  if (!(pAbs > 0)) throw new Error("Absolute pressure must be above zero (check the gauge reading).");
  if (fluid === "R-744") {
    if (pAbs > co2Psat(CO2_CRIT_F)) throw new Error("Above CO2's critical pressure; no saturation temperature.");
    if (pAbs < co2Psat(CO2_TRIPLE_F)) throw new Error("Below CO2's triple-point pressure.");
  }
  if (inTable(fluid)) {
    const t = ptSatTemp(fluid, branch === "bubble" ? "bub" : "dew", pAbs - P_STD, 0);
    if (t == null) throw new Error("Pressure is outside the " + fluid + " PT table (check the gauge reading and elevation).");
    return t;
  }
  const [A, B, C] = FLUIDS[fluid][branch];
  return B / (A - Math.log(pAbs)) - C - 459.67;
}

const r1 = (x) => Math.round(x * 10) / 10;
const gaugeText = (psig) => (psig < 0 ? r1(-psig / 0.4912) + " inHg vacuum" : r1(psig) + " psig");
const note = (fluid, elevFt, tF) => {
  const n = [];
  if (fluid === "R-744") return n;
  if (!inTable(fluid)) n.push("estimate only: " + fluid + " is not in the verified PT table, so this comes from a curve fit (about 0.8 F) of manufacturer charts; confirm on the label or a manufacturer chart");
  else if (tF < -40 || tF > 145) n.push("near the edge of the PT table; treat as an estimate");
  return n;
};

// ---- tool implementations (inputs come from the model, so validate everything) ----
const num = (v, name) => { const x = Number(v); if (!Number.isFinite(x)) throw new Error(name + " must be a number"); return x; };
const fluidOf = (v) => { const f = resolveFluid(v); if (!f) throw new Error("Unsupported refrigerant '" + v + "'. Supported: " + SUPPORTED.join(", ")); return f; };

export function satTempTool(input) {
  const fluid = fluidOf(input.refrigerant), elev = input.elevation_ft == null ? 0 : num(input.elevation_ft, "elevation_ft");
  const patm = patmPsia(elev), g = num(input.gauge_psi, "gauge_psi"), pAbs = g + patm;
  const bub = satTempF(fluid, pAbs, "bubble"), dew = satTempF(fluid, pAbs, "dew");
  const out = { refrigerant: fluid, gauge_psi: g, elevation_ft: elev, local_atmosphere_psia: r1(patm), absolute_psia: r1(pAbs) };
  if (hasGlide(fluid)) { out.bubble_temp_f = r1(bub); out.dew_temp_f = r1(dew); out.note = "Zeotropic blend: use dew temp for superheat (vapor), bubble temp for subcooling (liquid)."; }
  else out.sat_temp_f = r1(bub);
  const w = note(fluid, elev, bub); if (w.length) out.warning = w.join("; ");
  return out;
}

export function satPressureTool(input) {
  const fluid = fluidOf(input.refrigerant), elev = input.elevation_ft == null ? 0 : num(input.elevation_ft, "elevation_ft");
  const patm = patmPsia(elev), t = num(input.temp_f, "temp_f");
  const bub = satPsia(fluid, t, "bubble") - patm, dew = satPsia(fluid, t, "dew") - patm;
  const out = { refrigerant: fluid, temp_f: t, elevation_ft: elev, local_atmosphere_psia: r1(patm) };
  if (hasGlide(fluid)) { out.bubble_gauge = gaugeText(bub); out.dew_gauge = gaugeText(dew); }
  else out.gauge = gaugeText(bub);
  const w = note(fluid, elev, t); if (w.length) out.warning = w.join("; ");
  return out;
}

export function superheatTool(input) {
  const fluid = fluidOf(input.refrigerant), elev = input.elevation_ft == null ? 0 : num(input.elevation_ft, "elevation_ft");
  const patm = patmPsia(elev), out = { refrigerant: fluid, elevation_ft: elev, local_atmosphere_psia: r1(patm) };
  let did = false;
  if (input.suction_gauge_psi != null && input.suction_line_temp_f != null) {
    const p = num(input.suction_gauge_psi, "suction_gauge_psi") + patm, line = num(input.suction_line_temp_f, "suction_line_temp_f");
    const dew = satTempF(fluid, p, "dew");
    out.sat_vapor_temp_f = r1(dew); out.superheat_f = r1(line - dew); did = true;
  }
  if (input.liquid_gauge_psi != null && input.liquid_line_temp_f != null) {
    const p = num(input.liquid_gauge_psi, "liquid_gauge_psi") + patm, line = num(input.liquid_line_temp_f, "liquid_line_temp_f");
    const bub = satTempF(fluid, p, "bubble");
    out.sat_liquid_temp_f = r1(bub); out.subcooling_f = r1(bub - line); did = true;
  }
  if (!did) throw new Error("Give suction gauge + suction line temp (superheat) and/or liquid gauge + liquid line temp (subcooling).");
  if (fluid === "R-744") out.note = "CO2 superheat/subcooling only applies in the subcritical (sub-87.8 F) region.";
  return out;
}

export const CALC_TOOLS = [
  { name: "sat_temp", description: "Saturation temperature (F) for a refrigerant from a gauge pressure reading, corrected for the store's elevation. Blends return bubble (liquid) and dew (vapor) temps.",
    input_schema: { type: "object", properties: { refrigerant: { type: "string", description: "e.g. R-404A, R-448A, R-449A, R-452A, R-454A, R-454B, R-454C, R-513A, R-507A, R-407A, R-407C, R-134a, R-22, R-410A, R-32, R-290, R-600a, R-744" }, gauge_psi: { type: "number", description: "Gauge pressure in psig (negative for vacuum)" }, elevation_ft: { type: "number", description: "Elevation in feet; use the store's elevation if known" } }, required: ["refrigerant", "gauge_psi"] } },
  { name: "sat_pressure", description: "The gauge pressure you should read at a given saturation temperature (F) for a refrigerant, corrected for elevation.",
    input_schema: { type: "object", properties: { refrigerant: { type: "string" }, temp_f: { type: "number" }, elevation_ft: { type: "number" } }, required: ["refrigerant", "temp_f"] } },
  { name: "superheat_subcool", description: "Calculate superheat (suction gauge + suction line temp) and/or subcooling (liquid gauge + liquid line temp), elevation-corrected. Use dew point for superheat and bubble point for subcooling automatically.",
    input_schema: { type: "object", properties: { refrigerant: { type: "string" }, suction_gauge_psi: { type: "number" }, suction_line_temp_f: { type: "number" }, liquid_gauge_psi: { type: "number" }, liquid_line_temp_f: { type: "number" }, elevation_ft: { type: "number" } }, required: ["refrigerant"] } },
];

export function runCalcTool(name, input) {
  try {
    if (name === "sat_temp") return JSON.stringify(satTempTool(input || {}));
    if (name === "sat_pressure") return JSON.stringify(satPressureTool(input || {}));
    if (name === "superheat_subcool") return JSON.stringify(superheatTool(input || {}));
    return JSON.stringify({ error: "Unknown tool" });
  } catch (e) { return JSON.stringify({ error: e.message }); }
}

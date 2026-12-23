// File readers for controller reports. Pure functions (easy to test), plus the PDF text extractor.
//
// Naming: every case ID reads Rack → System → Case, e.g.
//   B06a  = Rack B, System 06, case a      1a1 = Rack 1, System a, case 1
//   A04   = Rack A, System 04 (single-case system)

import { cToF } from "./units.js";

// European exports use ; between columns and a comma for decimals ("B06a;3,5;2,0"), so when the header has ; only ; and tabs split.
const splitCsvLine = (l, semi) => l.split(semi ? /\t|;/ : /\t|;|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.trim().replace(/^"|"$/g, ""));

// "B06a" -> { group:"B", sys:"06", id:"B06a" }; returns null if it doesn't look like a case ID.
export function splitId(word) {
  if (!/^[A-Za-z0-9]{2,8}$/.test(word) || !/[A-Za-z]/.test(word) || !/\d/.test(word)) return null;
  const t = word.match(/[A-Za-z]+|\d+/g);
  if (!t || t.length < 2) return null;
  return { group: t[0].toUpperCase(), sys: t[1], id: word };
}

export const fileStamp = (name) => {
  const m = (name || "").match(/(\d{4})(\d{2})(\d{2})[_-]?(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return isNaN(d.getTime()) ? null : d;
};

const numOf = (s) => parseFloat(String(s ?? "").replace(/^(\s*-?\d+),(\d+)/, "$1.$2"));
export const cToF1 = (c) => Math.round(cToF(c) * 10) / 10;   // readings are stored in °F to one decimal; that brings back the same 0.1°C
// Rows from a °C file, converted for saving.
export const rowsToF = (rows, unit) => (unit === "C" ? rows.map((r) => ({ ...r, cur: cToF1(r.cur), target: cToF1(r.target) })) : rows);
// "C", "F" or null when the file doesn't say.
export function csvTempUnit(text) {
  const lines = (text || "").split(/\r?\n/).filter((l) => l.trim()).slice(0, 40).join("\n").replace(/Â/g, "");
  const c = /°\s?C\b|\bcelsius\b|\bdeg\.?\s?C\b|[([]\s?C\s?[)\]]|temp[a-z]*[ _]C\b/i.test(lines), f = /°\s?F\b|\bfahrenheit\b|\bdeg\.?\s?F\b|[([]\s?F\s?[)\]]|temp[a-z]*[ _]F\b/i.test(lines);
  return c === f ? null : c ? "C" : "F";
}

// ── CSV: finds name / temp / setpoint columns by header when there is one ─────────────
export function parseCsv(text) {
  const lines = (text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  let ni = 0, ti = 1, gi = 2, start = 0;
  const semi = lines[0].includes(";");
  const h = splitCsvLine(lines[0], semi).map((x) => x.toLowerCase());
  if (h.length > 1 && h.some((x) => /name|case|circuit|desc|point|temp|set/.test(x)) && isNaN(numOf(h[1]))) {
    start = 1;
    const f = (re) => h.findIndex((x) => re.test(x));
    const n = f(/name|case|circuit|desc|point|device/);
    const g = f(/target|set ?point|setpt|^set|cut ?out/);
    let t = f(/temp|cur|value|actual|\bpv\b/);
    if (t === n) t = h.findIndex((x, i) => i !== n && /temp|cur|value|actual|\bpv\b/.test(x));
    ni = n >= 0 ? n : 0; ti = t >= 0 ? t : 1; gi = g >= 0 ? g : -1;
  }
  const out = [];
  for (let i = start; i < lines.length; i++) {
    const p = splitCsvLine(lines[i], semi);
    const name = p[ni];
    const cur = numOf(p[ti]);
    const tg = gi >= 0 ? numOf(p[gi]) : NaN;
    if (!name || isNaN(cur)) continue;
    const first = name.split(/\s+/)[0];
    const sp = splitId(first);
    const rest = name.slice(first.length).replace(/^\s*[-–:]?\s*/, "").trim();
    if (sp) out.push({ ...sp, name: rest || name, cur, target: isNaN(tg) ? cur : tg, model: "", defrost: "" });
    else out.push({ group: "UNGROUPED", sys: "1", id: name.slice(0, 40), name, cur, target: isNaN(tg) ? cur : tg, model: "", defrost: "" });
  }
  return out;
}

// ── Danfoss SM800A "Refrigeration Report" (text pulled from the PDF) ──────────────────
export function parseDanfossReport(raw) {
  const text = (raw || "").replace(/Â/g, "").replace(/\s+/g, " ");
  const rows = [];
  const re = /\b([A-Z]{1,2}\d{2}[a-z]?)\b\s+(.*?)\s*(-?\d+(?:\.\d+)?)\s*°\s?([FC])\s+(-?\d+(?:\.\d+)?)\s*°\s?([FC])\s+(Yes|No)\s+(On|Off|NaN)/g;
  let m;
  while ((m = re.exec(text))) {
    const sp = splitId(m[1]);
    if (!sp) continue;
    let name = m[2];
    const mm = name.match(/AK-[A-Z]{2}\d{2,3}[A-Z]?-\d{3}[a-z]?/);
    const model = mm ? mm[0] : "";
    if (mm) name = name.replace(mm[0], " ");
    name = name.replace(/\s+/g, " ").trim();
    rows.push({ ...sp, name, cur: m[4] === "C" ? cToF1(parseFloat(m[3])) : parseFloat(m[3]), target: m[6] === "C" ? cToF1(parseFloat(m[5])) : parseFloat(m[5]), alarm: m[7] === "Yes", defrost: m[8] === "NaN" ? "" : m[8], model });
  }
  // rack-level pressures / temps
  const racks = {};
  const rr = /\b(Condenser|Suction)\s+([A-Za-z0-9])\s+(-?\d+(?:\.\d+)?)\s*(°\s?[FC]|psi|kPa|bar)\s+(-?\d+(?:\.\d+)?)\s*(?:°\s?[FC]|psi|kPa|bar)/g;
  while ((m = rr.exec(text))) {
    const key = m[2].toUpperCase();
    racks[key] ||= {};
    racks[key][m[1] === "Suction" ? "suction" : "condenser"] = m[4][0] === "°" ? `${m[3]}°${m[4].slice(-1)}` : `${m[3]} ${m[4]}`;
  }
  return { rows, racks };
}

// ── Alarm history CSV ──────────────────────────────────────────────────────────────────
export function parseAlarmCsv(text) {
  const lines = (text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const h = splitCsvLine(lines[0]).map((x) => x.toLowerCase());
  const f = (re) => h.findIndex((x) => re.test(x));
  let mi = f(/desc|message|alarm|text|event/);
  let ti = f(/date|time|start|raised|occur/);
  const pi = f(/device|point|source|name|case|circuit/);
  const si = f(/priority|severity|level|class/);
  if (mi < 0) mi = h.length > 1 ? 1 : 0;
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const p = splitCsvLine(lines[i]);
    const msg = (p[mi] || "").trim();
    if (!msg) continue;
    const point = pi >= 0 ? p[pi] || "" : "";
    const idWord = [...(point + " " + msg).split(/\s+/)].map(splitId).find(Boolean);
    const d = ti >= 0 ? new Date(p[ti]) : null;
    const sevTxt = si >= 0 ? (p[si] || "").toLowerCase() : "";
    out.push({
      time: d && !isNaN(d.getTime()) ? d : null,
      message: point && point !== msg ? `${point} — ${msg}` : msg,
      group: idWord ? idWord.group : "",
      id: idWord ? idWord.id : "",
      severity: /crit|high|urgent|1\b|severe/.test(sevTxt) ? "crit" : "warn",
    });
  }
  return out;
}

// ── PDF → plain text (loaded on demand so the main app stays small) ───────────────────
export async function extractPdfText(file) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.min.mjs");
  const worker = (await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let all = "";
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    // read top-to-bottom, left-to-right
    const items = tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5] }));
    items.sort((a, b) => (Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x));
    all += items.map((i) => i.s).join(" ") + "\n";
  }
  return all;
}

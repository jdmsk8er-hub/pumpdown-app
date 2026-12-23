// "Since your last visit" and the one-tap service summary. Plain code, no AI cost.
import { WARN_OVER, CRIT_OVER } from "./analyze.js";
import { t, tU, dt } from "./units.js";

const MIN = 60000;
export const stat = (temp, target) => (temp > target + CRIT_OVER ? "crit" : temp > target + WARN_OVER ? "warn" : "ok");
const RANK = { ok: 0, warn: 1, crit: 2 };
const LBL = { ok: "in range", warn: "warning", crit: "critical" };
export const statLabel = (s) => LBL[s] || s;

// A "visit" is one stretch of opening a location with gaps under 30 minutes. `prev` is the end of the earlier visit.
// stored: { prev, cur } or null.  Returns the new { prev, cur } to save. prev === null means first time on this device.
export function rollStamp(stored, now, gapMs = 30 * MIN) {
  if (!stored || !stored.cur) return { prev: null, cur: now };
  if (now - stored.cur > gapMs) return { prev: stored.cur, cur: now };
  return { prev: stored.prev == null ? null : stored.prev, cur: now };
}

const usable = (h) => (Array.isArray(h) ? h.filter((p) => p && !p.def && Number.isFinite(p.temp) && Number.isFinite(p.t)).sort((a, b) => a.t - b.t) : null);

// What changed in this location since `prev` (ms). histories: { [caseDbId]: [{t,temp,target?,def?}] }.
// updates: [{ id, authorId, body, at, hasPhoto }] for the location.
export function sinceLast({ store, histories, prev, updates = [], nameOf = () => "" }) {
  if (!prev) return { baseline: false };
  const worse = [], better = [], still = [], fresh = [];
  const times = new Set(); let lastAt = 0, unloaded = 0, total = 0;
  (store.racks || []).forEach((r) => r.cases.forEach((c) => {
    total++;
    const pts = usable(histories[c.dbId]);
    if (!pts) { unloaded++; return; }
    pts.forEach((p) => { if (p.t > lastAt) lastAt = p.t; if (p.t > prev) times.add(p.t); });
    const before = [...pts].reverse().find((p) => p.t <= prev);
    const after = pts.filter((p) => p.t > prev);
    const nowStatus = c.status;
    if (!before) { if (after.length && nowStatus !== "ok") fresh.push({ c, rackId: r.id, to: nowStatus, temp: c.cur }); return; }
    const from = stat(before.temp, before.target != null ? before.target : Number(c.target));
    const item = { c, rackId: r.id, from, to: nowStatus, temp: c.cur, was: before.temp, delta: Number.isFinite(c.cur) ? +(c.cur - before.temp).toFixed(1) : null };
    if (RANK[nowStatus] > RANK[from]) worse.push(item);
    else if (RANK[nowStatus] < RANK[from]) better.push(item);
    else if (nowStatus !== "ok") still.push(item);
  }));
  const notes = updates.filter((u) => u.at > prev).sort((a, b) => b.at - a.at).map((u) => ({ ...u, who: nameOf(u.authorId) }));
  const sortWorst = (a, b) => (RANK[b.to] - RANK[a.to]) || ((b.temp - b.c.target) - (a.temp - a.c.target));
  worse.sort(sortWorst); still.sort(sortWorst); fresh.sort(sortWorst);
  return { baseline: true, prev, reports: times.size, lastAt: lastAt || null, noNewReport: times.size === 0, worse, better, still, fresh, notes, unloaded, total,
    quiet: !worse.length && !better.length && !fresh.length && !notes.length && times.size === 0 };
}

// ---------- service summary text ----------
const two = (n) => String(n).padStart(2, "0");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function fmtWhen(ms) {
  const d = new Date(ms); let h = d.getHours(); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12;
  return `${DOW[d.getDay()]} ${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h}:${two(d.getMinutes())} ${ap}`;
}
export const fmtDay = (ms) => { const d = new Date(ms); return `${MON[d.getMonth()]} ${d.getDate()}`; };
const over = (c) => { const o = c.cur - c.target; return `${t(c.cur)} vs ${t(c.target)} setpoint (${o >= 0 ? "+" : ""}${dt(+o.toFixed(1))})`; };

// opts: { checks, notes, readings, work }. analysis: { byDb, groups } from App's buildAnalysis.
export function buildSummary({ store, caseSel, analysis, histories = {}, updates = [], nameOf = () => "", tech = "", now, opts = {} }) {
  const L = [];
  const o = { checks: true, notes: true, readings: true, work: "", ...opts };
  const racks = store.racks || [];
  const all = racks.flatMap((r) => r.cases.map((c) => ({ c, r })));
  const latest = Math.max(0, ...all.flatMap(({ c }) => (usable(histories[c.dbId]) || []).map((p) => p.t)));
  L.push("PUMPDOWN SERVICE SUMMARY");
  L.push(`Location: ${store.name}${store.number ? " (" + store.number + ")" : ""}${store.address ? ", " + store.address : ""}`);
  if (caseSel) L.push(`Case: ${caseSel.c.id} ${caseSel.c.name} (rack ${caseSel.r.id})`);
  L.push(`Prepared: ${fmtWhen(now)}${tech ? " by " + tech : ""}`);
  L.push(`Latest imported report: ${latest ? fmtWhen(latest) : "none loaded"}`);
  if (o.work && o.work.trim()) { L.push(""); L.push("WORK PERFORMED / NOTES"); L.push(o.work.trim()); }

  const A = (c) => analysis?.byDb?.[c.dbId];
  if (caseSel) {
    const { c, r } = caseSel, a = A(c);
    L.push(""); L.push("CASE STATUS");
    L.push(`${c.id} ${c.name}: ${over(c)}, ${statLabel(c.status)}${a?.loaded ? ` (${a.label.toLowerCase()})` : ""}`);
    if (a?.loaded) { L.push(a.headline); (a.notes || []).forEach((n) => L.push("- " + n)); }
    const g = analysis?.groups?.[r.dbId];
    if (g?.rackWide) L.push(`- Rack ${r.id}: ${g.rackWide.out} of ${g.rackWide.total} cases are out at once.`);
    if (o.readings) {
      const pts = (usable(histories[c.dbId]) || []).slice(-8);
      if (pts.length) { L.push(""); L.push("RECENT READINGS (newest last)"); pts.forEach((p) => L.push(`${fmtWhen(p.t)}: ${tU(p.temp)}${p.target != null ? " vs " + t(p.target) : ""}`)); }
    }
    if (o.checks && a?.checks?.length) { L.push(""); L.push("THINGS TO CHECK (general guidance)"); a.checks.forEach((x, i) => L.push(`${i + 1}) ${x}`)); }
  } else {
    const out = all.filter(({ c }) => c.status !== "ok").sort((x, y) => (A(y.c)?.score ?? (y.c.status === "crit" ? 50 : 25)) - (A(x.c)?.score ?? (x.c.status === "crit" ? 50 : 25)));
    L.push(""); L.push(`STATUS: ${out.length} of ${all.length} cases out of range`);
    racks.forEach((r) => { const g = analysis?.groups?.[r.dbId]; if (g?.rackWide) L.push(`- Rack ${r.id}: ${g.rackWide.out} of ${g.rackWide.total} cases out at once. Check the rack first.`); });
    if (out.length) {
      L.push(""); L.push("OUT OF RANGE (worst first)");
      out.slice(0, 15).forEach(({ c, r }) => {
        const a = A(c);
        L.push(`- ${c.id} ${c.name}: ${over(c)}, ${statLabel(c.status)}${a?.loaded ? ` (${a.label.toLowerCase()})` : ""}`);
        if (a?.loaded) L.push(`  ${a.headline}`);
        if (o.checks && a?.checks?.length) L.push(`  Check: ${a.checks.slice(0, 2).join("; ")}`);
      });
      if (out.length > 15) L.push(`- and ${out.length - 15} more`);
    }
    const drift = all.filter(({ c }) => A(c)?.drifting);
    if (drift.length) { L.push(""); L.push("WATCH (in range but drifting up)"); drift.slice(0, 8).forEach(({ c }) => L.push(`- ${c.id} ${c.name}: now ${t(c.cur)}, rising about ${dt(A(c).slope)}/day`)); }
  }
  if (o.notes) {
    const week = updates.filter((u) => u.at > now - 7 * 86400000 && (u.body || "").trim()).sort((a, b) => a.at - b.at).slice(-8);
    if (week.length) { L.push(""); L.push("NOTES, LAST 7 DAYS"); week.forEach((u) => L.push(`- ${fmtDay(u.at)}, ${nameOf(u.authorId) || "team"}: ${u.body.trim()}`)); }
  }
  L.push(""); L.push("Made with Pumpdown from imported controller reports. Readings are snapshots from those reports, and the checks are general guidance, not a diagnosis.");
  return L.join("\n");
}
export const summarySubject = (store, caseSel, now) => `Service summary: ${store.name}${caseSel ? " " + caseSel.c.id : ""}, ${fmtDay(now)}`;

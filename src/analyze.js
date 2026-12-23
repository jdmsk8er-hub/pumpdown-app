// Pumpdown's rule-based case analysis. Plain code: no AI, no cost, and every call is explainable.
// Input is what the app already has: one reading per imported report (temp, setpoint, and from v25 on the defrost / alarm flags).
// It is NOT a continuous temperature curve, so "defrost sense" here means: readings taken during defrost never count against a case,
// a single warm reading that recovers is treated as a blip, and warm readings that always land at the same time of day are called out.

import { dt } from "./units.js";

export const WARN_OVER = 2, CRIT_OVER = 6;          // same thresholds as statusFor() in db.js
const DAY = 864e5;

const num = (x) => (typeof x === "number" && isFinite(x) ? x : null);
const r1 = (x) => Math.round(x * 10) / 10;
const plausible = (t) => t > -80 && t < 160;

export function fmtHour(h) {
  const hh = Math.floor(h) % 24, mm = Math.round((h - Math.floor(h)) * 60);
  const ap = hh >= 12 ? "PM" : "AM"; const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return mm ? `${h12}:${String(mm).padStart(2, "0")} ${ap}` : `${h12} ${ap}`;
}

function slopePerDay(pts) {                       // least squares of over vs time
  const n = pts.length; if (n < 3) return 0;
  const t0 = pts[0].t; let sx = 0, sy = 0, sxx = 0, sxy = 0;
  pts.forEach((p) => { const x = (p.t - t0) / DAY, y = p.over; sx += x; sy += y; sxx += x * x; sxy += x * y; });
  const d = n * sxx - sx * sx; return d === 0 ? 0 : (n * sxy - sx * sy) / d;
}

function hourPattern(out, ok) {                   // do the warm readings all land in one short window of the day?
  if (out.length < 3 || ok.length < 3) return null;
  const hrs = out.map((p) => { const d = new Date(p.t); return d.getHours() + d.getMinutes() / 60; }).sort((a, b) => a - b);
  let bestGap = -1, at = 0;
  for (let i = 0; i < hrs.length; i++) { const nxt = i === hrs.length - 1 ? hrs[0] + 24 : hrs[i + 1]; const gap = nxt - hrs[i]; if (gap > bestGap) { bestGap = gap; at = i; } }
  const width = 24 - bestGap; if (width > 3) return null;
  const start = hrs[(at + 1) % hrs.length], end = start + width;
  const inside = (h) => { const x = h < start ? h + 24 : h; return x >= start - 0.75 && x <= end + 0.75; };
  const clash = ok.some((p) => { const d = new Date(p.t); return inside(d.getHours() + d.getMinutes() / 60); });
  return clash ? null : { from: start % 24, to: end % 24 };
}

// hist: [{t, temp, target?, def?, alarm?}] oldest first. Pass undefined if history hasn't been loaded.
// units: pass US to get °F text no matter what the person picked (the AI snapshot does this).
export function analyzeCase({ hist, target, status, now = Date.now(), units }) {
  const d = (x) => dt(r1(x), units);
  const base = status === "crit" ? 50 : status === "warn" ? 25 : 0;
  if (!Array.isArray(hist)) return { tier: status === "ok" ? "ok" : "unknown", label: status === "ok" ? "IN RANGE" : "OUT OF RANGE", score: base, loaded: false, flags: {}, notes: [], checks: [], headline: status === "ok" ? "In range on the latest report." : "Out of range on the latest report. Open it for the history." };
  const all = hist.filter((p) => num(p.temp) !== null && plausible(p.temp)).sort((a, b) => a.t - b.t);
  if (!all.length) return { tier: "nodata", label: "NO READINGS", score: base, loaded: true, flags: {}, notes: [], checks: [], headline: "No readings saved yet. Import a report." };
  const lastAny = all[all.length - 1];
  const ageDays = (now - lastAny.t) / DAY;
  const pts = all.filter((p) => p.t >= now - 30 * DAY && p.def !== true).map((p) => ({ ...p, over: p.temp - (num(p.target) ?? target) }));
  const flags = { stale: ageDays >= 3, defrostNow: lastAny.def === true };
  if (!pts.length) return { tier: "nodata", label: "NO RECENT READINGS", score: base, loaded: true, flags, ageDays, notes: [], checks: [], headline: "No usable readings in the last 30 days." };

  const n = pts.length, last = pts[n - 1];
  const lastOut = last.over > WARN_OVER, lastCrit = last.over > CRIT_OVER;
  const w7 = pts.filter((p) => p.t >= now - 7 * DAY);
  const out7 = w7.filter((p) => p.over > WARN_OVER).length;
  let streak = 0; for (let i = n - 1; i >= 0 && pts[i].over > WARN_OVER; i--) streak++;
  const streakStart = streak ? pts[n - streak] : null;
  const streakDays = streak ? (last.t - streakStart.t) / DAY : 0;
  const streakPts = streak ? pts.slice(n - streak) : [];
  const worst = streak ? Math.max(...streakPts.map((p) => p.over)) : Math.max(...pts.map((p) => p.over));

  // trend over the last few readings (needs a day or more of spread)
  const tr = pts.filter((p) => p.t >= now - 14 * DAY).slice(-8);
  const span = tr.length ? (tr[tr.length - 1].t - tr[0].t) / DAY : 0;
  const slope = tr.length >= 4 && span >= 0.75 ? slopePerDay(tr) : 0;
  const delta = tr.length >= 2 ? tr[tr.length - 1].over - tr[0].over : 0;
  const rising = slope >= 0.75 && delta >= 1.5, falling = slope <= -0.75 && delta <= -1.5;
  const drifting = !lastOut && rising && n >= 4 && last.over > -2;

  // stuck sensor: the exact same number across many reports over several days
  const f14 = pts.filter((p) => p.t >= now - 14 * DAY);
  if (f14.length >= 6) { const t = f14.map((p) => p.temp); if (Math.max(...t) - Math.min(...t) <= 0.2 && (f14[f14.length - 1].t - f14[0].t) / DAY >= 2) flags.stuck = true; }
  if (last.over <= -8) flags.overcool = true;

  // time-of-day pattern
  const pattern = hourPattern(pts.filter((p) => p.over > WARN_OVER), pts.filter((p) => p.over <= WARN_OVER));

  // tier
  let tier;
  if (lastOut) {
    if (streak >= 3 || streakDays >= 2) tier = "sustained";
    else if (streak === 1 && n >= 2 && pts[n - 2].over <= WARN_OVER && out7 >= 3 && w7.length - out7 >= 1) tier = "intermittent";
    else if (streak === 1) tier = "new";
    else tier = out7 >= 3 && w7.length - out7 >= 1 ? "intermittent" : "persisting";
  } else {
    tier = out7 >= 2 && out7 / Math.max(1, w7.length) >= 0.3 ? "intermittent" : out7 >= 1 ? "recovered" : "ok";
  }

  // score (higher = look at it sooner)
  let score = 0;
  if (lastOut) score += (lastCrit ? 50 : 25) + Math.min(25, Math.max(0, last.over - WARN_OVER)) + Math.min(30, 4 * Math.min(streak, 5) + 2 * Math.min(streakDays, 5)) + (rising ? 5 : 0);
  else score += tier === "intermittent" ? 12 : tier === "recovered" ? 4 : 0;
  if (drifting) score += 8;
  if (flags.stuck) score += 15;
  if (flags.overcool) score += 6;

  const LABEL = { sustained: "SUSTAINED", persisting: "PERSISTING", new: "NEW", intermittent: "ON AND OFF", recovered: "RECOVERED", ok: "IN RANGE" };
  const dstr = (d) => (d < 1 ? "less than a day" : d < 1.5 ? "about a day" : `${Math.round(d)} days`);
  const spanTxt = (d) => (d < 1 ? "all within a day" : `spanning ${dstr(d)}`);
  const overTxt = `${d(last.over)} over setpoint`;
  let headline;
  if (tier === "sustained") headline = `Out of range on the last ${streak} report${streak > 1 ? "s" : ""}, ${spanTxt(streakDays)}. Worst ${d(worst)} over setpoint, latest ${overTxt}.`;
  else if (tier === "persisting") headline = `Out of range on the last ${streak} reports, ${spanTxt(streakDays)}. Latest ${overTxt}.`;
  else if (tier === "new") headline = n === 1 ? `Out of range (${overTxt}), but there's only one report on file, so I can't tell how long.` : `First report out of range (${overTxt}). The one before was fine. If the next report is fine it was likely a blip (door open, loading, defrost).`;
  else if (tier === "intermittent") headline = `On and off: out of range on ${out7} of ${w7.length} reports this week${lastOut ? `, and out now (${overTxt})` : ", in range now"}.`;
  else if (tier === "recovered") headline = `Was out of range recently (worst ${d(worst)} over), back in range on the latest report.`;
  else headline = "In range, with no out-of-range reports in the last week.";

  const notes = [];
  if (flags.defrostNow) notes.push("The latest report was taken during defrost, so I used the last reading outside defrost.");
  if (rising && lastOut) notes.push(`Getting worse: about +${d(slope)} per day.`);
  if (falling && lastOut) notes.push(`Improving: about ${d(slope)} per day, but still out of range.`);
  if (drifting) notes.push(`In range, but drifting up about ${d(slope)} per day. Worth a look before it alarms.`);
  if (pattern) notes.push(`It's only warm around ${fmtHour(pattern.from)} to ${fmtHour(pattern.to)}, and fine at other times. That points to something on a schedule (defrost, loading or deliveries) more than a failing part.`);
  if (flags.stuck) notes.push("The reading hasn't changed across many reports. The sensor may be stuck or disconnected, or the controller isn't updating this point.");
  if (flags.overcool) notes.push(`Running ${d(-last.over)} below setpoint. Product may be freezing, or the sensor is reading wrong.`);
  if (flags.stale) notes.push(`Last report was ${Math.round(ageDays)} days ago. Import a fresh one to confirm where it stands.`);

  return { tier, label: LABEL[tier], score, loaded: true, headline, notes, checks: [], flags, pattern, trend: rising ? "rising" : falling ? "falling" : "flat", slope: r1(slope), drifting,
    lastOver: r1(last.over), worst: r1(worst), streak, streakDays: r1(streakDays), out7, n7: w7.length, n, ageDays: r1(ageDays), lastAt: last.t };
}

// Cases sharing a circuit (same system number) or a whole rack going bad together usually share a cause. Uses current status only.
export function groupFindings(rack) {
  const cases = rack.cases || [];
  const out = new Set(cases.filter((c) => c.status !== "ok").map((c) => c.id));
  const res = { rackWide: null, circuits: [], byCase: {} };
  const bySys = {};
  cases.forEach((c) => { (bySys[c.sys || "1"] ||= []).push(c); });
  Object.entries(bySys).forEach(([sys, list]) => {
    if (list.length >= 2 && list.every((c) => out.has(c.id))) { res.circuits.push({ sys, ids: list.map((c) => c.id) }); list.forEach((c) => { res.byCase[c.id] = { ...(res.byCase[c.id] || {}), circuit: { sys, n: list.length } }; }); }
  });
  const sysOut = new Set(cases.filter((c) => out.has(c.id)).map((c) => c.sys || "1"));
  if (cases.length >= 4 && out.size >= Math.max(3, Math.ceil(cases.length / 2)) && sysOut.size >= 2) {
    res.rackWide = { rack: rack.id, out: out.size, total: cases.length };
    cases.forEach((c) => { if (out.has(c.id)) res.byCase[c.id] = { ...(res.byCase[c.id] || {}), rack: res.rackWide }; });
  }
  return res;
}

// Short, general things to check, most likely first. Suggestions for a tech to confirm, not a diagnosis.
export function checksFor(a, grp) {
  const c = [];
  if (grp?.rack) c.push(`${grp.rack.out} of ${grp.rack.total} cases on rack ${grp.rack.rack} are out. Start at the rack: suction pressure against its setpoint, compressors running or tripped, condenser fans and coil, refrigerant level.`);
  else if (grp?.circuit) c.push(`All ${grp.circuit.n} cases on system ${grp.circuit.sys} are out. Look at what they share: liquid line solenoid, TXV or EPR, suction line, defrost clock.`);
  if (!a || !a.loaded) return c.slice(0, 4);
  const hot = a.tier === "sustained" || a.tier === "persisting" || a.tier === "new";
  if (a.flags?.stuck) c.push("Check the case probe and its wiring. Compare against a handheld thermometer.");
  if (a.pattern) c.push("Look at the defrost schedule and termination for that time of day, plus delivery and stocking times.");
  if (hot && !grp?.rack && !grp?.circuit) {
    if (a.tier === "new") c.push("Check for the simple things first: door or lid left open, recent stocking, case in defrost.");
    else c.push("Only this case is out. Check evaporator fans, ice on the coil (defrost termination or heater), TXV or superheat, and door gaskets and case load.");
  }
  if (a.trend === "rising" && hot) c.push("It's getting worse over time, which often means ice building up, a fan going, or low charge developing.");
  if (a.drifting) c.push("Early warning only. Check coil and fans before it crosses into alarm.");
  if (a.flags?.overcool) c.push("Check the EPR setting, the case sensor and whether a solenoid is sticking open.");
  if (a.tier === "intermittent" && !a.pattern) c.push("Comes and goes with no clear time of day. Watch the next few reports, and check door seals and loading habits.");
  return c.slice(0, 4);
}

import { supabase } from "./supabase.js";

export const statusFor = (cur, target) => (cur > target + 6 ? "crit" : cur > target + 2 ? "warn" : "ok");

// Load everything the signed-in user owns and shape it the way the screens expect.
export async function loadStores() {
  const [s, r, c, u, rd] = await Promise.all([
    supabase.from("stores").select("*").order("created_at"),
    supabase.from("racks").select("*").order("code"),
    supabase.from("cases").select("*").order("code"),
    supabase.from("rtus").select("*").order("code"),
    supabase.from("readings").select("case_id,recorded_at,temp_f").gte("recorded_at", new Date(Date.now() - 90 * 86400000).toISOString()).order("recorded_at").limit(50000),
  ]);
  const bad = [s, r, c, u, rd].find((x) => x.error);
  if (bad) throw bad.error;

  const hist = {};
  (rd.data || []).forEach((p) => {
    (hist[p.case_id] ||= []).push({ t: new Date(p.recorded_at).getTime(), temp: Number(p.temp_f) });
  });

  const casesByRack = {};
  (c.data || []).forEach((x) => {
    const h = hist[x.id] || [];
    const cur = x.cur_temp != null ? Number(x.cur_temp) : h.length ? h[h.length - 1].temp : 0;
    (casesByRack[x.rack_id] ||= []).push({
      id: x.code, dbId: x.id, name: x.name, sys: x.sys, ctrlModel: x.controller_model || "", defrost: x.defrost || "", target: Number(x.target), band: 6,
      status: x.status, cur, kind: "circuit", model: x.model, serial: x.serial, refrig: x.refrigerant,
      location: x.location, pmDate: x.pm_date || "—", parts: x.parts || {},
      summary: x.summary || "No notes yet.",
      remark: x.remark || "No analysis yet. Pumpdown learns each case as you import more readings.",
      photos: [], history: h,
    });
  });

  const racksByStore = {};
  (r.data || []).forEach((x) => {
    (racksByStore[x.store_id] ||= []).push({
      id: x.code, dbId: x.id, name: x.name || `Rack ${x.code}`, comps: x.comps || [], systems: x.systems || [],
      suction: x.suction, condenser: x.condenser, cases: casesByRack[x.id] || [],
    });
  });

  const rtusByStore = {};
  (u.data || []).forEach((x) => {
    (rtusByStore[x.store_id] ||= []).push({
      id: x.code, dbId: x.id, kind: "rtu", name: x.name, type: x.unit_type, model: x.model, serial: x.serial,
      location: x.location, status: x.status, note: x.note, photos: [], pmDate: x.pm_date || "—", parts: x.parts || {},
    });
  });

  return (s.data || []).map((x) => ({
    id: x.id, number: x.number, name: x.name, address: x.address, phone: x.phone, controller: x.controller || "",
    overnight: 0, racks: racksByStore[x.id] || [], rtus: rtusByStore[x.id] || [],
  }));
}

export async function addStore({ name, number, address, phone, controller }) {
  const { data, error } = await supabase
    .from("stores")
    .insert({ name: name.trim(), number: (number || "").trim(), address: (address || "").trim(), phone: (phone || "").trim(), controller })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteStore(id) {
  const { error } = await supabase.from("stores").delete().eq("id", id);
  if (error) throw error;
}

// rows: [{ group, sys, id, name, cur, target, model, defrost, alarm }]
// group = rack, sys = system, id = full case ID. info = { racks: { A: {suction, condenser} } }
export async function importReadings(storeId, rows, info = {}) {
  const recordedAt = (info.recordedAt || new Date()).toISOString();
  const byId = new Map();
  rows.forEach((r) => byId.set(`${r.group}|${r.id}`, r)); // last one wins if a case repeats
  const list = [...byId.values()];
  const groups = [...new Set(list.map((r) => r.group))];

  const [exR, exC] = await Promise.all([
    supabase.from("racks").select("id,code,suction,condenser").eq("store_id", storeId),
    supabase.from("cases").select("id,rack_id,code,name,controller_model,defrost").eq("store_id", storeId),
  ]);
  if (exR.error) throw exR.error;
  if (exC.error) throw exC.error;
  const oldRack = Object.fromEntries((exR.data || []).map((x) => [x.code, x]));

  const { data: racks, error: e1 } = await supabase
    .from("racks")
    .upsert(
      groups.map((g) => ({
        store_id: storeId, code: g, name: g === "UNGROUPED" ? "Ungrouped" : `Rack ${g}`,
        suction: info.racks?.[g]?.suction || oldRack[g]?.suction || "—",
        condenser: info.racks?.[g]?.condenser || oldRack[g]?.condenser || "—",
      })),
      { onConflict: "store_id,code" }
    )
    .select("id,code");
  if (e1) throw e1;
  const rackId = Object.fromEntries(racks.map((x) => [x.code, x.id]));
  const oldCase = {};
  (exC.data || []).forEach((x) => { oldCase[`${x.rack_id}|${x.code}`] = x; });

  const caseRows = list.map((r) => {
    const o = oldCase[`${rackId[r.group]}|${r.id}`];
    // a case in defrost reads warm on purpose, so don't flag it
    const st = r.defrost === "On" ? "ok" : statusFor(r.cur, r.target);
    return {
      store_id: storeId, rack_id: rackId[r.group], code: r.id, name: r.name || o?.name || "", sys: r.sys || "1",
      target: r.target, cur_temp: r.cur, status: st,
      controller_model: r.model || o?.controller_model || "", defrost: r.defrost || "",
    };
  });
  const { data: cases, error: e2 } = await supabase.from("cases").upsert(caseRows, { onConflict: "rack_id,code" }).select("id,rack_id,code");
  if (e2) throw e2;
  const caseId = {};
  cases.forEach((x) => { caseId[`${x.rack_id}|${x.code}`] = x.id; });

  const { error: e3 } = await supabase.from("readings").insert(
    list.map((r) => ({ case_id: caseId[`${rackId[r.group]}|${r.id}`], temp_f: r.cur, target_f: r.target, recorded_at: recordedAt }))
  );
  if (e3) throw e3;

  // Each report is a fresh snapshot: close out old active alarms, raise the current ones.
  await supabase.from("alarms").update({ state: "cleared" }).eq("store_id", storeId).eq("state", "active");
  const alarms = [];
  caseRows.forEach((c, i) => {
    const r = list[i];
    const over = Math.round((r.cur - r.target) * 10) / 10;
    if (r.alarm) alarms.push({ store_id: storeId, rack_code: r.group, case_code: r.id, severity: "crit", message: `${r.id} ${c.name} — controller alarm active (${r.cur}° vs ${r.target}° setpoint)` });
    else if (c.status === "crit" || c.status === "warn") alarms.push({ store_id: storeId, rack_code: r.group, case_code: r.id, severity: c.status, message: `${r.id} ${c.name} — ${r.cur}° vs ${r.target}° setpoint (${over}° over)` });
  });
  if (alarms.length) {
    const { error: e4 } = await supabase.from("alarms").insert(alarms.map((a) => ({ ...a, state: "active", acked: false, created_at: recordedAt })));
    if (e4) throw e4;
  }
  return { cases: list.length, racks: groups.length, alarms: alarms.length };
}

// Alarm-history file: stored as cleared history so repeat offenders show up.
export async function importAlarms(storeId, list) {
  const rows = list.map((a) => ({
    store_id: storeId, rack_code: a.group || "", case_code: a.id || "", message: a.message, severity: a.severity,
    state: "cleared", acked: true, created_at: (a.time || new Date()).toISOString(),
  }));
  if (!rows.length) return 0;
  const { error } = await supabase.from("alarms").insert(rows);
  if (error) throw error;
  return rows.length;
}

export async function loadAlarms(stores) {
  const { data, error } = await supabase.from("alarms").select("*").order("created_at", { ascending: false }).limit(500);
  if (error) throw error;
  const names = Object.fromEntries(stores.map((s) => [s.id, s.name]));
  return (data || []).map((a) => ({
    id: a.id, storeId: a.store_id, rackId: a.rack_code, caseId: a.case_code, store: names[a.store_id] || "Store",
    text: a.message, at: new Date(a.created_at).getTime(),
    time: new Date(a.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }),
    sev: a.severity, state: a.state, ack: a.acked,
  }));
}

export async function ackAlarm(id) {
  await supabase.from("alarms").update({ acked: true }).eq("id", id);
}

export async function updateCase(dbId, f) {
  const patch = {
    model: (f.model || "").trim(), serial: (f.serial || "").trim(), refrigerant: (f.refrig || "").trim(),
    pm_date: /^\d{4}-\d{2}-\d{2}$/.test((f.pmDate || "").trim()) ? f.pmDate.trim() : null,
  };
  const { error } = await supabase.from("cases").update(patch).eq("id", dbId);
  if (error) throw error;
}

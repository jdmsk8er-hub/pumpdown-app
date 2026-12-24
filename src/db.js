import { supabase } from "./supabase.js";

export const statusFor = (cur, target) => (cur > target + 6 ? "crit" : cur > target + 2 ? "warn" : "ok");

// The API returns at most 1000 rows per request, so page through big tables.
async function fetchAll(make) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

// Load every store this person can see (their own + their team's) and shape it for the screens.
export async function loadStores() {
  const [sRes, racks, cases, rtus, repRes] = await Promise.all([
    supabase.from("stores").select("*").order("created_at"),
    fetchAll(() => supabase.from("racks").select("*").order("id")),
    fetchAll(() => supabase.from("cases").select("*").order("id")),
    fetchAll(() => supabase.from("rtus").select("*").order("id")),
    supabase.rpc("reading_counts"),   // how many reports each location has (v7); if it's missing we just don't know
  ]);
  if (sRes.error) throw sRes.error;
  const repBy = {};
  if (!repRes.error) (repRes.data || []).forEach((r) => { repBy[r.store_id] = { reports: Number(r.reports) || 0, lastAt: r.last_at }; });

  const casesByRack = {};
  cases.forEach((x) => {
    (casesByRack[x.rack_id] ||= []).push({
      id: x.code, dbId: x.id, name: x.name, sys: x.sys, ctrlModel: x.controller_model || "", defrost: x.defrost || "",
      target: Number(x.target), band: 6, status: x.status, cur: x.cur_temp != null ? Number(x.cur_temp) : 0,
      kind: "circuit", model: x.model, serial: x.serial, refrig: x.refrigerant, location: x.location,
      pmDate: x.pm_date || "—", parts: x.parts || {},
      summary: x.summary || "No notes yet.",
      remark: x.remark || "No analysis yet. Import more readings to see a trend.",
      photos: [], history: [],
    });
  });
  Object.values(casesByRack).forEach((l) => l.sort((p, q) => p.id.localeCompare(q.id, undefined, { numeric: true })));

  const racksByStore = {};
  racks.forEach((x) => {
    (racksByStore[x.store_id] ||= []).push({
      id: x.code, dbId: x.id, refrigerant: x.refrigerant || "", name: x.name || `Rack ${x.code}`, comps: x.comps || [], systems: x.systems || [],
      suction: x.suction, condenser: x.condenser, cases: casesByRack[x.id] || [],
    });
  });
  Object.values(racksByStore).forEach((l) => l.sort((p, q) => p.id.localeCompare(q.id, undefined, { numeric: true })));

  const rtusByStore = {};
  rtus.forEach((x) => {
    (rtusByStore[x.store_id] ||= []).push({
      id: x.code, dbId: x.id, kind: "rtu", name: x.name, type: x.unit_type, model: x.model, serial: x.serial,
      location: x.location, status: x.status, note: x.note, photos: [], pmDate: x.pm_date || "—", parts: x.parts || {},
    });
  });

  return (sRes.data || []).map((x) => ({
    id: x.id, ownerId: x.owner_id, number: x.number, name: x.name, address: x.address, phone: x.phone,
    controller: x.controller || "",
    reports: repRes.error ? null : (repBy[x.id]?.reports ?? 0), lastReportAt: repBy[x.id]?.lastAt || null, overnight: 0, racks: racksByStore[x.id] || [], rtus: rtusByStore[x.id] || [],
  }));
}

// Readings are loaded per rack when you open a case (last 90 days).
export async function loadHistory(ids) {
  const out = Object.fromEntries(ids.map((i) => [i, []]));
  if (!ids.length) return out;
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  let rows;
  try { rows = await fetchAll(() => supabase.from("readings").select("case_id,recorded_at,temp_f,target_f,defrost,alarm").in("case_id", ids).gte("recorded_at", since).order("id")); }
  catch (e) { rows = await fetchAll(() => supabase.from("readings").select("case_id,recorded_at,temp_f").in("case_id", ids).gte("recorded_at", since).order("id")); }
  rows.forEach((p) => out[p.case_id].push({ t: new Date(p.recorded_at).getTime(), temp: Number(p.temp_f), target: p.target_f != null ? Number(p.target_f) : undefined, def: p.defrost === true, alarm: p.alarm === true }));
  Object.values(out).forEach((l) => l.sort((p, q) => p.t - q.t));
  return out;
}

export async function addStore({ name, number, address, phone, controller, ownerId }) {
  const { data, error } = await supabase
    .from("stores")
    .insert({ owner_id: ownerId || undefined, name: name.trim(), number: (number || "").trim(), address: (address || "").trim(), phone: (phone || "").trim(), controller })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateStore(id, f) {
  const { error } = await supabase.from("stores").update({
    name: (f.name || "").trim(), number: (f.number || "").trim(), address: (f.address || "").trim(),
    phone: (f.phone || "").trim(), ...(f.controller !== undefined ? { controller: f.controller || "" } : {}),
  }).eq("id", id);
  if (error) throw error;
}

export async function deleteStore(id) {
  const { error } = await supabase.from("stores").delete().eq("id", id);
  if (error) throw error;
}

// ---- Recently deleted: the database keeps a full copy for 30 days (migration v16) ----
export async function loadDeleted() {
  const { data, error } = await supabase.rpc("recently_deleted");
  if (error) throw error;
  return (data || []).map((d) => ({ id: d.id, name: d.name, number: d.number, circuits: Number(d.circuits) || 0, byId: d.deleted_by, byName: d.deleted_by_name, deletedAt: new Date(d.deleted_at).getTime(), expiresAt: new Date(d.expires_at).getTime() }));
}
export async function restoreLocation(id) {
  const { error } = await supabase.rpc("restore_location", { p_id: id });
  if (error) throw error;
}
export async function deleteForever(id) {
  const { error } = await supabase.rpc("delete_location_forever", { p_id: id });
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

  const plain = list.map((r) => ({ case_id: caseId[`${rackId[r.group]}|${r.id}`], temp_f: r.cur, target_f: r.target, recorded_at: recordedAt }));
  // v25 also keeps the controller's defrost / alarm flags per reading, so a warm reading taken in defrost never counts against a case.
  // If the v15 SQL hasn't been run yet, fall back to the plain insert so imports keep working.
  const flagged = plain.map((row, i) => ({ ...row, defrost: list[i].defrost === "On" ? true : list[i].defrost === "Off" ? false : null, alarm: typeof list[i].alarm === "boolean" ? list[i].alarm : null }));
  let { error: e3 } = await supabase.from("readings").insert(flagged);
  if (e3 && /defrost|alarm|column|schema cache/i.test(e3.message || "")) ({ error: e3 } = await supabase.from("readings").insert(plain));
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
  await supabase.rpc("log_event", { p_store: storeId, p_summary: `Imported ${info.file || "a report"}: ${list.length} cases in ${groups.length} rack(s)` });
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
export async function ackAlarms(ids) {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from("alarms").update({ acked: true }).in("id", ids.slice(i, i + 100));
    if (error) throw error;
  }
}
export async function deleteAlarms(ids) {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from("alarms").delete().in("id", ids.slice(i, i + 100));
    if (error) throw error;
  }
}

// ---- Recent notes from teammates (the bell). Your own notes never show here. ----
// ack/hidden are kept per person in note_reads (v12); "hidden" only removes it from YOUR bell, the note stays on the case.
export async function loadRecentNotes(stores, myId) {
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const { data, error } = await supabase.from("case_updates").select("id,store_id,unit_kind,unit_id,author_id,body,photo_path,created_at")
    .neq("author_id", myId).gte("created_at", since).order("created_at", { ascending: false }).limit(60);
  if (error) throw error;
  const rows = data || [];
  if (!rows.length) return [];
  const { data: st } = await supabase.from("note_reads").select("update_id,state").in("update_id", rows.map((r) => r.id));
  const stateOf = Object.fromEntries((st || []).map((x) => [x.update_id, x.state]));
  const units = {};
  stores.forEach((s) => {
    (s.racks || []).forEach((r) => (r.cases || []).forEach((c) => { units[c.dbId] = { label: c.id, node: { screen: "case", storeId: s.id, rackId: r.id, caseId: c.id }, store: s.name }; }));
    (s.rtus || []).forEach((u) => { units[u.dbId] = { label: u.name || u.id, node: { screen: "rtu", storeId: s.id, rtuId: u.id }, store: s.name }; });
  });
  return rows.filter((r) => stateOf[r.id] !== "hidden" && units[r.unit_id]).map((r) => {
    const u = units[r.unit_id];
    return { id: r.id, authorId: r.author_id, text: r.body || "", photo: !!r.photo_path, store: u.store, unit: u.label, target: u.node,
      at: new Date(r.created_at).getTime(), time: new Date(r.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }), ack: stateOf[r.id] === "ack" };
  });
}
export async function setNoteStates(ids, state) {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from("note_reads").upsert(ids.slice(i, i + 100).map((id) => ({ update_id: id, state })), { onConflict: "user_id,update_id" });
    if (error) throw error;
  }
}

export async function updateCase(dbId, f) {
  const patch = {
    model: (f.model || "").trim(), serial: (f.serial || "").trim(), refrigerant: (f.refrig || "").trim(),
    pm_date: /^\d{4}-\d{2}-\d{2}$/.test((f.pmDate || "").trim()) ? f.pmDate.trim() : null,
  };
  const { error } = await supabase.from("cases").update(patch).eq("id", dbId);
  if (error) throw error;
}

// ── team, invites, notes, activity ──────────────────────────────────────────────────────
export async function loadTeam() {
  const { data, error } = await supabase.rpc("my_team");
  if (error) throw error;
  return data || [];
}

export async function loadInvites() {
  const { data, error } = await supabase.from("invites").select("*").order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  return (data || []).map((i) => ({ id: i.id, code: i.code, role: i.role, label: i.label, used: !!i.used_by, expired: new Date(i.expires_at) < new Date(), inviterId: i.inviter_id, underId: i.under_id || null, sentTo: i.sent_to || "" }));
}

export async function createInvite(role, label, under) {
  const { data, error } = await supabase.rpc("create_invite", { invite_role: role, invite_label: label || "", p_under: under || null });
  if (error) throw error;
  return data;
}

export async function moveMember(member, newParent) {
  const { error } = await supabase.rpc("move_member", { p_member: member, p_new_parent: newParent });
  if (error) throw error;
}

// ── billing (Stripe) ─────────────────────────────────────────────────────────────────
// 'beta' = no-card trial and promo codes; 'stripe' = card-required trial through Stripe
export async function billingMode() {
  const { data, error } = await supabase.rpc("billing_mode");
  return error ? "beta" : data || "beta";
}

// action: checkout {plan} | topup | portal | change_plan {plan} | seats {qty} | process_queue
export async function billingCall(action, extra = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  let res;
  try {
    res = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token || ""}` }, body: JSON.stringify({ action, ...extra }) });
  } catch (e) { throw new Error("Couldn't reach billing. Check your connection and try again."); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(j.error || "Billing hit a problem. Try again."); e.reason = j.reason; throw e; }
  return j;
}

export async function revokeInvite(code) {
  const { error } = await supabase.rpc("revoke_invite", { invite_code: code });
  if (error) throw error;
}

// ── joining a team with an existing account ────────────────────────────────────────────
export async function joinPreview(code) {
  const { data, error } = await supabase.rpc("join_preview", { p_code: code });
  if (error) throw error;
  return data;
}
export async function joinTeam(code) {
  const { data, error } = await supabase.rpc("join_team", { p_code: code });
  if (error) throw error;
  return data; // { status: "joined" | "pending", over? }
}
export async function myJoinRequest() {
  const { data, error } = await supabase.rpc("my_join_request");
  if (error) throw error;
  return data || null;
}
export async function checkJoinRequest(id) {
  const { data, error } = await supabase.rpc("check_join_request", { p_id: id });
  if (error) throw error;
  return data; // { status: "joined" | "pending" | "blocked" | "none" }
}
export async function cancelJoinRequest() {
  const { error } = await supabase.rpc("cancel_join_request");
  if (error) throw error;
}
export async function loadJoinRequests() {
  const { data, error } = await supabase.rpc("team_join_requests");
  if (error) throw error;
  return data || [];
}
export async function declineJoinRequest(id) {
  const { error } = await supabase.rpc("decline_join_request", { p_id: id });
  if (error) throw error;
}
export async function requestSpace(id) {
  const { error } = await supabase.rpc("request_space", { p_id: id });
  if (error) throw error;
}
export async function removeMember(memberId, keepLocations) {
  const { error } = await supabase.rpc("remove_member", { p_member: memberId, p_keep: !!keepLocations });
  if (error) throw error;
}
export async function leaveTeam() {
  const { error } = await supabase.rpc("leave_team");
  if (error) throw error;
}

export async function loadNotes(storeId) {
  const { data, error } = await supabase.from("notes").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  return (data || []).map((n) => ({ id: n.id, authorId: n.author_id, body: n.body, at: new Date(n.created_at).getTime() }));
}

export async function addNote(storeId, body) {
  const { error } = await supabase.from("notes").insert({ store_id: storeId, body: body.trim() });
  if (error) throw error;
}

export async function deleteNote(id) {
  const { error } = await supabase.from("notes").delete().eq("id", id);
  if (error) throw error;
}

export async function loadAudit(storeId, limit = 50) {
  let q = supabase.from("audit_log").select("id,at,actor_id,store_id,summary,action").order("at", { ascending: false }).limit(limit);
  if (storeId) q = q.eq("store_id", storeId);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []).map((a) => ({ id: a.id, at: new Date(a.at).getTime(), actorId: a.actor_id, storeId: a.store_id, summary: a.summary, action: a.action }));
}

// AI assistant allowance (shared by the whole team). Returns null if unavailable.
export async function loadAiStatus() {
  const { data, error } = await supabase.rpc("ai_status");
  return error ? null : data;
}

// Circuits used by the whole team vs the package limit (v7). Null if the migration isn't there yet.
export async function loadCircuitStatus() {
  const { data, error } = await supabase.rpc("circuit_status");
  return error ? null : data;
}

export async function updateRack(id, f) {
  const { error } = await supabase.from("racks").update({ refrigerant: (f.refrigerant || "").trim() || null }).eq("id", id);
  if (error) throw error;
}

// ---- Updates: notes and photos on a case or RTU ----
const PHOTO_BUCKET = "case-photos";

async function shrinkPhoto(file) {
  // phones take 4-12 MB photos; shrink to about 1600px JPEG (usually 200-500 KB) before uploading
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error("Couldn't read that photo. Try a JPG or PNG.")); i.src = url; });
    const max = 1600, scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob) throw new Error("Couldn't prepare that photo.");
    return blob;
  } finally { URL.revokeObjectURL(url); }
}

export async function loadUpdates(unitId) {
  const { data, error } = await supabase.from("case_updates").select("*").eq("unit_id", unitId).order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  const rows = (data || []).map((u) => ({ id: u.id, storeId: u.store_id, authorId: u.author_id, body: u.body || "", photoPath: u.photo_path || null, at: new Date(u.created_at).getTime(), url: null }));
  const paths = rows.map((r) => r.photoPath).filter(Boolean);
  if (paths.length) {
    const { data: signed } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
    const byPath = Object.fromEntries((signed || []).filter((x) => x?.signedUrl).map((x) => [x.path, x.signedUrl]));
    rows.forEach((r) => { if (r.photoPath) r.url = byPath[r.photoPath] || null; });
  }
  return rows;
}

// All notes and photos for one location since a time. Used by "since your last visit" and the service summary.
export async function loadStoreUpdates(storeId, sinceMs) {
  const since = new Date(sinceMs).toISOString();
  const { data, error } = await supabase.from("case_updates").select("id,store_id,unit_id,author_id,body,photo_path,created_at").eq("store_id", storeId).gte("created_at", since).order("created_at", { ascending: false }).limit(80);
  if (error) throw error;
  return (data || []).map((u) => ({ id: u.id, storeId: u.store_id, unitId: u.unit_id, authorId: u.author_id, body: u.body || "", hasPhoto: !!u.photo_path, at: new Date(u.created_at).getTime() }));
}

export async function addUpdate({ storeId, kind, unitId, body, file }) {
  let path = null;
  if (file) {
    const blob = await shrinkPhoto(file);
    path = `${storeId}/${unitId}/${crypto.randomUUID()}.jpg`;
    const { error: ue } = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
    if (ue) throw new Error(ue.message || "Couldn't upload the photo.");
  }
  const { error } = await supabase.from("case_updates").insert({ store_id: storeId, unit_kind: kind, unit_id: unitId, body: (body || "").trim(), photo_path: path });
  if (error) {
    if (path) await supabase.storage.from(PHOTO_BUCKET).remove([path]);   // don't leave an orphan file behind
    throw error;
  }
}

export async function deleteUpdate(u) {
  if (u.photoPath) {
    const { error: re } = await supabase.storage.from(PHOTO_BUCKET).remove([u.photoPath]);   // file first, while the row still proves it's yours
    if (re) throw re;
  }
  const { error } = await supabase.from("case_updates").delete().eq("id", u.id);
  if (error) throw error;
}

// ---- Email an invite (server function; the email key never reaches the browser) ----
export async function sendInviteEmail(code, email) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch("/api/send-invite", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token || ""}` }, body: JSON.stringify({ code, email }) });
    const j = await res.json().catch(() => null);
    if (res.ok && j?.ok) return { ok: true };
    if (j?.error === "not_configured") return { ok: false, message: "Email sending isn't set up yet. Copy the link or text it instead." };
    return { ok: false, message: j?.message || "Couldn't send that email. Copy the link and send it yourself." };
  } catch (e) { return { ok: false, message: "Couldn't reach the server. Check your connection and try again." }; }
}

// Remembers which link brought someone here (?src=tiktok, ?src=ig ...) for up to 30 days and counts one visit per browser session.
// Nothing is remembered or counted when the browser sends Global Privacy Control or Do Not Track.
const clean = (s) => String(s || "").toLowerCase().trim().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
const KEEP_MS = 30 * 86400000;
export function optedOut() { try { return navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || window.doNotTrack === "1"; } catch (e) { return false; } }
function forget() { try { localStorage.removeItem("pd_src"); localStorage.removeItem("pd_src_at"); } catch (e) {} }

export function getSrc() {
  try {
    if (optedOut()) { forget(); return ""; }
    const at = Number(localStorage.getItem("pd_src_at")) || 0;
    if (Date.now() - at > KEEP_MS) { forget(); return ""; }
    return localStorage.getItem("pd_src") || "";
  } catch (e) { return ""; }
}
export function readSrc() {
  try {
    const u = new URL(window.location.href);
    const q = clean(u.searchParams.get("src"));
    if (u.searchParams.has("src")) {
      u.searchParams.delete("src");
      window.history.replaceState({}, "", u.pathname + (u.search || "") + u.hash);
    }
    if (q && !optedOut()) { localStorage.setItem("pd_src", q); localStorage.setItem("pd_src_at", String(Date.now())); }
  } catch (e) {}
  return getSrc();
}

export function logAppVisit(supabase) {
  try {
    const src = readSrc();
    if (optedOut() || sessionStorage.getItem("pd_visit")) return;
    sessionStorage.setItem("pd_visit", "1");
    Promise.resolve(supabase.rpc("log_visit", { p_src: src || "direct", p_kind: "app" })).catch(() => {});
  } catch (e) {}
}

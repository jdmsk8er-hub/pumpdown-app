// Remembers which link brought someone here (?src=tiktok, ?src=ig ...) and counts one visit per browser session.
const clean = (s) => String(s || "").toLowerCase().trim().replace(/[^a-z0-9_-]/g, "").slice(0, 24);

export function readSrc() {
  let s = "";
  try {
    const u = new URL(window.location.href);
    const q = clean(u.searchParams.get("src"));
    if (q) {
      localStorage.setItem("pd_src", q);
      u.searchParams.delete("src");
      window.history.replaceState({}, "", u.pathname + (u.search || "") + u.hash);
    }
    s = localStorage.getItem("pd_src") || "";
  } catch (e) {}
  return s;
}
export function getSrc() { try { return localStorage.getItem("pd_src") || ""; } catch (e) { return ""; } }

export function logAppVisit(supabase) {
  try {
    if (sessionStorage.getItem("pd_visit")) return;
    sessionStorage.setItem("pd_visit", "1");
    Promise.resolve(supabase.rpc("log_visit", { p_src: readSrc() || "direct", p_kind: "app" })).catch(() => {});
  } catch (e) {}
}

// Supabase helpers for the billing functions.
// SUPABASE_SERVICE_ROLE_KEY lives only in Netlify's environment. It can change billing fields, so it is only
// ever used here, behind a verified sign-in (checkout/portal) or a verified Stripe signature (webhook).
const SB_URL = process.env.SUPABASE_URL || "https://lxahghuodkjcatgjblvj.supabase.co";
const ANON = process.env.SUPABASE_ANON_KEY || "sb_publishable_IiHTb64Oe5z5ptY7HekWmA_WYRxbDqt";

export const APP_URL = () => (process.env.APP_URL || "https://app.pumpdownrefrigeration.net").replace(/\/$/, "");

export async function userFromToken(token) {
  if (!token) return null;
  const res = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const u = await res.json().catch(() => null);
  return u?.id ? { id: u.id, email: u.email || "" } : null;
}

export async function svcRpc(name, args) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) { const e = new Error("not_configured"); e.code = "not_configured"; throw e; }
  const headers = { "Content-Type": "application/json", apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;   // old-style JWT keys need this; new secret keys don't
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(args || {}), signal: AbortSignal.timeout(10000) });
  const txt = await res.text(); let body = null; try { body = txt ? JSON.parse(txt) : null; } catch {}
  if (!res.ok) { const e = new Error(body?.message || `db ${res.status}`); e.code = "db"; throw e; }
  return body;
}

// Deletes photo files (paths inside the private case-photos bucket). Files that are already gone are not an error.
export async function deletePhotos(paths) {
  if (!paths.length) return;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) { const e = new Error("not_configured"); e.code = "not_configured"; throw e; }
  const headers = { "Content-Type": "application/json", apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${SB_URL}/storage/v1/object/case-photos`, { method: "DELETE", headers, body: JSON.stringify({ prefixes: paths }), signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`storage ${res.status}`);
}

export async function anonRpc(name, args) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: ANON }, body: JSON.stringify(args || {}), signal: AbortSignal.timeout(8000) });
  const txt = await res.text(); let body = null; try { body = txt ? JSON.parse(txt) : null; } catch {}
  if (!res.ok) throw new Error(body?.message || `db ${res.status}`);
  return body;
}

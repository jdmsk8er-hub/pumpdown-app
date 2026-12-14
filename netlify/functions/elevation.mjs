// Pumpdown - elevation from a street address.
// Address -> coordinates (US Census geocoder, then OpenStreetMap Nominatim as a backup)
// Coordinates -> elevation in feet (USGS, then Open-Meteo as a backup).
// Only signed-in users can call it, and the address is only used for this one lookup.
const SB_URL = process.env.SUPABASE_URL || "https://lxahghuodkjcatgjblvj.supabase.co";
const SB_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_IiHTb64Oe5z5ptY7HekWmA_WYRxbDqt";
const UA = "PumpdownRefrigeration/1.0 (https://pumpdownrefrigeration.net)";

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const get = async (url) => {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error("http " + res.status);
  return res.json();
};

async function geocode(address) {
  try {
    const j = await get(`https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(address)}&benchmark=Public_AR_Current&format=json`);
    const m = j?.result?.addressMatches?.[0];
    if (m?.coordinates && Number.isFinite(+m.coordinates.x) && Number.isFinite(+m.coordinates.y)) return { lat: +m.coordinates.y, lon: +m.coordinates.x, place: m.matchedAddress || address };
  } catch (e) { /* fall through to the backup */ }
  try {
    const j = await get(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=1`);
    const m = Array.isArray(j) ? j[0] : null;
    if (m && Number.isFinite(+m.lat) && Number.isFinite(+m.lon)) return { lat: +m.lat, lon: +m.lon, place: m.display_name || address };
  } catch (e) { /* no luck */ }
  return null;
}

async function elevationFt(lat, lon) {
  try {
    const j = await get(`https://epqs.nationalmap.gov/v1/json?x=${lon}&y=${lat}&units=Feet&wkt=&includeDate=false`);
    const v = Number(j?.value);
    if (Number.isFinite(v) && v > -500 && v < 15000) return Math.round(v);
  } catch (e) { /* fall through to the backup */ }
  try {
    const j = await get(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`);
    const m = Number(Array.isArray(j?.elevation) ? j.elevation[0] : j?.elevation);
    if (Number.isFinite(m)) { const ft = Math.round(m * 3.28084); if (ft > -500 && ft < 15000) return ft; }
  } catch (e) { /* no luck */ }
  return null;
}

async function signedIn(token) {
  try {
    const res = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch (e) { return false; }
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || !(await signedIn(token))) return json({ error: "auth" }, 401);
  let body; try { body = await req.json(); } catch (e) { return json({ ok: false, reason: "bad_request" }, 400); }
  const address = typeof body?.address === "string" ? body.address.trim().slice(0, 200) : "";
  if (address.length < 6) return json({ ok: false, reason: "no_address" });
  const g = await geocode(address);
  if (!g) return json({ ok: false, reason: "not_found" });
  const ft = await elevationFt(g.lat, g.lon);
  if (ft == null) return json({ ok: false, reason: "no_elevation" });
  return json({ ok: true, elevation_ft: ft, place: g.place });
};

export const config = { path: "/api/elevation" };

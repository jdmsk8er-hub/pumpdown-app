// Owner dashboard: real money numbers straight from Stripe (sales, fees, net, balance).
// Only answers when the caller is signed in AND is on the owner list in the database. Read-only: it never changes anything in Stripe.
import { stripeCall } from "./_lib/stripe.mjs";
import { userFromToken } from "./_lib/supa.mjs";

const SB_URL = process.env.SUPABASE_URL || "https://lxahghuodkjcatgjblvj.supabase.co";
const ANON = process.env.SUPABASE_ANON_KEY || "sb_publishable_IiHTb64Oe5z5ptY7HekWmA_WYRxbDqt";
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function isOwner(token) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/is_admin`, { method: "POST", headers: { "Content-Type": "application/json", apikey: ANON, Authorization: `Bearer ${token}` }, body: "{}", signal: AbortSignal.timeout(8000) });
  if (!res.ok) return false;
  return (await res.json().catch(() => null)) === true;
}

// first instant of the month, in Denver time, as unix seconds
export function denverMonthStart(year, month0) {
  for (const hrs of [6, 7]) {   // daylight / standard time
    const t = Date.UTC(year, month0, 1, hrs, 0, 0);
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", day: "numeric", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date(t));
    const d = Number(p.find((x) => x.type === "day").value), h = Number(p.find((x) => x.type === "hour").value);
    if (d === 1 && h === 0) return t / 1000;
  }
  return Date.UTC(year, month0, 1, 7) / 1000;
}

const SKIP = new Set(["payout", "payout_cancel", "payout_failure", "payout_reversal"]);
const blank = () => ({ gross: 0, refunds: 0, fees: 0, net: 0, count: 0 });
function add(b, t) {
  if (SKIP.has(t.type)) return;
  if (t.type === "charge" || t.type === "payment") { b.gross += t.amount; b.count += 1; }
  else if (t.type === "refund" || t.type === "payment_refund") b.refunds += -t.amount;
  b.fees += t.fee || 0;
  b.net += t.net || 0;
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const me = await userFromToken(token).catch(() => null);
  if (!me || !(await isOwner(token).catch(() => false))) return json({ error: "forbidden" }, 403);
  try {
    const dn = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", year: "numeric", month: "numeric" }).formatToParts(new Date());
    const y = Number(dn.find((x) => x.type === "year").value), m0 = Number(dn.find((x) => x.type === "month").value) - 1;
    const thisStart = denverMonthStart(y, m0);
    const lastStart = m0 === 0 ? denverMonthStart(y - 1, 11) : denverMonthStart(y, m0 - 1);
    const out = { this: blank(), last: blank(), balance: { available: 0, pending: 0 }, truncated: false };
    let after, pages = 0;
    for (;;) {
      const r = await stripeCall("GET", "/balance_transactions", { limit: 100, "created[gte]": lastStart, ...(after ? { starting_after: after } : {}) });
      for (const t of r.data || []) add(t.created >= thisStart ? out.this : out.last, t);
      pages++;
      if (!r.has_more) break;
      if (pages >= 10) { out.truncated = true; break; }
      after = r.data[r.data.length - 1].id;
    }
    const bal = await stripeCall("GET", "/balance");
    const sum = (arr) => (arr || []).filter((x) => x.currency === "usd").reduce((s, x) => s + x.amount, 0);
    out.balance = { available: sum(bal.available), pending: sum(bal.pending) };
    out.as_of = new Date().toISOString();
    return json(out);
  } catch (e) {
    return json({ error: e.code === "not_configured" ? "Stripe isn't connected here." : (e.message || "Stripe error").slice(0, 200) }, 502);
  }
};
export const config = { path: "/api/admin-stripe" };

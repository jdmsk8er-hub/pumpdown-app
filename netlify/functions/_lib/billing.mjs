// Shared billing rules: which Stripe price is which plan, reading a subscription, cancelling leftovers.
import { stripeCall } from "./stripe.mjs";
import { svcRpc } from "./supa.mjs";

// Lookup keys you set on the prices in the Stripe dashboard
export const PLAN_KEYS = { technician: "technician_monthly", supervisor: "supervisor_monthly", contractor: "contractor_monthly" };
export const SEAT_KEY = "extra_tech_monthly";
export const TOPUP_KEY = "ai_topup_5";
export const TOPUP_MICRO = Number(process.env.AI_TOPUP_MICRO) || 3000000;   // $5 buys $3.00 of AI (about 135 answers)
export const PLAN_RANK = { technician: 1, supervisor: 2, contractor: 3 };
// How Stripe should bill a change made in the middle of a billing period:
//   in a free trial: nothing now (the new price just starts when the trial ends)
//   going up (pricier plan, more seats): charge the difference right now, and refuse the change if the card fails
//   going down: the unused part comes off the next invoice
export function midCycleBilling(status, increase) {
  if (status === "trialing") return { proration_behavior: "none" };
  if (increase) return { proration_behavior: "always_invoice", payment_behavior: "error_if_incomplete" };
  return { proration_behavior: "create_prorations" };
}
const PLAN_BY_KEY = Object.fromEntries(Object.entries(PLAN_KEYS).map(([p, k]) => [k, p]));
export const LIVE = ["active", "trialing", "past_due"];

let priceCache = { at: 0, map: {} };
export const clearPriceCache = () => { priceCache = { at: 0, map: {} }; };
export async function priceFor(lookupKey) {
  if (Date.now() - priceCache.at > 300000) priceCache = { at: Date.now(), map: {} };
  if (priceCache.map[lookupKey]) return priceCache.map[lookupKey];
  const res = await stripeCall("GET", "/prices", { "lookup_keys": [lookupKey], active: "true", limit: 1 });
  const id = res?.data?.[0]?.id;
  if (!id) { const e = new Error(`No Stripe price with lookup key ${lookupKey}`); e.code = "no_price"; throw e; }
  priceCache.map[lookupKey] = id;
  return id;
}

// Stripe subscription object -> the small shape the database function takes
export function normalizeSubscription(sub) {
  const items = sub?.items?.data || [];
  const base = items.find((i) => PLAN_BY_KEY[i.price?.lookup_key]);
  const seat = items.find((i) => i.price?.lookup_key === SEAT_KEY);
  return {
    id: sub.id,
    status: sub.status,
    plan: base ? PLAN_BY_KEY[base.price.lookup_key] : null,
    trial_end: sub.trial_end ?? null,
    period_end: sub.current_period_end ?? base?.current_period_end ?? items[0]?.current_period_end ?? null,
    cancel_at_end: !!(sub.cancel_at_period_end || sub.cancel_at),
    seats: seat ? Number(seat.quantity) || 0 : 0,
  };
}

// Write the subscription we just changed straight to the database, so the screen updates in a second or two.
// Best effort: the Stripe webhook still arrives afterwards and is the safety net (an older event is simply ignored).
export async function applyNow(sub, uid) {
  try {
    if (!sub || !sub.id || !sub.items) return;
    await svcRpc("billing_apply_subscription", {
      p_event: `api_${sub.id}_${Date.now()}`, p_type: "customer.subscription.updated", p_created: Math.floor(Date.now() / 1000),
      p_uid: uid, p_customer: customerIdOf(sub), p_sub: normalizeSubscription(sub),
    });
  } catch (e) { console.error("applyNow failed (webhook will catch up):", e.message); }
}

export const customerIdOf = (sub) => (typeof sub.customer === "string" ? sub.customer : sub.customer?.id) || null;

// Cancel subscriptions the database queued (someone joined a team, or paid twice). Only that user's, or everyone's if uid is null.
export async function processCancelQueue(uid = null) {
  const rows = (await svcRpc("billing_cancel_list", { p_uid: uid })) || [];
  let done = 0;
  for (const r of rows) {
    try {
      try { await stripeCall("DELETE", `/subscriptions/${encodeURIComponent(r.sub_id)}`, { prorate: "true", invoice_now: "false" }); }
      catch (e) { if (!(e.status === 404 || /No such subscription/i.test(e.message))) throw e; }   // already gone is fine
      await svcRpc("billing_cancel_done", { p_id: r.id, p_ok: true }); done++;
    } catch (e) {
      console.error("cancel failed:", r.sub_id, e.message);
      try { await svcRpc("billing_cancel_done", { p_id: r.id, p_ok: false }); } catch {}
    }
  }
  return { found: rows.length, done };
}

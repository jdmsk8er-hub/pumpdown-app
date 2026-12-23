// Stripe -> Pumpdown. Stripe calls this when a payment, trial or subscription changes.
// Nothing is believed unless the signature matches STRIPE_WEBHOOK_SECRET. Each event is applied once
// (the database remembers event ids), late/older events are ignored, and free (comped) accounts and
// team members are never changed by Stripe.
import { stripeCall, verifySignature } from "./_lib/stripe.mjs";
import { svcRpc } from "./_lib/supa.mjs";
import { sendSubscriptionEmail } from "./_lib/ack.mjs";
import { normalizeSubscription, customerIdOf, TOPUP_MICRO } from "./_lib/billing.mjs";

const ok = (msg = "ok") => new Response(msg, { status: 200 });

async function cardFingerprint(subId) {
  const sub = await stripeCall("GET", `/subscriptions/${encodeURIComponent(subId)}`, { expand: ["default_payment_method", "customer.invoice_settings.default_payment_method"] });
  const pm = (sub.default_payment_method && typeof sub.default_payment_method === "object" ? sub.default_payment_method : null)
          || sub.customer?.invoice_settings?.default_payment_method;
  return pm?.card?.fingerprint || "";
}

async function applySub(event, sub) {
  const uid = sub.metadata?.user_id || null;
  const cust = customerIdOf(sub);
  // One free trial per card: in live mode, a card that already had a trial on another account doesn't get a second one.
  if (event.livemode && sub.status === "trialing" && event.type === "customer.subscription.created" && uid) {
    try {
      const fp = await cardFingerprint(sub.id);
      const verdict = await svcRpc("billing_trial_card", { p_uid: uid, p_fp: fp });
      if (verdict === "reused") {
        await stripeCall("DELETE", `/subscriptions/${encodeURIComponent(sub.id)}`, {});
        console.log("trial refused: card already used for a trial", uid);
        return "trial_card_reused";
      }
    } catch (e) { console.error("card check failed (continuing):", e.message); }
  }
  return svcRpc("billing_apply_subscription", {
    p_event: event.id, p_type: event.type, p_created: event.created, p_uid: uid, p_customer: cust, p_sub: normalizeSubscription(sub),
  });
}

export default async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !process.env.STRIPE_SECRET_KEY || !process.env.SUPABASE_SERVICE_ROLE_KEY) return new Response("not configured", { status: 503 });

  const raw = await req.text();
  if (raw.length > 1000000 || !verifySignature(raw, req.headers.get("stripe-signature"), secret)) return new Response("bad signature", { status: 400 });
  let event; try { event = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  const obj = event?.data?.object;
  if (!event?.id || !obj) return new Response("bad event", { status: 400 });

  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.type === "customer.subscription.deleted" ? { ...obj, status: "canceled" } : obj;
        console.log("stripe:", event.type, await applySub(event, sub));
        break;
      }
      case "checkout.session.completed": {
        if (obj.mode === "payment" && obj.metadata?.kind === "ai_topup" && obj.payment_status === "paid" && obj.metadata?.user_id) {
          console.log("stripe: ai top-up", await svcRpc("billing_apply_topup", { p_event: event.id, p_uid: obj.metadata.user_id, p_micro: TOPUP_MICRO }));
        } else if (obj.mode === "subscription" && obj.subscription) {
          // make sure the new subscription is linked even if its own event is late
          const sub = await stripeCall("GET", `/subscriptions/${encodeURIComponent(obj.subscription)}`, { expand: ["items.data.price"] });
          if (!sub.metadata?.user_id && obj.client_reference_id) sub.metadata = { ...(sub.metadata || {}), user_id: obj.client_reference_id };
          console.log("stripe: checkout", await applySub({ ...event, type: "checkout.session.completed" }, sub));
          // the written copy of what they agreed to (price, renewal, how to cancel); a mail problem never fails the webhook
          await sendSubscriptionEmail({ to: obj.customer_details?.email || obj.customer_email, sub });
        }
        break;
      }
      default: break;   // everything else (invoices, customers, ...) is already reflected by the subscription events
    }
  } catch (e) {
    console.error("webhook failed:", event.type, e.message);
    return new Response("retry", { status: 500 });   // Stripe retries on 5xx
  }
  return ok();
};

export const config = { path: "/api/stripe-webhook" };

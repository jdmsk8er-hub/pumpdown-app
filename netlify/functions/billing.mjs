// Pumpdown billing - server side. One endpoint, several actions:
//   checkout {plan}      start a subscription (card up front, 7-day trial if they haven't had one)
//   topup                buy an AI top-up
//   portal               Stripe's page to update the card, see invoices, cancel
//   change_plan {plan}   switch package on an existing subscription
//   cancel | resume      stop the subscription renewing (one tap, no extra steps), or undo that
//   seats {qty}          set how many extra technician seats they pay for
//   process_queue        finish cancelling their old subscription after joining a team
// Who you are comes from your Supabase sign-in, never from the request body. Money and plan changes
// only land in the database through the signed Stripe webhook (stripe-webhook.mjs).
import { stripeCall } from "./_lib/stripe.mjs";
import { userFromToken, svcRpc, anonRpc, APP_URL } from "./_lib/supa.mjs";
import { PLAN_KEYS, SEAT_KEY, TOPUP_KEY, LIVE, priceFor, processCancelQueue, applyNow, PLAN_RANK, midCycleBilling } from "./_lib/billing.mjs";

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const fail = (status, error, reason) => json({ error, reason }, status);
const HOUR48 = 48 * 3600 * 1000;

async function ensureCustomer(user, ctx) {
  if (ctx.customer) return ctx.customer;
  const c = await stripeCall("POST", "/customers", { email: user.email || undefined, metadata: { user_id: user.id } }, { idem: `cust-${user.id}` });
  return (await svcRpc("billing_set_customer", { p_uid: user.id, p_customer: c.id })) || c.id;
}

// Sales tax through Stripe Tax. Off until STRIPE_TAX=on is set in Netlify, because checkout fails if Stripe Tax isn't set up first.
const taxOptions = () => (process.env.STRIPE_TAX === "on" ? { automatic_tax: { enabled: true }, billing_address_collection: "required", customer_update: { address: "auto" } } : {});
const hasLiveSub = (ctx) => !!ctx.subscription && LIVE.includes(ctx.status);

async function baseItem(subId) {
  const sub = await stripeCall("GET", `/subscriptions/${encodeURIComponent(subId)}`, { "expand": ["items.data.price"] });
  const items = sub.items?.data || [];
  const keys = Object.values(PLAN_KEYS);
  return { sub, items, base: items.find((i) => keys.includes(i.price?.lookup_key)), seat: items.find((i) => i.price?.lookup_key === SEAT_KEY) };
}

export default async (req) => {
  if (req.method !== "POST") return fail(405, "POST only", "method");
  if (!process.env.STRIPE_SECRET_KEY || !process.env.SUPABASE_SERVICE_ROLE_KEY) return fail(503, "Payments aren't switched on yet.", "not_configured");

  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const user = await userFromToken(token).catch(() => null);
  if (!user) return fail(401, "Please sign in again.", "auth");

  let body; try { body = await req.json(); } catch { return fail(400, "Bad request.", "bad_request"); }
  const action = typeof body?.action === "string" ? body.action : "";

  try {
    const ctx = await svcRpc("billing_ctx", { p_uid: user.id });
    if (!ctx) return fail(404, "Account not found.", "no_user");

    if (action === "process_queue") return json({ ok: true, ...(await processCancelQueue(user.id)) });

    if (ctx.parent_id) return fail(403, "You're on a team. Your team owner manages billing.", "member");

    // ── cancel in one step, or undo it ────────────────────────────────────────────
    // Colorado (C.R.S. 6-1-732) requires one-step online cancellation for subscriptions bought online.
    if (action === "cancel" || action === "resume") {
      if (!hasLiveSub(ctx)) return fail(409, "You don't have a subscription to change.", "no_subscription");
      const updated = await stripeCall("POST", `/subscriptions/${encodeURIComponent(ctx.subscription)}`, { cancel_at_period_end: action === "cancel" });
      await applyNow(updated, user.id);
      return json({ ok: true });
    }

    // ── start a subscription ──────────────────────────────────────────────────────
    if (action === "checkout") {
      const plan = body.plan;
      if (!PLAN_KEYS[plan]) return fail(400, "Unknown package.", "bad_plan");
      if (ctx.comped) return fail(409, "You have free access, so there's nothing to pay for.", "comped");
      if (body.autorenew_ok !== true) return fail(400, "Please refresh the page, then tick the box agreeing to the monthly charge.", "consent_needed");
      if ((await anonRpc("billing_mode")) !== "stripe") return fail(409, "Payments aren't switched on yet.", "not_live");
      if (hasLiveSub(ctx)) return fail(409, "You already have a subscription. Use the Switch buttons, or cancel it first.", "has_subscription");
      try { await svcRpc("plan_change_check", { uid: user.id, chosen: plan }); } catch (e) { return fail(400, e.message, "plan_rules"); }

      const customer = await ensureCustomer(user, ctx);
      const price = await priceFor(PLAN_KEYS[plan]);
      const sd = { metadata: { user_id: user.id, plan, autorenew_agreed_at: new Date().toISOString() } };   // proof of consent, kept in Stripe
      let trialNote = "";
      if (!ctx.trial_used) { sd.trial_period_days = 7; trialNote = "Free for 7 days, then billed monthly. "; }
      else if (ctx.status === "trialing" && ctx.trial_ends_at && new Date(ctx.trial_ends_at).getTime() - Date.now() >= HOUR48) {
        sd.trial_end = Math.floor(new Date(ctx.trial_ends_at).getTime() / 1000); trialNote = "Your free trial continues, then billing starts. ";
      }
      const session = await stripeCall("POST", "/checkout/sessions", {
        mode: "subscription", customer, client_reference_id: user.id,
        line_items: [{ price, quantity: 1 }],
        payment_method_collection: "always",
        subscription_data: sd,
        metadata: { user_id: user.id, plan },
        ...taxOptions(),
        custom_text: { submit: { message: `${trialNote}Renews automatically every month at the price shown, plus tax where required, until you cancel. Cancel any time in the app: Menu, Package and billing, Cancel subscription. By subscribing you agree to the Terms (${APP_URL()}/terms.html). Refunds: ${APP_URL()}/refunds.html Privacy: ${APP_URL()}/privacy.html` } },
        success_url: `${APP_URL()}/?billing=success`, cancel_url: `${APP_URL()}/?billing=cancel`,
      });
      return json({ url: session.url });
    }

    // ── AI top-up (one-time) ──────────────────────────────────────────────────────
    if (action === "topup") {
      if (!ctx.plan || !["active", "trialing"].includes(ctx.status)) return fail(409, "Pick a package first.", "no_plan");
      const customer = await ensureCustomer(user, ctx);
      const price = await priceFor(TOPUP_KEY);
      const session = await stripeCall("POST", "/checkout/sessions", {
        mode: "payment", customer, client_reference_id: user.id,
        line_items: [{ price, quantity: 1 }],
        metadata: { user_id: user.id, kind: "ai_topup" },
        ...taxOptions(),
        payment_intent_data: { metadata: { user_id: user.id, kind: "ai_topup" } },
        success_url: `${APP_URL()}/?billing=topup`, cancel_url: `${APP_URL()}/?billing=cancel`,
      });
      return json({ url: session.url });
    }

    // ── manage card / invoices / cancel ───────────────────────────────────────────
    if (action === "portal") {
      if (!ctx.customer) return fail(409, "No billing account yet.", "no_customer");
      const s = await stripeCall("POST", "/billing_portal/sessions", { customer: ctx.customer, return_url: `${APP_URL()}/` });
      return json({ url: s.url });
    }

    // ── switch package ────────────────────────────────────────────────────────────
    if (action === "change_plan") {
      const plan = body.plan;
      if (!PLAN_KEYS[plan]) return fail(400, "Unknown package.", "bad_plan");
      if (ctx.comped) return fail(409, "Your free access is for the " + ctx.plan + " package. Contact support to change it.", "comped");
      if (!hasLiveSub(ctx)) return fail(409, "Start a subscription first.", "no_subscription");
      if (ctx.status === "past_due") return fail(409, "Fix your payment method first (Manage card and invoices).", "past_due");
      if (ctx.plan === plan) return json({ ok: true, unchanged: true });
      try { await svcRpc("plan_change_check", { uid: user.id, chosen: plan }); } catch (e) { return fail(400, e.message, "plan_rules"); }
      const { base } = await baseItem(ctx.subscription);
      if (!base) return fail(409, "Couldn't find your current plan on the subscription. Contact support.", "no_base_item");
      const updated = await stripeCall("POST", `/subscriptions/${encodeURIComponent(ctx.subscription)}`, {
        items: [{ id: base.id, price: await priceFor(PLAN_KEYS[plan]) }],
        ...midCycleBilling(ctx.status, (PLAN_RANK[plan] || 0) > (PLAN_RANK[ctx.plan] || 0)),
      }, { idem: `plan-${ctx.subscription}-${plan}-${Math.floor(Date.now() / 60000)}` });
      await applyNow(updated, user.id);
      return json({ ok: true });
    }

    // ── extra technician seats ────────────────────────────────────────────────────
    if (action === "seats") {
      const qty = Number.isInteger(body.qty) ? body.qty : NaN;
      if (!Number.isInteger(qty)) return fail(400, "Bad seat count.", "bad_qty");
      if (ctx.comped) return fail(409, "You have free access. Email support to add seats.", "comped");
      if (!hasLiveSub(ctx)) return fail(409, "Start a subscription first.", "no_subscription");
      if (ctx.status === "past_due") return fail(409, "Fix your payment method first (Manage card and invoices).", "past_due");
      const problem = await svcRpc("billing_can_set_seats", { p_uid: user.id, p_qty: qty });
      if (problem) return fail(400, problem, "seat_rules");
      const { seat } = await baseItem(ctx.subscription);
      const cur = seat ? Number(seat.quantity) || 0 : 0;
      if (cur === qty) return json({ ok: true, unchanged: true });
      let item;
      if (seat && qty === 0) item = { id: seat.id, deleted: true };
      else if (seat) item = { id: seat.id, quantity: qty };
      else item = { price: await priceFor(SEAT_KEY), quantity: qty };
      const updated = await stripeCall("POST", `/subscriptions/${encodeURIComponent(ctx.subscription)}`, { items: [item], ...midCycleBilling(ctx.status, qty > cur) },
        { idem: `seats-${ctx.subscription}-${qty}-${Math.floor(Date.now() / 60000)}` });
      await applyNow(updated, user.id);
      return json({ ok: true });
    }

    return fail(400, "Unknown action.", "bad_action");
  } catch (e) {
    console.error("billing failed:", action, e.message, e.body ? JSON.stringify(e.body).slice(0, 300) : "");
    if (e.status === 402 || e.body?.error?.type === "card_error") return fail(402, "Your card was declined, so nothing was changed. Update your card in Manage card and invoices and try again.", "card_declined");
    if (e.code === "no_price") return fail(503, "Payments aren't fully set up yet (missing price). Contact support.", "no_price");
    return fail(502, "Billing hit a problem. Try again in a moment.", "billing_error");
  }
};

export const config = { path: "/api/billing" };

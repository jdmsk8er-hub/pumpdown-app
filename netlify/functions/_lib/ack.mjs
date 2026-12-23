// Emails a new subscriber a copy of the terms they agreed to: plan, price, renewal, trial end, and how to cancel.
// Colorado and California both call for a written acknowledgment like this that the customer can keep.
import { PLAN_KEYS } from "./billing.mjs";

const APP = () => (process.env.APP_URL || "https://app.pumpdownrefrigeration.net").replace(/\/$/, "");
const FROM = () => process.env.INVITE_FROM || "Pumpdown Refrigeration <no-reply@pumpdownrefrigeration.net>";
const SUPPORT = "support@pumpdownrefrigeration.net";
const NAMES = { technician: "Technician", supervisor: "Supervisor", contractor: "Contractor" };
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const day = (unix) => new Date(unix * 1000).toLocaleDateString("en-US", { timeZone: "America/Denver", year: "numeric", month: "long", day: "numeric" });

export function subscriptionEmail(sub) {
  const item = (sub?.items?.data || []).find((i) => Object.values(PLAN_KEYS).includes(i.price?.lookup_key));
  const cents = item?.price?.unit_amount;
  if (!item || !Number.isFinite(cents)) return null;
  const plan = NAMES[Object.keys(PLAN_KEYS).find((k) => PLAN_KEYS[k] === item.price.lookup_key)];
  const price = `$${(cents / 100).toFixed(2)}`;
  const trial = sub.status === "trialing" && sub.trial_end;
  const lines = [
    `Package: ${plan}`,
    `Price: ${price} per month (US dollars), plus tax where required`,
    trial ? `Free trial: ends ${day(sub.trial_end)}. If you don't cancel before then, your card is charged ${price} plus any tax.` : `Billing: your first month starts today.`,
    `Renewal: automatic, every month, until you cancel. There is no minimum term.`,
    `How to cancel: open ${APP()}, then Menu, Package and billing, Cancel subscription. It takes one tap. You keep access until the end of the ${trial ? "trial" : "period you paid for"}. You can also email ${SUPPORT}.`,
    `Refunds: payments are non-refundable except where the law requires. If you think you were charged by mistake, email ${SUPPORT}. Details: ${APP()}/refunds.html`,
    `Terms and privacy: ${APP()}/terms.html and ${APP()}/privacy.html`,
  ];
  const address = (process.env.BUSINESS_ADDRESS || "").trim();
  const from = `Pumpdown Software LLC, doing business as Pumpdown Refrigeration${address ? `, ${address}` : ""}`;
  const intro = `Your ${trial ? "free trial of Pumpdown Refrigeration" : "Pumpdown Refrigeration subscription"} has started. Please keep this email. It's your copy of what you signed up for.`;
  const text = `${intro}\n\n${lines.join("\n\n")}\n\n${from}`;
  const row = (l) => { const i = l.indexOf(":"); return `<p><b>${esc(l.slice(0, i + 1))}</b>${esc(l.slice(i + 1))}</p>`; };
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1a1530;font-size:15px;line-height:1.5"><p>${esc(intro)}</p>${lines.map(row).join("")}<p style="font-size:13px;color:#555">${esc(from)}</p></div>`;
  return { subject: trial ? "Your Pumpdown free trial and subscription terms" : "Your Pumpdown subscription terms", text, html };
}

export async function sendSubscriptionEmail({ to, sub }) {
  try {
    const key = process.env.RESEND_API_KEY;
    if (!key || !to || !["trialing", "active"].includes(sub?.status)) return false;
    const mail = subscriptionEmail(sub);
    if (!mail) return false;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "Idempotency-Key": `sub-terms-${sub.id}` },   // a repeated webhook won't send it twice
      body: JSON.stringify({ from: FROM(), to: [to], reply_to: SUPPORT, ...mail }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) console.error("subscription email failed:", res.status);
    return res.ok;
  } catch (e) { console.error("subscription email failed:", e.message); return false; }
}

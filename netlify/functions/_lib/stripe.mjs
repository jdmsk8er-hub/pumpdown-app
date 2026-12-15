// Tiny Stripe client (no SDK, so nothing extra to install) + webhook signature check.
import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.stripe.com/v1";

// Stripe wants form-encoded bodies with bracket names: line_items[0][price]=...
export function encodeForm(obj, prefix = "", out = []) {
  if (obj === null || obj === undefined) return out;
  if (Array.isArray(obj)) { obj.forEach((v, i) => encodeForm(v, `${prefix}[${i}]`, out)); return out; }
  if (typeof obj === "object") { for (const [k, v] of Object.entries(obj)) encodeForm(v, prefix ? `${prefix}[${k}]` : k, out); return out; }
  out.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(obj))}`);
  return out;
}

export class StripeError extends Error {
  constructor(status, body) { super(body?.error?.message || `stripe ${status}`); this.status = status; this.body = body; }
}

export async function stripeCall(method, path, params, { idem } = {}) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) { const e = new Error("not_configured"); e.code = "not_configured"; throw e; }
  const headers = { Authorization: `Bearer ${key}` };
  let url = API + path; let body;
  const enc = encodeForm(params || {}).join("&");
  if (method === "GET") { if (enc) url += (url.includes("?") ? "&" : "?") + enc; }
  else { headers["Content-Type"] = "application/x-www-form-urlencoded"; body = enc; if (idem) headers["Idempotency-Key"] = idem; }
  const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(15000) });
  const txt = await res.text(); let json = null; try { json = txt ? JSON.parse(txt) : null; } catch {}
  if (!res.ok) throw new StripeError(res.status, json);
  return json;
}

// Stripe-Signature: t=timestamp,v1=hex[,v1=hex...]; signed payload is "<t>.<raw body>"
export function verifySignature(raw, header, secret, { toleranceSec = 300, nowMs = Date.now() } = {}) {
  if (!raw || !header || !secret) return false;
  const parts = String(header).split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length || !/^\d+$/.test(t)) return false;
  if (Math.abs(nowMs / 1000 - Number(t)) > toleranceSec) return false;
  const want = createHmac("sha256", secret).update(`${t}.${raw}`, "utf8").digest();
  return sigs.some((s) => { try { const b = Buffer.from(s, "hex"); return b.length === want.length && timingSafeEqual(b, want); } catch { return false; } });
}

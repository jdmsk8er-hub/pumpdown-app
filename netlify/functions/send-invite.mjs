// Pumpdown - email an invite link.
// The browser never sees the email key. The database decides whether this person may send this invite
// (their own, unused, not expired, max 3 emails per invite) before anything is sent.
const SB_URL = process.env.SUPABASE_URL || "https://lxahghuodkjcatgjblvj.supabase.co";
const SB_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_IiHTb64Oe5z5ptY7HekWmA_WYRxbDqt";
const APP_URL = (process.env.APP_URL || "https://app.pumpdownrefrigeration.net").replace(/\/$/, "");
const FROM = process.env.INVITE_FROM || "Pumpdown Refrigeration <no-reply@pumpdownrefrigeration.net>";

const ADDRESS = (process.env.BUSINESS_ADDRESS || "").trim();
const SENDER = `Pumpdown Software LLC, doing business as Pumpdown Refrigeration${ADDRESS ? `, ${ADDRESS}` : ""}`;

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;

async function rpc(name, token, args) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: `Bearer ${token}` },
    body: JSON.stringify(args || {}),
    signal: AbortSignal.timeout(8000),
  });
  const txt = await res.text();
  let body = null; try { body = txt ? JSON.parse(txt) : null; } catch (e) { /* not json */ }
  if (res.status === 401 || res.status === 403) { const e = new Error("auth"); e.code = "auth"; throw e; }
  if (!res.ok) { const e = new Error(body?.message || "db"); e.code = "db"; throw e; }
  return body;
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const key = process.env.RESEND_API_KEY;
  if (!key) return json({ error: "not_configured" }, 503);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "auth" }, 401);
  let body; try { body = await req.json(); } catch (e) { return json({ error: "bad_request" }, 400); }
  const code = typeof body?.code === "string" ? body.code.trim().toUpperCase().slice(0, 20) : "";
  const to = typeof body?.email === "string" ? body.email.trim().slice(0, 200) : "";
  if (!code || !EMAIL_RE.test(to)) return json({ error: "bad_email", message: "That email address doesn't look right." }, 400);

  let info;
  try { info = await rpc("invite_can_send", token, { p_code: code }); }
  catch (e) { return e.code === "auth" ? json({ error: "auth" }, 401) : json({ error: "refused", message: e.message }, 400); }

  const link = `${APP_URL}/?invite=${encodeURIComponent(code)}`;
  const role = info?.role === "supervisor" ? "supervisor" : "technician";
  const who = String(info?.inviter || "Your teammate").slice(0, 60);
  const subject = `${who} invited you to Pumpdown Refrigeration`;
  const text = `${who} invited you to join their team on Pumpdown Refrigeration as a ${role}.\n\nOpen this link to create your account:\n${link}\n\nThe link works once and expires in 7 days. If you weren't expecting this, you can ignore this email. ${who} entered your address to send this invite. You haven't been added to a mailing list.\n\n${SENDER}\nPrivacy: ${APP_URL}/privacy.html`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;color:#1a1530">
<img src="https://app.pumpdownrefrigeration.net/email-header.png" width="480" alt="Pumpdown Refrigeration" style="display:block;width:100%;max-width:480px;height:auto;border-radius:10px 10px 0 0">
<div style="padding:24px">
<h2 style="margin:0 0 12px">You're invited to Pumpdown</h2>
<p style="font-size:15px;line-height:1.5"><b>${esc(who)}</b> invited you to join their team on Pumpdown Refrigeration as a ${role}.</p>
<p style="margin:22px 0"><a href="${esc(link)}" style="background:#7C3AED;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">Create your account</a></p>
<p style="font-size:13px;color:#555;line-height:1.5">Or paste this link into your browser:<br>${esc(link)}</p>
<p style="font-size:12px;color:#666">The link works once and expires in 7 days. If you weren't expecting this, you can ignore this email. ${esc(who)} entered your address to send this invite. You haven't been added to a mailing list.</p>
<p style="font-size:12px;color:#666">${esc(SENDER)}<br><a href="${esc(APP_URL)}/privacy.html" style="color:#666">Privacy Policy</a></p></div></div>`;

  let ok = false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ from: FROM, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(10000),
    });
    ok = res.ok;
  } catch (e) { ok = false; }
  if (!ok) return json({ error: "send_failed", message: "The email didn't go out. Try again, or copy the link and send it yourself." }, 502);

  try { await rpc("invite_mark_sent", token, { p_code: code, p_to: to }); } catch (e) { /* the email already went out */ }
  return json({ ok: true });
};

export const config = { path: "/api/send-invite" };

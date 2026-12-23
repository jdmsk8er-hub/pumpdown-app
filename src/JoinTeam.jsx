import React, { useEffect, useState } from "react";
import { P, F } from "./App.jsx";
import { joinPreview, joinTeam, checkJoinRequest, cancelJoinRequest } from "./db.js";

function Loading({ text = "LOADING…" }) {
  return <div role="status" style={{ minHeight: "100vh", background: P.bg0, color: P.dim, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F, letterSpacing: 2 }}>{text}</div>;
}

const ROLE_NAME = { supervisor: "supervisor", technician: "technician", contractor: "contractor" };
const OVER_LABEL = { locations: "locations", circuits: "circuits", supervisors: "supervisor seats", technicians: "technician seats" };
const box = { background: P.panel, border: `1px solid ${P.line}`, borderRadius: 14, padding: 18, maxWidth: 440, width: "100%", boxSizing: "border-box" };
const btnMain = { background: `linear-gradient(135deg, ${P.btn1}, ${P.btn2})`, border: "none", color: "#fff", borderRadius: 10, padding: "11px 18px", cursor: "pointer", fontWeight: 600, fontFamily: F, fontSize: 14 };
const btnGhost = { background: "transparent", border: `1px solid ${P.line}`, color: P.txt, borderRadius: 10, padding: "11px 16px", cursor: "pointer", fontWeight: 600, fontFamily: F, fontSize: 14 };

// An existing account opens a team invite: explain what changes, then join (or wait for room)
export function JoinConsent({ code, onDone }) {
  const [pv, setPv] = useState(null);
  const [err, setErr] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    joinPreview(code).then(setPv).catch((e) => setErr(e.message || "Couldn't load this invite."));
  }, [code]);
  const dismiss = (reload) => { try { localStorage.removeItem("pd_invite"); } catch (e) {} onDone(reload); };
  const go = async () => {
    setBusy(true); setErr("");
    try { const r = await joinTeam(code); dismiss(r.status === "joined"); }
    catch (e) { setErr(e.message || "Something went wrong."); setBusy(false); }
  };
  const shell = (children) => (
    <main style={{ minHeight: "100vh", background: P.bg0, color: P.txt, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F, padding: 16 }}>
      <div style={box}>{children}</div>
    </main>
  );
  if (!pv && !err) return <Loading text="CHECKING YOUR INVITE…" />;
  if (err && !pv) return shell(<><div style={{ marginBottom: 14 }}>{err}</div><button style={btnGhost} onClick={() => dismiss(false)}>Continue to my account</button></>);
  if (!pv.valid || pv.blocker) return shell(<><div role="heading" aria-level={1} style={{ fontWeight: 600, fontSize: 17, color: P.frost, marginBottom: 8 }}>This invite can't be used</div><div style={{ fontSize: 14, color: P.dim, marginBottom: 14 }}>{pv.valid ? pv.blocker : pv.message}</div><button style={btnGhost} onClick={() => dismiss(false)}>Continue to my account</button></>);
  const m = pv.mine || {};
  const over = pv.over || [];
  const role = ROLE_NAME[pv.role] || pv.role;
  return shell(<>
    <div role="heading" aria-level={1} style={{ fontWeight: 600, fontSize: 19, color: P.frost, marginBottom: 4 }}>Join {pv.inviter}'s team?</div>
    <div style={{ fontSize: 13, color: P.dim, marginBottom: 14 }}>You're signed in with your own account. Here's what changes.</div>
    <div style={{ fontSize: 14, lineHeight: 1.55, marginBottom: 14 }}>
      <div>• You join as a <b>{role}</b>.</div>
      <div>• Your own <b>{pv.my_plan}</b> package ends and you stop paying for it. If you're being billed, we cancel that subscription for you, and any unused time is credited to your billing account. {pv.inviter}'s package covers you.</div>
      <div>• {pv.inviter} and anyone above them can see and edit your {m.locations || 0} location{(m.locations || 0) === 1 ? "" : "s"}{(m.technicians || 0) > 0 ? ` and see your ${m.technicians} technician${m.technicians === 1 ? "" : "s"}` : ""}.</div>
      <div>• Your people and locations come along. You can leave later and keep your locations.</div>
    </div>
    {!pv.fits && <div style={{ background: "#1B1238", border: `1px solid ${P.amber}66`, borderRadius: 10, padding: "10px 12px", fontSize: 13.5, marginBottom: 14 }}>
      <div style={{ color: P.amber, fontSize: 11, letterSpacing: 1, marginBottom: 4 }}>NOT ENOUGH ROOM YET</div>
      {over.map((o) => <div key={o.what}>{o.need} {OVER_LABEL[o.what] || o.what} needed · their package has {o.limit}</div>)}
      <div style={{ color: P.dim, fontSize: 12.5, marginTop: 6 }}>If you continue, {pv.inviter} gets a request and can make room. Until then, you keep using your own account as normal.</div>
    </div>}
    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13.5, marginBottom: 16, cursor: "pointer" }}>
      <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3 }} />
      <span>I understand {pv.inviter} will be able to see and edit my locations, and my own package ends when I join.</span>
    </label>
    {err && <div role="alert" style={{ color: P.crit, fontSize: 13, marginBottom: 10 }}>{err}</div>}
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      <button disabled={!agree || busy} onClick={go} style={{ ...btnMain, opacity: !agree || busy ? 0.5 : 1 }}>{busy ? "Working…" : pv.fits ? "Join team" : "Send request"}</button>
      <button disabled={busy} onClick={() => dismiss(false)} style={btnGhost}>Not now</button>
    </div>
  </>);
}

// Shown on top of the app while a request waits for the team to make room
export function JoinWaiting({ req, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const over = req.over || [];
  const check = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await checkJoinRequest(req.id);
      if (r.status === "joined") { window.location.reload(); return; }
      setMsg(r.status === "blocked" ? (r.message || "You can't join right now.") : "Still waiting on room.");
      onChanged();
    } catch (e) { setMsg(e.message || "Couldn't check."); }
    setBusy(false);
  };
  const cancel = async () => { setBusy(true); try { await cancelJoinRequest(); } catch (e) {} onChanged(); setBusy(false); };
  return (
    <div style={{ background: "#1B1238", color: P.txt, fontFamily: F, fontSize: 12.5, padding: "9px 12px", borderBottom: `1px solid ${P.amber}66` }}>
      <div><b style={{ color: P.amber }}>Waiting on {req.inviter}</b> to make room for you{over.length ? `: ${over.map((o) => `${o.need} ${OVER_LABEL[o.what] || o.what} needed, ${o.limit} allowed`).join(" · ")}` : ""}. Your own account keeps working meanwhile.</div>
      <div style={{ display: "flex", gap: 14, marginTop: 6, alignItems: "center", flexWrap: "wrap" }}>
        <button disabled={busy} onClick={check} style={{ background: "none", border: "none", color: P.cyan, cursor: "pointer", fontFamily: F, fontSize: 12.5, textDecoration: "underline", padding: 0 }}>{busy ? "Checking…" : "Check again"}</button>
        <button disabled={busy} onClick={cancel} style={{ background: "none", border: "none", color: P.dim, cursor: "pointer", fontFamily: F, fontSize: 12.5, textDecoration: "underline", padding: 0 }}>Cancel request</button>
        {msg && <span role="status" style={{ color: P.dim }}>{msg}</span>}
      </div>
    </div>
  );
}


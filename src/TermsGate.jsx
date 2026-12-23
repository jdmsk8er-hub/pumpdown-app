import React, { useState } from "react";
import { P, F, card, primary } from "./App.jsx";
import { supabase } from "./supabase.js";
import { TERMS_VERSION } from "./legal.js";
import { linkBtn, LegalLinks } from "./a11y.jsx";

// Shown once to anyone who hasn't accepted the current Terms and Privacy Policy
export function TermsGate({ onAccepted, onSignOut }) {
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async () => {
    setBusy(true); setErr("");
    const { error } = await supabase.rpc("accept_terms", { p_version: TERMS_VERSION });
    if (error) { setErr(error.message || "Couldn't save that. Try again."); setBusy(false); return; }
    await onAccepted();
  };
  const a = { color: P.cyan };
  return (
    <main style={{ minHeight: "100vh", background: P.bg0, color: P.txt, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F, padding: 16 }}>
      <div style={{ ...card, padding: 20, maxWidth: 440, width: "100%", boxSizing: "border-box" }}>
        <div role="heading" aria-level={1} style={{ fontWeight: 600, fontSize: 19, color: P.frost, marginBottom: 6 }}>Before you continue</div>
        <div style={{ fontSize: 14, color: P.dim, marginBottom: 14 }}>We've updated our Terms of Service and Privacy Policy, and added refund, cookie and accessibility pages. Please read the Terms and Privacy Policy and agree to keep using Pumpdown.</div>
        <div style={{ fontSize: 14, marginBottom: 14 }}>
          <LegalLinks style={{ fontSize: 13.5 }} />
        </div>
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13.5, marginBottom: 16, cursor: "pointer" }}>
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3 }} />
          <span>I'm 18 or older and I agree to the <a href="/terms.html" target="_blank" rel="noopener" style={a}>Terms of Service</a> and have read the <a href="/privacy.html" target="_blank" rel="noopener" style={a}>Privacy Policy</a>.</span>
        </label>
        {err && <div role="alert" style={{ color: P.crit, fontSize: 13, marginBottom: 10 }}>{err}</div>}
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <button disabled={!agree || busy} onClick={go} style={{ ...primary, opacity: !agree || busy ? 0.5 : 1 }}>{busy ? "Saving…" : "I agree"}</button>
          <button type="button" onClick={onSignOut} style={{ ...linkBtn, color: P.dim, fontSize: 13 }}>Sign out</button>
        </div>
      </div>
    </main>
  );
}

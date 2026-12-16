import { useState, useEffect } from "react";
import { getSrc } from "./track.js";
import { supabase } from "./supabase.js";
import { P, F, FB, card, inp, lbl, primary, DotWave } from "./App.jsx";
import { PLANS } from "./plans.js";
import { TERMS_VERSION } from "./legal.js";
import { billingMode, billingCall } from "./db.js";

const TINTS = { technician: P.cyan, supervisor: P.violet, contractor: P.magenta };

const FONT = `@import url('https://fonts.googleapis.com/css2?family=Oswald:wght@300;400;500;600;700&family=Inter:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap');`;

function Shell({ children, wide }) {
  return (
    <div style={{ minHeight: "100vh", background: `radial-gradient(130% 90% at 80% -10%, #1A0E2E 0%, ${P.bg1} 45%, ${P.bg0} 100%)`, color: P.txt, fontFamily: FB, position: "relative", overflow: "hidden" }}>
      <style>{FONT}</style>
      <DotWave />
      <div style={{ position: "relative", zIndex: 1, maxWidth: wide ? 980 : 440, margin: "0 auto", padding: "clamp(36px,9vh,90px) 18px 40px" }}>
        <div style={{ textAlign: "center", marginBottom: 10 }}><img src="/lockup.png" alt="Pumpdown" width="300" height="41" style={{ maxWidth: "86%", height: "auto" }} /></div>
        <div style={{ textAlign: "center", color: P.dim, fontFamily: F, letterSpacing: 4, fontSize: 11, marginBottom: 26 }}>REFRIGERATION</div>
        {children}
      </div>
    </div>
  );
}

export function AuthScreen() {
  const [mode, setMode] = useState("signup"); // signup | login | reset
  const [invite] = useState(() => {
    try {
      const c = new URLSearchParams(window.location.search).get("invite");
      if (c) { localStorage.setItem("pd_invite", c.trim().toUpperCase()); return c.trim().toUpperCase(); }
      return localStorage.getItem("pd_invite") || "";
    } catch (e) { return ""; }
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");

  const [agree, setAgree] = useState(false);
  const switchMode = (m) => { setMode(m); setErr(""); setInfo(""); };

  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setInfo(""); setBusy(true);
    try {
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
        if (error) throw error;
        setInfo("If that email has an account, a reset link is on its way.");
      } else if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else {
        if (!agree) throw new Error("Please agree to the Terms and Privacy Policy to create your account.");
        const name = username.trim();
        if (!/^[A-Za-z0-9_]{3,24}$/.test(name)) throw new Error("Username must be 3–24 letters, numbers or underscores.");
        if (password.length < 8) throw new Error("Password must be at least 8 characters.");
        const { data: free, error: chkErr } = await supabase.rpc("username_available", { wanted: name });
        if (chkErr) throw chkErr;
        if (!free) throw new Error("That username is taken. Try another.");
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { ...(invite ? { username: name, invite, terms: TERMS_VERSION } : { username: name, terms: TERMS_VERSION }), ...(getSrc() ? { src: getSrc() } : {}) }, emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        // With email confirmation on, there is no session yet.
        if (!data.session) setInfo("Check your email and tap the confirmation link, then come back and log in.");
      }
    } catch (ex) {
      setErr(ex.message || "Something went wrong. Try again.");
    }
    setBusy(false);
  };

  const title = mode === "signup" ? "Create your account" : mode === "login" ? "Welcome back" : "Reset password";

  return (
    <Shell>
      {invite && <div style={{ ...card, padding: "10px 14px", marginBottom: 12, borderColor: P.cyan + "66", color: P.cyan, fontSize: 13, textAlign: "center" }}>You've been invited to join a team. Create your account, or log in with a new account, to join.</div>}
      <form onSubmit={submit} style={{ ...card, padding: 22, display: "grid", gap: 14 }}>
        <div style={{ fontFamily: F, fontWeight: 600, fontSize: 20, color: P.frost, letterSpacing: 0.5 }}>{title}</div>

        {mode === "signup" && (
          <div>
            <label style={lbl}>Username</label>
            <input style={inp} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. johnny_appleseed" autoCapitalize="none" autoCorrect="off" autoComplete="username" required />
          </div>
        )}
        <div>
          <label style={lbl}>Email</label>
          <input style={inp} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required />
        </div>
        {mode !== "reset" && (
          <div>
            <label style={lbl}>Password</label>
            <input style={inp} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === "signup" ? "At least 8 characters" : "Your password"} autoComplete={mode === "signup" ? "new-password" : "current-password"} required />
          </div>
        )}

        {mode === "signup" && (
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, color: P.txt, cursor: "pointer" }}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3 }} />
            <span>I'm 18 or older and agree to the <a href="/terms.html" target="_blank" rel="noopener" style={{ color: P.cyan }}>Terms of Service</a> and <a href="/privacy.html" target="_blank" rel="noopener" style={{ color: P.cyan }}>Privacy Policy</a>.</span>
          </label>
        )}
        {err && <div style={{ color: P.crit, fontSize: 13 }}>{err}</div>}
        {info && <div style={{ color: P.green, fontSize: 13 }}>{info}</div>}

        <button type="submit" disabled={busy} style={{ ...primary, padding: "12px 16px", fontSize: 14, opacity: busy ? 0.6 : 1 }}>
          {busy ? "One sec…" : mode === "signup" ? "Sign up" : mode === "login" ? "Log in" : "Send reset link"}
        </button>

        <div style={{ textAlign: "center", fontSize: 13, color: P.dim, display: "grid", gap: 6 }}>
          {mode === "signup" && <span>Already have an account? <a href="#" onClick={(e) => { e.preventDefault(); switchMode("login"); }} style={{ color: P.cyan }}>Log in</a></span>}
          {mode === "login" && <>
            <span>New here? <a href="#" onClick={(e) => { e.preventDefault(); switchMode("signup"); }} style={{ color: P.cyan }}>Create an account</a></span>
            <a href="#" onClick={(e) => { e.preventDefault(); switchMode("reset"); }} style={{ color: P.pewter }}>Forgot password?</a>
          </>}
          {mode === "reset" && <a href="#" onClick={(e) => { e.preventDefault(); switchMode("login"); }} style={{ color: P.cyan }}>Back to log in</a>}
        </div>
      </form>
    </Shell>
  );
}

export function PackagePicker({ username, onChosen, onSignOut }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [promo, setPromo] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const applyPromo = async () => {
    setErr(""); setPromoBusy(true);
    const { error } = await supabase.rpc("redeem_code", { p_code: promo });
    if (error) { setErr(error.message); setPromoBusy(false); return; }
    await onChosen();
    setPromoBusy(false);
  };

  // 'beta' = no card needed; 'stripe' = card up front, free for 7 days, then billed
  const [mode, setMode] = useState(null);
  useEffect(() => { billingMode().then(setMode); }, []);
  const stripeOn = mode === "stripe";

  const choose = async (id) => {
    setErr(""); setBusy(id);
    if (stripeOn) {
      try { const r = await billingCall("checkout", { plan: id }); window.location.href = r.url; }   // leaves the page; busy stays on
      catch (e) { setErr(e.message); setBusy(""); }
      return;
    }
    const { error } = await supabase.rpc("start_beta_trial", { chosen: id });
    if (error) { setErr(error.message); setBusy(""); return; }
    await onChosen();
    setBusy("");
  };

  return (
    <Shell wide>
      <div style={{ textAlign: "center", marginBottom: 22 }}>
        <div style={{ fontFamily: F, fontWeight: 600, fontSize: 22, color: P.frost }}>Pick your package{username ? `, ${username}` : ""}</div>
        <div style={{ color: P.dim, fontSize: 14, marginTop: 6 }}>{stripeOn ? "Every package starts with a 7-day free trial. A card is required, you won't be charged until the trial ends, and you can cancel anytime." : "Every package starts with a 7-day free trial. Billed monthly after that."}</div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 14 }}>
        {PLANS.map((rawP) => { const p = { ...rawP, tint: TINTS[rawP.id] }; return (
          <div key={p.id} style={{ ...card, padding: 20, borderTop: `3px solid ${p.tint}`, display: "flex", flexDirection: "column", gap: 10, position: "relative" }}>
            {p.popular && <div style={{ position: "absolute", top: 12, right: 12, fontFamily: F, fontSize: 9, letterSpacing: 1, color: P.bg0, background: p.tint, padding: "2px 8px", borderRadius: 6, fontWeight: 700 }}>MOST POPULAR</div>}
            <div style={{ fontFamily: F, fontWeight: 600, fontSize: 20, color: P.frost, letterSpacing: 0.5 }}>{p.name}</div>
            <div><span style={{ fontFamily: F, fontSize: 34, fontWeight: 600, color: p.tint }}>${p.price}</span><span style={{ color: P.dim, fontSize: 13 }}> /month</span></div>
            <div style={{ color: P.dim, fontSize: 13 }}>{p.blurb}</div>
            <div style={{ fontSize: 14, color: P.txt, display: "grid", gap: 6, margin: "4px 0 8px" }}>
              <div>✓ {p.storesNote}</div>
              <div>✓ {p.circuitsNote} (200 per location)</div>
              <div>✓ {p.seats}</div>
              <div>✓ Pumpdown AI assistant with a monthly usage allowance{p.id !== "technician" ? ", shared by your team" : ""} (smaller during the free trial)</div>
              <div>✓ CSV imports from controllers</div>
              <div>✓ 7-day free trial</div>
            </div>
            <button onClick={() => choose(p.id)} disabled={!!busy || mode === null} style={{ ...primary, marginTop: "auto", padding: "12px 16px", fontSize: 14, opacity: (busy && busy !== p.id) || mode === null ? 0.5 : 1 }}>
              {busy === p.id ? (stripeOn ? "Opening checkout…" : "Starting…") : stripeOn ? "Start 7-day free trial" : "Start free trial"}
            </button>
          </div>
        ); })}
      </div>

      <div style={{ ...card, padding: 14, maxWidth: 440, margin: "18px auto 0" }}>
        <label style={lbl}>Have a promo code?</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input style={inp} value={promo} onChange={(e) => setPromo(e.target.value)} placeholder="PD-XXXX-XXXX" autoCapitalize="characters" autoCorrect="off" />
          <button disabled={promoBusy || promo.trim().length < 4} onClick={applyPromo} style={{ ...primary, whiteSpace: "nowrap", opacity: promoBusy || promo.trim().length < 4 ? 0.5 : 1 }}>{promoBusy ? "Checking…" : "Apply"}</button>
        </div>
      </div>
      {err && <div style={{ color: P.crit, fontSize: 13, textAlign: "center", marginTop: 14 }}>{err}</div>}
      <div style={{ textAlign: "center", color: P.pewter, fontSize: 12, marginTop: 18 }}>
        {stripeOn ? "Payments are handled securely by Stripe. We never see or store your card number." : "Beta: no card is needed during testing. Payments turn on before launch."}
      </div>
      <div style={{ textAlign: "center", color: P.pewter, fontSize: 12, marginTop: 10 }}><a href="/terms.html" target="_blank" rel="noopener" style={{ color: P.dim }}>Terms</a> · <a href="/privacy.html" target="_blank" rel="noopener" style={{ color: P.dim }}>Privacy</a></div>
      <div style={{ textAlign: "center", marginTop: 10 }}>
        <a href="#" onClick={(e) => { e.preventDefault(); onSignOut(); }} style={{ color: P.dim, fontSize: 13 }}>Sign out</a>
      </div>
    </Shell>
  );
}

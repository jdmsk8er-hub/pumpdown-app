import { useState, useEffect } from "react";
import { getSrc } from "./track.js";
import { supabase } from "./supabase.js";
import { P, F, FB, card, inp, primary, DotWave } from "./App.jsx";
import { PLANS } from "./plans.js";
import { TERMS_VERSION } from "./legal.js";
import { Lab, linkBtn, LegalLinks, MotionToggle, RenewConsent } from "./a11y.jsx";
import { billingMode, billingCall } from "./db.js";

const TINTS = { technician: P.cyan, supervisor: "#9D7CFF", contractor: P.magenta };

function Shell({ children, wide }) {
  return (
    <div style={{ minHeight: "100vh", background: `radial-gradient(130% 90% at 80% -10%, #1A0E2E 0%, ${P.bg1} 45%, ${P.bg0} 100%)`, color: P.txt, fontFamily: FB, position: "relative", overflow: "hidden" }}>
      <DotWave />
      <main style={{ position: "relative", zIndex: 1, maxWidth: wide ? 980 : 440, margin: "0 auto", padding: "clamp(36px,9vh,90px) 18px 40px" }}>
        <div style={{ textAlign: "center", marginBottom: 10 }}><img src="/lockup.png" alt="Pumpdown" width="300" height="41" style={{ maxWidth: "86%", height: "auto" }} /></div>
        <div style={{ textAlign: "center", color: P.dim, fontFamily: F, letterSpacing: 4, fontSize: 11, marginBottom: 26 }}>REFRIGERATION</div>
        {children}
        <LegalLinks style={{ justifyContent: "center", marginTop: 22 }} />
        <div style={{ textAlign: "center", marginTop: 8 }}><MotionToggle /></div>
        <div style={{ textAlign: "center", color: P.dim, fontSize: 12, marginTop: 8 }}>Pumpdown Software LLC, doing business as Pumpdown Refrigeration</div>
      </main>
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
        <div role="heading" aria-level={1} style={{ fontFamily: F, fontWeight: 600, fontSize: 20, color: P.frost, letterSpacing: 0.5 }}>{title}</div>

        {mode === "signup" && (
          <div>
            <Lab>Username (your team will see this)</Lab>
            <input style={inp} aria-describedby="un-help" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. johnny_appleseed" autoCapitalize="none" autoCorrect="off" autoComplete="username" required />
            <div id="un-help" style={{ fontSize: 12, color: P.dim, marginTop: 4 }}>3 to 24 letters, numbers or underscores. It doesn't have to be your real name.</div>
          </div>
        )}
        <div>
          <Lab>Email</Lab>
          <input style={inp} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required />
        </div>
        {mode !== "reset" && (
          <div>
            <Lab>Password</Lab>
            <input style={inp} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === "signup" ? "At least 8 characters" : "Your password"} autoComplete={mode === "signup" ? "new-password" : "current-password"} required />
          </div>
        )}

        {mode === "signup" && (
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, color: P.txt, cursor: "pointer" }}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3 }} />
            <span>I'm 18 or older and I agree to the <a href="/terms.html" target="_blank" rel="noopener" style={{ color: P.cyan }}>Terms of Service</a> and have read the <a href="/privacy.html" target="_blank" rel="noopener" style={{ color: P.cyan }}>Privacy Policy</a>.</span>
          </label>
        )}
        {err && <div role="alert" style={{ color: P.crit, fontSize: 13 }}>{err}</div>}
        {info && <div role="status" style={{ color: P.green, fontSize: 13 }}>{info}</div>}

        <button type="submit" disabled={busy} style={{ ...primary, padding: "12px 16px", fontSize: 14, opacity: busy ? 0.6 : 1 }}>
          {busy ? "One sec…" : mode === "signup" ? "Create account" : mode === "login" ? "Log in" : "Send reset link"}
        </button>

        <div style={{ textAlign: "center", fontSize: 13, color: P.dim, display: "grid", gap: 6 }}>
          {mode === "signup" && <span>Already have an account? <button type="button" onClick={() => switchMode("login")} style={{ ...linkBtn, color: P.cyan }}>Log in</button></span>}
          {mode === "login" && <>
            <span>New here? <button type="button" onClick={() => switchMode("signup")} style={{ ...linkBtn, color: P.cyan }}>Create an account</button></span>
            <button type="button" onClick={() => switchMode("reset")} style={{ ...linkBtn, color: P.dim }}>Forgot password?</button>
          </>}
          {mode === "reset" && <button type="button" onClick={() => switchMode("login")} style={{ ...linkBtn, color: P.cyan }}>Back to log in</button>}
        </div>
      </form>
    </Shell>
  );
}

export function PackagePicker({ username, trialUsed, onChosen, onSignOut }) {
  const [busy, setBusy] = useState("");
  const [renewOk, setRenewOk] = useState(false);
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
    if (stripeOn && !renewOk) { setErr("Tick the box above the packages to agree to the monthly charge first."); return; }
    setErr(""); setBusy(id);
    if (stripeOn) {
      try { const r = await billingCall("checkout", { plan: id, autorenew_ok: true }); window.location.href = r.url; }   // leaves the page; busy stays on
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
        <div role="heading" aria-level={1} style={{ fontFamily: F, fontWeight: 600, fontSize: 22, color: P.frost }}>Pick your package{username ? `, ${username}` : ""}</div>
        <div style={{ color: P.dim, fontSize: 14, marginTop: 6 }}>{!stripeOn ? "Every package starts with a 7-day free trial." : trialUsed ? "You've already used your free trial, so billing starts today. Your package renews every month until you cancel." : "Every package starts with a 7-day free trial. A card is required. If you don't cancel before the trial ends, your card is charged the monthly price and your package renews every month until you cancel."}</div>
      </div>

      {stripeOn && <div style={{ maxWidth: 640, margin: "0 auto 18px" }}><RenewConsent checked={renewOk} onChange={setRenewOk} trial={!trialUsed} /></div>}
      {stripeOn && err && <div role="alert" style={{ color: P.crit, fontSize: 14, textAlign: "center", marginBottom: 14 }}>{err}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 14 }}>
        {PLANS.map((rawP) => { const p = { ...rawP, tint: TINTS[rawP.id] }; return (
          <div key={p.id} style={{ ...card, padding: 20, borderTop: `3px solid ${p.tint}`, display: "flex", flexDirection: "column", gap: 10, position: "relative" }}>
            {p.badge && <div style={{ position: "absolute", top: 12, right: 12, fontFamily: F, fontSize: 11, letterSpacing: 1, color: P.bg0, background: p.tint, padding: "2px 8px", borderRadius: 6, fontWeight: 700 }}>{p.badge}</div>}
            <div style={{ fontFamily: F, fontWeight: 600, fontSize: 20, color: P.frost, letterSpacing: 0.5 }}>{p.name}</div>
            <div><span style={{ fontFamily: F, fontSize: 34, fontWeight: 600, color: p.tint }}>${p.price}</span><span style={{ color: P.dim, fontSize: 13 }}> /month{stripeOn ? " plus tax where required" : ""}</span></div>
            {stripeOn && <div style={{ color: P.txt, fontSize: 13 }}>{trialUsed ? "Charged today, then" : "Free for 7 days, then"} ${p.price} every month until you cancel.</div>}
            <div style={{ color: P.dim, fontSize: 13 }}>{p.blurb}</div>
            <div style={{ fontSize: 14, color: P.txt, display: "grid", gap: 6, margin: "4px 0 8px" }}>
              <div>✓ {p.storesNote}</div>
              <div>✓ {p.circuitsNote} (200 per location)</div>
              <div>✓ {p.seats}</div>
              <div>✓ Pumpdown AI assistant with a monthly usage allowance{p.id !== "technician" ? ", shared by your team" : ""} (smaller during the free trial)</div>
              <div>✓ PDF and CSV report imports (Danfoss)</div>
              {!trialUsed && <div>✓ 7-day free trial</div>}
            </div>
            <button onClick={() => choose(p.id)} disabled={!!busy || mode === null} style={{ ...primary, marginTop: "auto", padding: "12px 16px", fontSize: 14, opacity: (busy && busy !== p.id) || mode === null || (stripeOn && !renewOk) ? 0.6 : 1 }}>
              {busy === p.id ? (stripeOn ? "Opening checkout…" : "Starting…") : stripeOn ? (trialUsed ? `Subscribe to ${p.name}` : `Start 7-day free trial of ${p.name}`) : `Start free trial of ${p.name}`}
            </button>
          </div>
        ); })}
      </div>

      <div style={{ ...card, padding: 14, maxWidth: 440, margin: "18px auto 0" }}>
        <Lab>Have a promo code?</Lab>
        <div style={{ display: "flex", gap: 8 }}>
          <input style={inp} value={promo} onChange={(e) => setPromo(e.target.value)} placeholder="PD-XXXX-XXXX" autoCapitalize="characters" autoCorrect="off" />
          <button disabled={promoBusy || promo.trim().length < 4} onClick={applyPromo} style={{ ...primary, whiteSpace: "nowrap", opacity: promoBusy || promo.trim().length < 4 ? 0.5 : 1 }}>{promoBusy ? "Checking…" : "Apply"}</button>
        </div>
      </div>
      {!stripeOn && err && <div role="alert" style={{ color: P.crit, fontSize: 13, textAlign: "center", marginTop: 14 }}>{err}</div>}
      <div style={{ textAlign: "center", color: P.dim, fontSize: 12, marginTop: 18 }}>
        {stripeOn ? "Payments are handled securely by Stripe. We never see or store your full card number." : "Beta: no card is needed during testing. Payments turn on before launch."}
      </div>
      <div style={{ textAlign: "center", marginTop: 10 }}>
        <button type="button" onClick={() => onSignOut()} style={{ ...linkBtn, color: P.dim, fontSize: 13 }}>Sign out</button>
      </div>
    </Shell>
  );
}

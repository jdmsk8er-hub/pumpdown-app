import React, { useEffect, useState, useCallback } from "react";
import { createRoot } from "react-dom/client";
import App, { P, F } from "./App.jsx";
import { AuthScreen, PackagePicker } from "./Auth.jsx";
import { supabase } from "./supabase.js";
import { myJoinRequest, billingCall } from "./db.js";
import { JoinConsent, JoinWaiting } from "./JoinTeam.jsx";
import { TermsGate } from "./TermsGate.jsx";
import { TERMS_VERSION } from "./legal.js";
import InstallPrompt from "./InstallPrompt.jsx";
import Admin from "./Admin.jsx";
import { logAppVisit } from "./track.js";
import { linkBtn } from "./a11y.jsx";

function Loading({ text = "LOADING…" }) {
  return <div role="status" style={{ minHeight: "100vh", background: P.bg0, color: P.dim, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F, letterSpacing: 2 }}>{text}</div>;
}

function TrialBar({ profile }) {
  if (profile.subscription_status !== "trialing" || !profile.trial_ends_at) return null;
  const ms = new Date(profile.trial_ends_at).getTime() - Date.now();
  const days = Math.ceil(ms / 86400000);
  const ended = ms <= 0;
  return (
    <div role="status" style={{ background: ended ? "#3A1020" : "#1B1238", color: ended ? P.crit : P.cyan, fontFamily: F, fontSize: 12, letterSpacing: 0.5, textAlign: "center", padding: "6px 10px", borderBottom: `1px solid ${P.line}` }}>
      {ended ? "Your free trial has ended. You can still view your data, but adding locations is paused." : `Free trial: ${days} day${days === 1 ? "" : "s"} left`}
    </div>
  );
}


function BillingBar({ profile }) {
  const st = profile.subscription_status;
  const end = profile.period_end ? new Date(profile.period_end).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
  const note = (txt, bg, col) => <div role="status" style={{ background: bg, color: col, fontFamily: F, fontSize: 12, letterSpacing: 0.5, textAlign: "center", padding: "6px 10px", borderBottom: `1px solid ${P.line}` }}>{txt}</div>;
  if (profile.parent_id || profile.comped) return null;
  if (st === "past_due") return note("Your last payment didn't go through. Open the menu → Package and billing → Manage card and invoices to update your card.", "#3A1020", P.crit);
  if (st === "canceled" && profile.stripe_subscription_id) return note("Your subscription has ended. Open the menu → Package and billing to subscribe again.", "#3A1020", P.crit);
  if (profile.cancel_at_end && end && (st === "active" || st === "trialing")) return note(`Your subscription is canceled and ends on ${end}. You can turn it back on from the menu → Package and billing.`, "#2A2210", P.amber);
  return null;
}

function Root() {
  const [session, setSession] = useState(undefined); // undefined = still checking
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => { const h = () => setHash(window.location.hash); window.addEventListener("hashchange", h); return () => window.removeEventListener("hashchange", h); }, []);
  useEffect(() => { logAppVisit(supabase); }, []);
  const [profile, setProfile] = useState(null);
  const [profileLoaded, setProfileLoaded] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, s) => setSession(s ?? null));
    return () => sub.subscription.unsubscribe();
  }, []);

  const loadProfile = useCallback(async (uid) => {
    for (let i = 0; i < 3; i++) {
      const { data } = await supabase.from("profiles").select("*").eq("id", uid).maybeSingle();
      if (data) { setProfile(data); setProfileLoaded(true); return data; }
      await new Promise((r) => setTimeout(r, 600));
    }
    setProfile(null); setProfileLoaded(true);
    return null;
  }, []);

  const uid = session?.user?.id;
  useEffect(() => {
    setProfile(null); setProfileLoaded(false);
    if (uid) loadProfile(uid);
  }, [uid, loadProfile]);

  // an invite link opened while signed in: remember the code, then tidy the address bar
  useState(() => {
    try {
      const u = new URL(window.location.href);
      const c = u.searchParams.get("invite");
      if (c) {
        localStorage.setItem("pd_invite", c.trim().toUpperCase());
        u.searchParams.delete("invite");
        window.history.replaceState({}, "", u.pathname + (u.search || "") + u.hash);
      }
    } catch (e) {}
    return 0;
  });
  // coming back with the browser's back arrow (from Stripe's portal or checkout) can show a stale frozen page; reload it fresh
  useEffect(()=>{ const h=e=>{ if(e.persisted) window.location.reload(); }; window.addEventListener("pageshow",h); return ()=>window.removeEventListener("pageshow",h); },[]);

  // coming back from Stripe Checkout (?billing=success|topup|cancel)
  const [ret] = useState(() => {
    try {
      const u = new URL(window.location.href); const b = u.searchParams.get("billing");
      if (b) { u.searchParams.delete("billing"); window.history.replaceState({}, "", u.pathname + (u.search || "") + u.hash); }
      return ["success", "topup", "cancel"].includes(b) ? b : "";
    } catch (e) { return ""; }
  });
  const [payWait, setPayWait] = useState(ret === "success" ? "waiting" : "");   // waiting | slow | ""
  const [notice, setNotice] = useState(ret === "cancel" ? "Checkout canceled. You weren't charged." : ret === "topup" ? "Payment received. Your AI top-up shows up in a few seconds." : "");
  useEffect(() => {
    if (!uid || !profileLoaded) return;
    if (ret === "topup") { let n = 0; const t = setInterval(() => { loadProfile(uid); if (++n >= 5) clearInterval(t); }, 3000); return () => clearInterval(t); }
  }, [uid, profileLoaded]);
  useEffect(() => {
    if (payWait !== "waiting" || !uid || !profileLoaded) return;
    let n = 0, stop = false;
    const tick = async () => {
      const p = await loadProfile(uid);
      if (stop) return;
      if (p && p.plan && ["trialing", "active"].includes(p.subscription_status)) { setPayWait(""); setNotice("You're all set. Welcome to Pumpdown."); return; }
      if (++n >= 15) { setPayWait("slow"); return; }
      setTimeout(tick, 2000);
    };
    tick();
    return () => { stop = true; };
  }, [payWait === "waiting", uid, profileLoaded]);

  // someone who joined a team: make sure their own paid subscription is cancelled (the server also sweeps hourly)
  const [swept, setSwept] = useState(false);
  useEffect(() => {
    if (swept || !profile?.parent_id || !profile?.stripe_subscription_id) return;
    setSwept(true); billingCall("process_queue").catch(() => {});
  }, [profile?.parent_id, profile?.stripe_subscription_id]);

  const [consentDone, setConsentDone] = useState(false);
  const [waitReq, setWaitReq] = useState(null);
  const loadWait = useCallback(() => { myJoinRequest().then(setWaitReq).catch(() => setWaitReq(null)); }, []);

  // Joining a team: an invite code from the link (kept in the browser) or saved with the account at sign-up
  const inviteCode = (() => {
    let c = "";
    try { c = localStorage.getItem("pd_invite") || ""; } catch (e) {}
    return c || session?.user?.user_metadata?.invite || "";
  })();
  const [joinTried, setJoinTried] = useState(false);
  const [joining, setJoining] = useState(false);
  const [inviteMsg, setInviteMsg] = useState("");
  const canJoin = !!profile && !profile.parent_id && !profile.plan && profile.subscription_status === "incomplete" && !!inviteCode && !joinTried;
  useEffect(() => {
    if (!canJoin) return;
    setJoinTried(true);
    setJoining(true);
    (async () => {
      const { error } = await supabase.rpc("accept_invite", { invite_code: inviteCode });
      try { localStorage.removeItem("pd_invite"); } catch (e) {}
      if (error) setInviteMsg(error.message);
      await loadProfile(uid);
      setJoining(false);
    })();
  }, [canJoin]);

  const solo = !!profile && !profile.parent_id && !!profile.plan && profile.subscription_status !== "incomplete";
  useEffect(() => { if (solo) loadWait(); else setWaitReq(null); }, [solo, uid, loadWait]);
  // a signed-in member who opens an invite link: nothing to do, drop it
  useEffect(() => {
    if (profile?.parent_id && inviteCode) { try { localStorage.removeItem("pd_invite"); } catch (e) {} }
  }, [profile?.parent_id, inviteCode]);
  const needsConsent = solo && !!inviteCode && !consentDone && !waitReq;

  // Terms: people who ticked the box at sign-up are recorded automatically; everyone else sees a short gate
  const needsTerms = !!profile && profile.terms_version !== TERMS_VERSION;
  const signedUpWithTerms = session?.user?.user_metadata?.terms === TERMS_VERSION;
  const [termsTried, setTermsTried] = useState(false);
  const [termsFailed, setTermsFailed] = useState(false);
  useEffect(() => {
    if (!needsTerms || !signedUpWithTerms || termsTried) return;
    setTermsTried(true);
    supabase.rpc("accept_terms", { p_version: TERMS_VERSION }).then(({ error }) => { if (error) setTermsFailed(true); else loadProfile(uid); });
  }, [needsTerms, signedUpWithTerms, termsTried]);

  const signOut = () => supabase.auth.signOut();

  if (session === undefined) return <Loading />;
  if (!session) return <AuthScreen />;
  if (!profileLoaded) return <Loading />;
  if (!profile) {
    return (
      <div style={{ minHeight: "100vh", background: P.bg0, color: P.txt, display: "flex", flexDirection: "column", gap: 12, alignItems: "center", justifyContent: "center", fontFamily: F, padding: 20, textAlign: "center" }}>
        <div>We couldn't load your account.</div>
        <button onClick={() => loadProfile(uid)} style={{ padding: "10px 16px" }}>Try again</button>
        <button onClick={signOut} style={{ padding: "10px 16px" }}>Sign out</button>
      </div>
    );
  }
  if (payWait === "waiting") return <Loading text="FINISHING YOUR SUBSCRIPTION…" />;
  if (payWait === "slow") {
    return (
      <div style={{ minHeight: "100vh", background: P.bg0, color: P.txt, display: "flex", flexDirection: "column", gap: 12, alignItems: "center", justifyContent: "center", fontFamily: F, padding: 20, textAlign: "center" }}>
        <div>Your payment went through, but it's taking longer than usual to show up.</div>
        <div style={{ color: P.dim, fontSize: 13 }}>Give it a minute, then try again. If it still doesn't show, email support and we'll sort it out. You won't be charged twice.</div>
        <button onClick={() => { setPayWait("waiting"); }} style={{ padding: "10px 16px" }}>Check again</button>
        <button onClick={() => { setPayWait(""); }} style={{ padding: "10px 16px" }}>Continue</button>
      </div>
    );
  }
  if (needsTerms) return signedUpWithTerms && !termsFailed ? <Loading /> : <TermsGate onAccepted={() => loadProfile(uid)} onSignOut={signOut} />;
  if (canJoin || joining) return <Loading text="JOINING YOUR TEAM…" />;
  if (needsConsent) {
    return <JoinConsent code={inviteCode} onDone={(joined) => { if (joined) { window.location.reload(); return; } setConsentDone(true); loadWait(); loadProfile(uid); }} />;
  }
  if (!profile.parent_id && (!profile.plan || profile.subscription_status === "incomplete")) {
    return <>{notice && <div role="status" style={{ background: "#1B1238", color: P.cyan, fontFamily: F, fontSize: 13, textAlign: "center", padding: "6px 10px" }}>{notice} <button onClick={() => setNotice("")} style={{ ...linkBtn, color: P.dim }}>Dismiss</button></div>}<PackagePicker trialUsed={!!profile.trial_used} username={profile.username} onChosen={() => loadProfile(uid)} onSignOut={signOut} /></>;
  }
  if (hash === "#admin") return <Admin onBack={() => { window.location.hash = ""; }} />;
  return (
    <>
      {inviteMsg && <div role="alert" style={{ background: "#3A1020", color: P.crit, fontFamily: F, fontSize: 12, textAlign: "center", padding: "6px 10px" }}>Couldn't join the team: {inviteMsg}</div>}
      {waitReq && <JoinWaiting req={waitReq} onChanged={loadWait} />}
      {notice && <div role="status" style={{ background: "#102A22", color: P.green, fontFamily: F, fontSize: 12, textAlign: "center", padding: "6px 10px" }}>{notice} <button onClick={() => setNotice("")} style={{ ...linkBtn, color: P.dim }}>Dismiss</button></div>}
      <BillingBar profile={profile} />
      <TrialBar profile={profile} />
      <App profile={profile} onSignOut={signOut} refreshProfile={() => loadProfile(uid)} />
      <InstallPrompt />
    </>
  );
}

createRoot(document.getElementById("root")).render(<Root />);

// a tiny service worker (it caches nothing) so Android browsers treat Pumpdown as an installable app
if ("serviceWorker" in navigator) { window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); }); }

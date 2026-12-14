import React, { useEffect, useState, useCallback } from "react";
import { createRoot } from "react-dom/client";
import App, { P, F } from "./App.jsx";
import { AuthScreen, PackagePicker } from "./Auth.jsx";
import { supabase } from "./supabase.js";
import { myJoinRequest } from "./db.js";
import { JoinConsent, JoinWaiting } from "./JoinTeam.jsx";
import { TermsGate } from "./TermsGate.jsx";
import { TERMS_VERSION } from "./legal.js";

function Loading({ text = "LOADING…" }) {
  return <div style={{ minHeight: "100vh", background: P.bg0, color: P.dim, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F, letterSpacing: 2 }}>{text}</div>;
}

function TrialBar({ profile }) {
  if (profile.subscription_status !== "trialing" || !profile.trial_ends_at) return null;
  const ms = new Date(profile.trial_ends_at).getTime() - Date.now();
  const days = Math.ceil(ms / 86400000);
  const ended = ms <= 0;
  return (
    <div style={{ background: ended ? "#3A1020" : "#1B1238", color: ended ? P.crit : P.cyan, fontFamily: F, fontSize: 12, letterSpacing: 0.5, textAlign: "center", padding: "6px 10px", borderBottom: `1px solid ${P.line}` }}>
      {ended ? "Your free trial has ended. You can still view your data, but adding locations is paused." : `Free trial: ${days} day${days === 1 ? "" : "s"} left`}
    </div>
  );
}


function Root() {
  const [session, setSession] = useState(undefined); // undefined = still checking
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
      if (data) { setProfile(data); setProfileLoaded(true); return; }
      await new Promise((r) => setTimeout(r, 600));
    }
    setProfile(null); setProfileLoaded(true);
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
  if (needsTerms) return signedUpWithTerms && !termsFailed ? <Loading /> : <TermsGate onAccepted={() => loadProfile(uid)} onSignOut={signOut} />;
  if (canJoin || joining) return <Loading text="JOINING YOUR TEAM…" />;
  if (needsConsent) {
    return <JoinConsent code={inviteCode} onDone={(joined) => { if (joined) { window.location.reload(); return; } setConsentDone(true); loadWait(); loadProfile(uid); }} />;
  }
  if (!profile.parent_id && (!profile.plan || profile.subscription_status === "incomplete")) {
    return <PackagePicker username={profile.username} onChosen={() => loadProfile(uid)} onSignOut={signOut} />;
  }
  return (
    <>
      {inviteMsg && <div style={{ background: "#3A1020", color: P.crit, fontFamily: F, fontSize: 12, textAlign: "center", padding: "6px 10px" }}>Couldn't join the team: {inviteMsg}</div>}
      {waitReq && <JoinWaiting req={waitReq} onChanged={loadWait} />}
      <TrialBar profile={profile} />
      <App profile={profile} onSignOut={signOut} refreshProfile={() => loadProfile(uid)} />
    </>
  );
}

createRoot(document.getElementById("root")).render(<Root />);

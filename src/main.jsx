import React, { useEffect, useState, useCallback } from "react";
import { createRoot } from "react-dom/client";
import App, { P, F } from "./App.jsx";
import { AuthScreen, PackagePicker } from "./Auth.jsx";
import { supabase } from "./supabase.js";

function Loading() {
  return <div style={{ minHeight: "100vh", background: P.bg0, color: P.dim, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F, letterSpacing: 2 }}>LOADING…</div>;
}

function TrialBar({ profile }) {
  if (profile.subscription_status !== "trialing" || !profile.trial_ends_at) return null;
  const ms = new Date(profile.trial_ends_at).getTime() - Date.now();
  const days = Math.ceil(ms / 86400000);
  const ended = ms <= 0;
  return (
    <div style={{ background: ended ? "#3A1020" : "#1B1238", color: ended ? P.crit : P.cyan, fontFamily: F, fontSize: 12, letterSpacing: 0.5, textAlign: "center", padding: "6px 10px", borderBottom: `1px solid ${P.line}` }}>
      {ended ? "Your free trial has ended. You can still view your data, but adding stores is paused." : `Free trial: ${days} day${days === 1 ? "" : "s"} left`}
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
  if (!profile.plan || profile.subscription_status === "incomplete") {
    return <PackagePicker username={profile.username} onChosen={() => loadProfile(uid)} onSignOut={signOut} />;
  }
  return (
    <>
      <TrialBar profile={profile} />
      <App profile={profile} onSignOut={signOut} refreshProfile={() => loadProfile(uid)} />
    </>
  );
}

createRoot(document.getElementById("root")).render(<Root />);

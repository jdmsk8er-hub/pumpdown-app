import React, { useEffect, useRef, useState } from "react";
import { P, F } from "./App.jsx";
import { Overlay } from "./a11y.jsx";
import { installEnv } from "./install.js";

const KEY = "pd_install_hide";
const HIDE_MS = 14 * 86400000;

function hidden() {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "forever") return true;
    return !!v && Date.now() - Number(v) < HIDE_MS;
  } catch (e) { return false; }
}
function hide(forever) { try { localStorage.setItem(KEY, forever ? "forever" : String(Date.now())); } catch (e) {} }

const ShareIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={P.cyan} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ verticalAlign: "middle" }}>
    <path d="M12 3v12" /><path d="M8 7l4-4 4 4" /><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
  </svg>
);

function Step({ n, children }) {
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "flex-start", marginBottom: 14 }}>
      <div style={{ flexShrink: 0, width: 26, height: 26, borderRadius: "50%", background: `linear-gradient(135deg, ${P.btn1}, ${P.btn2})`, color: "#fff", fontWeight: 700, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center" }}>{n}</div>
      <div style={{ fontSize: 14.5, lineHeight: 1.45, color: P.txt }}>{children}</div>
    </div>
  );
}

export default function InstallPrompt() {
  const [env] = useState(installEnv);
  const [bar, setBar] = useState(false);
  const [sheet, setSheet] = useState(false);
  const dp = useRef(null);
  const [canPrompt, setCanPrompt] = useState(false);

  useEffect(() => {
    if (!env.mobile || env.standalone) return;
    const onBip = (e) => { e.preventDefault(); dp.current = e; setCanPrompt(true); };
    const onInstalled = () => { hide(true); setBar(false); setSheet(false); dp.current = null; setCanPrompt(false); };
    const onOpen = () => { setBar(false); setSheet(true); };
    window.addEventListener("beforeinstallprompt", onBip);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("pd-install-open", onOpen);
    const t = setTimeout(() => { if (!hidden()) setBar(true); }, 3500);
    return () => { clearTimeout(t); window.removeEventListener("beforeinstallprompt", onBip); window.removeEventListener("appinstalled", onInstalled); window.removeEventListener("pd-install-open", onOpen); };
  }, []);

  if (!env.mobile || env.standalone) return null;

  const install = async () => {
    if (dp.current) {
      try {
        dp.current.prompt();
        const r = await dp.current.userChoice;
        dp.current = null; setCanPrompt(false);
        if (r && r.outcome === "accepted") { hide(true); setBar(false); return; }
      } catch (e) {}
      return;
    }
    setBar(false); setSheet(true);
  };
  const notNow = () => { hide(false); setBar(false); };

  const btn = { border: "none", borderRadius: 8, padding: "9px 14px", fontFamily: F, fontWeight: 600, fontSize: 13, cursor: "pointer", letterSpacing: 0.4 };

  return (
    <>
      {bar && !sheet && (
        <div role="region" aria-label="Install Pumpdown" style={{ position: "fixed", left: 10, right: 10, bottom: 10, zIndex: 60, maxWidth: 520, margin: "0 auto", background: "rgba(21,15,46,.97)", border: `1px solid ${P.lineLt}`, borderRadius: 14, padding: "12px 14px", boxShadow: "0 10px 40px rgba(0,0,0,.55)", fontFamily: F }}>
          <div style={{ color: P.frost, fontWeight: 600, fontSize: 15, marginBottom: 2 }}>Put Pumpdown on your Home Screen</div>
          <div style={{ color: P.dim, fontSize: 12.5, marginBottom: 10 }}>Opens like an app, full screen. No app store, nothing to download.</div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button onClick={notNow} style={{ ...btn, background: "transparent", color: P.dim, border: `1px solid ${P.line}` }}>Not now</button>
            <button onClick={install} style={{ ...btn, background: `linear-gradient(135deg, ${P.btn1}, ${P.btn2})`, color: "#fff" }}>{canPrompt ? "Install app" : "Show me how"}</button>
          </div>
        </div>
      )}
      {sheet && (
        <>
          <div onClick={() => setSheet(false)} style={{ position: "fixed", inset: 0, background: "rgba(4,2,10,.65)", zIndex: 70 }} />
          <Overlay label="Add Pumpdown to your Home Screen" onClose={() => setSheet(false)} style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 80, maxWidth: 520, margin: "0 auto", background: P.bg1, borderTop: `1px solid ${P.lineLt}`, borderRadius: "18px 18px 0 0", padding: "18px 18px 24px", fontFamily: F, maxHeight: "85vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ color: P.frost, fontWeight: 600, fontSize: 17 }}>{env.inApp ? "Open in your browser first" : "Add Pumpdown to your Home Screen"}</div>
              <button onClick={() => setSheet(false)} aria-label="Close" style={{ background: "none", border: "none", color: P.dim, fontSize: 22, cursor: "pointer", padding: 4 }}>×</button>
            </div>
            {env.inApp ? (
              <>
                <div style={{ color: P.dim, fontSize: 13.5, marginBottom: 14 }}>You're inside another app's built-in browser, which can't add icons to your Home Screen.</div>
                <Step n={1}>Tap the <b>···</b> menu (or the <b>share</b> icon) in the corner of this screen.</Step>
                <Step n={2}>Choose <b>Open in Safari</b> or <b>Open in browser</b>.</Step>
                <Step n={3}>Sign in again if asked, then tap <b>Add to Home Screen</b> from the banner.</Step>
              </>
            ) : env.ios ? (
              <>
                <Step n={1}>Tap the <b>Share</b> button <ShareIcon /> in Safari (bottom of the screen on iPhone, top on iPad).</Step>
                <Step n={2}>Scroll down and tap <b>Add to Home Screen</b>.</Step>
                <Step n={3}>Tap <b>Add</b>. The Pumpdown icon shows up with your other apps.</Step>
                <div style={{ color: P.pewter, fontSize: 12, marginTop: 4 }}>Works best from Safari. If you don't see "Add to Home Screen," scroll the share menu further down.</div>
              </>
            ) : (
              <>
                <Step n={1}>Tap the <b>⋮</b> menu in the top right of Chrome.</Step>
                <Step n={2}>Tap <b>Install app</b> (or <b>Add to Home screen</b>).</Step>
                <Step n={3}>Tap <b>Install</b>. The Pumpdown icon shows up with your other apps.</Step>
              </>
            )}
            <div style={{ borderTop: `1px solid ${P.line}`, marginTop: 8, paddingTop: 12, color: P.pewter, fontSize: 12.5, lineHeight: 1.5 }}>
              It's the same secure site you're on now (look for the padlock in the address bar). Adding it just puts a shortcut on your phone. It doesn't install anything else or get extra access to your phone.
            </div>
            <button onClick={() => setSheet(false)} style={{ ...btn, width: "100%", marginTop: 14, background: P.panel, color: P.txt, border: `1px solid ${P.line}` }}>Got it</button>
          </Overlay>
        </>
      )}
    </>
  );
}

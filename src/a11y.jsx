// Accessibility helpers shared by every screen: keyboard-friendly cards, linked form labels, proper pop-ups, and the
// "pause the moving background" switch.
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { P, lbl } from "./theme.js";

// Spread onto a clickable card or row so it also works from the keyboard and is announced as a button.
export const tap = (fn, label) => ({
  role: "button", tabIndex: 0, onClick: fn,
  onKeyDown: (e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(e); } },
  ...(label ? { "aria-label": label } : {}),
});

// Hides a file input from view but keeps it reachable with the Tab key (display:none removes it completely).
export const hiddenInput = { position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0 };

// A text-style button, for actions that used to be links to "#".
export const linkBtn = { background: "none", border: "none", padding: "4px 2px", font: "inherit", cursor: "pointer", textDecoration: "underline" };

// A field label that ties itself to the first text box or dropdown after it.
export function Lab({ children }) {
  const id = useId(); const ref = useRef(null);
  useLayoutEffect(() => {
    const me = ref.current; if (!me || !me.parentElement) return;
    const el = [...me.parentElement.querySelectorAll("input:not([type=file]):not([type=checkbox]),select,textarea")]
      .find((x) => me.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (el) { if (!el.id) el.id = "f" + id.replace(/:/g, ""); me.htmlFor = el.id; } else me.removeAttribute("for");
  });
  return <label ref={ref} style={lbl}>{children}</label>;
}

// A pop-up panel: focus moves in, Tab stays inside, Escape closes it, and focus goes back where it was.
export function Overlay({ label, onClose, style, className, children }) {
  const ref = useRef(null); const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const before = document.activeElement; const box = ref.current; box?.focus({ preventScroll: true });
    const key = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); close.current?.(); return; }
      if (e.key !== "Tab" || !box) return;
      const all = [...box.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex="0"]')].filter((x) => x.getClientRects().length && !x.closest("[inert]"));
      if (!all.length) { e.preventDefault(); return; }
      const first = all[0], last = all[all.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || at === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
      else if (!box.contains(at)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); if (before && before.isConnected) before.focus?.({ preventScroll: true }); };
  }, []);
  return <div ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={className} style={{ ...style, outline: "none" }}>{children}</div>;
}

// ── moving background on / off (saved on this device) ──
const MKEY = "pd_motion";
export const motionOff = () => { try { return localStorage.getItem(MKEY) === "off"; } catch (e) { return false; } };
const paint = () => { try { document.documentElement.toggleAttribute("data-still", motionOff()); } catch (e) {} };
paint();
export function useMotionOff() {
  const [off, setOff] = useState(motionOff);
  useEffect(() => { const h = () => setOff(motionOff()); window.addEventListener("pd-motion", h); return () => window.removeEventListener("pd-motion", h); }, []);
  return off;
}
export function MotionToggle({ style }) {
  const off = useMotionOff();
  const flip = () => { try { if (off) localStorage.removeItem(MKEY); else localStorage.setItem(MKEY, "off"); } catch (e) {} paint(); window.dispatchEvent(new Event("pd-motion")); };
  return <button type="button" onClick={flip} style={{ ...linkBtn, color: P.dim, fontSize: 12.5, ...style }}>{off ? "Turn moving background on" : "Pause moving background"}</button>;
}

export function LegalLinks({ style }) {
  const a = { color: P.dim, whiteSpace: "nowrap", display: "inline-block", padding: "5px 0" };
  const L = [["/terms.html", "Terms"], ["/privacy.html", "Privacy"], ["/refunds.html", "Refunds and cancellation"], ["/cookies.html", "Cookies"], ["/accessibility.html", "Accessibility"]];
  return <nav aria-label="Legal" style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 12, ...style }}>{L.map(([h, t]) => <a key={h} href={h} target="_blank" rel="noopener" style={a}>{t}</a>)}</nav>;
}

// Clear agreement to the monthly charge, shown right next to the button that starts a subscription.
export function RenewConsent({ checked, onChange, trial }) {
  return (
    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5, color: P.frost, cursor: "pointer", border: `1px solid ${P.lineLt}`, borderRadius: 10, padding: "12px 14px", background: P.panel, textAlign: "left" }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18, flexShrink: 0 }} />
      <span><b>This is a subscription that renews automatically.</b> {trial ? "After the 7-day free trial, I agree" : "I agree"} that my card will be charged the monthly price of the package I pick, plus tax where required, every month until I cancel. I can cancel any time in the app under Menu → Package and billing → Cancel subscription.{trial ? " If I cancel before the trial ends, I pay nothing." : ""} <a href="/refunds.html" target="_blank" rel="noopener" style={{ color: P.cyan }}>Refund and cancellation policy</a></span>
    </label>
  );
}

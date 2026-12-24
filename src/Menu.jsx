// The main menu. Few choices first (Hick's Law: fewer options, faster picks), details one level down.
//  - Staged focus: opening a group slides it in while the first level steps back and dims.
//  - Pulse to confirm: a tapped row pulses before it acts, and signing out asks for a second tap.
//  - Rubber band: pulling past the top, bottom or side stretches and springs back. Swipe left closes, swipe right goes back.
// All of it switches off for "reduce motion" and "Pause moving background".
import React, { useEffect, useRef, useState } from "react";
import { P, F, FB, inp } from "./theme.js";
import { Overlay, MotionToggle, LegalLinks, motionOff } from "./a11y.jsx";
import { CONTACT_EMAIL } from "./legal.js";

const calm = () => { try { return motionOff() || window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
const wait = (ms) => new Promise((r) => setTimeout(r, calm() ? 0 : ms));
const band = (x, size) => Math.sign(x) * size * (1 - 1 / ((Math.abs(x) * 0.5) / size + 1));   // the further you pull, the harder it resists
const SPRING = "transform .42s cubic-bezier(.2,1.35,.4,1)";

const CSS = `
.pdm-box{animation:pdm-in .26s cubic-bezier(.2,.8,.2,1)}
.pdm-pane{position:absolute;inset:0;overflow-y:auto;overscroll-behavior:none;transition:transform .3s cubic-bezier(.2,.8,.2,1),opacity .3s;padding:16px 16px calc(24px + env(safe-area-inset-bottom))}
.pdm-root[data-back="1"]{transform:translateX(-22%) scale(.96);opacity:.25}
.pdm-sub{background:${P.bg1};box-shadow:-24px 0 50px -20px #000}
.pdm-sub[data-in="0"]{transform:translateX(100%)}
.pdm-row{display:flex;align-items:center;gap:12px;width:100%;min-height:58px;padding:10px 14px;margin-bottom:8px;text-align:left;cursor:pointer;color:${P.frost};background:${P.panel};border:1px solid ${P.line};border-radius:14px;font-family:${F};transition:border-color .15s,background .15s}
.pdm-row:hover,.pdm-row:active{border-color:${P.lineLt};background:${P.panel2}}
.pdm-row[aria-current]{border-color:#9D7CFF}
.pdm-sub[data-in="1"] .pdm-row{animation:pdm-up .3s both cubic-bezier(.2,.8,.2,1);animation-delay:calc(var(--i)*28ms + 60ms)}
.pdm-row.pulse,.pdm-sub[data-in="1"] .pdm-row.pulse{animation:pdm-pulse .22s ease-out both}
.pd-ask{animation:pdm-ask 1s ease-in-out 3}
@keyframes pdm-in{from{transform:translateX(-100%)}}
@keyframes pdm-up{from{opacity:0;transform:translateY(10px)}}
@keyframes pdm-pulse{0%{transform:scale(1)}40%{transform:scale(.965)}100%{transform:scale(1);border-color:#F062C0;box-shadow:0 0 0 5px #F062C033}}
@keyframes pdm-ask{50%{box-shadow:0 0 0 6px #FB577333}}
@media (prefers-reduced-motion:reduce){.pdm-pane{transition:none}}
[data-still] .pdm-pane{transition:none}
`;
export const MenuStyles = () => <style>{CSS}</style>;

const svg = (d) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#9D7CFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>{d}</svg>;
const ICON = {
  loc: svg(<><path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></>),
  imp: svg(<><path d="M12 3v12M8 11l4 4 4-4" /><path d="M4 17v3h16v-3" /></>),
  tools: svg(<><path d="M12 14l4-4" /><path d="M4 18a9 9 0 1 1 16 0z" /></>),
  team: svg(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>),
  bill: svg(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h4" /></>),
};

function Row({ id, icon, label, hint, more, alert, current, pulse, onPick, i = 0 }) {
  return (
    <button type="button" data-row={id} className={"pdm-row" + (pulse === id ? " pulse" : "")} style={{ "--i": Math.min(i, 8) }} aria-haspopup={more ? "true" : undefined} aria-current={current ? "page" : undefined} onClick={() => onPick(id)}>
      {icon}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 600, fontSize: 16, letterSpacing: 0.3 }}>{label}</span>
        {hint && <span style={{ display: "block", fontSize: 12.5, color: P.dim, fontFamily: FB, marginTop: 2 }}>{hint}</span>}
      </span>
      {alert && <span style={{ fontSize: 12, fontWeight: 600, color: P.crit, whiteSpace: "nowrap" }}>{alert}</span>}
      {more && <span aria-hidden="true" style={{ color: P.dim, fontSize: 20 }}>›</span>}
    </button>
  );
}

export default function Menu({ user, screen, storeId, locations, packageHint, teamHint, isAdmin, canInstall, onGo, onStore, onAdmin, onInstall, onSignOut, onClose }) {
  const [sub, setSub] = useState("");      // which group is open; "" = first level
  const [shown, setShown] = useState("");  // keeps a group's rows drawn while it slides away
  const [pulse, setPulse] = useState("");
  const [ask, setAsk] = useState(false);
  const [find, setFind] = useState("");
  const rootRef = useRef(null), subRef = useRef(null), backRef = useRef(null), busy = useRef(false), live = useRef({});

  const slideOut = async (then) => {
    const box = rootRef.current?.closest("[role=dialog]");
    if (box && !calm()) { box.style.transition = "transform .2s ease-in"; box.style.transform = "translateX(-104%)"; }
    await wait(200); onClose(); then?.();
  };
  const back = () => { const from = sub; setSub(""); setAsk(false); setTimeout(() => rootRef.current?.querySelector(`[data-row="${from}"]`)?.focus({ preventScroll: true }), 30); };
  const open = (g) => { setShown(g); setFind(""); requestAnimationFrame(() => { setSub(g); if (subRef.current) subRef.current.scrollTop = 0; setTimeout(() => backRef.current?.focus({ preventScroll: true }), 40); }); };
  const act = (fn) => async (id) => {
    if (busy.current) return; busy.current = true;
    setPulse(id); await wait(210);
    fn(); await slideOut();
  };
  const into = async (g) => { if (busy.current) return; busy.current = true; setPulse(g); await wait(130); setPulse(""); open(g); busy.current = false; };
  live.current = { sub, back, slideOut };

  // rubber band + swipes
  useEffect(() => {
    const box = rootRef.current?.closest("[role=dialog]"); if (!box) return;
    let s = null, wheelT = 0, pull = 0;
    const paneOf = () => (live.current.sub ? subRef.current : rootRef.current);
    const spring = (el) => { if (!el) return; el.style.transition = SPRING; el.style.transform = ""; };
    const start = (e) => { if (e.touches.length !== 1 || calm()) { s = null; return; } const t = e.touches[0]; s = { x: t.clientX, y: t.clientY, axis: "", dx: 0, pane: paneOf() }; };
    const move = (e) => {
      if (!s) return; const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (!s.axis) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"; }
      if (s.axis === "x") {
        if (e.cancelable) e.preventDefault();
        s.dx = dx; box.style.transition = "none"; box.style.transform = `translateX(${dx < 0 ? dx : band(dx, 120)}px)`;
      } else {
        const p = s.pane, inner = p.firstElementChild, top = p.scrollTop <= 0 && dy > 0, bottom = p.scrollTop + p.clientHeight >= p.scrollHeight - 1 && dy < 0;
        if (!s.edge && (top || bottom)) s.edge = { y: t.clientY, dir: top ? 1 : -1 };
        if (s.edge) {
          const over = t.clientY - s.edge.y;
          if (over * s.edge.dir < 0) { s.edge = null; inner.style.transition = "none"; inner.style.transform = ""; return; }
          if (e.cancelable) e.preventDefault();
          inner.style.transition = "none"; inner.style.transform = `translateY(${band(over, 150)}px)`;
        }
      }
    };
    const end = () => {
      if (!s) return; const { axis, dx, pane } = s; s = null;
      if (axis === "x") { if (dx < -80) { live.current.slideOut(); return; } spring(box); if (dx > 70 && live.current.sub) live.current.back(); }
      else if (axis === "y") spring(pane.firstElementChild);
    };
    const wheel = (e) => {   // trackpad or mouse wheel past the edge
      const p = paneOf(); if (!p || calm()) return;
      const past = (p.scrollTop <= 0 && e.deltaY < 0) || (p.scrollTop + p.clientHeight >= p.scrollHeight - 1 && e.deltaY > 0);
      if (!past) return;
      pull = Math.max(-260, Math.min(260, pull - e.deltaY)); const inner = p.firstElementChild;
      inner.style.transition = "transform .08s linear"; inner.style.transform = `translateY(${band(pull, 90)}px)`;
      clearTimeout(wheelT); wheelT = setTimeout(() => { pull = 0; spring(inner); }, 90);
    };
    box.addEventListener("touchstart", start, { passive: true }); box.addEventListener("touchmove", move, { passive: false });
    box.addEventListener("touchend", end); box.addEventListener("touchcancel", end); box.addEventListener("wheel", wheel, { passive: true });
    return () => { clearTimeout(wheelT); box.removeEventListener("touchstart", start); box.removeEventListener("touchmove", move); box.removeEventListener("touchend", end); box.removeEventListener("touchcancel", end); box.removeEventListener("wheel", wheel); };
  }, []);

  const crit = locations.filter((l) => l.crit > 0).length;
  const row = (id, label, fn, extra = {}) => <Row key={id} id={id} label={label} pulse={pulse} onPick={act(fn)} {...extra} />;
  const group = (id, label, extra) => <Row key={id} id={id} label={label} more pulse={pulse} onPick={into} {...extra} />;
  const q = find.trim().toLowerCase();
  const list = q ? locations.filter((l) => `${l.name} ${l.number || ""}`.toLowerCase().includes(q)) : locations;

  const GROUPS = {
    locations: ["Locations", () => <>
      {row("home", "All locations", () => onGo("home"), { i: 0, current: screen === "home", hint: "Briefing and run order" })}
      {locations.length > 8 && <input aria-label="Find a location" placeholder="Find a location" value={find} onChange={(e) => setFind(e.target.value)} style={{ ...inp, fontSize: 16, padding: "12px 14px", margin: "4px 0 12px" }} />}
      {list.map((l, n) => row("s" + l.id, l.name, () => onStore(l.id), { i: n + 1, hint: l.number || undefined, current: storeId === l.id, alert: l.crit ? `${l.crit} critical` : "" }))}
      {q && !list.length && <p style={{ color: P.dim, fontSize: 14 }}>No location matches that.</p>}
      {row("addloc", "+ Add a location", () => onGo("addloc"), { i: list.length + 1 })}
      {row("deleted", "Recently deleted", () => onGo("deleted"), { i: list.length + 2, current: screen === "deleted", hint: "Restore a location for up to 30 days" })}
    </>],
    tools: ["Tools", () => <>
      {row("pt", "Superheat & PT chart", () => onGo("pt"), { i: 0, current: screen === "pt", hint: "Superheat, subcooling, pressures" })}
      {row("alarms", "Alarm decoder", () => onGo("alarms"), { i: 1, current: screen === "alarms", hint: "Danfoss codes in plain English" })}
      {row("units", "Conversion Table", () => onGo("units"), { i: 2, current: screen === "units", hint: "Convert units, or switch US and metric" })}
    </>],
    team: ["Team", () => <>
      {row("teampage", "People", () => onGo("team"), { i: 0, current: screen === "team", hint: "Who's on your team, and invites" })}
      {row("activity", "Activity", () => onGo("activity"), { i: 1, current: screen === "activity", hint: "Who changed what, and when" })}
    </>],
    more: ["Settings and help", () => <>
      {isAdmin && row("admin", "Owner dashboard", onAdmin, { i: 0 })}
      {canInstall && row("install", "Add to Home Screen", onInstall, { i: 1 })}
      <button type="button" className={"pdm-row" + (ask ? " pd-ask" : "")} style={{ "--i": 2, ...(ask ? { borderColor: P.crit, color: P.crit } : {}) }} onClick={() => { if (!ask) { setAsk(true); return; } onSignOut(); onClose(); }}>
        <span style={{ flex: 1, fontWeight: 600, fontSize: 16 }} aria-live="polite">{ask ? "Tap again to sign out" : "Sign out"}</span>
      </button>
      <div style={{ padding: "10px 4px" }}>
        <MotionToggle style={{ fontSize: 14 }} />
        <p style={{ fontSize: 14, color: P.txt, margin: "14px 0" }}>Need help? <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: P.cyan }}>{CONTACT_EMAIL}</a></p>
        <LegalLinks style={{ fontSize: 13.5 }} />
        <p style={{ fontSize: 12, color: P.dim, lineHeight: 1.5 }}>Pumpdown Software LLC, doing business as Pumpdown Refrigeration</p>
      </div>
    </>],
  };
  const cur = GROUPS[sub || shown];
  const inert = (off) => (off ? { inert: "", "aria-hidden": true } : {});
  const icoBtn = { width: 44, height: 44, flexShrink: 0, borderRadius: 12, border: `1px solid ${P.line}`, background: P.panel, color: P.txt, fontSize: 20, lineHeight: 1, cursor: "pointer" };
  const closeBtn = <button type="button" aria-label="Close menu" onClick={() => slideOut()} style={icoBtn}>×</button>;

  return (<>
    <div onClick={() => slideOut()} style={{ position: "fixed", inset: 0, background: "rgba(4,2,10,.72)", zIndex: 40 }} />
    <Overlay label="Menu" className="pdm-box" onClose={() => (sub ? back() : slideOut())} style={{ position: "fixed", top: 0, left: 0, bottom: 0, width: "88%", maxWidth: 400, background: P.bg1, borderRight: `1px solid ${P.lineLt}`, zIndex: 50, boxShadow: `-200px 0 0 ${P.bg1}, 20px 0 60px ${P.magenta}22` }}>
      <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
        <div ref={rootRef} className="pdm-pane pdm-root" data-back={sub ? 1 : 0} {...inert(!!sub)}><div>
          <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 18 }}>
            <div aria-hidden="true" style={{ width: 42, height: 42, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: F, fontWeight: 600, fontSize: 15, color: P.bg0, background: `linear-gradient(135deg, ${user.tint}, ${P.pink})` }}>{user.initials}</div>
            <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontFamily: F, fontWeight: 600, color: P.frost }}>{user.name}</div><div style={{ fontSize: 12, color: P.dim }}>{user.role}</div></div>
            {closeBtn}
          </div>
          {group("locations", "Locations", { icon: ICON.loc, hint: `${locations.length} location${locations.length === 1 ? "" : "s"}`, alert: crit ? `${crit} need${crit === 1 ? "s" : ""} you` : "" })}
          {row("import", "Import a report", () => onGo("connect"), { icon: ICON.imp, current: screen === "connect" })}
          {group("tools", "Tools", { icon: ICON.tools, hint: "Superheat, alarm codes, conversions" })}
          {group("team", "Team", { icon: ICON.team, hint: teamHint })}
          {packageHint && row("plan", "Package and billing", () => onGo("plan"), { icon: ICON.bill, hint: packageHint, current: screen === "plan" })}
          <button type="button" data-row="more" onClick={() => into("more")} aria-haspopup="true" style={{ background: "none", border: "none", color: P.dim, fontFamily: F, fontSize: 14, padding: "14px 4px", cursor: "pointer" }}>Settings and help ›</button>
        </div></div>
        <div ref={subRef} className="pdm-pane pdm-sub" data-in={sub ? 1 : 0} {...inert(!sub)}><div>
          {cur && <>
            <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 18 }}>
              <button ref={backRef} type="button" aria-label="Back to menu" onClick={back} style={icoBtn}>←</button>
              <h2 style={{ flex: 1, margin: 0, fontFamily: F, fontWeight: 600, fontSize: 19, color: P.frost }}>{cur[0]}</h2>
              {closeBtn}
            </div>
            {cur[1]()}
          </>}
        </div></div>
      </div>
    </Overlay>
  </>);
}

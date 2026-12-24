// "Recently deleted": locations are kept for 30 days after someone deletes them (database migration v16).
import React, { useEffect, useState } from "react";
import { P, F, card, ghost, primary } from "./theme.js";
import { loadDeleted, restoreLocation, deleteForever } from "./db.js";

const day = (t) => new Date(t).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

export default function Archive({ myId, onRestored }) {
  const [list, setList] = useState(null);   // null = loading, false = couldn't load
  const [busy, setBusy] = useState(""); const [ask, setAsk] = useState(""); const [msg, setMsg] = useState(null);
  const load = () => loadDeleted().then(setList).catch(() => setList(false));
  useEffect(() => { load(); }, []);
  const run = async (id, fn) => { if (busy) return; setBusy(id); setMsg(null); try { await fn(); } catch (e) { setMsg({ bad: true, text: e.message || "That didn't work. Try again." }); load(); } setBusy(""); setAsk(""); };

  return (<>
    <div role="heading" aria-level={1} style={{ fontFamily: F, fontWeight: 600, fontSize: 20, color: P.frost, marginBottom: 4 }}>Recently deleted</div>
    <p style={{ fontSize: 13.5, color: P.dim, lineHeight: 1.5, margin: "0 0 16px" }}>Deleted locations stay here for 30 days with their readings, notes and photos. After that they're gone for good.</p>
    {msg && <div role={msg.bad ? "alert" : "status"} style={{ color: msg.bad ? P.crit : P.cyan, fontSize: 14, marginBottom: 14 }}>{msg.text}</div>}
    {list === null && <div role="status" style={{ color: P.dim, fontSize: 14 }}>Loading…</div>}
    {list === false && <div style={{ ...card, padding: 18 }}><div role="alert" style={{ color: P.txt, fontSize: 14, marginBottom: 12 }}>Couldn't load deleted locations.</div><button onClick={() => { setList(null); load(); }} style={ghost}>Try again</button></div>}
    {list && !list.length && <div style={{ ...card, padding: "26px 18px", textAlign: "center", color: P.dim, fontSize: 14 }}>Nothing here. If you delete a location, you can get it back from this page.</div>}
    {list && list.map((d) => {
      const left = Math.max(1, Math.ceil((d.expiresAt - Date.now()) / 86400000)); const mine = busy === d.id;
      return (
        <div key={d.id} style={{ ...card, padding: 16, marginBottom: 12 }}>
          <div role="heading" aria-level={2} style={{ fontFamily: F, fontWeight: 600, fontSize: 17, color: P.frost }}>{d.name} {d.number && <span style={{ color: P.dim, fontSize: 13 }}>{d.number}</span>}</div>
          <div style={{ fontSize: 13, color: P.dim, margin: "4px 0 12px", lineHeight: 1.5 }}>
            {d.circuits.toLocaleString()} circuit{d.circuits === 1 ? "" : "s"} · deleted {day(d.deletedAt)}{d.byId ? ` by ${d.byId === myId ? "you" : d.byName || "a former member"}` : ""}<br />
            <span style={{ color: left <= 5 ? P.amber : P.dim }}>{left} day{left === 1 ? "" : "s"} left to restore</span>
          </div>
          {ask === d.id ? (<>
            <div style={{ fontSize: 13.5, color: P.frost, marginBottom: 10 }}>Delete {d.name} forever? This can't be undone.</div>
            <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
              <button disabled={!!busy} onClick={() => setAsk("")} style={ghost}>Cancel</button>
              <button className="pd-ask" disabled={!!busy} onClick={() => run(d.id, async () => { await deleteForever(d.id); setList((l) => l.filter((x) => x.id !== d.id)); setMsg({ text: `${d.name} is permanently deleted.` }); })} style={{ ...primary, background: "#C2183C", opacity: mine ? 0.6 : 1 }}>{mine ? "Deleting…" : "Yes, delete forever"}</button>
            </div>
          </>) : (
            <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
              <button disabled={!!busy} aria-label={`Restore ${d.name}`} onClick={() => run(d.id, async () => { await restoreLocation(d.id); await onRestored(d.id); })} style={{ ...primary, opacity: busy ? 0.6 : 1 }}>{mine ? "Restoring…" : "Restore"}</button>
              <button disabled={!!busy} aria-label={`Delete forever: ${d.name}`} onClick={() => { setMsg(null); setAsk(d.id); }} style={{ ...ghost, color: P.crit }}>Delete forever</button>
            </div>)}
        </div>);
    })}
  </>);
}

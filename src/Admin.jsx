import React, { useCallback, useEffect, useMemo, useState } from "react";
import { P, F } from "./App.jsx";
import { supabase } from "./supabase.js";

// Owner dashboard. Reached from the menu ("Owner dashboard") or by opening /#admin. The database only answers the owner.
const BUCKETS = {
  paying:       { label: "Paying",             color: P.green },
  trial:        { label: "Card trial",         color: P.cyan },
  promo:        { label: "Promo code",         color: P.violet },
  nocard:       { label: "Signed up, no card", color: P.amber },
  trial_nocard: { label: "Trial, no card",     color: P.amber },
  problem:      { label: "Payment problem",    color: P.crit },
  canceled:     { label: "Canceled",           color: P.crit },
  team:         { label: "Team member",        color: P.dim },
};
const TILES = ["paying", "trial", "promo", "nocard", "problem", "canceled"];
const usd = (cents) => "$" + ((cents || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const micro = (m) => "$" + ((Number(m) || 0) / 1e6).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dshort = (x) => (x ? new Date(x).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const ago = (x) => {
  if (!x) return "never";
  const m = Math.floor((Date.now() - new Date(x).getTime()) / 60000);
  if (m < 60) return `${Math.max(m, 0)}m ago`;
  if (m < 1440) return `${Math.floor(m / 60)}h ago`;
  return `${Math.floor(m / 1440)}d ago`;
};

function Card({ title, children, right }) {
  return (
    <div style={{ background: P.panel, border: `1px solid ${P.line}`, borderRadius: 14, padding: 14, marginBottom: 14 }}>
      {title && <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}><div style={{ color: P.frost, fontWeight: 600, fontSize: 15 }}>{title}</div>{right}</div>}
      {children}
    </div>
  );
}

export default function Admin({ onBack }) {
  const [ov, setOv] = useState(undefined);   // undefined = loading, null = not the owner
  const [users, setUsers] = useState([]);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true); setErr("");
    try {
      const [a, b] = await Promise.all([supabase.rpc("admin_overview"), supabase.rpc("admin_users")]);
      if (a.error) throw a.error;
      if (b.error) throw b.error;
      setOv(a.data || null); setUsers(b.data || []);
    } catch (e) { setErr(e.message || "Couldn't load."); setOv(null); }
    setBusy(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const counts = ov?.counts || {};
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return users.filter((u) => (filter === "all" || u.bucket === filter) && (!t || (u.email || "").toLowerCase().includes(t) || (u.username || "").toLowerCase().includes(t)));
  }, [users, filter, q]);

  const wrap = { minHeight: "100vh", background: P.bg0, color: P.txt, fontFamily: F, padding: "14px 14px 60px", maxWidth: 760, margin: "0 auto", boxSizing: "border-box" };
  const btn = { background: P.panel, border: `1px solid ${P.line}`, color: P.txt, borderRadius: 8, padding: "8px 12px", fontFamily: F, fontWeight: 600, fontSize: 13, cursor: "pointer" };

  const head = (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
      <button onClick={onBack} style={btn}>← Back to app</button>
      <button onClick={load} disabled={busy} style={btn}>{busy ? "Loading…" : "Refresh"}</button>
    </div>
  );

  if (ov === undefined) return <div style={wrap}>{head}<div style={{ color: P.dim, textAlign: "center", marginTop: 40, letterSpacing: 2 }}>LOADING…</div></div>;
  if (ov === null) return (
    <div style={wrap}>{head}
      <Card title="Owner dashboard">
        <div style={{ color: P.dim, fontSize: 14, lineHeight: 1.5 }}>{err ? `Couldn't load the dashboard: ${err}` : "This account isn't set up as the owner."} If you just added the v13 SQL, make sure you ran the last line (the one with your email) and sign out and back in.</div>
      </Card>
    </div>
  );

  const mrr = ov.mrr_cents || 0;
  const aiMonth = Number(ov.ai_month_micro) || 0;
  const days = ov.signups_by_day || [];
  const maxDay = Math.max(1, ...days.map((d) => d.n));
  const funnelAll = (ov.funnel || []).filter((f) => f.site || f.app || f.signups).sort((a, b) => (b.signups - a.signups) || ((b.site + b.app) - (a.site + a.app)));
  const funnel = funnelAll.slice(0, 10);

  return (
    <div style={wrap}>
      {head}
      <div style={{ fontFamily: F, fontWeight: 600, fontSize: 22, color: P.frost, marginBottom: 2 }}>Owner dashboard</div>
      <div style={{ color: P.pewter, fontSize: 12, marginBottom: 14 }}>Updated {ago(ov.as_of)}. Tap a box to filter the list below.</div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
        {TILES.map((k) => {
          const b = BUCKETS[k]; const on = filter === k;
          return (
            <button key={k} onClick={() => { setFilter(on ? "all" : k); setTimeout(() => document.getElementById("pd-userlist")?.scrollIntoView({ behavior: "smooth" }), 50); }}
              style={{ textAlign: "left", background: on ? P.panel2 : P.panel, border: `1px solid ${on ? b.color : P.line}`, borderRadius: 14, padding: "12px 14px", cursor: "pointer", fontFamily: F }}>
              <div style={{ fontSize: 30, fontWeight: 700, color: b.color, lineHeight: 1.1 }}>{counts[k] || 0}</div>
              <div style={{ fontSize: 12.5, color: P.dim, marginTop: 2 }}>{b.label}</div>
              {k === "trial" && ov.trial_cancelling > 0 && <div style={{ fontSize: 11, color: P.amber, marginTop: 2 }}>{ov.trial_cancelling} set to cancel</div>}
              {k === "paying" && ov.paying_cancelling > 0 && <div style={{ fontSize: 11, color: P.amber, marginTop: 2 }}>{ov.paying_cancelling} set to cancel</div>}
            </button>
          );
        })}
      </div>

      <Card title="Money (estimates)">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div><div style={{ fontSize: 24, fontWeight: 700, color: P.green }}>{usd(mrr)}</div><div style={{ fontSize: 12, color: P.dim }}>Monthly revenue now</div></div>
          <div><div style={{ fontSize: 24, fontWeight: 700, color: P.cyan }}>{usd(ov.mrr_if_trials_cents)}</div><div style={{ fontSize: 12, color: P.dim }}>If every card trial converts</div></div>
          <div><div style={{ fontSize: 24, fontWeight: 700, color: P.frost }}>{micro(aiMonth)}</div><div style={{ fontSize: 12, color: P.dim }}>AI cost this month</div></div>
          <div><div style={{ fontSize: 24, fontWeight: 700, color: P.frost }}>{micro(ov.ai_7d_micro)}</div><div style={{ fontSize: 12, color: P.dim }}>AI cost, last 7 days</div></div>
        </div>
        <div style={{ fontSize: 11.5, color: P.pewter, marginTop: 10, lineHeight: 1.45 }}>
          Revenue is worked out from each paying account's plan and extra seats, before Stripe fees and taxes. Stripe is the real record. AI cost is what Anthropic charges you, across everyone including promo and trial accounts.
          {mrr > 0 && ` AI this month is ${Math.round((aiMonth / 1e6) / (mrr / 100) * 100)}% of current monthly revenue.`}
        </div>
      </Card>

      {(ov.ending_soon || []).length > 0 && (
        <Card title="Trials ending in the next 3 days">
          {ov.ending_soon.map((e, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, padding: "5px 0", borderTop: i ? `1px solid ${P.line}` : "none" }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginRight: 8 }}>{e.email}</span>
              <span style={{ color: e.cancelling ? P.amber : P.cyan, whiteSpace: "nowrap" }}>{dshort(e.ends)}{e.cancelling ? " · set to cancel" : ""}</span>
            </div>
          ))}
        </Card>
      )}

      <Card title="Signups, last 14 days" right={<span style={{ fontSize: 12, color: P.dim }}>{days.reduce((s, d) => s + d.n, 0)} total</span>}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 70 }}>
          {days.map((d) => (
            <div key={d.day} title={`${d.day}: ${d.n}`} style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", height: "100%" }}>
              <div style={{ fontSize: 9.5, color: P.dim, marginBottom: 2 }}>{d.n || ""}</div>
              <div style={{ width: "100%", height: Math.max(3, (d.n / maxDay) * 46), background: d.n ? `linear-gradient(180deg, ${P.magenta}, ${P.violet})` : P.line, borderRadius: 3 }} />
            </div>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: P.pewter, marginTop: 4 }}><span>{dshort(days[0]?.day + "T12:00:00")}</span><span>today</span></div>
      </Card>

      <Card title="Where people come from (30 days)">
        {funnel.length === 0 ? <div style={{ color: P.dim, fontSize: 13 }}>Nothing yet. Use links like <b>pumpdownrefrigeration.net/?src=tiktok</b> in each bio so each platform shows up here.</div> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr style={{ color: P.dim, textAlign: "right", fontSize: 11.5 }}>
                <th style={{ textAlign: "left", padding: "0 6px 6px 0", fontWeight: 500 }}>Source</th><th style={{ padding: "0 6px 6px", fontWeight: 500 }}>Site visits</th><th style={{ padding: "0 6px 6px", fontWeight: 500 }}>App visits</th><th style={{ padding: "0 6px 6px", fontWeight: 500 }}>Signups</th><th style={{ padding: "0 6px 6px", fontWeight: 500 }}>Card</th><th style={{ padding: "0 6px 6px", fontWeight: 500 }}>Promo</th><th style={{ padding: "0 0 6px 6px", fontWeight: 500 }}>Paying</th>
              </tr></thead>
              <tbody>
                {funnel.map((f) => (
                  <tr key={f.src} style={{ borderTop: `1px solid ${P.line}`, textAlign: "right" }}>
                    <td style={{ textAlign: "left", padding: "6px 6px 6px 0", color: P.frost, fontWeight: 600 }}>{f.src}</td>
                    <td style={{ padding: "6px" }}>{f.site}</td><td style={{ padding: "6px" }}>{f.app}</td><td style={{ padding: "6px" }}>{f.signups}</td>
                    <td style={{ padding: "6px", color: f.card ? P.cyan : P.dim }}>{f.card}</td><td style={{ padding: "6px", color: f.promo ? P.violet : P.dim }}>{f.promo}</td><td style={{ padding: "6px 0 6px 6px", color: f.paying ? P.green : P.dim }}>{f.paying}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ fontSize: 11.5, color: P.pewter, marginTop: 8, lineHeight: 1.45 }}>{funnelAll.length > 10 ? `Showing the top 10 of ${funnelAll.length} sources. ` : ""}"direct" means no tagged link (typed address, bookmarks, untagged links). Visits count once per browser session, so they're approximate. Only visits after you installed v23 are counted.</div>
      </Card>

      <div id="pd-userlist" />
      <Card title="Everyone" right={<span style={{ fontSize: 12, color: P.dim }}>{shown.length} shown</span>}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          {[["all", "All", users.length, P.cyan], ...Object.keys(BUCKETS).map((k) => [k, BUCKETS[k].label, counts[k] || 0, BUCKETS[k].color])].map(([k, label, n, col]) => (
            <button key={k} onClick={() => setFilter(k)} style={{ background: filter === k ? P.panel2 : "transparent", border: `1px solid ${filter === k ? col : P.line}`, color: filter === k ? col : P.dim, borderRadius: 999, padding: "5px 10px", fontFamily: F, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>{label} {n}</button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email or username" style={{ width: "100%", boxSizing: "border-box", background: P.bg1, border: `1px solid ${P.line}`, color: P.txt, borderRadius: 8, padding: "9px 11px", fontFamily: F, fontSize: 14, marginBottom: 8 }} />
        {shown.length === 0 && <div style={{ color: P.dim, fontSize: 13, padding: "10px 0" }}>Nobody here.</div>}
        {shown.map((u) => {
          const b = BUCKETS[u.bucket] || { label: u.bucket, color: P.dim };
          const when = u.bucket === "trial" ? (u.cancel_at_end ? `trial ends ${dshort(u.trial_ends_at || u.period_end)} (canceling)` : `converts ${dshort(u.trial_ends_at || u.period_end)}`)
            : u.bucket === "paying" ? (u.period_end ? (u.cancel_at_end ? `ends ${dshort(u.period_end)} (canceling)` : `renews ${dshort(u.period_end)}`) : "") : "";
          return (
            <div key={u.user_id} style={{ borderTop: `1px solid ${P.line}`, padding: "9px 0" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                <div style={{ fontSize: 14, color: P.frost, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.email}</div>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: b.color, whiteSpace: "nowrap" }}>{b.label}</div>
              </div>
              <div style={{ fontSize: 12, color: P.dim, marginTop: 2, lineHeight: 1.5 }}>
                {u.username}{u.plan ? ` · ${u.plan}` : ""}{u.seats ? ` +${u.seats} seat${u.seats > 1 ? "s" : ""}` : ""}{u.team_of ? ` · on ${u.team_of}'s team` : ""} · from {u.src} · joined {dshort(u.created_at)} · seen {ago(u.last_seen)}
                {when ? ` · ${when}` : ""}{Number(u.ai_month_micro) > 0 ? ` · AI ${micro(u.ai_month_micro)}` : ""}
              </div>
            </div>
          );
        })}
      </Card>
    </div>
  );
}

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
const ZERO_OK = ["nocard", "problem", "canceled"]; // zero of these is good news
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

// Display-only mask for the owner dashboard (so the page can be screen-recorded). Not encryption: the data underneath is unchanged.
export const maskEmail = (e) => {
  const s = String(e || "");
  const at = s.indexOf("@");
  if (at < 1) return s ? s[0] + "***" : "";
  return s[0] + "***@" + (s[at + 1] || "") + "***";
};
const maskText = (t) => String(t || "").replace(/[^\s@]+@[^\s@]+/g, (m) => maskEmail(m));

function Card({ title, children, right }) {
  return (
    <div style={{ background: P.panel, border: `1px solid ${P.line}`, borderRadius: 14, padding: 14, marginBottom: 14 }}>
      {title && <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}><div style={{ color: P.frost, fontWeight: 600, fontSize: 15 }}>{title}</div>{right}</div>}
      {children}
    </div>
  );
}


const usdS = (c) => (c < 0 ? "-" : "") + usd(Math.abs(c));
const LINKS = [
  ["Stripe", "https://dashboard.stripe.com/dashboard"],
  ["Mercury", "https://app.mercury.com/"],
  ["Claude usage", "https://console.anthropic.com/"],
  ["Supabase", "https://supabase.com/dashboard/projects"],
  ["Netlify", "https://app.netlify.com/"],
  ["GitHub", "https://github.com/jdmsk8er-hub/pumpdown-app"],
  ["Resend", "https://resend.com/emails"],
  ["Bitwarden", "https://vault.bitwarden.com/"],
  ["CO annual report", "https://www.coloradosos.gov/"],
];

function Shortcuts() {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
      {LINKS.map(([t, h]) => (
        <a key={t} href={h} target="_blank" rel="noopener noreferrer" style={{ background: P.panel, border: `1px solid ${P.line}`, color: P.cyan, borderRadius: 999, padding: "6px 11px", fontSize: 12.5, fontWeight: 600, textDecoration: "none" }}>{t} ↗</a>
      ))}
    </div>
  );
}

function Attention({ items }) {
  return (
    <Card title="Needs attention">
      {items.length === 0 ? <div style={{ color: P.green, fontSize: 13.5 }}>Nothing right now.</div> : items.map((t, i) => (
        <div key={i} style={{ fontSize: 13.5, color: t.bad ? P.crit : P.amber, padding: "4px 0", lineHeight: 1.4 }}>• {t.text}</div>
      ))}
    </Card>
  );
}

function CostRow({ c, onSaved }) {
  const [edit, setEdit] = useState(c.id === null);
  const [f, setF] = useState({ name: c.name || "", amount: c.amount_cents ? (c.amount_cents / 100).toFixed(2) : "", period: c.period || "monthly", note: c.note || "" });
  const [msg, setMsg] = useState(""); const [del, setDel] = useState(false);
  const inp = { background: P.bg1, border: `1px solid ${P.line}`, color: P.txt, borderRadius: 8, padding: "8px 10px", fontFamily: F, fontSize: 14, boxSizing: "border-box", width: "100%", marginBottom: 6 };
  const save = async () => {
    setMsg("");
    const dollars = parseFloat(String(f.amount || "0").replace(/[$,]/g, ""));
    if (!f.name.trim()) return setMsg("Give it a name.");
    if (!(dollars >= 0)) return setMsg("Amount should be a number.");
    const { error } = await supabase.rpc("admin_cost_save", { p_id: c.id, p_name: f.name, p_amount_cents: Math.round(dollars * 100), p_period: f.period, p_note: f.note });
    if (error) return setMsg(error.message);
    setEdit(false); onSaved();
  };
  const remove = async () => { const { error } = await supabase.rpc("admin_cost_delete", { p_id: c.id }); if (error) return setMsg(error.message); onSaved(); };
  if (!edit) {
    const mo = c.period === "yearly" ? c.amount_cents / 12 : c.amount_cents;
    return (
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "7px 0", borderTop: `1px solid ${P.line}`, alignItems: "baseline" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13.5, color: P.frost }}>{c.name}</div>
          <div style={{ fontSize: 11.5, color: P.dim }}>{usd(c.amount_cents)}/{c.period === "yearly" ? "year" : "month"}{c.period === "yearly" && c.amount_cents ? ` (${usd(mo)}/mo)` : ""}{c.note ? ` · ${c.note}` : ""}</div>
        </div>
        <button onClick={() => setEdit(true)} style={{ background: "none", border: "none", color: P.cyan, fontFamily: F, fontSize: 13, cursor: "pointer", flexShrink: 0 }}>Edit</button>
      </div>
    );
  }
  return (
    <div style={{ padding: "9px 0", borderTop: `1px solid ${P.line}` }}>
      <input style={inp} aria-label="Name (e.g. Netlify)" placeholder="Name (e.g. Netlify)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <div style={{ display: "flex", gap: 6 }}>
        <input style={{ ...inp, flex: 1 }} inputMode="decimal" aria-label="Amount in $" placeholder="Amount in $" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <select aria-label="How often" style={{ ...inp, flex: 1 }} value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })}><option value="monthly">per month</option><option value="yearly">per year</option></select>
      </div>
      <input style={inp} aria-label="Note (optional)" placeholder="Note (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      {msg && <div style={{ color: P.crit, fontSize: 12.5, marginBottom: 6 }}>{msg}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={save} style={{ background: `linear-gradient(135deg, ${P.violet}, ${P.magenta})`, border: "none", color: "#fff", borderRadius: 8, padding: "8px 14px", fontFamily: F, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Save</button>
        <button onClick={() => (c.id === null ? onSaved() : setEdit(false))} style={{ background: "transparent", border: `1px solid ${P.line}`, color: P.dim, borderRadius: 8, padding: "8px 14px", fontFamily: F, fontSize: 13, cursor: "pointer" }}>Cancel</button>
        {c.id !== null && (del
          ? <button onClick={remove} style={{ marginLeft: "auto", background: P.crit, border: "none", color: "#fff", borderRadius: 8, padding: "8px 14px", fontFamily: F, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Really delete</button>
          : <button onClick={() => setDel(true)} style={{ marginLeft: "auto", background: "transparent", border: `1px solid ${P.line}`, color: P.crit, borderRadius: 8, padding: "8px 14px", fontFamily: F, fontSize: 13, cursor: "pointer" }}>Delete</button>)}
      </div>
    </div>
  );
}

function Profit({ fin, stripe, aiMonth, reload }) {
  const [adding, setAdding] = useState(false);
  const [pct, setPct] = useState(fin?.tax_pct ?? "");
  const [pctMsg, setPctMsg] = useState("");
  useEffect(() => { setPct(fin?.tax_pct ?? ""); }, [fin?.tax_pct]);
  if (!fin) return <Card title="Profit and costs"><div style={{ color: P.dim, fontSize: 13.5, lineHeight: 1.5 }}>Not turned on yet. Run <b>pumpdown-migration-v14.sql</b> in Supabase, then tap Refresh.</div></Card>;
  const costs = fin.costs || [];
  const fixed = costs.reduce((t, c) => t + (c.period === "yearly" ? c.amount_cents / 12 : c.amount_cents), 0);
  const p = Number(fin.tax_pct) || 0;
  const cols = stripe && !stripe.error ? [["This month so far", stripe.this, fin.ai_this_micro], ["Last month", stripe.last, fin.ai_last_micro]] : [];
  const row = (label, vals, o = {}) => (
    <tr style={{ borderTop: o.line ? `1px solid ${P.lineLt}` : "none" }}>
      <td style={{ padding: "5px 6px 5px 0", color: o.bold ? P.frost : P.dim, fontWeight: o.bold ? 700 : 400 }}>{label}</td>
      {vals.map((v, i) => <td key={i} style={{ padding: "5px 0 5px 6px", textAlign: "right", fontWeight: o.bold ? 700 : 400, color: o.color ? o.color(v) : P.txt }}>{usdS(v)}</td>)}
    </tr>
  );
  const calc = cols.map(([, st, ai]) => { const aiC = Math.round(Number(ai || 0) / 10000); const profit = st.net - fixed - aiC; const aside = profit > 0 ? Math.round(profit * p / 100) : 0; return { st, aiC, profit, aside }; });
  const saveTax = async () => {
    setPctMsg("");
    const v = String(pct).trim() === "" ? null : Number(pct);
    if (v !== null && !(v >= 0 && v <= 60)) return setPctMsg("Pick a number from 0 to 60.");
    const { error } = await supabase.rpc("admin_set_tax_pct", { p_pct: v });
    if (error) return setPctMsg(error.message);
    setPctMsg("Saved."); reload();
  };
  return (
    <Card title="Profit and costs">
      {stripe === undefined && <div style={{ color: P.dim, fontSize: 13 }}>Loading Stripe numbers…</div>}
      {stripe?.error && <div style={{ color: P.crit, fontSize: 13, lineHeight: 1.5, marginBottom: 8 }}>Couldn't load Stripe numbers: {stripe.error}</div>}
      {cols.length > 0 && (
        <>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead><tr style={{ color: P.dim, fontSize: 11.5 }}><th style={{ textAlign: "left", fontWeight: 500 }}></th>{cols.map(([l]) => <th key={l} style={{ textAlign: "right", fontWeight: 500, paddingLeft: 6 }}>{l}</th>)}</tr></thead>
            <tbody>
              {row("Sales (gross)", calc.map((c) => c.st.gross))}
              {row("Refunds", calc.map((c) => -c.st.refunds))}
              {row("Stripe fees", calc.map((c) => -c.st.fees))}
              {row("Net from Stripe", calc.map((c) => c.st.net), { line: true, bold: true })}
              {row("Your fixed costs", calc.map(() => -Math.round(fixed)))}
              {row("AI cost", calc.map((c) => -c.aiC))}
              {row("Profit before income tax", calc.map((c) => c.profit), { line: true, bold: true, color: (v) => (v < 0 ? P.crit : P.green) })}
              {p > 0 && row(`Set aside (${p}%)`, calc.map((c) => -c.aside))}
              {p > 0 && row("Left over", calc.map((c) => c.profit - c.aside), { bold: true })}
            </tbody>
          </table>
          <div style={{ fontSize: 12.5, color: P.dim, marginTop: 8 }}>Stripe balance: <b style={{ color: P.frost }}>{usd(stripe.balance.available)}</b> available, <b style={{ color: P.frost }}>{usd(stripe.balance.pending)}</b> still pending (on its way to Mercury).</div>
          {stripe.truncated && <div style={{ fontSize: 12, color: P.amber, marginTop: 4 }}>You have a lot of Stripe activity, so older entries this month may be missing. Check Stripe for the exact totals.</div>}
        </>
      )}

      <div style={{ marginTop: 14, color: P.frost, fontWeight: 600, fontSize: 14 }}>Your fixed costs <span style={{ color: P.dim, fontWeight: 400, fontSize: 12 }}>· about {usd(Math.round(fixed))}/month</span></div>
      <div style={{ fontSize: 11.5, color: P.pewter, margin: "2px 0 6px" }}>Things that keep the app running. Yearly items are split across 12 months. Free items can stay at $0.</div>
      {costs.map((c) => <CostRow key={c.id} c={c} onSaved={reload} />)}
      {adding && <CostRow c={{ id: null, name: "", amount_cents: 0, period: "monthly", note: "" }} onSaved={() => { setAdding(false); reload(); }} />}
      {!adding && <button onClick={() => setAdding(true)} style={{ marginTop: 8, background: "transparent", border: `1px dashed ${P.lineLt}`, color: P.cyan, borderRadius: 8, padding: "8px 12px", fontFamily: F, fontSize: 13, cursor: "pointer", width: "100%" }}>+ Add a cost</button>}

      <div style={{ marginTop: 16, color: P.frost, fontWeight: 600, fontSize: 14 }}>Tax set-aside</div>
      <div style={{ display: "flex", gap: 8, margin: "6px 0 4px", alignItems: "center" }}>
        <input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" aria-label="%" placeholder="%" style={{ width: 80, background: P.bg1, border: `1px solid ${P.line}`, color: P.txt, borderRadius: 8, padding: "8px 10px", fontFamily: F, fontSize: 14 }} />
        <span style={{ color: P.dim, fontSize: 13 }}>% of profit</span>
        <button onClick={saveTax} style={{ background: P.panel2, border: `1px solid ${P.line}`, color: P.txt, borderRadius: 8, padding: "8px 12px", fontFamily: F, fontSize: 13, cursor: "pointer" }}>Save</button>
        {pctMsg && <span style={{ color: pctMsg === "Saved." ? P.green : P.crit, fontSize: 12.5 }}>{pctMsg}</span>}
      </div>
      <div style={{ fontSize: 11.5, color: P.pewter, lineHeight: 1.5 }}>This is only a savings target, not tax advice. Ask the Colorado SBDC or an accountant what percentage to use. Sales tax is not calculated here (Stripe's tax tool is off). Ask whether software subscriptions are taxable for you.</div>
      <div style={{ fontSize: 11.5, color: P.pewter, lineHeight: 1.5, marginTop: 6 }}>AI cost comes from the app's own usage log. Anthropic's invoice is the real number, so compare it now and then. Costs that aren't listed (your phone, equipment, the Mercury fees) aren't counted.</div>
    </Card>
  );
}

export default function Admin({ onBack }) {
  const [ov, setOv] = useState(undefined);   // undefined = loading, null = not the owner
  const [users, setUsers] = useState([]);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [showEmails, setShowEmails] = useState(false); // masked by default; resets on every visit
  const em = (x) => (showEmails ? String(x || "") : maskEmail(x));
  const tx = (x) => (showEmails ? String(x || "") : maskText(x));
  const [busy, setBusy] = useState(false);
  const [fin, setFin] = useState(null);
  const [stripe, setStripe] = useState(undefined);

  const load = useCallback(async () => {
    setBusy(true); setErr("");
    try {
      const [a, b] = await Promise.all([supabase.rpc("admin_overview"), supabase.rpc("admin_users")]);
      if (a.error) throw a.error;
      if (b.error) throw b.error;
      setOv(a.data || null); setUsers(b.data || []);
      Promise.resolve(supabase.rpc("admin_finance")).then(({ data, error }) => setFin(error ? null : data)).catch(() => setFin(null));
      (async () => {
        try {
          const { data: ss } = await supabase.auth.getSession();
          const r = await fetch("/api/admin-stripe", { method: "POST", headers: { Authorization: `Bearer ${ss?.session?.access_token || ""}` } });
          const j = await r.json().catch(() => ({}));
          setStripe(r.ok ? j : { error: j.error || `Error ${r.status}` });
        } catch (e) { setStripe({ error: "Couldn't reach Stripe." }); }
      })();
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
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={() => setShowEmails((v) => !v)} aria-pressed={showEmails} data-testid="email-toggle" style={btn}>{showEmails ? "Hide emails" : "Show emails"}</button>
        <button onClick={load} disabled={busy} style={btn}>{busy ? "Loading…" : "Refresh"}</button>
      </div>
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
  const attention = [];
  if ((counts.problem || 0) > 0) attention.push({ bad: true, text: `${counts.problem} payment problem${counts.problem > 1 ? "s" : ""}. Check Stripe and email them.` });
  if ((ov.ending_soon || []).length > 0) attention.push({ text: `${ov.ending_soon.length} trial${ov.ending_soon.length > 1 ? "s" : ""} ending in the next 3 days.` });
  if (stripe?.error) attention.push({ bad: true, text: `Stripe numbers didn't load: ${stripe.error}` });
  if (mrr > 0 && aiMonth / 1e6 > (mrr / 100) * 0.4) attention.push({ text: `AI cost is ${Math.round((aiMonth / 1e6) / (mrr / 100) * 100)}% of monthly revenue this month. Worth a look.` });
  if (!fin) attention.push({ text: "Profit and costs isn't on yet. Run the v14 SQL." });
  const funnelAll = (ov.funnel || []).filter((f) => f.site || f.app || f.signups).sort((a, b) => (b.signups - a.signups) || ((b.site + b.app) - (a.site + a.app)));
  const funnel = funnelAll.slice(0, 10);

  return (
    <div style={wrap}>
      {head}
      <div style={{ fontFamily: F, fontWeight: 600, fontSize: 22, color: P.frost, marginBottom: 2 }}>Owner dashboard</div>
      <div style={{ color: P.pewter, fontSize: 12, marginBottom: 14 }}>Updated {ago(ov.as_of)}. Tap a box to filter the list below.</div>

      <Shortcuts />
      <Attention items={attention} />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
        {TILES.map((k) => {
          const b = BUCKETS[k]; const on = filter === k; const n = counts[k] || 0; const numColor = n === 0 ? (ZERO_OK.includes(k) ? P.green : P.dim) : b.color;
          return (
            <button key={k} onClick={() => { setFilter(on ? "all" : k); setTimeout(() => document.getElementById("pd-userlist")?.scrollIntoView({ behavior: "smooth" }), 50); }}
              style={{ textAlign: "left", background: on ? P.panel2 : P.panel, border: `1px solid ${on ? b.color : P.line}`, borderRadius: 14, padding: "12px 14px", cursor: "pointer", fontFamily: F }}>
              <div style={{ fontSize: 30, fontWeight: 700, color: numColor, lineHeight: 1.1 }}>{n}</div>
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

      <Profit fin={fin} stripe={stripe} aiMonth={aiMonth} reload={load} />

      {(ov.ending_soon || []).length > 0 && (
        <Card title="Trials ending in the next 3 days">
          {ov.ending_soon.map((e, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, padding: "5px 0", borderTop: i ? `1px solid ${P.line}` : "none" }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginRight: 8 }}>{em(e.email)}</span>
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
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search email or username" placeholder="Search email or username" style={{ width: "100%", boxSizing: "border-box", background: P.bg1, border: `1px solid ${P.line}`, color: P.txt, borderRadius: 8, padding: "9px 11px", fontFamily: F, fontSize: 14, marginBottom: 8 }} />
        {shown.length === 0 && <div style={{ color: P.dim, fontSize: 13, padding: "10px 0" }}>Nobody here.</div>}
        {shown.map((u) => {
          const b = BUCKETS[u.bucket] || { label: u.bucket, color: P.dim };
          const when = u.bucket === "trial" ? (u.cancel_at_end ? `trial ends ${dshort(u.trial_ends_at || u.period_end)} (canceling)` : `converts ${dshort(u.trial_ends_at || u.period_end)}`)
            : u.bucket === "paying" ? (u.period_end ? (u.cancel_at_end ? `ends ${dshort(u.period_end)} (canceling)` : `renews ${dshort(u.period_end)}`) : "") : "";
          return (
            <div key={u.user_id} style={{ borderTop: `1px solid ${P.line}`, padding: "9px 0" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                <div style={{ fontSize: 14, color: P.frost, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{em(u.email)}</div>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: b.color, whiteSpace: "nowrap" }}>{b.label}</div>
              </div>
              <div style={{ fontSize: 12, color: P.dim, marginTop: 2, lineHeight: 1.5 }}>
                {tx(u.username)}{u.plan ? ` · ${u.plan}` : ""}{u.seats ? ` +${u.seats} seat${u.seats > 1 ? "s" : ""}` : ""}{u.team_of ? ` · on ${tx(u.team_of)}'s team` : ""} · from {u.src} · joined {dshort(u.created_at)} · seen {ago(u.last_seen)}
                {when ? ` · ${when}` : ""}{Number(u.ai_month_micro) > 0 ? ` · AI ${micro(u.ai_month_micro)}` : ""}
              </div>
            </div>
          );
        })}
      </Card>
    </div>
  );
}

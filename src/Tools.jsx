import { useState, useMemo, useEffect, useRef } from "react";
import { P, F, FB, FM, R, RB, card, inp, seg, primary, ghost, badge } from "./theme.js";
import { PT_FLUIDS, sourceFor, atmPsia, P_STD, clampFt, matchFluid, satTemp, satPsig, superheat, subcool, chartRows, getPosition, lookupElevationFt, ELEV_SOURCE } from "./pt.js";
import { getUnits, tempOut, tempIn, diffOut, elevOut, elevIn, pressOut, pressIn, pressText, pressLabel, pressDp, psiFamily, isAbs, t as tx } from "./units.js";
import { tap, Lab, Overlay } from "./a11y.jsx";
import { useUnits, UnitsPicker } from "./Units.jsx";
import { ALARMS, ALARM_SOURCE, searchAlarms } from "./alarms.js";
import { buildSummary, summarySubject, fmtWhen, fmtDay, statLabel } from "./visit.js";

const ls = (k) => { try { return window.localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { window.localStorage.setItem(k, v); } catch (e) { /* storage can be unavailable */ } };
const num = (s) => { const t = String(s ?? "").trim().replace(",", "."); if (t === "" || t === "-" || t === ".") return NaN; return Number(t); };
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "-");

const GROUPS = [
  ["Commercial refrigeration", ["R-404A", "R-507A", "R-448A", "R-449A", "R-452A", "R-454A", "R-454C", "R-407A", "R-407C", "R-134a", "R-513A", "R-22"]],
  ["Natural refrigerants", ["R-744", "R-290", "R-600a"]],
  ["Air conditioning and heat pumps", ["R-410A", "R-454B", "R-32"]],
];
const altOf = (id) => PT_FLUIDS.find((f) => f.id === id)?.alt || "";

function Field({ label, children, hint }) {
  return (<div><Lab>{label}</Lab>{children}{hint && <div style={{ fontSize: 11, color: P.pewter, marginTop: 4, lineHeight: 1.4 }}>{hint}</div>}</div>);
}

// ===================== Superheat, subcool and PT chart =====================
export function PTTool({ initialFluid }) {
  const [fluid, setFluid] = useState(() => (initialFluid && PT_FLUIDS.some((f) => f.id === initialFluid) ? initialFluid : (ls("pd_fluid") && PT_FLUIDS.some((f) => f.id === ls("pd_fluid")) ? ls("pd_fluid") : "R-448A")));
  const u = useUnits();
  const [showU, setShowU] = useState(false);
  const [ftTxt, setFtTxt] = useState(() => String(Math.round(elevOut(Number(ls("pd_ft")) || 0, getUnits().elev))));   // typed text, in the chosen unit; saved in feet
  const [mode, setMode] = useState("sh");
  const [pS, setPS] = useState(""); const [tS, setTS] = useState("");
  const [pc, setPc] = useState(""); const [tc, setTc] = useState("");
  const [chart, setChart] = useState(false); const [local, setLocal] = useState(true);
  const [geo, setGeo] = useState({ busy: false, msg: "", err: "" });
  const rowRef = useRef(null);

  const ft = clampFt(Number.isFinite(num(ftTxt)) ? elevIn(num(ftTxt), u.elev) : 0);
  const atm = atmPsia(ft);
  const fl = PT_FLUIDS.find((f) => f.id === fluid);
  const TU = "°" + u.temp, PU = pressLabel(u.press), abs = isAbs(u.press);
  const elevTxt = `${Math.round(elevOut(ft, u.elev)).toLocaleString()} ${u.elev}`;
  const tO = (f) => `${f1(tempOut(f, u.temp))}${TU}`;
  // Units changed with numbers already typed: convert them, so the same reading stays on screen.
  const was = useRef(u);
  useEffect(() => {
    const a = was.current; if (a === u) return; was.current = u;
    const old = clampFt(Number.isFinite(num(ftTxt)) ? elevIn(num(ftTxt), a.elev) : 0), at = atmPsia(old);
    const conv = (s, f, dp) => (Number.isFinite(num(s)) ? String(Number(f(num(s)).toFixed(dp))) : s);
    if (a.press !== u.press) { const f = (x) => pressOut(pressIn(x, a.press, at), u.press, at), dp = pressDp(u.press) + 1; setPS((s) => conv(s, f, dp)); setPc((s) => conv(s, f, dp)); }
    if (a.temp !== u.temp) { const f = (x) => tempOut(tempIn(x, a.temp), u.temp); setTS((s) => conv(s, f, 2)); setTc((s) => conv(s, f, 2)); }
    if (a.elev !== u.elev) setFtTxt((s) => conv(s, (x) => elevOut(elevIn(x, a.elev), u.elev), 0));
  }, [u]);
  useEffect(() => { lsSet("pd_fluid", fluid); }, [fluid]);
  useEffect(() => { if (Number.isFinite(num(ftTxt)) && was.current === u) lsSet("pd_ft", String(Math.round(elevIn(num(ftTxt), u.elev)))); }, [ftTxt]);

  const useLocation = async () => {
    setGeo({ busy: true, msg: "", err: "" });
    try {
      const pos = await getPosition();
      const feet = await lookupElevationFt(pos.lat, pos.lon);
      const e = Math.round(elevOut(feet, getUnits().elev));
      setFtTxt(String(e));
      setGeo({ busy: false, msg: `Elevation set to ${e.toLocaleString()} ${getUnits().elev} from your location. We don't save your location.`, err: "" });
    } catch (e) { setGeo({ busy: false, msg: "", err: e.message || "Couldn't get your elevation. You can type it instead." }); }
  };

  const pN = pressIn(num(pS), u.press, atm), tN = tempIn(num(tS), u.temp);   // psig and °F from here on
  const sh = mode === "sh" && Number.isFinite(pN) && Number.isFinite(tN) ? superheat({ fluid, psig: pN, lineF: tN, ft }) : null;
  const sc = mode === "sc" && Number.isFinite(pN) && Number.isFinite(tN) ? subcool({ fluid, psig: pN, lineF: tN, ft }) : null;
  const res = mode === "sh" ? sh : sc;
  const pcN = pressIn(num(pc), u.press, atm), tcN = tempIn(num(tc), u.temp);
  const cvP = mode === "cv" && Number.isFinite(pcN) ? { bub: satTemp(fluid, "bub", pcN, ft), dew: satTemp(fluid, "dew", pcN, ft) } : null;
  const cvT = mode === "cv" && Number.isFinite(tcN) ? { bub: satPsig(fluid, "bub", tcN, ft), dew: satPsig(fluid, "dew", tcN, ft) } : null;

  const hi = mode === "sh" ? (sh?.ok ? sh.sat : null) : mode === "sc" ? (sc?.ok ? sc.sat : null) : (cvP?.dew != null ? cvP.dew : Number.isFinite(tcN) ? tcN : null);
  const rows = useMemo(() => (chart ? chartRows(fluid, ft, local, u.temp === "C" ? 2 : 5, u.temp === "C") : []), [chart, fluid, ft, local, u.temp]);
  const nearest = hi == null || !rows.length ? null : rows.reduce((b, r) => (Math.abs(r.tF - hi) < Math.abs(b.tF - hi) ? r : b), rows[0]).t;
  useEffect(() => { if (chart && rowRef.current) { try { rowRef.current.scrollIntoView({ block: "center" }); } catch (e) { /* ignore */ } } }, [chart, nearest]);

  const negMsg = (v, kind) => v < 0 ? (kind === "sh" ? "Negative superheat means the line is colder than the saturated vapor temperature. Recheck the gauge, the probe placement and the refrigerant." : "Negative subcooling means the line is warmer than the saturated liquid temperature (no subcooling). Check the gauge, probe placement and refrigerant, and whether there is liquid at that point.") : "";
  const glideNote = fl?.glide
    ? `${fluid} is a blend with temperature glide. Superheat uses the vapor (dew) column and subcooling uses the liquid (bubble) column.`
    : fluid === "R-404A"
      ? "R-404A has under 1°F (0.6°C) of glide. Arkema publishes one pressure column for it, so values are good to about 1°F."
      : `${fluid} is published as a single pressure column.`;
  const src = sourceFor(fluid);
  const exP = `e.g. ${{ psig: "40", psia: "55", kpag: "275", kpaa: "375", barg: "2.75", bara: "3.75" }[u.press]}`;

  return (
    <div>
      <div role="heading" aria-level={1} style={{ fontFamily: F, fontWeight: 600, fontSize: 20, color: P.frost, marginBottom: 4 }}>Superheat, subcool and PT chart</div>
      <div style={{ fontSize: 12.5, color: P.dim, marginBottom: 14 }}>Pick the refrigerant, set where you are, and enter your gauge and line readings. The math runs on your device. Only the optional "Use my location" button contacts another service.</div>

      <div style={{ ...card, padding: "10px 14px", marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}><div style={{ flex: 1, fontSize: 12.5, color: P.dim }}>Units: <span style={{ color: P.frost }}>{TU}, {PU}, {u.elev}</span></div>
          <button onClick={() => setShowU((v) => !v)} aria-expanded={showU} style={seg(showU)}>{showU ? "Done" : "Change"}</button></div>
        {showU && <div style={{ marginTop: 10 }}><UnitsPicker /></div>}
      </div>

      <div style={{ ...card, padding: 14, marginBottom: 12, display: "grid", gap: 12 }}>
        <Field label="Refrigerant">
          <select style={{ ...inp, appearance: "auto" }} value={fluid} onChange={(e) => setFluid(e.target.value)}>
            {GROUPS.map(([g, ids]) => (<optgroup key={g} label={g} style={{ background: "#141029", color: "#ECE8FB" }}>{ids.map((id) => (<option key={id} value={id} style={{ background: "#141029", color: "#ECE8FB" }}>{id}{altOf(id) ? ` · ${altOf(id)}` : ""}</option>))}</optgroup>))}
          </select>
        </Field>
        <Field label={`Elevation (${u.elev})`} hint={abs ? `You picked absolute pressure (${PU}), which already includes the air around you, so elevation doesn't change the answer. Most gauges read gauge pressure. If yours reads 0 when it's open to the air, pick a gauge unit instead.` : ft < 0 ? `Your gauge reads pressure above the air around you. At ${elevTxt} the air is about ${psiFamily(atm, u.press)}, so your gauge reads ${psiFamily(atm - P_STD, u.press)} lower than at sea level. The tool corrects for this.` : `Your gauge reads pressure above the air around you. At ${elevTxt} the air is about ${psiFamily(atm, u.press)}, so the same refrigerant state reads ${psiFamily(P_STD - atm, u.press)} higher on your gauge than at sea level. The tool corrects for this.`}>
          <div style={{ display: "flex", gap: 8 }}>
            <input style={{ ...inp, flex: 1 }} inputMode="numeric" value={ftTxt} onChange={(e) => setFtTxt(e.target.value)} placeholder="0" />
            <button onClick={useLocation} disabled={geo.busy} style={{ ...ghost, whiteSpace: "nowrap" }}>{geo.busy ? "Finding…" : "Use my location"}</button>
          </div>
          {geo.msg && <div role="status" style={{ fontSize: 11.5, color: P.green, marginTop: 6 }}>{geo.msg}</div>}
          {geo.err && <div role="alert" style={{ fontSize: 11.5, color: P.amber, marginTop: 6 }}>{geo.err}</div>}
        </Field>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        {[["sh", "Superheat"], ["sc", "Subcool"], ["cv", "PT lookup"]].map(([k, t]) => <button key={k} onClick={() => setMode(k)} aria-pressed={mode === k} style={seg(mode === k)}>{t}</button>)}
      </div>

      {mode !== "cv" && (
        <div style={{ ...card, padding: 14, marginBottom: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, alignItems: "end" }}>
            <Field label={`${mode === "sh" ? "Suction" : "Liquid"} pressure (${PU})`}>
              <div style={{ display: "flex", gap: 6 }}>
                <input style={{ ...inp, flex: 1, minWidth: 0 }} inputMode="decimal" value={pS} onChange={(e) => setPS(e.target.value)} placeholder={exP} />
                <button aria-label="Flip sign for vacuum" onClick={() => setPS((v) => (String(v).startsWith("-") ? String(v).slice(1) : v === "" ? "-" : "-" + v))} style={{ ...ghost, padding: "6px 10px" }}>±</button>
              </div>
            </Field>
            <Field label={`${mode === "sh" ? "Suction" : "Liquid"} line temp (${TU})`}>
              <div style={{ display: "flex", gap: 6 }}>
                <input style={{ ...inp, flex: 1, minWidth: 0 }} inputMode="decimal" value={tS} onChange={(e) => setTS(e.target.value)} placeholder={`e.g. ${u.temp === "C" ? "-3" : "26"}`} />
                <button aria-label="Flip sign" onClick={() => setTS((v) => (String(v).startsWith("-") ? String(v).slice(1) : v === "" ? "-" : "-" + v))} style={{ ...ghost, padding: "6px 10px" }}>±</button>
              </div>
            </Field>
          </div>
          <div style={{ fontSize: 11, color: P.pewter, marginTop: 8, lineHeight: 1.4 }}>{mode === "sh" ? "Measure pressure and temperature at the same point, at the evaporator outlet or the compressor suction. Superheat = line temp minus the dew (saturated vapor) temp." : "Measure pressure and temperature at the same point at the condenser or receiver outlet. Subcooling = bubble (saturated liquid) temp minus line temp."}</div>
          {res && !res.ok && <div style={{ marginTop: 12, color: P.amber, fontSize: 13 }}>{res.reason}</div>}
          {res && res.ok && (
            <div style={{ marginTop: 14, padding: "12px 14px", background: "#0A0818", border: `1px solid ${res.value < 0 ? P.amber : P.lineLt}`, borderRadius: RB }}>
              <div style={{ fontSize: 11, letterSpacing: 1.2, color: P.dim, fontFamily: F }}>{mode === "sh" ? "SUPERHEAT" : "SUBCOOLING"}</div>
              <div style={{ fontFamily: F, fontWeight: 600, fontSize: 34, color: res.value < 0 ? P.amber : P.frost }} data-testid="result">{f1(diffOut(res.value, u.temp))}{TU}</div>
              <div style={{ fontSize: 12.5, color: P.dim, marginTop: 2 }}>{mode === "sh" ? "Dew" : "Bubble"} temperature at {num(pS)} {PU}{!abs && ft > 300 ? ` (at ${elevTxt})` : ""}: <span style={{ color: P.frost }}>{tO(res.sat)}</span></div>
              {res.value < 0 && <div style={{ fontSize: 12, color: P.amber, marginTop: 8, lineHeight: 1.45 }}>{negMsg(res.value, mode)}</div>}
            </div>
          )}
        </div>
      )}

      {mode === "cv" && (
        <div style={{ ...card, padding: 14, marginBottom: 12, display: "grid", gap: 14 }}>
          <div>
            <Field label={`Pressure (${PU})`}><input style={inp} inputMode="decimal" value={pc} onChange={(e) => setPc(e.target.value)} placeholder={exP} /></Field>
            {cvP && (cvP.bub == null || cvP.dew == null ? <div style={{ marginTop: 8, color: P.amber, fontSize: 13 }}>That pressure is outside this refrigerant's table.</div> :
              <div style={{ marginTop: 8, fontSize: 13.5, color: P.frost }}>Liquid (bubble) <b>{tO(cvP.bub)}</b>{fl?.glide ? <> · Vapor (dew) <b>{tO(cvP.dew)}</b></> : null}</div>)}
          </div>
          <div>
            <Field label={`Temperature (${TU})`}><input style={inp} inputMode="decimal" value={tc} onChange={(e) => setTc(e.target.value)} placeholder={`e.g. ${u.temp === "C" ? "-7" : "20"}`} /></Field>
            {cvT && (cvT.bub == null || cvT.dew == null ? <div style={{ marginTop: 8, color: P.amber, fontSize: 13 }}>That temperature is outside this refrigerant's table.</div> :
              <div style={{ marginTop: 8, fontSize: 13.5, color: P.frost }}>Liquid (bubble) <b>{pressText(cvT.bub, u.press, atm)}</b>{fl?.glide ? <> · Vapor (dew) <b>{pressText(cvT.dew, u.press, atm)}</b></> : null} <span style={{ color: P.dim }}>{abs ? PU : `${PU}${/gauge/.test(PU) ? "" : " on your gauge"}`}</span></div>)}
          </div>
        </div>
      )}

      <div style={{ fontSize: 11.5, color: P.pewter, lineHeight: 1.45, marginBottom: 12 }}>{glideNote}{fl?.note ? <><br /><span style={{ color: P.amber }}>{fl.note}</span></> : null}</div>

      <button onClick={() => setChart((v) => !v)} aria-expanded={chart} style={{ ...ghost, width: "100%", marginBottom: 10 }}>{chart ? "Hide" : "View"} {fluid} PT chart</button>
      {chart && (
        <div style={{ ...card, padding: 12, marginBottom: 12 }}>
          <div style={{ display: abs ? "none" : "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
            <button onClick={() => setLocal(true)} aria-pressed={local} style={seg(local)}>My gauge · {elevTxt}</button>
            <button onClick={() => setLocal(false)} aria-pressed={!local} style={seg(!local)}>Sea level (as printed)</button>
          </div>
          <div tabIndex={0} role="region" aria-label={`${fluid} pressure and temperature table`} style={{ maxHeight: 340, overflowY: "auto", border: `1px solid ${P.line}`, borderRadius: RB }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: FM, fontSize: 12.5 }}>
              <thead><tr style={{ position: "sticky", top: 0, background: P.panel2, color: P.dim, fontFamily: F, fontSize: 11, letterSpacing: 1 }}>
                <th scope="col" style={{ textAlign: "left", padding: "7px 10px" }}>TEMP {TU}</th>
                <th scope="col" style={{ textAlign: "right", padding: "7px 10px" }}>{fl?.glide ? "LIQUID (BUBBLE)" : PU.toUpperCase().replace("KPA", "kPa")}</th>
                {fl?.glide && <th scope="col" style={{ textAlign: "right", padding: "7px 10px" }}>VAPOR (DEW)</th>}
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.t} ref={r.t === nearest ? rowRef : null} style={{ background: r.t === nearest ? P.violet + "33" : "transparent", borderTop: `1px solid ${P.line}` }}>
                    <td style={{ padding: "6px 10px", color: P.frost }}>{r.t}</td>
                    <td style={{ padding: "6px 10px", textAlign: "right", color: P.txt }}>{pressText(r.bub, u.press, local ? atm : P_STD)}</td>
                    {fl?.glide && <td style={{ padding: "6px 10px", textAlign: "right", color: P.txt }}>{pressText(r.dew, u.press, local ? atm : P_STD)}</td>}
                  </tr>))}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 11, color: P.pewter, marginTop: 8, lineHeight: 1.4 }}>{abs ? `Pressures are ${PU}, the same at any elevation.` : `Pressures are ${PU}. ` + (local ? `They're what your gauge reads at ${elevTxt}. Switch to Sea level to match printed charts.` : "Sea level, as printed in manufacturer charts. Your gauge reads higher at elevation.") + (u.press === "psig" ? " Pressures below atmosphere show as inHg vacuum." : " Below atmosphere shows as a negative number.")}</div>
        </div>
      )}

      <div style={{ ...card, padding: 12, fontSize: 11, color: P.pewter, lineHeight: 1.5 }}>
        <div style={{ fontFamily: F, letterSpacing: 1, color: P.dim, fontSize: 11, marginBottom: 4 }}>DATA AND ACCURACY</div>
        PT data for {fluid}: <a href={src.url} target="_blank" rel="noreferrer" style={{ color: P.cyan }}>{src.name}</a>. {src.note} {src.check} Between manufacturers' charts, differences of up to about half a degree F (0.3°C) are normal.
        {" "}Air pressure uses the US Standard Atmosphere, and real weather moves it by up to about half a psi (3 kPa). The source charts are in °F and psi, and other units are converted from them. Elevation lookup: {ELEV_SOURCE}, used only when you tap the button.
        {" "}Your gauge and probe are the biggest source of error. Target superheat and subcooling depend on the equipment, so this tool doesn't show targets: use the manufacturer's spec. Not every refrigerant is here yet. Each one is only added when its data can be checked against a published chart.
      </div>
    </div>
  );
}

// ===================== Alarm decoder =====================
const URG = { act: ["ACT NOW", P.crit], soon: ["THIS VISIT", P.amber], info: ["GOOD TO KNOW", P.cyan] };
const COMMON = ["A01", "A02", "A04", "A05", "A45", "A59", "E25", "E24", "X02", "Z01"];

function AlarmCard({ e }) {
  const u = URG[e.urgency] || URG.info;
  return (
    <div style={{ ...card, padding: 14, marginBottom: 10, borderLeft: `3px solid ${u[1]}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
        {e.code && <span style={{ fontFamily: FM, fontSize: 15, color: P.frost, fontWeight: 700 }}>{e.code}</span>}
        <span style={badge(u[1])}>{u[0]}</span>
        {e.brand && <span style={{ fontSize: 11, color: P.dim }}>{e.brand}</span>}
      </div>
      <div style={{ fontFamily: F, fontWeight: 600, fontSize: 15, color: P.frost, marginBottom: 6 }}>{e.name}</div>
      <div style={{ fontSize: 13, color: P.txt, lineHeight: 1.5 }}>{e.means}</div>
      {e.causes?.length > 0 && <><div style={{ fontSize: 11, letterSpacing: 1.2, color: P.dim, fontFamily: F, margin: "10px 0 4px" }}>COMMON CAUSES</div>{e.causes.map((c, i) => <div key={i} style={{ fontSize: 12.5, color: P.txt, lineHeight: 1.45 }}>• {c}</div>)}</>}
      {e.check?.length > 0 && <><div style={{ fontSize: 11, letterSpacing: 1.2, color: P.dim, fontFamily: F, margin: "10px 0 4px" }}>CHECK FIRST</div>{e.check.map((c, i) => <div key={i} style={{ fontSize: 12.5, color: P.txt, lineHeight: 1.45 }}>{i + 1}) {c}</div>)}</>}
    </div>
  );
}

export function AlarmDecoder() {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const r = useMemo(() => searchAlarms(q), [q]);
  const has = q.trim().length > 0;
  return (
    <div>
      <div role="heading" aria-level={1} style={{ fontFamily: F, fontWeight: 600, fontSize: 20, color: P.frost, marginBottom: 4 }}>Alarm decoder</div>
      <div style={{ fontSize: 12.5, color: P.dim, marginBottom: 14 }}>Type the code from the controller display (like A01 or E25), or a word like door, sensor or defrost.</div>
      <input style={{ ...inp, fontSize: 15, padding: "12px 13px" }} aria-label="Alarm code or words" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code or words" autoCapitalize="none" autoCorrect="off" />
      <div style={{ display: "flex", gap: 7, flexWrap: "wrap", margin: "10px 0 14px" }}>
        {COMMON.map((c) => <button key={c} onClick={() => setQ(c)} style={{ ...seg(q.toUpperCase() === c), fontFamily: FM, padding: "6px 10px" }}>{c}</button>)}
      </div>
      {has && r.codes.map((e) => <AlarmCard key={e.code} e={e} />)}
      {has && r.generic.length > 0 && <><div style={{ fontFamily: F, fontSize: 11, letterSpacing: 1.4, color: P.dim, margin: "6px 2px 8px" }}>ON ANY CONTROLLER</div>{r.generic.map((g) => <AlarmCard key={g.id} e={g} />)}</>}
      {has && !r.codes.length && !r.generic.length && (
        <div style={{ ...card, padding: 14, fontSize: 13, color: P.dim, lineHeight: 1.5 }}>Nothing matched. Codes here come from the Danfoss AK-CC55 case controller. Other controllers use different codes, so try words like "door", "sensor", "defrost" or "leak", or check the controller's own manual.</div>
      )}
      {!has && (
        <>
          <button onClick={() => setAll((v) => !v)} aria-expanded={all} style={{ ...ghost, width: "100%", marginBottom: 10 }}>{all ? "Hide" : "Browse"} all {ALARMS.length} codes</button>
          {all && ALARMS.map((e) => (<button key={e.code} onClick={() => { setQ(e.code); window.scrollTo?.(0, 0); }} style={{ ...ghost, width: "100%", textAlign: "left", marginBottom: 6, display: "flex", gap: 10, alignItems: "center" }}><span style={{ fontFamily: FM, minWidth: 38, color: P.frost }}>{e.code}</span><span style={{ fontWeight: 500, fontFamily: FB, fontSize: 12.5, color: P.txt }}>{e.name}</span></button>))}
        </>
      )}
      <div style={{ ...card, padding: 12, marginTop: 8, fontSize: 11, color: P.pewter, lineHeight: 1.5 }}>
        Code list: <a href={ALARM_SOURCE.url} target="_blank" rel="noreferrer" style={{ color: P.cyan }}>{ALARM_SOURCE.name}</a>. The explanations and checks are general refrigeration guidance written for Pumpdown, not Danfoss's wording. They are starting points. The manufacturer's manual and your site's procedures come first, and a leak or safety alarm is never "just a code". Other brands (Emerson, Carel) aren't covered yet.
      </div>
    </div>
  );
}

// ===================== Since your last visit =====================
export function SinceLastCard({ data, onOpen }) {
  if (!data) return null;
  if (!data.baseline) return (<div style={{ fontSize: 12, color: P.pewter, margin: "0 2px 14px" }}>This is your first visit on this device. From now on, Pumpdown will show what changed here each time you come back.</div>);
  const sec = (title, col, items, render) => items.length > 0 && (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontFamily: F, fontSize: 11, letterSpacing: 1.3, color: col, marginBottom: 5 }}>{title} · {items.length}</div>
      {items.slice(0, 5).map((it, i) => (<div key={i} {...(onOpen && it.c ? tap(() => onOpen(it)) : {})} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "6px 0", borderTop: i ? `1px solid ${P.line}` : "none", cursor: it.c ? "pointer" : "default", fontSize: 13, color: P.txt }}>{render(it)}</div>))}
      {items.length > 5 && <div style={{ fontSize: 11.5, color: P.dim, marginTop: 4 }}>and {items.length - 5} more</div>}
    </div>
  );
  const caseRow = (it) => (<><span><b style={{ color: P.frost }}>{it.c.id}</b> {it.c.name}</span><span style={{ fontFamily: FM, color: P.dim, whiteSpace: "nowrap" }}>{it.was != null ? `${tx(it.was)} → ` : ""}{tx(it.temp)}</span></>);
  return (
    <div style={{ ...card, padding: 14, marginBottom: 14 }} data-testid="since-last">
      <div style={{ fontFamily: F, fontSize: 11, letterSpacing: 1.4, color: P.cyan }}>SINCE YOUR LAST VISIT</div>
      <div style={{ fontSize: 12, color: P.dim, marginTop: 2 }}>{fmtWhen(data.prev)} · on this device</div>
      <div style={{ fontSize: 13.5, color: P.frost, marginTop: 8 }}>
        {data.noNewReport ? "No new report has been imported since then." : `${data.reports} new report${data.reports === 1 ? "" : "s"} imported, latest ${fmtWhen(data.lastAt)}.`}
      </div>
      {sec("GOT WORSE", P.crit, data.worse, (it) => <>{caseRow(it)}</>)}
      {sec("NEWLY OUT OF RANGE", P.amber, data.fresh, caseRow)}
      {sec("STILL OUT OF RANGE", P.amber, data.still, caseRow)}
      {sec("BACK TO NORMAL", P.green, data.better, caseRow)}
      {sec("NEW NOTES AND PHOTOS", P.cyan, data.notes, (n) => <><span style={{ minWidth: 0 }}>{n.body ? n.body.slice(0, 90) : "Photo"}</span><span style={{ color: P.dim, whiteSpace: "nowrap", fontSize: 12 }}>{n.who || "team"}, {fmtDay(n.at)}</span></>)}
      {data.quiet && <div style={{ fontSize: 12.5, color: P.dim, marginTop: 8 }}>Nothing else has changed.</div>}
      {data.unloaded > 0 && <div style={{ fontSize: 11, color: P.pewter, marginTop: 8 }}>History is still loading for {data.unloaded} of {data.total} cases.</div>}
    </div>
  );
}

// ===================== Service summary =====================
export function SummarySheet({ store, caseSel, analysis, histories, updates, nameOf, tech, onClose }) {
  const [now] = useState(() => Date.now());
  const [work, setWork] = useState("");
  const u = useUnits();
  const [o, setO] = useState({ checks: true, notes: true, readings: true });
  const [msg, setMsg] = useState("");
  const text = useMemo(() => buildSummary({ store, caseSel, analysis, histories, updates, nameOf, tech, now, opts: { ...o, work } }), [store, caseSel, analysis, histories, updates, tech, now, o, work, u]);
  const subject = summarySubject(store, caseSel, now);
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 2500); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); flash("Copied."); }
    catch (e) { const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); flash("Copied."); } catch (e2) { flash("Couldn't copy. Select the text and copy it."); } document.body.removeChild(ta); }
  };
  const share = async () => { try { await navigator.share({ title: subject, text }); } catch (e) { if (e && e.name !== "AbortError") flash("Sharing isn't available here. Use Copy."); } };
  const email = () => { window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`; };
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  const Chk = ({ k, t }) => (<label style={{ display: "flex", gap: 7, alignItems: "center", fontSize: 12.5, color: P.txt }}><input type="checkbox" checked={o[k]} onChange={(e) => setO((v) => ({ ...v, [k]: e.target.checked }))} />{t}</label>);
  return (
    <Overlay label="Service summary" onClose={onClose} style={{ position: "fixed", inset: 0, zIndex: 60, background: "#080611EE", overflowY: "auto" }}>
      <div style={{ maxWidth: 640, margin: "0 auto", padding: "14px 14px 40px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div role="heading" aria-level={1} style={{ fontFamily: F, fontWeight: 600, fontSize: 18, color: P.frost }}>Service summary</div>
          <button onClick={onClose} style={ghost}>Close</button>
        </div>
        <div style={{ ...card, padding: 12, marginBottom: 10, display: "grid", gap: 10 }}>
          <Field label="What you did (optional)"><textarea style={{ ...inp, minHeight: 64, resize: "vertical" }} value={work} onChange={(e) => setWork(e.target.value)} placeholder="e.g. Cleaned condenser coil, replaced door gasket on B06a" /></Field>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}><Chk k="checks" t="Things to check" /><Chk k="notes" t="Team notes (7 days)" />{caseSel && <Chk k="readings" t="Recent readings" />}</div>
        </div>
        <pre tabIndex={0} aria-label="Summary text" data-testid="summary-text" style={{ ...card, padding: 12, margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: FM, fontSize: 11.5, color: P.txt, lineHeight: 1.5, maxHeight: "46vh", overflowY: "auto" }}>{text}</pre>
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <button onClick={copy} style={{ ...primary, flex: 1 }}>Copy</button>
          {canShare && <button onClick={share} style={{ ...primary, flex: 1 }}>Share</button>}
          <button onClick={email} style={{ ...ghost, flex: 1 }}>Email</button>
        </div>
        {msg && <div role="status" style={{ fontSize: 12.5, color: P.green, marginTop: 8 }}>{msg}</div>}
        <div style={{ fontSize: 11, color: P.pewter, marginTop: 10, lineHeight: 1.45 }}>Review it before you send. Nothing is sent or saved from here. It only includes information from your own locations.</div>
      </div>
    </Overlay>
  );
}

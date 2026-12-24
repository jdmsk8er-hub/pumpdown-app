import { useState, useSyncExternalStore } from "react";
import { P, F, FM, RB, card, lbl, inp, seg } from "./theme.js";
import { getUnits, subscribeUnits, setUnits, US, METRIC, TEMP_UNITS, PRESS_UNITS, ELEV_UNITS, CONVERT, convertAll } from "./units.js";

export const useUnits = () => useSyncExternalStore(subscribeUnits, getUnits, getUnits);
const OPT = { background: "#141029", color: "#ECE8FB" };
const same = (a, b) => a.temp === b.temp && a.press === b.press && a.elev === b.elev;

export function UnitsPicker() {
  const u = useUnits();
  const sel = (label, key, list) => (<div><label style={lbl} htmlFor={"u-" + key}>{label}</label>
    <select id={"u-" + key} style={{ ...inp, appearance: "auto" }} value={u[key]} onChange={(e) => setUnits({ [key]: e.target.value })}>{list.map(([k, t]) => <option key={k} value={k} style={OPT}>{t}</option>)}</select></div>);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={() => setUnits(US)} aria-pressed={same(u, US)} style={{ ...seg(same(u, US)), flex: 1 }}>US</button>
        <button onClick={() => setUnits(METRIC)} aria-pressed={same(u, METRIC)} style={{ ...seg(same(u, METRIC)), flex: 1 }}>Metric</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,.8fr) minmax(0,1.45fr) minmax(0,.8fr)", gap: 8 }}>
        {sel("Temp", "temp", TEMP_UNITS)}{sel("Pressure", "press", PRESS_UNITS)}{sel("Elevation", "elev", ELEV_UNITS)}
      </div>
    </div>
  );
}

const show = (x) => {
  if (!Number.isFinite(x)) return "-";
  const a = Math.abs(x);
  if (a !== 0 && (a < 0.001 || a >= 1e9)) return x.toExponential(3);
  return Number(x.toPrecision(a >= 1000 ? 7 : 5)).toLocaleString(undefined, { maximumFractionDigits: a >= 1000 ? 1 : a >= 1 ? 3 : 5 });
};

export function UnitsScreen() {
  const [cat, setCat] = useState("press"); const [ui, setUi] = useState(0); const [x, setX] = useState("");
  const c = CONVERT.find((z) => z.id === cat);
  const s = x.trim().replace(",", "."), n = s === "" || s === "-" || s === "." ? NaN : Number(s);
  const out = Number.isFinite(n) ? convertAll(cat, ui, n) : null;
  const tooCold = cat === "temp" && out && out[2] < 0;
  return (
    <div>
      <div role="heading" aria-level={1} style={{ fontFamily: F, fontWeight: 600, fontSize: 20, color: P.frost, marginBottom: 4 }}>Units</div>
      <div style={{ fontSize: 12.5, color: P.dim, marginBottom: 14 }}>Pick what you want to see across the app. It's saved on this device, so everyone on a team can use their own.</div>
      <div style={{ ...card, padding: 14, marginBottom: 8 }}><UnitsPicker /></div>
      <div style={{ fontSize: 11, color: P.pewter, lineHeight: 1.5, margin: "0 2px 22px" }}>Your saved readings don't change, only how they're shown. Notes your team typed stay exactly as written.</div>

      <div role="heading" aria-level={1} style={{ fontFamily: F, fontWeight: 600, fontSize: 20, color: P.frost, marginBottom: 10 }}>Conversion Table</div>
      <div style={{ ...card, padding: 14 }}>
        <div style={{ display: "grid", gap: 10 }}>
          <div><label style={lbl} htmlFor="cv-cat">Convert</label><select id="cv-cat" style={{ ...inp, appearance: "auto" }} value={cat} onChange={(e) => { setCat(e.target.value); setUi(0); }}>{CONVERT.map((z) => <option key={z.id} value={z.id} style={OPT}>{z.name}</option>)}</select></div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8 }}>
            <div><label style={lbl} htmlFor="cv-x">Value</label><div style={{ display: "flex", gap: 6 }}><input id="cv-x" style={{ ...inp, flex: 1, minWidth: 0 }} inputMode="decimal" value={x} onChange={(e) => setX(e.target.value)} placeholder="0" />
              {(cat === "temp" || cat === "diff" || cat === "press") && <button aria-label="Flip sign" onClick={() => setX((v) => (v.startsWith("-") ? v.slice(1) : "-" + v))} style={{ ...seg(false), padding: "6px 10px" }}>±</button>}</div></div>
            <div><label style={lbl} htmlFor="cv-u">From</label><select id="cv-u" style={{ ...inp, appearance: "auto" }} value={ui} onChange={(e) => setUi(Number(e.target.value))}>{c.units.map(([k], i) => <option key={k} value={i} style={OPT}>{k}</option>)}</select></div>
          </div>
        </div>
        {tooCold ? <div style={{ marginTop: 12, color: P.amber, fontSize: 13 }}>That's below absolute zero. Check the number.</div>
          : <div data-testid="convert-out" style={{ marginTop: 12 }}>{c.units.map(([k], i) => i === ui ? null : (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 11px", background: "#0A0818", border: `1px solid ${P.line}`, borderRadius: RB, marginBottom: 5 }}>
              <span style={{ color: P.dim, fontSize: 13 }}>{k}</span><span style={{ fontFamily: FM, color: P.frost, fontSize: 14 }}>{out ? show(out[i]) : "-"}</span></div>))}</div>}
        {c.note && <div style={{ fontSize: 11, color: P.pewter, lineHeight: 1.45, marginTop: 8 }}>{c.note}</div>}
      </div>
    </div>
  );
}

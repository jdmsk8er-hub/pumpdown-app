// Plain-English alarm decoder.
// Code list SOURCE: Danfoss "User Guide, Case/room controller (EEV) AK-CC55 Single Coil and Single Coil UI, SW 2.3x",
// document BC364229688105en-010301 (2026.05), section "Fault message". Other AK-CC55 versions show the same codes,
// some with a leading zero (A1 or A01). The explanations and checks are general refrigeration guidance written for Pumpdown,
// not Danfoss text: they are starting points, and the manufacturer's manual and your site's procedures come first.
export const ALARM_SOURCE = {
  name: "Danfoss AK-CC55 User Guide, BC364229688105en-010301 (SW 2.3x, 2026.05), Fault message section",
  url: "https://assets.danfoss.com/documents/585744/BC364229688105en-010301.pdf",
};

// urgency: "act" = product or safety at risk, "soon" = fix this visit, "info" = good to know
const D = "Danfoss AK-CC55";
export const ALARMS = [
  { code: "A01", brand: D, name: "High temperature alarm (section A)", urgency: "act",
    means: "The case or room has been warmer than its high-temperature limit for longer than the alarm delay. Product may be at risk.",
    causes: ["Door or lid left open, or a bad gasket", "Evaporator iced up, or defrost didn't finish", "Evaporator fans not running", "Little or no liquid feeding the evaporator (liquid solenoid, expansion valve, restricted filter-drier)", "Warm product just stocked or a heavy load", "Problem at the rack (low suction pressure, compressors off or tripped)", "Air sensor reading wrong, or the alarm limit set too tight"],
    check: ["Confirm the real air temperature with your own probe and compare it to the controller", "See if the case is in defrost or just came out of it", "Look at the coil for ice, and check the fans", "Check whether the rest of the rack is also warm. If so, start at the rack", "Check the liquid line and expansion valve feed"] },
  { code: "A02", brand: D, name: "Low temperature alarm (section A)", urgency: "soon",
    means: "The case has been colder than its low-temperature limit for longer than the alarm delay. Product can freeze, which is a real problem for produce and dairy.",
    causes: ["Liquid solenoid or valve stuck open, so the case never cuts out", "Setpoint or cut-out set wrong", "Air sensor failed, or sitting in the wrong spot", "Suction pressure at the rack set too low for this case", "Thermostat cycle interrupted"],
    check: ["Confirm the real air temperature with your own probe", "Check the setpoint and cut-out settings", "Check that the liquid feed shuts off when the case is satisfied", "Check the sensor reading against your probe"] },
  { code: "A04", brand: D, name: "Door open alarm", urgency: "soon",
    means: "A door has been open longer than the door-alarm delay.",
    causes: ["Door actually left open or not latching", "Door switch out of alignment or failed", "Wiring or digital input problem"],
    check: ["Look at the door and gasket", "Check the door switch and its wiring", "If the door is shut and it still alarms, test the switch signal at the input"] },
  { code: "A05", brand: D, name: "Max defrost hold time exceeded", urgency: "soon",
    means: "After its own defrost, this controller waited for the other cases in its coordinated-defrost group, and the wait ran past the allowed time. Cooling may have been held off longer than intended.",
    causes: ["Another case in the group is still in defrost or stuck there", "Coordination wire between controllers broken or loose", "A controller in the group lost power or communication"],
    check: ["Check the other cases on the same defrost group", "Check the coordination wiring", "Look for a case that never finished defrost"] },
  { code: "A11", brand: D, name: "Refrigerant not selected", urgency: "act",
    means: "No refrigerant is set in the controller, so it can't start control. The case isn't being cooled by the controller until this is set.",
    causes: ["New or replaced controller that hasn't been set up", "Settings reset after a fault or software change"],
    check: ["Set the refrigerant in the controller's settings per the Danfoss guide", "Confirm it matches what is in the system"] },
  { code: "A13", brand: D, name: "High product temperature (S6, section A)", urgency: "act",
    means: "The product temperature sensor (S6) stayed above its maximum limit longer than the delay.",
    causes: ["Product genuinely warm: load, door, or case problem", "Product probe in the wrong place or exposed to warm air", "Probe failed"],
    check: ["Check product with your own probe", "Look for the same causes as a high temperature alarm", "Check the S6 probe placement and reading"] },
  { code: "A14", brand: D, name: "Low product temperature (S6, section A)", urgency: "soon",
    means: "The product temperature sensor (S6) stayed below its minimum limit longer than the delay.",
    causes: ["Case running too cold", "Product probe placed in the cold air stream", "Probe failed"],
    check: ["Check product with your own probe", "Check S6 placement and reading", "Check setpoint and cut-out"] },
  { code: "A15", brand: D, name: "Digital input alarm 1", urgency: "soon",
    means: "An alarm signal came in on digital input 1. What that input is wired to depends on how this site was set up.",
    causes: ["Whatever device is wired to that input has tripped", "Wiring fault or a stuck contact"],
    check: ["Find out what is wired to that input at this case", "Check that device and its wiring"] },
  { code: "A16", brand: D, name: "Digital input alarm 2", urgency: "soon",
    means: "An alarm signal came in on digital input 2. What that input is wired to depends on how this site was set up.",
    causes: ["Whatever device is wired to that input has tripped", "Wiring fault or a stuck contact"],
    check: ["Find out what is wired to that input at this case", "Check that device and its wiring"] },
  { code: "A34", brand: D, name: "Fan alarm", urgency: "soon",
    means: "Alarm from the fan-monitoring input.",
    causes: ["Evaporator fan failed or tripped", "Fan monitoring device or wiring fault"],
    check: ["Check that the evaporator fans are turning", "Check the monitoring device and wiring"] },
  { code: "A43", brand: D, name: "Valve driver alarm", urgency: "act",
    means: "Alarm from the valve-driver monitoring input. The expansion valve may not be controlled properly, which can mean poor cooling or flooding.",
    causes: ["Valve driver fault", "Valve coil or wiring fault", "Power supply problem to the driver"],
    check: ["Check the valve driver status and its supply", "Check the valve coil and wiring", "Watch superheat and case temperature while you check"] },
  { code: "A45", brand: D, name: "Main switch set OFF", urgency: "act",
    means: "Control is stopped: the main switch is set to Stop or Manual control, or a digital input stopped it. The case is not being controlled while this is on.",
    causes: ["Someone set the main switch off for service or cleaning and didn't turn it back on", "An external switch or input stopped control"],
    check: ["Check the main switch setting on the controller", "Check any external switch or input wired to stop control", "If it was left off by mistake, set it back and confirm cooling resumes"] },
  { code: "A59", brand: D, name: "Case in cleaning mode", urgency: "info",
    means: "A cleaning operation was started on this case. This is normal during cleaning, but a case left in cleaning mode isn't cooling normally.",
    causes: ["Store staff started cleaning mode", "Cleaning mode wasn't ended"],
    check: ["Confirm cleaning is actually going on", "If it isn't, end cleaning mode and confirm the case returns to normal"] },
  { code: "A70", brand: D, name: "High temperature alarm (section B)", urgency: "act",
    means: "Same as A01, for the second section on a multi-coil controller.",
    causes: ["See A01"], check: ["See A01, applied to section B"] },
  { code: "A71", brand: D, name: "Low temperature alarm (section B)", urgency: "soon",
    means: "Same as A02, for the second section on a multi-coil controller.",
    causes: ["See A02"], check: ["See A02, applied to section B"] },
  { code: "AA2", brand: D, name: "CO2 leak detected", urgency: "act",
    means: "The system reports a CO2 leak.",
    causes: ["Real leak in the refrigeration system", "Detector fault or false trip"],
    check: ["Treat it as a real leak until shown otherwise", "Follow your company's and the site's leak and safety procedures, including ventilation and keeping people clear", "Confirm with a proper detector"] },
  { code: "AA3", brand: D, name: "Refrigerant leak detected", urgency: "act",
    means: "The system reports a refrigerant leak.",
    causes: ["Real leak in the refrigeration system", "Detector fault or false trip"],
    check: ["Treat it as a real leak until shown otherwise", "Follow your company's and the site's leak and safety procedures", "Confirm with a proper detector, then find and record the leak"] },
  { code: "a02", brand: D, name: "High humidity alarm", urgency: "info",
    means: "Humidity is above its limit. Lower-case a02 is humidity; capital A02 is the low temperature alarm.",
    causes: ["Door or ambient humidity", "Humidity sensor reading wrong", "Anti-sweat or humidity control problem"],
    check: ["Check the humidity sensor against a known good meter", "Check doors and gaskets"] },
  { code: "a03", brand: D, name: "Low humidity alarm", urgency: "info",
    means: "Humidity is below its limit. Lower-case a03 is humidity.",
    causes: ["Humidity sensor reading wrong", "Control settings"],
    check: ["Check the humidity sensor against a known good meter", "Check the humidity settings"] },
  { code: "a04", brand: D, name: "Wrong IO configuration", urgency: "soon",
    means: "The controller's inputs and outputs aren't configured correctly.",
    causes: ["Controller replaced or reset and not set back up", "Application or setup changed"],
    check: ["Review the input and output configuration against how the case is wired", "Compare with a good controller on a similar case"] },
  { code: "X02", brand: D, name: "Evaporator is icing up", urgency: "soon",
    means: "Adaptive defrost detected heavy ice on the evaporator. Airflow drops and the case will warm if it isn't cleared.",
    causes: ["Defrost not completing, from a heater, termination sensor or timing problem", "Door or gasket letting in moist air", "Drain or drain heater frozen", "Evaporator fans weak or failed"],
    check: ["Look at the coil", "Check the defrost heater or hot-gas feed and the termination sensor", "Check the drain and the door gaskets", "Check that the fans are running"] },
  { code: "Z01", brand: D, name: "Max defrost time exceeded (section A)", urgency: "soon",
    means: "The last defrost ended because the time limit ran out, not because the coil reached its termination temperature. Ice may be left on the coil.",
    causes: ["Defrost heater or hot-gas supply weak or failed", "Termination sensor (S5) misplaced or failed", "Heavy ice load", "Defrost time or termination temperature set too tight"],
    check: ["Look at the coil after a defrost", "Check the S5 sensor position and reading", "Check the heaters or hot-gas feed", "Review the defrost settings"] },
  { code: "E01", brand: D, name: "Hardware failure", urgency: "act",
    means: "The controller has an internal hardware failure.",
    causes: ["Controller fault", "Power problem or surge"],
    check: ["Check the supply voltage", "Power-cycle once and see if it clears", "If it comes back, plan to replace the controller"] },
  { code: "E06", brand: D, name: "Clock lost time", urgency: "soon",
    means: "The controller's clock lost the valid time. Time-based defrost schedules and night setback may be off.",
    causes: ["Power loss", "Clock not synchronized from the system manager"],
    check: ["Reset the clock or check that it syncs", "If it keeps happening, check power stability"] },
  { code: "E20", brand: D, name: "Pe evaporator pressure sensor error (section A)", urgency: "soon",
    means: "The evaporator pressure transmitter's signal is out of range, so the controller can't use it for superheat control.",
    causes: ["Transmitter failed", "Wiring open, shorted or damaged", "Supply to the transmitter missing"],
    check: ["Check the transmitter wiring and supply", "Compare the controller's pressure reading to your gauge", "Replace the transmitter if the reading is wrong"] },
  { code: "E24", brand: D, name: "S2 gas outlet sensor error (section A)", urgency: "soon",
    means: "The suction gas temperature sensor (S2) signal is out of range. Superheat control can't work properly without it.",
    causes: ["Sensor failed", "Wire open or shorted, or a wet or damaged connector"],
    check: ["Check the wiring and connector", "Measure the sensor against its temperature-resistance table", "Replace the sensor if it is out of range"] },
  { code: "E25", brand: D, name: "S3 air-on sensor error (section A)", urgency: "act",
    means: "The return-air sensor (S3) signal is out of range. This is the sensor the thermostat and alarms rely on. The display shows Err.",
    causes: ["Sensor failed", "Wire open or shorted, or a wet or damaged connector"],
    check: ["Check the wiring and connector", "Measure the sensor against its temperature-resistance table", "Check the case temperature with your own probe in the meantime"] },
  { code: "E26", brand: D, name: "S4 air-off sensor error (section A)", urgency: "soon",
    means: "The discharge-air sensor (S4) signal is out of range.",
    causes: ["Sensor failed", "Wire open or shorted, or a wet or damaged connector"],
    check: ["Check the wiring and connector", "Measure the sensor against its temperature-resistance table"] },
  { code: "E27", brand: D, name: "S5 evaporator sensor error (section A)", urgency: "soon",
    means: "The evaporator (defrost termination) sensor (S5) signal is out of range. Defrost may end on time instead of temperature.",
    causes: ["Sensor failed", "Wire open or shorted, or a wet or damaged connector"],
    check: ["Check the wiring and connector", "Measure the sensor against its temperature-resistance table", "Watch the next defrost"] },
  { code: "E28", brand: D, name: "S6 product temperature sensor error (section A)", urgency: "soon",
    means: "The product temperature sensor (S6) signal is out of range.",
    causes: ["Sensor failed", "Wire open or shorted"],
    check: ["Check the wiring and connector", "Measure the sensor against its temperature-resistance table"] },
  { code: "E34", brand: D, name: "S3 air-on sensor error (section B)", urgency: "soon",
    means: "The section B return-air sensor (S3) signal is out of range.",
    causes: ["See E25"], check: ["See E25, applied to section B"] },
  { code: "E37", brand: D, name: "S5 evaporator sensor error (section B)", urgency: "soon",
    means: "The section B evaporator sensor (S5) signal is out of range.",
    causes: ["See E27"], check: ["See E27, applied to section B"] },
  { code: "E59", brand: D, name: "Humidity sensor error", urgency: "info",
    means: "The humidity sensor signal is out of range.",
    causes: ["Sensor failed", "Wiring problem"], check: ["Check the wiring and connector", "Replace the sensor if its reading is wrong"] },
  { code: "-d-", brand: D, name: "Display: defrost in progress", urgency: "info", display: true,
    means: "Not an alarm. The controller is in defrost (this also covers drip-down and fan delay).", causes: [], check: ["Wait for defrost to end before judging the case temperature"] },
  { code: "Err", brand: D, name: "Display: temperature can't be shown (sensor error)", urgency: "soon", display: true,
    means: "The display can't show a temperature because of a sensor error. Look for an E24 to E28 code.",
    causes: ["See the matching sensor error code"], check: ["Hold the alarm button to read the code, then look it up here"] },
];

// General alarm types that apply to any controller brand. Matched by words.
export const GENERIC = [
  { id: "g-hightemp", name: "High temperature", words: ["high temp", "hi temp", "temp high", "high t", "too warm", "warm"], urgency: "act",
    means: "The case is warmer than its alarm limit.",
    causes: ["Door or gasket", "Ice on the coil or a failed defrost", "Fans", "Liquid feed (solenoid, valve, filter-drier)", "Heavy or warm load", "Rack-level problem"],
    check: ["Confirm with your own probe", "Check defrost state", "Look at coil and fans", "Check rack-mates and the rack"] },
  { id: "g-lowtemp", name: "Low temperature", words: ["low temp", "temp low", "too cold", "freez"], urgency: "soon",
    means: "The case is colder than its alarm limit.",
    causes: ["Liquid solenoid stuck open", "Setpoint wrong", "Sensor failed", "Suction pressure too low"],
    check: ["Confirm with your own probe", "Check the thermostat and the liquid feed"] },
  { id: "g-sensor", name: "Sensor or probe fault", words: ["sensor", "probe", "sens", "open circuit", "short circuit", "out of range"], urgency: "soon",
    means: "A temperature or pressure signal is open, shorted or out of range.",
    causes: ["Failed sensor", "Broken or wet wiring or connector"],
    check: ["Check wiring and connector", "Compare the reading to a known good gauge or probe", "Measure the sensor against its table"] },
  { id: "g-door", name: "Door or lid open", words: ["door", "lid"], urgency: "soon",
    means: "A door has been open too long.",
    causes: ["Left open", "Switch misaligned or failed"], check: ["Check the door and switch"] },
  { id: "g-defrost", name: "Defrost problem", words: ["defrost", "def term", "def fail", "icing", "ice"], urgency: "soon",
    means: "A defrost ran too long, didn't finish, or the coil is icing.",
    causes: ["Heater or hot-gas supply", "Termination sensor", "Drain", "Gasket and moisture"],
    check: ["Look at the coil after defrost", "Check the termination sensor and heaters", "Check the drain"] },
  { id: "g-comm", name: "Communication lost or offline", words: ["comm", "offline", "no response", "network", "lost com"], urgency: "soon",
    means: "The system manager can't talk to a controller.",
    causes: ["Controller lost power", "Network wiring or address problem", "Controller fault"],
    check: ["Check power at the controller", "Check the network wiring and address", "Check the controller's display"] },
  { id: "g-suction", name: "Suction pressure alarm", words: ["suction", "low pressure", "high pressure suction"], urgency: "act",
    means: "Suction pressure is outside its limits. This affects every case on the rack.",
    causes: ["Low: refrigerant loss, restricted liquid, too few loads. High: compressors off, tripped or short on capacity, heavy load"],
    check: ["Compare to setpoint and to the other racks and systems", "Check compressor status", "Check for a leak or restriction if it is low"] },
  { id: "g-discharge", name: "High discharge or head pressure", words: ["discharge", "head pressure", "high head", "condenser", "high pressure"], urgency: "act",
    means: "Discharge pressure is high.",
    causes: ["Dirty condenser", "Condenser fan failure", "Non-condensables or overcharge", "High ambient"],
    check: ["Check the condenser coil and fans", "Check the condensing temperature against ambient"] },
  { id: "g-comp", name: "Compressor safety or oil failure", words: ["compressor", "oil", "overload", "trip", "safety"], urgency: "act",
    means: "A compressor safety tripped.",
    causes: ["Oil pressure or level", "Electrical overload", "High discharge temperature or pressure"],
    check: ["Find which safety tripped before resetting it", "Check oil level and pressure", "Check electrical supply and amps"] },
  { id: "g-leak", name: "Leak detected", words: ["leak", "refrigerant detect", "gas detect"], urgency: "act",
    means: "A refrigerant leak detector tripped.",
    causes: ["Real leak", "Detector fault or false trip"],
    check: ["Treat it as real until shown otherwise", "Follow site and company leak and safety procedures"] },
];

// "A1", "a01", "A-01", "E 25" -> { L: "A", n: 1 }
export function parseCode(q) {
  const m = String(q || "").trim().match(/^([A-Za-z]{1,2})[\s-]*0*(\d{1,3})$/);
  return m ? { L: m[1], n: parseInt(m[2], 10) } : null;
}
const norm = (e) => { const m = e.code.match(/^([A-Za-z]{1,2})0*(\d+)$/); return m ? { L: m[1], n: parseInt(m[2], 10) } : null; };

// Returns { codes: [...], generic: [...] } best first.
export function searchAlarms(query) {
  const q = String(query || "").trim();
  if (!q) return { codes: [], generic: [] };
  const pc = parseCode(q);
  let codes = [];
  if (pc) {
    const same = ALARMS.filter((e) => { const n = norm(e); return n && n.n === pc.n && n.L.toUpperCase() === pc.L.toUpperCase(); });
    // lower and capital letters mean different alarms (a02 humidity, A02 low temp): honour the case if it matches, else show all
    const exact = same.filter((e) => norm(e).L === pc.L);
    codes = exact.length ? exact : same;
  }
  const lower = q.toLowerCase();
  if (!codes.length) {
    const toks = lower.split(/[^a-z0-9]+/).filter((t) => t.length > 1);
    const scored = ALARMS.map((e) => {
      const hay = (e.name + " " + e.means).toLowerCase();
      let s = 0; for (const t of toks) if (hay.includes(t)) s += 1;
      if (e.code.toLowerCase() === lower) s += 5;
      return { e, s };
    }).filter((x) => x.s > 0 && x.s >= Math.min(toks.length, 2)).sort((a, b) => b.s - a.s);
    codes = scored.slice(0, 6).map((x) => x.e);
  }
  const generic = GENERIC.filter((g) => g.words.some((w) => lower.includes(w))).slice(0, 3);
  return { codes, generic };
}

import { useState, useMemo, useRef, useEffect } from "react";
import { supabase } from "./supabase.js";
import { updateRack, loadStoreUpdates, loadUpdates, addUpdate, deleteUpdate, sendInviteEmail, loadCircuitStatus, loadStores, addStore, deleteStore, importReadings, importAlarms, loadAlarms, ackAlarm, ackAlarms, deleteAlarms, loadRecentNotes, setNoteStates, updateCase, updateStore, loadAiStatus, loadHistory, loadTeam, loadInvites, createInvite, revokeInvite, loadNotes, addNote, deleteNote, loadAudit, loadJoinRequests, checkJoinRequest, declineJoinRequest, requestSpace, removeMember, leaveTeam, moveMember, billingMode, billingCall } from "./db.js";
import { PLANS, planById, PLAN_COLORS, ROLE_LABEL, SEAT_PRICE, TOPUP_PRICE, TOPUP_ANSWERS } from "./plans.js";
import { CONTACT_EMAIL } from "./legal.js";
import { installAvailable, openInstallHelp } from "./install.js";
import { analyzeCase, groupFindings, checksFor } from "./analyze.js";
import { PTTool, AlarmDecoder, SinceLastCard, SummarySheet } from "./Tools.jsx";
import { matchFluid } from "./pt.js";
import { rollStamp, sinceLast } from "./visit.js";
import { US, T, t as tx, tU, dt as dx, diffOut, tempOut, alarmText, rackText, unitsSentence } from "./units.js";
import { useUnits, UnitsScreen } from "./Units.jsx";
import { P, F, FB, FM, R, RB, sCol, card, lbl, inp, seg, primary, ghost, head, badge } from "./theme.js";
import { parseCsv, csvTempUnit, rowsToF, parseDanfossReport, parseAlarmCsv, extractPdfText, fileStamp } from "./importers.js";
import { tap, hiddenInput, linkBtn, Lab, Overlay, MotionToggle, LegalLinks, RenewConsent, useMotionOff } from "./a11y.jsx";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ReferenceArea } from "recharts";

// ═══════════════════════════════════════════════════════════════════════════
//  PUMPDOWN · neon shell + Pumpdown, the AI tech assistant
//  Home (Morning Briefing + store wall) → Store → Rack → Case · plus RTUs
//  Pumpdown: ask-anything assistant (reads live data, deep-links) + proactive briefing
// ═══════════════════════════════════════════════════════════════════════════

const DAY=86400000, STEP=30*60000;
const PCATS = [["belts","Belts"],["filters","Filters"],["fans","Fans"],["motors","Motors"],["coils","Coils"]];

const rng = s => () => { s|=0; s=s+0x6D2B79F5|0; let t=Math.imul(s^s>>>15,1|s); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
function genHistory(target,{ seed=1, turnDaysAgo=0, riseDays=3, peakDelta=0, fixDaysAgo=0 }={}) {
  const r=rng(seed), now=Date.now(), start=now-30*DAY, out=[]; const turnAt=now-turnDaysAgo*DAY, fixAt=now-fixDaysAgo*DAY;
  for(let t=start;t<=now;t+=STEP){ let v=target+(r()-0.5)*1.6; if(Math.floor((t-start)/STEP)%12===0) v+=5.5;
    if(peakDelta&&t>=turnAt&&t<fixAt){ const ramp=Math.min(1,(t-turnAt)/(riseDays*DAY)); v+=peakDelta*ramp; }
    out.push({ t, temp:+v.toFixed(1) }); }
  return out;
}

const OPT={ background:"#141029", color:"#ECE8FB" };
const CONTROLLER_GROUPS = [
  ["Danfoss", ["Danfoss AK-SM 800 / 800A","Danfoss AK-SM 850A","Danfoss AK-SM 880A","Danfoss AK-SM 720","Danfoss AK-SM 350","Danfoss AK2-SC 255","Danfoss AK-SC 255","Danfoss AK-SC 355"]],
  ["Emerson", ["Emerson E2 (CPC)","Emerson E3","Emerson Site Supervisor"]],
  ["Other", ["Carel","Other / Not sure"]],
];
const CONTROLLERS = CONTROLLER_GROUPS.flatMap(g=>g[1]);

const RANGES = { Day:1, Week:7, Month:30 };
const SUGGEST = ["What's my priority today?","What changed overnight?","Which cases are starting to drift?"];

// Account-wide read of every case: uses each case's history when it has been loaded, and plain status when it hasn't.
const tierCol = t => t==="sustained"?P.crit : (t==="new"||t==="persisting")?P.amber : t==="intermittent"?"#9D7CFF" : t==="recovered"?P.cyan : P.green;
function buildAnalysis(stores, histories, units){
  const byDb={}, groups={}; const now=Date.now();
  stores.forEach(s=>(s.racks||[]).forEach(r=>{
    const g=groupFindings(r); groups[r.dbId]=g;
    r.cases.forEach(c=>{ const a=analyzeCase({ hist:histories[c.dbId], target:c.target, status:c.status, now, units }); a.group=g.byCase[c.id]||null; a.checks=checksFor(a,a.group); byDb[c.dbId]=a; });
  }));
  return { byDb, groups };
}

// ── The assistant's brain: reads live state, answers in plain English, can deep-link ─────────
function brain(qRaw, stores, alarms, msgs, AN){
  const q=(qRaw||"").toLowerCase();
  const bad=[]; stores.forEach(s=>(s.racks||[]).forEach(r=>r.cases.forEach(c=>{ if(c.status!=="ok") bad.push({s,r,c}); })));
  const pr=x=>(AN?.byDb?.[x.c.dbId]?.score ?? (x.c.status==="crit"?50:25));
  bad.sort((a,b)=>pr(b)-pr(a));
  const node=x=>({screen:"case",storeId:x.s.id,rackId:x.r.id,caseId:x.c.id});

  const idm=q.match(/\b([a-z]\d{1,2}[a-z]?)\b/);
  if(idm){ const id=idm[1]; let f=null;
    stores.forEach(s=>(s.racks||[]).forEach(r=>r.cases.forEach(c=>{ if(c.id.toLowerCase()===id) f={s,r,c}; })));
    if(f){
      if(q.includes("part")){ const p=f.c.parts||{}; const lines=PCATS.map(([k,L])=>(p[k]&&p[k].length)?`${L}: ${p[k].map(x=>`${x.qty}× ${x.spec}`).join(", ")}`:null).filter(Boolean);
        return { text:`${f.c.id} ${f.c.name} — parts on file:\n${lines.length?lines.join("\n"):"none logged yet."}`, action:{label:`Open ${f.c.id}`, node:node(f)} }; }
      const an=AN?.byDb?.[f.c.dbId];
      const read=an&&an.loaded ? `${an.headline}${an.notes.length?"\n"+an.notes.join("\n"):""}${an.checks.length?"\n\nThings to check:\n"+an.checks.map((x,i)=>`${i+1}) ${x}`).join("\n"):""}` : `Likely cause: ${f.c.remark}`;
      return { text:`${f.c.id} ${f.c.name} at ${f.s.name} is ${f.c.status.toUpperCase()} — ${tx(f.c.cur)} vs ${tx(f.c.target)} target.\n\n${read}`, action:{label:`Open ${f.c.id}`, node:node(f)} };
    }
  }
  if(q.includes("priorit")||q.includes("run order")||q.includes("first")||q.includes("today")||q.includes("what should")||q.includes("worst")){
    if(!bad.length) return { text:"You're clear — every case was in range on the latest reports you imported." };
    const lines=bad.map((x,i)=>`${i+1}. ${x.c.id} ${x.c.name} — ${x.s.name} · Rack ${x.r.id} (${tx(x.c.cur)}, ${(AN?.byDb?.[x.c.dbId]?.label||x.c.status).toLowerCase()})`);
    return { text:`Run order, worst first:\n${lines.join("\n")}\n\nStart with ${bad[0].c.id}: ${AN?.byDb?.[bad[0].c.dbId]?.loaded?AN.byDb[bad[0].c.dbId].headline:bad[0].c.remark}`, action:{label:`Open ${bad[0].c.id}`, node:node(bad[0])} };
  }
  if(q.includes("drift")){ const dr=[]; stores.forEach(s=>(s.racks||[]).forEach(r=>r.cases.forEach(c=>{ const a=AN?.byDb?.[c.dbId]; if(a?.drifting) dr.push({s,r,c,a}); })));
    if(!dr.length) return { text:"Nothing is drifting that I can see. I can only check cases whose history is loaded: the ones out of range, plus any rack you've opened." };
    return { text:`Drifting up but still in range:\n${dr.slice(0,8).map(x=>`• ${x.c.id} ${x.c.name} (${x.s.name}): about +${dx(x.a.slope)}/day, now ${tx(x.c.cur)}`).join("\n")}`, action:{label:`Open ${dr[0].c.id}`, node:node(dr[0])} }; }
  if(q.includes("overnight")||q.includes("chang")||q.includes("away")||q.includes("night")){
    const act=alarms.filter(a=>a.state==="active");
    return { text:`Overnight: ${act.length} active alarm(s), ${alarms.filter(a=>a.state==="cleared").length} cleared, ${msgs.filter(m=>!m.ack).length} new note(s) from your team.\n${act.map(a=>`• ${a.store}: ${alarmText(a.text)}`).join("\n")}` };
  }
  const st=stores.find(s=>q.includes(s.name.toLowerCase()));
  if(st){ const b=bad.filter(x=>x.s.id===st.id);
    return { text:`${st.name}: ${b.length?b.map(x=>`${x.c.id} ${x.c.name} (${tx(x.c.cur)}, ${x.c.status})`).join("; "):"all cases nominal."}`, action:b.length?{label:`Open ${st.name}`, node:{screen:"store",storeId:st.id}}:null }; }
  return { text:`I'm the Pumpdown assistant. Try: "what's my priority today?", "what changed overnight?", "what's wrong with B12?", or "what parts for B12?"` };
}

// What the assistant is allowed to see: a compact snapshot of this person's own locations (never other accounts).
const SITE_URL = "https://pumpdownrefrigeration.net";   // the public website 
const REFRIGERANTS = ["R-22","R-134a","R-404A","R-407A","R-407C","R-410A","R-448A","R-449A","R-507A","R-290","R-744","Other"];
const rackRefrig = r => r.refrigerant || [...new Set((r.cases||[]).map(c=>c.refrig).filter(Boolean))][0] || "";
const sysLabel = (rack, sys) => `${rack}${/^\d$/.test(String(sys))?"0"+sys:sys}`;
const f1 = n => (Number.isFinite(+n) ? Math.round(+n*10)/10 : "?");
function caseLine(c, full){
  return `${c.id} ${c.name}: ${f1(c.cur)}F, setpoint ${f1(c.target)}F, ${c.status}${c.defrost==="On"?", IN DEFROST":""}${c.refrig?`, ${c.refrig}`:""}${c.ctrlModel?`, ctrl ${c.ctrlModel}`:""}${full&&c.model?`, model ${c.model}`:""}${full&&c.serial?`, serial ${c.serial}`:""}${full&&c.pmDate&&c.pmDate!=="—"?`, last PM ${c.pmDate}`:""}`;
}
function buildContext({ stores, alarms, node, aStore, aRack, aCase, hist, nameOf, myId, an, units }){
  const L=[`Today is ${new Date().toISOString().slice(0,10)}. Readings come from imported controller reports, not a live feed. Pressures reported by controllers are usually psi gauge, but confirm with the tech when it matters.`,
    `UNITS: every temperature in this snapshot is in °F. This tech has the app set to ${unitsSentence(units)}. Answer in those units.`];
  if(node.screen==="case"&&aCase) L.push(`The tech is looking at case ${aCase.id} in rack ${aRack?.id} at ${aStore?.name}.`);
  else if(node.screen==="rack"&&aRack) L.push(`The tech is looking at rack ${aRack.id} at ${aStore?.name}.`);
  else if(node.screen==="store"&&aStore) L.push(`The tech is looking at the location ${aStore.name}.`);
  else L.push("The tech is on the home screen.");
  stores.forEach(s=>{
    const mine=s.ownerId===myId;
    L.push(`\nLOCATION ${s.name}${s.number?` ${s.number}`:""} | controller: ${s.controller||"unknown"}${s.reports!=null?` | reports imported (30 days): ${s.reports}${s.reports<=1?" (too little history to call a trend; say so)":""}`:""}${mine?"":` | maintained by ${nameOf(s.ownerId)}`}`);
    let shown=0;
    (s.racks||[]).forEach(r=>{
      const refs=r.refrigerant||[...new Set(r.cases.map(c=>c.refrig).filter(Boolean))].join("/")||"refrigerant unknown";
      const bad=r.cases.filter(c=>c.status!=="ok");
      L.push(`  Rack ${r.id}: ${refs}; suction ${r.suction??"?"}; condenser ${r.condenser??"?"}; ${r.cases.length} cases, ${bad.filter(c=>c.status==="crit").length} critical, ${bad.filter(c=>c.status==="warn").length} warning`);
      const gg=an?.groups?.[r.dbId];
      if(gg?.rackWide) L.push(`    RACK-WIDE: ${gg.rackWide.out} of ${gg.rackWide.total} cases on this rack are out at once, so suspect the rack (suction, compressors, condenser, charge) before individual cases.`);
      (gg?.circuits||[]).forEach(ci=>L.push(`    CIRCUIT-WIDE: all ${ci.ids.length} cases on system ${ci.sys} (${ci.ids.join(", ")}) are out together, so suspect what they share (liquid solenoid, TXV/EPR, suction, defrost).`));
      const sc=c=>an?.byDb?.[c.dbId]?.score ?? (c.status==="crit"?50:25);
      bad.sort((p,q)=>sc(q)-sc(p)).forEach(c=>{ if(shown<14){ shown++; const a=an?.byDb?.[c.dbId]; L.push(`    ${caseLine(c,false)}${a?.loaded?` [READ ${a.label}: ${a.headline}${a.notes.length?" "+a.notes.join(" "):""}]`:(c.remark&&!String(c.remark).startsWith("No analysis")?` [${c.remark}]`:"")}`); } });
    });
    (s.rtus||[]).forEach(u=>{ if(u.status&&u.status!=="ok") L.push(`  RTU ${u.id} ${u.type||""}: ${u.status}${u.note?` - ${u.note}`:""}`); });
  });
  if(aRack&&(node.screen==="rack"||node.screen==="case")){
    L.push(`\nFOCUS: all cases in rack ${aRack.id} at ${aStore?.name}`);
    aRack.cases.slice(0,60).forEach(c=>L.push(`  ${caseLine(c,true)}`));
  }
  if(aCase&&node.screen==="case"){
    const h=hist(aCase); const now=Date.now(); const day=h.filter(p=>p.t>=now-864e5), wk=h.filter(p=>p.t>=now-7*864e5);
    const st=l=>l.length?`min ${f1(Math.min(...l.map(p=>p.temp)))}F, max ${f1(Math.max(...l.map(p=>p.temp)))}F, avg ${f1(l.reduce((a,p)=>a+p.temp,0)/l.length)}F (${l.length} readings)`:"no readings";
    L.push(`FOCUS CASE ${aCase.id} history: last 24h ${st(day)}; last 7 days ${st(wk)}.`);
    const an2=an?.byDb?.[aCase.dbId];
    if(an2?.loaded) L.push(`APP'S READ OF THIS CASE (rule-based, from its readings): ${an2.label}. ${an2.headline} ${an2.notes.join(" ")} Suggested checks: ${an2.checks.join(" | ")||"none"}`);
  }
  const dr=[]; stores.forEach(s=>(s.racks||[]).forEach(r=>r.cases.forEach(c=>{ const a=an?.byDb?.[c.dbId]; if(a?.drifting) dr.push(`${c.id} ${c.name} at ${s.name}: in range but drifting up ~${a.slope}F/day`); })));
  if(dr.length) L.push(`\nWATCH LIST (computed by the app, only for cases whose history is loaded): ${dr.slice(0,8).join("; ")}`);
  const act=alarms.filter(a=>a.state==="active").slice(0,25);
  L.push(`\nACTIVE ALARMS: ${act.length?act.map(a=>`${a.store} - ${a.text}`).join("; "):"none"}`);
  let out=L.join("\n"); if(out.length>12500) out=out.slice(0,12500)+"\n(snapshot truncated)";
  return out;
}

const limitMessage=(reason,st)=>{
  const d=st?.resets_at?new Date(st.resets_at).toLocaleDateString([], { month:"short", day:"numeric", timeZone:"UTC" }):"next month";
  if(reason==="month_limit") return `You've used this month's AI allowance. It resets ${d}. Your whole team shares one allowance. The account owner can add more AI from the menu → Package and billing.`;
  if(reason==="day_limit") return "That's the daily limit for one person. It keeps the monthly allowance from running out in a day. Try again tomorrow.";
  if(reason==="rate") return "Easy there. Give it a minute and try again.";
  return "The AI assistant needs an active package. Check your package from the menu.";
};

const SAMPLE_CSV = `Case,Temp (F),Target
B06a Dairy,34,34
B06b Produce,41,36
B07a Frozen Food,-2,-5
B07b Ice Cream,-9,-10`;

// ── interactive blizzard background ───────────────────────────────────────────────
// A few thousand tiny white flakes drifting in a slow wind. The whole field circles the pointer (or the screen
// center when there's no pointer) and gets pulled toward it while it moves. Kept the name DotWave so imports still work.
// Flakes live in typed arrays and are painted straight into a pixel buffer, so it stays smooth. Phones get fewer flakes,
// and it trims the count by itself if a device can't keep up.
function DotWave(){
  const ref=useRef(null); const still=useMotionOff();
  useEffect(()=>{
    const c=ref.current; if(!c) return; const ctx=c.getContext("2d"); if(!ctx) return;
    const reduce=still||(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    let W=0,H=0,raf=0,last=performance.now(),t=0,N=0,active=0,img=null,buf=null,R=300;
    let X,Y,VX,VY,Z,PH,CORE,G,SW,AL,RGB,LIFE;
    const mouse={x:0,y:0,on:false,act:0}; const cen={x:0,y:0};
    const pack=(r,g,b)=>((b<<16)|(g<<8)|r)>>>0;
    const respawn=(i,fresh)=>{ X[i]=Math.random()*W; Y[i]=Math.random()*H; VX[i]=0; VY[i]=0; LIFE[i]=fresh?1:0; };
    const build=()=>{
      W=c.offsetWidth; H=c.offsetHeight; c.width=W; c.height=H;           // 1 pixel per CSS pixel keeps it fast; the page scales it
      img=ctx.createImageData(W,H); buf=new Uint32Array(img.data.buffer);
      const phone=W<700; N=Math.max(1200,Math.min(phone?2500:5000,Math.round(W*H/(phone?160:350)))); active=N;
      X=new Float32Array(N); Y=new Float32Array(N); VX=new Float32Array(N); VY=new Float32Array(N); Z=new Float32Array(N); PH=new Float32Array(N);
      CORE=new Float32Array(N); G=new Float32Array(N); SW=new Float32Array(N); AL=new Float32Array(N); RGB=new Uint32Array(N); LIFE=new Float32Array(N);
      for(let i=0;i<N;i++){ const z=0.35+Math.random()*0.65; Z[i]=z; PH[i]=Math.random()*6.28; CORE[i]=6+Math.random()*80; G[i]=0.6+Math.random()*0.9;
        SW[i]=(Math.random()<0.18?-1:1)*(0.3+Math.random()*1.5); AL[i]=0.12+z*0.32;
        RGB[i]=pack(246,248,255);   // all white; the different brightness comes from depth and a slow twinkle
        respawn(i,true); }
      cen.x=W/2; cen.y=H/2; R=Math.max(300,Math.min(560,W*0.36));
    };
    build();
    const onResize=()=>build(); window.addEventListener("resize",onResize);
    const move=e=>{ if(mouse.on){ mouse.act=Math.min(1,mouse.act+Math.hypot(e.clientX-mouse.x,e.clientY-mouse.y)/220); } else mouse.act=Math.max(mouse.act,0.25); mouse.x=e.clientX; mouse.y=e.clientY; mouse.on=true; };
    const leave=()=>{ mouse.on=false; };
    window.addEventListener("pointermove",move); window.addEventListener("pointerdown",move);
    window.addEventListener("pointerup",leave); window.addEventListener("pointercancel",leave); document.addEventListener("pointerleave",leave); window.addEventListener("blur",leave);
    let slow=0,frames=0;
    const step=(now)=>{
      const raw=now-last; const dt=Math.min(2.2,raw/16.667); last=now; t+=0.0045*dt;
      // trim the flake count if this device is struggling (and only ever down, never flapping)
      frames++; slow+=raw>26?1:0; if(frames>=90){ if(slow>45&&active>1200) active=Math.max(1200,(active*0.8)|0); frames=0; slow=0; }
      mouse.act*=Math.exp(-dt/45); if(!mouse.on) mouse.act*=Math.exp(-dt/20);
      { const tx2=mouse.on?mouse.x:W/2, ty2=mouse.on?mouse.y:H/2, ease=Math.min(1,(mouse.on?0.03:0.012)*dt); cen.x+=(tx2-cen.x)*ease; cen.y+=(ty2-cen.y)*ease; }
      buf.fill(0);
      const act=mouse.act, mon=mouse.on, mx=mouse.x, my=mouse.y, cx=cen.x, cy=cen.y, tw0=t*40;
      for(let i=0;i<active;i++){
        let x=X[i], y=Y[i], vx=VX[i], vy=VY[i]; const z=Z[i], ph=PH[i];
        const fx=(Math.sin(y*0.0042+t*5.0+ph*0.15)+Math.sin((x+y)*0.0021-t*3.1)*0.8)*0.35;
        const fy=(Math.cos(x*0.0036-t*4.2)*0.7+Math.sin(y*0.0027+t*2.3)*0.5)*0.35;
        const rx=x-cx, ry=y-cy, rr=Math.sqrt(rx*rx+ry*ry)||1, ramp=rr<220?rr/220:1, inw=0.03*(rr<300?rr/300:1);
        vx+=((fx+(-ry/rr*0.45*ramp-rx/rr*inw))*z-vx)*0.018*dt; vy+=((fy+(rx/rr*0.45*ramp-ry/rr*inw))*z-vy)*0.018*dt;
        if(mon){
          const dx=mx-x, dy=my-y, d=Math.sqrt(dx*dx+dy*dy)||1, nx=dx/d, ny=dy/d;
          if(act>0.01&&d<R){ const k=1-d/R, pull=Math.sqrt(k)*k*0.012*act*dt; vx+=nx*pull*6.5*G[i]-ny*pull*1.5*SW[i]; vy+=ny*pull*6.5*G[i]+nx*pull*1.5*SW[i]; }
          if(d<CORE[i]){ const push=(1-d/CORE[i])*0.35*dt; vx-=nx*push; vy-=ny*push; }
        }
        const v2=vx*vx+vy*vy; if(v2>5.29){ const f=2.3/Math.sqrt(v2); vx*=f; vy*=f; }
        x+=vx*dt*2.2; y+=vy*dt*2.2;
        if(x<-2) x+=W+4; else if(x>W+2) x-=W+4; if(y<-2) y+=H+4; else if(y>H+2) y-=H+4;
        VX[i]=vx; VY[i]=vy; X[i]=x; Y[i]=y;
        // flakes slowly fade out and reappear somewhere random, so the whole screen stays evenly filled
        let life=LIFE[i];
        if(life<0){ life-=0.025*dt; if(life<-1){ respawn(i,false); continue; } } else { if(life<1) life=Math.min(1,life+0.025*dt); if(Math.random()<0.0012*dt) life=-0.0001; }
        LIFE[i]=life;
        const lf=life<0?1+life:life; if(lf<=0) continue;
        const sp=Math.sqrt(vx*vx+vy*vy)*0.6;
        let a=AL[i]*(0.75+0.25*Math.sin(tw0+ph))*(0.8+(sp>1?1:sp)*0.5)*lf; if(a>1) a=1;
        const px=(x+0.5)|0, py=(y+0.5)|0; if(px<0||py<0||px>=W||py>=H) continue;
        const col=((((a*255)|0)<<24)|RGB[i])>>>0;
        let o=py*W+px; buf[o]=col;
        if(z>0.8&&px+1<W&&py+1<H){ buf[o+1]=col; buf[o+W]=col; buf[o+W+1]=col; }
      }
      ctx.putImageData(img,0,0);
      raf=requestAnimationFrame(step);
    };
    const onVis=()=>{ if(reduce) return; if(document.hidden){ cancelAnimationFrame(raf); raf=0; } else if(!raf){ last=performance.now(); raf=requestAnimationFrame(step); } };
    document.addEventListener("visibilitychange",onVis);
    if(reduce){ step(performance.now()); cancelAnimationFrame(raf); raf=0; } else raf=requestAnimationFrame(step);
    return ()=>{ cancelAnimationFrame(raf); window.removeEventListener("resize",onResize); window.removeEventListener("pointermove",move); window.removeEventListener("pointerdown",move); window.removeEventListener("pointerup",leave); window.removeEventListener("pointercancel",leave); document.removeEventListener("pointerleave",leave); window.removeEventListener("blur",leave); document.removeEventListener("visibilitychange",onVis); };
  },[still]);
  return <canvas ref={ref} aria-hidden="true" style={{ position:"fixed", inset:0, width:"100%", height:"100%", pointerEvents:"none", opacity:.9, zIndex:0 }}/>;
}

// ── atoms ──────────────────────────────────────────────────────────────────────────
const Dot=({s})=><span role="img" aria-label={{ok:"In range",warn:"Warning",crit:"Critical"}[s]||"Status unknown"} style={{ width:8,height:8,borderRadius:"50%",background:sCol(s),boxShadow:`0 0 8px ${sCol(s)}`,display:"inline-block",flexShrink:0 }}/>;
const AiMark=({size=30})=>(<div style={{ width:size, height:size, borderRadius:"50%", flexShrink:0, background:`conic-gradient(from 0deg, ${P.blue}, ${P.violet}, ${P.magenta}, ${P.cyan}, ${P.blue})`, display:"flex", alignItems:"center", justifyContent:"center", boxShadow:`0 0 16px ${P.magenta}66` }}><div style={{ width:size*0.42, height:size*0.42, borderRadius:"50%", background:P.bg0 }}/></div>);

export default function App({ profile, onSignOut, refreshProfile }){
  const units=useUnits();
  const user=useMemo(()=>{ const nm=profile?.username||"Tech"; return { id:profile?.id, name:nm, role:profile?.plan?(planById(profile.plan)?.name+" package"):((ROLE_LABEL[profile?.role]||"Technician")+" · team member"), initials:nm.slice(0,2).toUpperCase(), tint:P.cyan }; },[profile?.id,profile?.username,profile?.job_title,profile?.plan,profile?.role]);
  const [techs,setTechs]=useState([]);
  const [stores,setStores]=useState([]);
  const [alarms,setAlarms]=useState([]);
  const [msgs,setMsgs]=useState([]);
  const [truck,setTruck]=useState([]);

  const [stack,setStack]=useState([{screen:"home"}]);
  const [drawer,setDrawer]=useState(false);
  const [isAdmin,setIsAdmin]=useState(false);
  useEffect(()=>{ let on=true; Promise.resolve(supabase.rpc("is_admin")).then(({data})=>{ if(on) setIsAdmin(data===true); }).catch(()=>{}); return ()=>{ on=false; }; },[]);
  const node=stack[stack.length-1];
  const go=n=>setStack(s=>[...s,n]);
  const back=()=>setStack(s=>s.length>1?s.slice(0,-1):s);
  const goHome=()=>{ setStack([{screen:"home"}]); setDrawer(false); };

  const [range,setRange]=useState("Month");
  const [zoom,setZoom]=useState(null);   // {from,to} when the case graph is zoomed in; null = full range
  const [sel,setSel]=useState(null);     // {a,b} point indexes while dragging a zoom box
  const dragRef=useRef(null);
  const [compare,setCompare]=useState(false);
  const [editMode,setEditMode]=useState("view");
  const [unitTab,setUnitTab]=useState("overview");
  const [notifTab,setNotifTab]=useState("alarms");
  const [ackView,setAckView]=useState(false); const [clearAsk,setClearAsk]=useState(false); const [notifErr,setNotifErr]=useState("");
  const [partForm,setPartForm]=useState({cat:"belts",spec:"",qty:"1"});
  const [newTech,setNewTech]=useState({name:"",role:"",email:""});
  const [newStore,setNewStore]=useState({number:"",name:"",address:"",phone:""});
  const [newPart,setNewPart]=useState({part:"",qty:"1"});
  const [loading,setLoading]=useState(true); const [loadErr,setLoadErr]=useState("");
  const [newLoc,setNewLoc]=useState({name:"",number:"",address:"",phone:"",controller:CONTROLLERS[0]}); const [locBusy,setLocBusy]=useState(false); const [locErr,setLocErr]=useState("");
  const [confirmDel,setConfirmDel]=useState(false);
  const [acked,setAcked]=useState(!!profile?.data_ack_at); const [ackBox,setAckBox]=useState(false); const [impBusy,setImpBusy]=useState(false); const [impMsg,setImpMsg]=useState(""); const [showPaste,setShowPaste]=useState(false); const [impInfo,setImpInfo]=useState({}); const [impUnit,setImpUnit]=useState("F"); const [impKind,setImpKind]=useState("report"); const [alarmRows,setAlarmRows]=useState(null); const [editVals,setEditVals]=useState({}); const [planBusy,setPlanBusy]=useState(""); const [planMsg,setPlanMsg]=useState("");
  const [team,setTeam]=useState([]); const [histories,setHistories]=useState({}); const [notes,setNotes]=useState([]); const [audit,setAudit]=useState([]); const [invites,setInvites]=useState([]);
  const [noteText,setNoteText]=useState(""); const [editStore,setEditStore]=useState(false); const [storeForm,setStoreForm]=useState({});
  const [circuit,setCircuit]=useState(null); const [saveBusy,setSaveBusy]=useState(false); const [rackEdit,setRackEdit]=useState(false); const [rackRef,setRackRef]=useState(""); const [matePick,setMatePick]=useState([]); const [dropHot,setDropHot]=useState(false);
  const [invLabel,setInvLabel]=useState(""); const [invBusy,setInvBusy]=useState(""); const [invMsg,setInvMsg]=useState(""); const [freshInvite,setFreshInvite]=useState(null); const [copied,setCopied]=useState(false); const [invEmail,setInvEmail]=useState(""); const [invPhone,setInvPhone]=useState(""); const [invSend,setInvSend]=useState(""); const [invSendMsg,setInvSendMsg]=useState(""); const [joinReqs,setJoinReqs]=useState([]); const [joinMsg,setJoinMsg]=useState(""); const [joinBusy,setJoinBusy]=useState(""); const [removeAsk,setRemoveAsk]=useState(false); const [promoCode,setPromoCode]=useState(""); const [promoBusy,setPromoBusy]=useState(false); const [leaveBusy,setLeaveBusy]=useState(false); const [leaveMsg,setLeaveMsg]=useState("");
  const [invUnder,setInvUnder]=useState(""); const [moveTo,setMoveTo]=useState(""); const [moveBusy,setMoveBusy]=useState(false); const [moveMsg,setMoveMsg]=useState("");
  const [renewOk,setRenewOk]=useState(false); const [bMode,setBMode]=useState(null); const [bBusy,setBBusy]=useState("");
  useEffect(()=>{ if(node.screen==="plan") billingMode().then(setBMode); },[node.screen]);
  const [impText,setImpText]=useState(""); const [imp,setImp]=useState(null); const [connBrand,setConnBrand]=useState("Danfoss"); const [impTarget,setImpTarget]=useState(null);

  // Pumpdown assistant
  const [aiOpen,setAiOpen]=useState(false);
  const [chat,setChat]=useState([{role:"ai",text:"I'm the Pumpdown assistant. I'm an AI, not a person, and I can get things wrong, so check anything that matters. Ask me to help troubleshoot a case, explain a reading, or work out superheat, subcooling and saturation temps in US or metric units (I'll ask for the site's elevation when I need it). I use the data you've imported. Your package includes a monthly AI allowance (shown above). Longer, tougher questions use more of it."}]);
  const [chatIn,setChatIn]=useState("");
  const [thinking,setThinking]=useState(false); const [aiStatus,setAiStatus]=useState(null);

  const aStore = stores.find(s=>s.id===node.storeId);
  const aRack  = aStore?.racks.find(r=>r.id===node.rackId);
  const aCase  = aRack?.cases.find(c=>c.id===node.caseId);
  const aRtu   = aStore?.rtus?.find(u=>u.id===node.rtuId);
  const unread = alarms.filter(a=>!a.ack&&a.state==="active").length + msgs.filter(m=>!m.ack).length;

  useEffect(()=>{ setUnitTab(node.tab==="updates"?"updates":"overview"); setEditMode("view"); setEditVals({}); },[node.screen,node.caseId,node.rtuId]);

  const historyFor = c => histories[c.dbId]||[];
  const AN = useMemo(()=>buildAnalysis(stores,histories,units),[stores,histories,units]);
  const anOf = c => AN.byDb[c.dbId];
  const prioOf = c => anOf(c)?.score ?? (c.status==="crit"?50:25);
  // Day / Week / Month count back from this case's newest reading, not from right now, so older data still draws.
  const lastRead = useMemo(()=>node.screen==="case"&&aCase?historyFor(aCase).reduce((m,p)=>p.t>m?p.t:m,0):0,[node.screen,node.storeId,node.rackId,node.caseId,histories]);
  const caseData = useMemo(()=>{
    if(node.screen!=="case"||!aCase) return [];
    const cutoff=(lastRead||Date.now())-RANGES[range]*DAY;
    const zf=zoom?Math.max(cutoff,zoom.from):cutoff, zt=zoom?zoom.to:Infinity;   // drag-to-zoom window
    const base=historyFor(aCase).filter(p=>p.t>=zf&&p.t<=zt);
    if(!compare) return base.map(p=>({ t:p.t, [aCase.id]:T(p.temp,units) }));
    const idx=new Map(base.map(p=>[p.t,{ t:p.t, [aCase.id]:T(p.temp,units) }]));
    (aRack?.cases||[]).filter(c=>c.id!==aCase.id&&matePick.includes(c.id)).forEach(m=>historyFor(m).filter(p=>p.t>=zf&&p.t<=zt).forEach(p=>{ const row=idx.get(p.t); if(row) row[m.id]=T(p.temp,units); else idx.set(p.t,{ t:p.t, [m.id]:T(p.temp,units) }); }));
    return [...idx.values()].sort((a,b)=>a.t-b.t);
  },[node.screen,node.storeId,node.rackId,node.caseId,range,zoom,compare,histories,matePick,units,lastRead]);

  const findNode=text=>{ const m=(text||"").toLowerCase().match(/\b([a-z]\d{1,2}[a-z]?)\b/); if(!m) return null; let f=null; stores.forEach(s=>(s.racks||[]).forEach(r=>r.cases.forEach(c=>{ if(c.id.toLowerCase()===m[1]) f={s,r,c}; }))); return f?{label:`Open ${f.c.id}`, node:{screen:"case",storeId:f.s.id,rackId:f.r.id,caseId:f.c.id}}:null; };
  const send=async(arg)=>{
    const text=(arg!=null?arg:chatIn).trim(); if(!text||thinking) return;
    if(text.length>1500){ setChat(c=>[...c,{role:"ai",text:"Keep each message under 1,500 characters. Shorter and focused gets better answers and uses less of your allowance."}]); return; }
    const history=chat.filter(m=>m.role==="user"||m.real).slice(-6).map(m=>({ role:m.role==="user"?"user":"assistant", content:m.text }));
    setChat(c=>[...c,{role:"user",text}]); setChatIn(""); setThinking(true);
    const action=findNode(text);
    try{
      const { data:{ session } }=await supabase.auth.getSession();
      const res=await fetch("/api/ask",{ method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${session?.access_token||""}` },
        body:JSON.stringify({ messages:[...history,{role:"user",content:text}], context:buildContext({ stores, alarms, node, aStore, aRack, aCase, hist:historyFor, nameOf, myId:profile?.id, an:units.temp==="F"?AN:buildAnalysis(stores,histories,US), units }) }) });
      let j=null; try{ j=await res.json(); }catch(e){}
      if(res.ok&&j?.text){ setChat(c=>[...c,{ role:"ai", real:true, text:j.text, action }]); if(j.status) setAiStatus(j.status); }
      else if(res.status===429){ setChat(c=>[...c,{ role:"ai", text:limitMessage(j?.reason,j?.status) }]); if(j?.status) setAiStatus(j.status); }
      else if(res.status===401){ setChat(c=>[...c,{ role:"ai", text:"Your session expired. Sign out and back in, then try again." }]); }
      else if(j?.reason==="busy"||j?.reason==="too_long"){ setChat(c=>[...c,{ role:"ai", text:j.error }]); }
      else throw new Error(j?.reason||"offline");
    }catch(e){
      const a=brain(text,stores,alarms,msgs,AN);
      setChat(c=>[...c,{ role:"ai", ...a, text:`The full AI assistant isn't available right now, so this is a basic answer from your data.\n\n${a.text}`, action:a.action||action }]);
    }
    setThinking(false);
  };
  const askCase=id=>{ setAiOpen(true); send(`what's wrong with ${id}`); };
  const mic=()=>{ try{ const SR=window.SpeechRecognition||window.webkitSpeechRecognition; if(!SR) return; const r=new SR(); r.lang="en-US"; r.interimResults=false; r.onresult=e=>setChatIn(e.results[0][0].transcript); r.start(); }catch(e){} };

  const reload=async()=>{ try{ const st=await loadStores(); setStores(st); setHistories({}); loadCircuitStatus().then(setCircuit).catch(()=>{}); setAlarms(await loadAlarms(st)); loadRecentNotes(st,profile?.id).then(setMsgs).catch(()=>{}); setTeam(await loadTeam().catch(()=>[])); setLoadErr(""); }catch(e){ setLoadErr(e.message||"Couldn't load your locations."); } setLoading(false); };
  useEffect(()=>{ reload(); },[profile?.id]);
  useEffect(()=>{ if(aiOpen) loadAiStatus().then(setAiStatus).catch(()=>{}); },[aiOpen]);
  useEffect(()=>{ if(node.screen!=="case"||!aRack) return; const ids=aRack.cases.map(c=>c.dbId).filter(id=>!(id in histories)); if(!ids.length) return; let live=true; loadHistory(ids).then(h=>{ if(live) setHistories(p=>({...p,...h})); }).catch(()=>{}); return ()=>{ live=false; }; },[node.screen,node.storeId,node.rackId,stores]);
  useEffect(()=>{ if(node.screen!=="home"&&node.screen!=="issues") return; const src=node.screen==="home"?stores:stores.filter(s=>s.id===node.storeId); const ids=[]; src.forEach(s=>(s.racks||[]).forEach(r=>r.cases.forEach(c=>{ if(c.status!=="ok"&&!(c.dbId in histories)) ids.push(c.dbId); }))); if(!ids.length) return; let live=true; (async()=>{ for(let i=0;i<Math.min(ids.length,120);i+=30){ try{ const h=await loadHistory(ids.slice(i,i+30)); if(live) setHistories(p=>({...p,...h})); }catch(e){ break; } } })(); return ()=>{ live=false; }; },[node.screen,node.storeId,stores]);
  const refreshStoreExtras=()=>{ if(!aStore) return; Promise.all([loadNotes(aStore.id),loadAudit(aStore.id,30)]).then(([n,a])=>{ setNotes(n); setAudit(a); }).catch(()=>{}); };
  useEffect(()=>{ if(node.screen!=="store"||!aStore) return; setNotes([]); setAudit([]); setEditStore(false); setConfirmDel(false); refreshStoreExtras(); },[node.screen,node.storeId,stores]);
  useEffect(()=>{ setRackEdit(false); },[node.screen,node.storeId,node.rackId]);
  useEffect(()=>{ setMatePick([]); setCompare(false); setZoom(null); setSel(null); },[node.caseId,node.rackId]);
  const loadReqs=async()=>{ try{ let rs=await loadJoinRequests(); let joined=false; for(const r of rs.filter(x=>x.fits)){ try{ const c=await checkJoinRequest(r.id); if(c.status==="joined") joined=true; }catch(e){} } if(joined){ await reload(); rs=await loadJoinRequests(); setJoinMsg("A waiting request now fits and has been completed."); } setJoinReqs(rs); }catch(e){ setJoinReqs([]); } };
  useEffect(()=>{ if(node.screen==="team"){ loadInvites().then(setInvites).catch(()=>{}); loadReqs(); setJoinMsg(""); } if(node.screen==="activity") loadAudit(null,100).then(setAudit).catch(()=>{}); },[node.screen]);
  const nameOf=id=>team.find(m=>m.id===id)?.username||"Former member";
  // "Since your last visit": a visit ends after 30 quiet minutes. The time is kept on this device only.
  const [prevVisit,setPrevVisit]=useState(null); const [storeUpd,setStoreUpd]=useState([]); const [sumOpen,setSumOpen]=useState(null);
  useEffect(()=>{
    if(node.screen!=="store"||!node.storeId||!profile?.id) return;
    const key=`pd_visit_${profile.id}_${node.storeId}`; let stored=null;
    try{ stored=JSON.parse(window.localStorage.getItem(key)||"null"); }catch(e){}
    const next=rollStamp(stored,Date.now());
    try{ window.localStorage.setItem(key,JSON.stringify(next)); }catch(e){}
    setPrevVisit(next.prev);
    let live=true; loadStoreUpdates(node.storeId,Date.now()-30*86400000).then(u=>{ if(live) setStoreUpd(u); }).catch(()=>{ if(live) setStoreUpd([]); });
    return ()=>{ live=false; };
  },[node.screen,node.storeId,profile?.id]);
  useEffect(()=>{ if(!sumOpen||!aStore) return; let live=true; loadStoreUpdates(aStore.id,Date.now()-30*86400000).then(u=>{ if(live) setStoreUpd(u); }).catch(()=>{}); return ()=>{ live=false; }; },[!!sumOpen,aStore?.id]);
  // the whole location's history is needed to say what changed (not only the cases that are out of range)
  useEffect(()=>{
    if(node.screen!=="store") return; const st=stores.find(x=>x.id===node.storeId); if(!st) return;
    const ids=[]; (st.racks||[]).forEach(r=>r.cases.forEach(c=>{ if(!(c.dbId in histories)) ids.push(c.dbId); })); if(!ids.length) return;
    let live=true; (async()=>{ for(let i=0;i<Math.min(ids.length,240);i+=30){ try{ const h=await loadHistory(ids.slice(i,i+30)); if(live) setHistories(p=>({...p,...h})); }catch(e){ break; } } })(); return ()=>{ live=false; };
  },[node.screen,node.storeId,stores]);
  const roleOfId=id=>ROLE_LABEL[team.find(m=>m.id===id)?.role]||"Member";
  const fmtAt=t=>new Date(t).toLocaleString([], { month:"short", day:"numeric", hour:"numeric", minute:"2-digit" });
  const submitLoc=async()=>{
    if(!newLoc.name.trim()){ setLocErr("Give the location a name."); return; }
    setLocErr(""); setLocBusy(true);
    try{ const row=await addStore({ ...newLoc, ownerId:node.ownerId });
      await reload(); setNewLoc({name:"",number:"",address:"",phone:"",controller:CONTROLLERS[0]}); setStack([{screen:"home"},{screen:"store",storeId:row.id}]); }
    catch(e){ setLocErr(e.message||"Couldn't add that location."); }
    setLocBusy(false);
  };
  const removeStore=async(id)=>{ try{ await deleteStore(id); setConfirmDel(false); await reload(); goHome(); }catch(e){ setConfirmDel(false); alert(e.message||"Couldn't delete."); } };
  const acknowledge=async()=>{ const {error}=await supabase.from("profiles").update({data_ack_at:new Date().toISOString()}).eq("id",profile.id); if(error){ setImpMsg(error.message); return; } setAcked(true); };
  const loadCsv=(t,info)=>{ const said=csvTempUnit(t); setImpUnit(said||units.temp); setImp(parseCsv(t)); setImpInfo({ ...info, csv:true, said }); };
  const onFile=async f=>{
    if(!f) return; setImpMsg(""); setImp(null); setImpInfo({}); setImpBusy(true);
    try{
      const stamp=fileStamp(f.name)||new Date();
      if(/\.pdf$/i.test(f.name)){
        const { rows, racks }=parseDanfossReport(await extractPdfText(f));
        if(!rows.length) setImpMsg("Couldn't find case readings in that PDF. Controller reports work today; graph-image PDFs come with the AI update."); 
        setImp(rows); setImpInfo({ racks, recordedAt:stamp, file:f.name });
      } else { const t=await f.text(); loadCsv(t,{ recordedAt:stamp, file:f.name }); setImpText(t); }
    }catch(e){ setImpMsg("Couldn't read that file: "+(e.message||"unknown error")); }
    setImpBusy(false);
  };
  const startImport=f=>{ setImpTarget(aStore.id); setImpMsg(""); setImp(null); setImpText(""); setImpInfo({}); setAlarmRows(null); setEditStore(false); if(f&&acked) onFile(f); go({screen:"connect"}); };
  const saveStoreEdit=async()=>{
    if(!(storeForm.name||"").trim()) return;
    setSaveBusy(true);
    try{ await updateStore(aStore.id,storeForm); setEditStore(false); await reload(); }
    catch(e){ alert(e.message||"Couldn't save."); }
    setSaveBusy(false);
  };
  const onAlarmFile=async f=>{
    if(!f) return; setImpMsg(""); setAlarmRows(null);
    try{ const rows=parseAlarmCsv(await f.text()); setAlarmRows(rows); if(!rows.length) setImpMsg("Couldn't find alarms in that file. It needs a header row with a description column."); }
    catch(e){ setImpMsg("Couldn't read that file."); }
  };
  if(loading) return <div role="status" style={{ minHeight:"100vh", background:P.bg0, color:P.dim, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:F, letterSpacing:2 }}>LOADING YOUR LOCATIONS…</div>;


  const flags = s => { let crit=0,warn=0; (s.racks||[]).forEach(r=>r.cases.forEach(c=>{ if(c.status==="crit")crit++; else if(c.status==="warn")warn++; })); (s.rtus||[]).forEach(u=>{ if(u.status==="warn")warn++; if(u.status==="crit")crit++; }); return {crit,warn}; };
  const flagCases = s => { const out=[]; (s.racks||[]).forEach(r=>r.cases.forEach(c=>{ if(c.status!=="ok") out.push({rack:r,c}); })); return out.sort((a,b)=>(prioOf(b.c)-prioOf(a.c))||((b.c.cur-b.c.target)-(a.c.cur-a.c.target))); };
  const storePriority = s => { const f=flags(s); return f.crit?0:f.warn?1:s.overnight?2:3; };
  // X-axis labels follow how much time is on screen (zoomed in = clock times, zoomed out = days / dates)
  const spanDays=caseData.length>1?(caseData[caseData.length-1].t-caseData[0].t)/DAY:0;
  const fmtX=t=>{ const d=new Date(t); const hm=`${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`; const dn=["Su","Mo","Tu","We","Th","Fr","Sa"][d.getDay()];
    return spanDays<=1.6?hm:spanDays<=4?`${dn} ${hm}`:range==="Day"?hm:range==="Week"&&Date.now()-lastRead<7*DAY?dn:`${d.getMonth()+1}/${d.getDate()}`; };
  // Drag across the graph to zoom. Mouse: click and drag. Phone: drag sideways (up and down still scrolls the page).
  // Turn a finger / mouse position into a data point. The plot's real left and right edges are read from the graph's own grid lines, so it stays exact on any screen size.
  const idxAt=e=>{ const box=e.currentTarget.getBoundingClientRect(); const N=caseData.length; if(N<2) return 0;
    let l=box.left+26, r=box.right-14; const g=e.currentTarget.querySelector(".recharts-cartesian-grid-horizontal line, .recharts-cartesian-grid line");
    if(g){ const gb=g.getBoundingClientRect(); if(gb.width>20){ l=gb.left; r=gb.right; } }
    const f=Math.min(1,Math.max(0,(e.clientX-l)/Math.max(1,r-l))); return Math.round(f*(N-1)); };
  const zDown=e=>{ if(e.pointerType==="mouse"&&e.button!==0) return; dragRef.current={ x0:e.clientX, i0:idxAt(e), on:false }; };
  const zMove=e=>{ const d=dragRef.current; if(!d) return; if(!d.on){ if(Math.abs(e.clientX-d.x0)<8) return; d.on=true; try{ e.currentTarget.setPointerCapture(e.pointerId); }catch(_){} } setSel({ a:d.i0, b:idxAt(e) }); };
  const zUp=e=>{ const d=dragRef.current; dragRef.current=null; if(!d||!d.on) return; const i1=idxAt(e), a=Math.min(d.i0,i1), b=Math.max(d.i0,i1); setSel(null); if(b-a>=2&&caseData[a]&&caseData[b]) setZoom({ from:caseData[a].t, to:caseData[b].t }); };
  const zCancel=()=>{ dragRef.current=null; setSel(null); };

  const mutateUnit = fn => setStores(prev=>prev.map(s=>{
    if(s.id!==node.storeId) return s;
    if(node.screen==="case") return {...s, racks:s.racks.map(r=>r.id!==node.rackId?r:{...r, cases:r.cases.map(c=>c.id!==node.caseId?c:fn(c))})};
    return {...s, rtus:s.rtus.map(u=>u.id!==node.rtuId?u:fn(u))};
  }));
  const addPart = (cat,spec,qty)=>{ if(!spec.trim()) return; mutateUnit(u=>({...u, parts:{...u.parts, [cat]:[...(u.parts?.[cat]||[]), {spec:spec.trim(), qty:Number(qty)||1}]}})); setPartForm(f=>({...f,spec:"",qty:"1"})); };
  const removePart = (cat,i)=>mutateUnit(u=>({...u, parts:{...u.parts, [cat]:(u.parts?.[cat]||[]).filter((_,j)=>j!==i)}}));

  const chipsGrid = fields => (
    <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))", gap:9 }}>
      {fields.map(([k,v])=> editMode==="view"
        ? <div key={k} style={{ background:"#0A0818", border:`1px solid ${P.line}`, borderRadius:RB, padding:"8px 11px" }}><div style={{ fontSize:11, color:P.pewter, fontFamily:F, letterSpacing:1, textTransform:"uppercase" }}>{k}</div><div style={{ fontSize:13.5, color:P.frost, marginTop:2 }}>{v}</div></div>
        : <div key={k}><Lab>{k}</Lab><input defaultValue={v} style={inp}/></div>)}
    </div>
  );
  const unitTabBar = () => (
    <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginBottom:14 }}>
      {["overview","updates"].map(t=><button key={t} onClick={()=>setUnitTab(t)} aria-pressed={unitTab===t} style={seg(unitTab===t)}>{t[0].toUpperCase()+t.slice(1)}</button>)}
    </div>
  );
  const editToggle = ()=><button onClick={()=>setEditMode(m=>m==="edit"?"view":"edit")} style={seg(editMode==="edit",P.magenta)}>{editMode==="edit"?"Done":"Edit"}</button>;

  // ── screens ──
  const Home = () => {
    const sorted=[...stores].sort((a,b)=>storePriority(a)-storePriority(b));
    const bad=[]; stores.forEach(s=>(s.racks||[]).forEach(r=>r.cases.forEach(c=>{ if(c.status!=="ok") bad.push({s,r,c}); })));
    bad.sort((a,b)=>(prioOf(b.c)-prioOf(a.c))||((b.c.cur-b.c.target)-(a.c.cur-a.c.target)));
    const hr=new Date().getHours(); const part=hr<12?"morning":hr<18?"afternoon":"evening";
    const storesHit=new Set(bad.map(x=>x.s.id)).size; const top=bad[0];
    const topA=top?anOf(top.c):null; const rackAlerts=[]; stores.forEach(s=>(s.racks||[]).forEach(r=>{ const g=AN.groups[r.dbId]; if(g?.rackWide) rackAlerts.push({s,r,g:g.rackWide}); }));
    return (
      <Wrap>
        {/* Pumpdown morning briefing */}
        <div style={{ ...card, borderColor:P.lineLt, padding:"15px 16px", marginBottom:16, boxShadow:`0 0 0 1px ${P.violet}22, 0 18px 50px -30px ${P.magenta}` }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:10 }}>
            <AiMark size={30}/><div style={{ fontFamily:F, fontWeight:600, letterSpacing:1.5, fontSize:12, color:P.pink }}>PUMPDOWN · BRIEFING</div>
            <div style={{ flex:1 }}/><span style={{ fontSize:11, color:P.pewter, fontFamily:FM }}>{new Date().toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"})}</span>
          </div>
          <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:18, color:P.frost, marginBottom:6 }}>Good {part}, {user.name.split(" ")[0]}.</div>
          <div style={{ fontSize:13.5, color:P.txt, lineHeight:1.55 }}>
            {stores.length===0
              ? <>Welcome to Pumpdown. Add your first location and import a report from its controller. I'll sort the readings and show you what needs attention.</>
              : bad.length
              ? <>{storesHit} of your {stores.length} locations need you. Your priority is <b style={{color:P.crit}}>{top.c.id} {top.c.name}</b> at {top.s.name} — {tx(top.c.cur)} vs {tx(top.c.target)} setpoint.{topA?.loaded?` ${topA.headline}`:""}</>
              : <>All quiet — every case across your {stores.length} location{stores.length===1?"":"s"} was in range on the latest reports you imported. This isn't live, so import a new report to check again.</>}
          </div>
          {rackAlerts.slice(0,2).map(x=>(
            <div key={x.s.id+x.r.id} {...tap(()=>go({screen:"rack",storeId:x.s.id,rackId:x.r.id}))} className="glow" style={{ marginTop:10, padding:"9px 12px", background:P.amber+"14", border:`1px solid ${P.amber}66`, borderRadius:RB, fontSize:12.5, color:P.txt, lineHeight:1.45, cursor:"pointer" }}>
              <b style={{ color:P.amber }}>Rack {x.r.id} at {x.s.name}:</b> {x.g.out} of {x.g.total} cases are out at once. Check the rack first (suction, compressors, condenser, charge) before chasing single cases. ›
            </div>))}
          {bad.length>0 && <div style={{ marginTop:12 }}>
            <div style={{ fontFamily:F, fontSize:11, letterSpacing:1.5, color:P.dim, marginBottom:7 }}>RUN ORDER</div>
            {bad.slice(0,3).map((x,i)=>(
              <div key={x.c.id} {...tap(()=>go({screen:"case",storeId:x.s.id,rackId:x.r.id,caseId:x.c.id}))} className="glow" style={{ display:"flex", alignItems:"center", gap:10, padding:"8px 11px", background:"#0A0818", border:`1px solid ${P.line}`, borderRadius:RB, marginBottom:6, cursor:"pointer" }}>
                <span style={{ fontFamily:FM, color:P.dim, fontSize:12 }}>{i+1}</span><Dot s={x.c.status}/>
                <span style={{ fontFamily:F, color:P.frost, fontSize:13.5 }}>{x.c.id} {x.c.name}</span>
                <span style={{ fontFamily:FM, color:sCol(x.c.status), fontSize:12.5 }}>{tx(x.c.cur)}</span>
                {anOf(x.c)?.loaded && <span style={{ fontSize:11, letterSpacing:.8, fontFamily:F, fontWeight:600, color:tierCol(anOf(x.c).tier), border:`1px solid ${tierCol(anOf(x.c).tier)}66`, borderRadius:4, padding:"1px 5px" }}>{anOf(x.c).label}</span>}
                <span style={{ fontSize:11.5, color:P.dim }}>· {x.s.name}</span><div style={{ flex:1 }}/><span style={{ color:P.dim }}>›</span>
              </div>
            ))}
          </div>}
          <div style={{ display:"flex", gap:8, marginTop:13, flexWrap:"wrap" }}>
            {stores.length===0 && <button onClick={()=>go({screen:"addloc"})} style={primary}>+ Add location</button>}
            {bad.length>0 && <button onClick={()=>go({screen:"case",storeId:top.s.id,rackId:top.r.id,caseId:top.c.id})} style={primary}>Open {top.c.id}</button>}
            <button onClick={()=>{ setAiOpen(true); }} style={primary}>Ask Pumpdown</button>
          </div>
        </div>

        {loadErr && <div role="alert" style={{ color:P.crit, fontSize:13, marginBottom:10 }}>{loadErr}</div>}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
          <div role="heading" aria-level={2} style={head}>{stores.some(x=>x.ownerId!==profile.id)?"ALL LOCATIONS":"YOUR LOCATIONS"} · {stores.length}</div>
          {stores.length>0 && <button onClick={()=>go({screen:"addloc"})} style={{ ...primary, padding:"6px 13px", marginBottom:8 }}>+ Add location</button>}
        </div>
        {stores.length===0 && <div style={{ ...card, padding:"30px 18px", textAlign:"center" }}>
          <div style={{ fontFamily:F, fontWeight:600, fontSize:17, color:P.frost, marginBottom:6 }}>No locations yet</div>
          <div style={{ fontSize:13, color:P.dim, marginBottom:16 }}>Add a location you maintain, or one you're covering for someone else.</div>
          <button onClick={()=>go({screen:"addloc"})} style={primary}>+ Add location</button>
        </div>}
        {(()=>{
          const storeCard=s=>{ const f=flags(s); const pc=f.crit?P.crit:f.warn?P.amber:s.overnight?P.violet:P.green;
            return (
              <div key={s.id} {...tap(()=>go({screen:"store",storeId:s.id}))} className="glow" style={{ ...card, borderLeft:`4px solid ${pc}`, padding:14, cursor:"pointer" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
                  <div><div style={{ fontFamily:F, fontWeight:600, fontSize:18, letterSpacing:.5, color:P.frost }}>{s.name}</div>
                    <div style={{ fontSize:11.5, color:P.dim, marginTop:2 }}>{s.number}{s.number&&s.address?" · ":""}{(s.address||"").split(",")[0]}</div></div>
                  {f.crit>0 && <span style={{ background:P.crit+"22", border:`1px solid ${P.crit}66`, color:P.crit, borderRadius:RB, padding:"2px 9px", fontSize:13, fontWeight:700, fontFamily:FM }}>{f.crit}</span>}
                </div>
                <div style={{ display:"flex", gap:10, marginTop:12, fontSize:12, color:P.dim, alignItems:"center" }}>
                  <Dot s={f.crit?"crit":f.warn?"warn":"ok"}/>
                  <span>{f.crit?`${f.crit} today`:f.warn?`${f.warn} watch`:"all nominal"}</span>
                  <div style={{ flex:1 }}/><span>{s.racks.length} rack(s)</span>
                </div>
              </div>
            ); };
          const grid=list=><div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(250px,1fr))", gap:12 }}>{list.map(storeCard)}</div>;
          const mineList=sorted.filter(s=>s.ownerId===profile.id);
          const owners=[...new Set(sorted.filter(s=>s.ownerId!==profile.id).map(s=>s.ownerId))];
          return <>
            {mineList.length>0 && grid(mineList)}
            {owners.map(o=>(<div key={o}><div role="heading" aria-level={2} style={{ ...head, marginTop:20 }}>{nameOf(o).toUpperCase()} · {roleOfId(o).toUpperCase()} · {sorted.filter(s=>s.ownerId===o).length}</div>{grid(sorted.filter(s=>s.ownerId===o))}</div>))}
          </>; })()}
      </Wrap>
    );
  };

  const Store = () => (
    <Wrap>
      <Crumb path={[aStore.name]} onBack={back} right={<button onClick={()=>{ setStoreForm({ name:aStore.name, number:aStore.number, address:aStore.address, phone:aStore.phone, controller:aStore.controller||CONTROLLERS[0] }); setEditStore(v=>!v); }} style={seg(editStore,P.magenta)}>{editStore?"Close":"Edit"}</button>}/>
      <div style={{ ...card, padding:15, marginBottom:14 }}>
        <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, letterSpacing:.5, color:P.frost }}>{aStore.name} <span style={{ color:P.dim, fontSize:14 }}>{aStore.number}</span></div>
        <div style={{ fontSize:12.5, color:P.dim, marginTop:4 }}>{aStore.address}</div>
        {aStore.phone && <div style={{ fontSize:12.5, color:P.cyan, marginTop:2 }}>{aStore.phone}</div>}
        {aStore.controller && <div style={{ fontSize:12, color:P.dim, marginTop:6 }}>Controller: <span style={{ color:P.frost }}>{aStore.controller}</span></div>}
        {(()=>{ const refs=[...new Set((aStore.racks||[]).map(rackRefrig).filter(Boolean))]; return refs.length>0 && <div style={{ fontSize:12, color:P.dim, marginTop:4 }}>Refrigerant: <span style={{ color:P.frost }}>{refs.join(" · ")}</span></div>; })()}
        {(()=>{ const n=(aStore.racks||[]).reduce((a,r)=>a+r.cases.length,0); return n>0 && <div style={{ fontSize:12, color:P.dim, marginTop:4 }}>Circuits: <span style={{ color:n>=180?P.amber:P.frost }}>{n} of 200</span></div>; })()}
        {aStore.ownerId!==profile.id && <div style={{ fontSize:12, color:P.cyan, marginTop:6 }}>Maintained by {nameOf(aStore.ownerId)} · {roleOfId(aStore.ownerId)}</div>}
        {(aStore.racks||[]).length>0 && <button onClick={()=>setSumOpen({})} style={{ ...ghost, marginTop:12 }}>Service summary</button>}
      </div>
      {(aStore.racks||[]).length>0 && <SinceLastCard data={sinceLast({ store:aStore, histories, prev:prevVisit, updates:storeUpd, nameOf })} onOpen={it=>go({screen:"case",storeId:aStore.id,rackId:it.rackId,caseId:it.c.id})}/>}
      {editStore && <div style={{ ...card, padding:15, marginBottom:14 }}>
        <div style={{ display:"grid", gap:11 }}>
          <div><Lab>Name</Lab><input style={inp} value={storeForm.name||""} onChange={e=>setStoreForm(f=>({...f,name:e.target.value}))}/></div>
          <div><Lab>Location #</Lab><input style={inp} value={storeForm.number||""} onChange={e=>setStoreForm(f=>({...f,number:e.target.value}))}/></div>
          <div><Lab>Address</Lab><input style={inp} value={storeForm.address||""} onChange={e=>setStoreForm(f=>({...f,address:e.target.value}))} placeholder="123 Main St, Anytown, ST 00000"/></div>
          <div><Lab>Phone</Lab><input style={inp} value={storeForm.phone||""} onChange={e=>setStoreForm(f=>({...f,phone:e.target.value}))}/></div>
          <div><Lab>Controller / system manager</Lab>
            <select style={{ ...inp, appearance:"auto" }} value={storeForm.controller||""} onChange={e=>setStoreForm(f=>({...f,controller:e.target.value}))}>{CONTROLLER_GROUPS.map(([g,list])=><optgroup key={g} label={g} style={OPT}>{list.map(c=><option key={c} value={c} style={OPT}>{c}</option>)}</optgroup>)}</select></div>
          <div><Lab>Import a report</Lab>
            {acked
              ? <label onDragOver={e=>{ e.preventDefault(); setDropHot(true); }} onDragLeave={()=>setDropHot(false)} onDrop={e=>{ e.preventDefault(); setDropHot(false); startImport(e.dataTransfer.files?.[0]); }} style={{ ...ghost, display:"block", textAlign:"center", cursor:"pointer", padding:"18px 14px", border:`1px dashed ${dropHot?P.magenta:P.lineLt}`, position:"relative" }}>
                  Drop a controller report here, or tap to choose a CSV or PDF
                  <input type="file" accept=".csv,.txt,.tsv,.pdf,application/pdf,text/csv,text/plain" onChange={e=>{ startImport(e.target.files?.[0]); e.target.value=""; }} className="file" style={hiddenInput}/>
                </label>
              : <button onClick={()=>startImport(null)} style={{ ...primary, width:"100%" }}>Import a report</button>}
            <div style={{ fontSize:11, color:P.pewter, marginTop:4 }}>{acked?"You'll see a preview before anything is saved. Alarm history files go through Import data in the menu.":"You'll confirm you're allowed to use the data once, then choose your file."}</div></div>
          <div style={{ display:"flex", gap:9 }}><button onClick={()=>setEditStore(false)} style={{ ...ghost, flex:1 }}>Cancel</button><button disabled={saveBusy} onClick={saveStoreEdit} style={{ ...primary, flex:2, opacity:saveBusy?.6:1 }}>{saveBusy?"Saving…":"Save"}</button></div>
        </div>
      </div>}
      {(()=>{
        const total=(aStore.racks||[]).reduce((a,r)=>a+r.cases.length,0);
        if(total===0) return null;
        const issues=flagCases(aStore); const n=issues.length; const crit=issues.filter(x=>x.c.status==="crit").length; const warn=n-crit;
        const rp=aStore.reports; // null = unknown
        const thin=rp===0||rp===1;
        const tone=thin?P.cyan:n===0?P.green:crit?P.crit:P.amber;
        const row=({rack,c})=>(
          <div key={c.id} {...tap(()=>go({screen:"case",storeId:aStore.id,rackId:rack.id,caseId:c.id}))} className="glow" style={{ display:"flex", alignItems:"center", gap:10, padding:"9px 11px", cursor:"pointer", background:"#0A0818", border:`1px solid ${P.line}`, borderRadius:RB, marginTop:7 }}>
            <Dot s={thin?"warn":c.status}/><span style={{ fontFamily:F, color:P.frost, fontSize:14, minWidth:0 }}>{c.id} {c.name}</span>
            <div style={{ flex:1 }}/><span style={{ fontFamily:FM, color:thin?P.amber:sCol(c.status), fontSize:13 }}>{tx(c.cur)}</span><span style={{ fontSize:11.5, color:P.dim, fontFamily:FM }}>/ {tx(c.target)}</span><span style={{ color:P.dim }}>›</span>
          </div>);
        return (
          <div style={{ background:tone+"12", border:`1px solid ${tone}55`, borderLeft:`3px solid ${tone}`, borderRadius:R, padding:"12px 15px", marginBottom:14 }}>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6, flexWrap:"wrap" }}>
              <AiMark size={20}/><span style={{ fontFamily:F, fontWeight:600, fontSize:13, color:tone, letterSpacing:.5 }}>{thin?"PUMPDOWN · FIRST LOOK":n===0?"PUMPDOWN · ALL CLEAR":"PUMPDOWN · NEEDS ATTENTION"}</span>
              {thin && <span style={{ fontSize:11, fontFamily:F, letterSpacing:1, color:P.cyan, border:`1px solid ${P.cyan}66`, borderRadius:RB, padding:"1px 8px" }}>NOT ENOUGH DATA YET</span>}
            </div>
            {rp===0 && <div style={{ fontSize:13, color:P.txt, lineHeight:1.5 }}>No readings saved for this location yet. Import a controller report to see where it stands.</div>}
            {rp===1 && <div style={{ fontSize:13, color:P.txt, lineHeight:1.5 }}>{n===0?"Everything reads in range on the one report so far. Import again later and I'll start spotting trends.":`I only have one report for this location, so I can't tell a real problem from a case that's in defrost or just got restocked. Here's what read warm. Import another report later and I'll know more, so don't panic yet.`}</div>}
            {!thin && n===0 && <div style={{ fontSize:13, color:P.txt, lineHeight:1.5 }}>Every case is in range{rp?` across ${rp} reports`:""}.</div>}
            {!thin && n>0 && <div style={{ fontSize:12.5, color:P.dim, marginBottom:2 }}>{crit>0?`${crit} critical`:""}{crit>0&&warn>0?", ":""}{warn>0?`${warn} warning`:""}{rp?` · based on ${rp} reports`:""}{aStore.lastReportAt?` · latest ${fmtAt(aStore.lastReportAt)}`:""}</div>}
            {rp!==0 && n>0 && issues.slice(0,3).map(row)}
            {rp!==0 && n>3 && <button onClick={()=>go({screen:"issues",storeId:aStore.id})} style={{ ...ghost, width:"100%", marginTop:10 }}>View all {n} issues ›</button>}
          </div>
        );
      })()}
      {aStore.racks.length===0 && <div style={{ ...card, padding:"24px 18px", textAlign:"center", marginBottom:14 }}>
        <div style={{ fontFamily:F, fontWeight:600, fontSize:16, color:P.frost, marginBottom:6 }}>No data yet</div>
        <div style={{ fontSize:13, color:P.dim }}>Tap Edit, then drop in a CSV or PDF report from the controller and Pumpdown builds the racks and cases for this location.</div>
      </div>}
      {(()=>{ const cut=Date.now()-30*DAY; const cnt={}; alarms.filter(a=>a.storeId===aStore.id&&a.at>=cut&&a.caseId).forEach(a=>{ cnt[a.caseId]=(cnt[a.caseId]||0)+1; });
        const rep=Object.entries(cnt).filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]).slice(0,5);
        return rep.length>0 && <div style={{ ...card, padding:"12px 15px", marginBottom:14 }}><div style={{ fontFamily:F, fontWeight:600, fontSize:12, letterSpacing:1.2, color:P.amber, marginBottom:8 }}>REPEAT ALARMS · LAST 30 DAYS</div>{rep.map(([id,n])=><div key={id} style={{ display:"flex", justifyContent:"space-between", fontSize:13, color:P.frost, padding:"3px 0" }}><span>{id}</span><span style={{ fontFamily:FM, color:P.amber }}>×{n}</span></div>)}</div>; })()}
      {aStore.racks.length>0 && <div role="heading" aria-level={2} style={head}>RACKS</div>}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))", gap:12 }}>
        {aStore.racks.map(r=>{ const down=r.comps.filter(c=>!c.on); const bad=r.cases.some(c=>c.status==="crit");
          return (
            <div key={r.id} {...tap(()=>go({screen:"rack",storeId:aStore.id,rackId:r.id}))} className="glow" style={{ ...card, borderLeft:`4px solid ${down.length||bad?P.crit:P.green}`, padding:14, cursor:"pointer" }}>
              <div style={{ fontFamily:F, fontWeight:600, fontSize:16, color:P.frost, letterSpacing:.5 }}>{r.name}</div>
              <div style={{ fontSize:12, color:P.dim, marginTop:3 }}>{new Set(r.cases.map(c=>c.sys)).size} system(s) · {r.cases.length} case{r.cases.length===1?"":"s"}</div>
              <div style={{ display:"flex", gap:6, marginTop:10, flexWrap:"wrap" }}>
                {r.comps.map(cp=><span key={cp.n} style={{ fontFamily:FM, fontSize:11, fontWeight:700, padding:"2px 9px", borderRadius:RB, background:(cp.on?P.green:P.crit)+"1A", border:`1px solid ${(cp.on?P.green:P.crit)}66`, color:cp.on?P.green:P.crit }}>C{cp.n} {cp.on?"on":"DOWN"}</span>)}
              </div>
              <div style={{ display:"flex", gap:12, marginTop:10, fontSize:12, color:P.dim, fontFamily:FM }}>
                {r.suction&&r.suction!=="—"&&<span>Suct {rackText(r.suction)}</span>}{r.condenser&&r.condenser!=="—"&&<span>Cond {rackText(r.condenser)}</span>}
              </div>
            </div>
          ); })}
      </div>
      {(aStore.rtus||[]).length>0 && <>
        <div role="heading" aria-level={2} style={head}>ROOFTOP UNITS</div>
        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))", gap:11 }}>
          {aStore.rtus.map(u=>(
            <div key={u.id} {...tap(()=>go({screen:"rtu",storeId:aStore.id,rtuId:u.id}))} className="glow" style={{ ...card, borderLeft:`3px solid ${sCol(u.status)}`, padding:13, cursor:"pointer" }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}><span style={{ fontFamily:F, fontWeight:600, fontSize:14, color:P.frost, letterSpacing:.5 }}>{u.name}</span><Dot s={u.status}/></div>
              <div style={{ fontSize:12, color:P.dim, marginTop:5 }}>{u.type} · {u.location}</div>
              {u.note && <div style={{ fontSize:11.5, color:P.amber, marginTop:5 }}>{u.note}</div>}
            </div>
          ))}
        </div>
      </>}
      <div role="heading" aria-level={2} style={{ ...head, marginTop:22 }}>NOTES</div>
      <div style={{ ...card, padding:14, marginBottom:14 }}>
        {notes.length===0 && <div style={{ fontSize:12.5, color:P.pewter, marginBottom:10 }}>No notes yet. Leave one for whoever covers this location next.</div>}
        {notes.map(n=>(
          <div key={n.id} style={{ padding:"8px 0", borderBottom:`1px solid ${P.line}` }}>
            <div style={{ display:"flex", justifyContent:"space-between", fontSize:11.5, color:P.dim }}><span><span style={{ color:n.authorId===profile.id?P.cyan:P.pink }}>{nameOf(n.authorId)}</span> · {fmtAt(n.at)}</span>{n.authorId===profile.id && <button onClick={async()=>{ try{ await deleteNote(n.id); refreshStoreExtras(); }catch(e){} }} style={{ background:"none", border:"none", color:P.pewter, cursor:"pointer", fontSize:12, textDecoration:"underline" }}>Delete note</button>}</div>
            <div style={{ fontSize:13.5, color:P.frost, marginTop:3, whiteSpace:"pre-line" }}>{n.body}</div>
          </div>))}
        <div style={{ display:"flex", gap:8, marginTop:10 }}>
          <input style={inp} value={noteText} onChange={e=>setNoteText(e.target.value)} aria-label="Add a note" placeholder="Add a note…" onKeyDown={e=>{ if(e.key==="Enter"&&noteText.trim()){ addNote(aStore.id,noteText).then(()=>{ setNoteText(""); refreshStoreExtras(); }).catch(x=>alert(x.message)); } }}/>
          <button onClick={()=>{ if(!noteText.trim()) return; addNote(aStore.id,noteText).then(()=>{ setNoteText(""); refreshStoreExtras(); }).catch(x=>alert(x.message)); }} style={{ ...primary, whiteSpace:"nowrap" }}>Post note</button>
        </div>
      </div>
      <div role="heading" aria-level={2} style={head}>ACTIVITY</div>
      <div style={{ ...card, padding:"6px 14px", marginBottom:14 }}>
        {audit.length===0 && <div style={{ fontSize:12.5, color:P.pewter, padding:"8px 0" }}>No changes logged yet.</div>}
        {audit.map(a=>(
          <div key={a.id} style={{ padding:"8px 0", borderBottom:`1px solid ${P.line}` }}>
            <div style={{ fontSize:13, color:P.frost }}>{a.summary}</div>
            <div style={{ fontSize:11.5, color:P.dim, marginTop:2 }}>{nameOf(a.actorId)} · {fmtAt(a.at)}</div>
          </div>))}
      </div>
      <div style={{ marginTop:30, textAlign:"center" }}>
        {!confirmDel
          ? <button onClick={()=>setConfirmDel(true)} style={{ ...ghost, color:P.crit }}>Delete this location</button>
          : <div style={{ ...card, padding:15, borderColor:P.crit+"66" }}>
              <div style={{ fontSize:13.5, color:P.frost, marginBottom:10 }}>Delete {aStore.name} and all of its imported data? This can't be undone.</div>
              <div style={{ display:"flex", gap:9, justifyContent:"center" }}><button onClick={()=>setConfirmDel(false)} style={ghost}>Cancel</button><button onClick={()=>removeStore(aStore.id)} style={{ ...primary, background:"#C2183C" }}>Yes, delete this location</button></div>
            </div>}
      </div>
    </Wrap>
  );

  const Issues = () => {
    const list=flagCases(aStore); const crit=list.filter(x=>x.c.status==="crit"); const warn=list.filter(x=>x.c.status!=="crit");
    const rp=aStore.reports; const thin=rp===0||rp===1;
    const row=({rack,c})=>(
      <div key={c.id} {...tap(()=>go({screen:"case",storeId:aStore.id,rackId:rack.id,caseId:c.id}))} className="glow" style={{ ...card, display:"flex", alignItems:"center", gap:10, padding:"11px 13px", marginBottom:8, borderLeft:`3px solid ${sCol(c.status)}`, cursor:"pointer" }}>
        <Dot s={c.status}/>
        <div style={{ flex:1, minWidth:0 }}><div style={{ fontFamily:F, color:P.frost, fontSize:14 }}>{c.id} {c.name}</div><div style={{ fontSize:11.5, color:P.dim }}>Rack {rack.id} · {sysLabel(rack.id,c.sys)} · {(c.cur-c.target)>0?"+":""}{dx(Math.round((c.cur-c.target)*10)/10)} from target{anOf(c)?.loaded?` · ${anOf(c).label.toLowerCase()}`:""}</div></div>
        <div style={{ textAlign:"right" }}><div style={{ fontFamily:FM, color:sCol(c.status), fontSize:15, fontWeight:700 }}>{tx(c.cur)}</div><div style={{ fontSize:11, color:P.dim, fontFamily:FM }}>target {tx(c.target)}</div></div>
        <span style={{ color:P.dim }}>›</span>
      </div>);
    return (
      <Wrap>
        <Crumb path={[aStore.name,"Issues"]} onBack={back}/>
        <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, color:P.frost, marginBottom:4 }}>Outstanding issues · {list.length}</div>
        <div style={{ fontSize:12.5, color:P.dim, marginBottom:14 }}>{aStore.name}{rp?` · based on ${rp} reports`:""}{aStore.lastReportAt?` · latest ${fmtAt(aStore.lastReportAt)}`:""}</div>
        {thin && <div style={{ background:P.cyan+"12", border:`1px solid ${P.cyan}55`, borderRadius:R, padding:"11px 14px", marginBottom:14, fontSize:13, color:P.txt, lineHeight:1.5 }}>Only {rp===0?"no":"one"} report so far, so this isn't enough to call anything a real problem. Import again later and I'll know more.</div>}
        {list.length===0 && <div style={{ ...card, padding:"22px 16px", textAlign:"center", color:P.dim, fontSize:13 }}>Nothing outstanding right now.</div>}
        {crit.length>0 && <><div role="heading" aria-level={2} style={head}>CRITICAL · {crit.length}</div>{crit.map(row)}</>}
        {warn.length>0 && <><div role="heading" aria-level={2} style={{ ...head, marginTop:crit.length?14:0 }}>WARNING · {warn.length}</div>{warn.map(row)}</>}
      </Wrap>
    );
  };

  const AddLoc = () => (
    <Wrap>
      <Crumb path={["Add location"]} onBack={back}/>
      <div style={{ ...card, padding:18 }}>
        <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, color:P.frost, marginBottom:node.ownerId?4:14 }}>Add a location</div>
        {node.ownerId && <div style={{ fontSize:12.5, color:P.cyan, marginBottom:14 }}>For {nameOf(node.ownerId)}</div>}
        <div style={{ display:"grid", gap:12 }}>
          <div><Lab>Name</Lab><input style={inp} value={newLoc.name} onChange={e=>setNewLoc(f=>({...f,name:e.target.value}))} placeholder="e.g. Jane Doe Market"/></div>
          <div><Lab>Location # (optional)</Lab><input style={inp} value={newLoc.number} onChange={e=>setNewLoc(f=>({...f,number:e.target.value}))} placeholder="#001"/></div>
          <div><Lab>Address (optional)</Lab><input style={inp} value={newLoc.address} onChange={e=>setNewLoc(f=>({...f,address:e.target.value}))} placeholder="123 Main St, Anytown, ST 00000"/></div>
          <div><Lab>Controller / system manager</Lab>
            <select style={{ ...inp, appearance:"auto" }} value={newLoc.controller} onChange={e=>setNewLoc(f=>({...f,controller:e.target.value}))}>{CONTROLLER_GROUPS.map(([g,list])=><optgroup key={g} label={g} style={OPT}>{list.map(c=><option key={c} value={c} style={OPT}>{c}</option>)}</optgroup>)}</select></div>
          {locErr && <div role="alert" style={{ color:P.crit, fontSize:13 }}>{locErr}</div>}
          <button onClick={submitLoc} disabled={locBusy} style={{ ...primary, padding:"12px 16px", opacity:locBusy?.6:1 }}>{locBusy?"Adding…":"Add location"}</button>
        </div>
      </div>
    </Wrap>
  );

  const PlanScreen = () => {
    const cur=profile?.plan; const comped=!!profile?.comped; const st=profile?.subscription_status;
    const stripeOn=bMode==="stripe";
    const hasSub=!!profile?.stripe_subscription_id && ["active","trialing","past_due"].includes(st);
    const live=stripeOn||hasSub;
    const fmt=d=>d?new Date(d).toLocaleDateString(undefined,{ month:"short", day:"numeric", year:"numeric" }):"";
    const credit=Number(profile?.ai_credit_micro)||0;
    const seats=Number(profile?.stripe_seats)||0;
    const waitProfile=async(cond)=>{ for(let i=0;i<10;i++){ const p=await refreshProfile?.(); if(p&&cond(p)) return true; await new Promise(r=>setTimeout(r,1200)); } return false; };
    const endDate=fmt(st==="trialing"?profile?.trial_ends_at:profile?.period_end);
    const [okBox,setOkBox]=[renewOk,setRenewOk];
    const run=async(key,fn,keepBusy)=>{ setPlanMsg(""); setBBusy(key); try{ await fn(); }catch(e){ setPlanMsg(e.message||"Something went wrong."); keepBusy=false; } if(!keepBusy) setBBusy(""); };
    const toStripe=(key,action,extra)=>run(key,async()=>{ const r=await billingCall(action,extra); window.location.href=r.url; },true);
    const pick=async(p)=>{
      if(p.limit!=null && stores.length>p.limit){ setPlanMsg(`You have ${stores.length} locations and ${p.name} allows ${p.limit}. Remove some first.`); return; }
      setPlanMsg(""); setPlanBusy(p.id);
      const { error }=await supabase.rpc("start_beta_trial",{ chosen:p.id });
      if(error){ setPlanMsg(error.message); setPlanBusy(""); return; }
      await refreshProfile?.(); await reload(); setPlanBusy(""); back();
    };
    const switchPlan=(p)=>{
      if(p.limit!=null && stores.length>p.limit){ setPlanMsg(`You have ${stores.length} locations and ${p.name} allows ${p.limit}. Remove some first.`); return; }
      const up=Number(p.price)>Number(planById(cur)?.price||0);
      const how=st==="trialing"?"Nothing is charged now. The new price starts when your free trial ends.":up?"The price difference for the rest of this billing period is charged to your card now.":"The unused part of your current package comes off your next invoice.";
      if(!window.confirm(`Switch to ${p.name} for $${p.price} a month, plus tax where required?\n\n${how}\n\nIt renews automatically every month until you cancel.`)) return;
      run("plan:"+p.id,async()=>{ await billingCall("change_plan",{ plan:p.id }); const ok=await waitProfile(x=>x.plan===p.id); await reload(); setPlanMsg(ok?`Switched to ${p.name}. ${st==="trialing"?"The new price starts when your trial ends.":up?"The price difference was charged to your card.":"The unused part comes off your next invoice."}`:"Your change was sent. It can take a minute to show up here."); });
    };
    const renewal=(turnOff)=>run("renewal",async()=>{ await billingCall(turnOff?"cancel":"resume"); await waitProfile(x=>!!x.cancel_at_end===turnOff); setPlanMsg(turnOff?`Your subscription is canceled and won't renew.${endDate?` You keep access until ${endDate}.`:""}${st==="trialing"?" You won't be charged for the trial.":""}`:"Your subscription is back on and will renew as normal."); });
    const setSeats=(n)=>{ const add=n>seats; if(add&&!window.confirm(`Add an extra technician seat for $${SEAT_PRICE} a month, plus tax where required?\n\n${st==="trialing"?"Nothing is charged now. It starts when your free trial ends.":"The price for the rest of this billing period is charged to your card now."}\n\nIt renews every month until you remove it or cancel.`)) return; run("seats",async()=>{ await billingCall("seats",{ qty:n }); const ok=await waitProfile(x=>(Number(x.stripe_seats)||0)===n); await reload(); setPlanMsg(ok?"":"Your change was sent. It can take a minute to show up here."); }); };
    const statusLine=st==="trialing"?`Free trial${profile.trial_ends_at?` · ends ${fmt(profile.trial_ends_at)}`:""}`:st==="active"?`Active${profile.period_end?` · ${profile.cancel_at_end?"ends":"renews"} ${fmt(profile.period_end)}`:""}`:st==="past_due"?"Payment failed. Update your card.":st==="canceled"?"Canceled":"No subscription yet";
    return (
      <Wrap>
        <Crumb path={["Package"]} onBack={back}/>
        <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, color:P.frost, marginBottom:4 }}>Your package</div>
        {comped
          ? <div style={{ ...card, padding:"12px 14px", marginBottom:14, borderLeft:`4px solid ${P.green}`, fontSize:13, color:P.txt }}><b style={{ color:P.green }}>FREE ACCESS</b> · You have the {planById(cur)?.name||"current"} package at no charge. To change it, email {CONTACT_EMAIL}.</div>
          : live
            ? <div style={{ ...card, padding:"12px 14px", marginBottom:14, borderLeft:`4px solid ${st==="past_due"||st==="canceled"?P.crit:P.cyan}`, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
                <div style={{ flex:1, minWidth:180 }}><div style={{ fontFamily:F, fontSize:11, letterSpacing:1, color:P.pewter }}>STATUS</div><div style={{ fontSize:13.5, color:P.frost, marginTop:2 }}>{statusLine}</div></div>
                {profile?.stripe_customer_id && <button disabled={!!bBusy} onClick={()=>toStripe("portal","portal")} style={{ ...ghost, opacity:bBusy?.6:1 }}>{bBusy==="portal"?"Opening…":"Manage card and invoices"}</button>}
                {hasSub && (profile?.cancel_at_end
                  ? <button disabled={!!bBusy} onClick={()=>renewal(false)} style={{ ...ghost, opacity:bBusy?.6:1 }}>{bBusy==="renewal"?"Saving…":"Keep my subscription"}</button>
                  : <button disabled={!!bBusy} onClick={()=>renewal(true)} style={{ ...ghost, opacity:bBusy?.6:1 }}>{bBusy==="renewal"?"Canceling…":"Cancel subscription"}</button>)}
              </div>
            : <div style={{ fontSize:12.5, color:P.dim, marginBottom:14 }}>Beta: switching is free while we test. Billing turns on at launch.</div>}
        {live && !hasSub && !comped && <div style={{ marginBottom:14 }}><RenewConsent checked={okBox} onChange={setOkBox} trial={!profile?.trial_used}/></div>}
        <div style={{ display:"grid", gap:12 }}>
          {PLANS.map(p=>{ const col=PLAN_COLORS[p.id]; const on=p.id===cur && (comped||hasSub||!live); return (
            <div key={p.id} style={{ ...card, padding:16, ...(on?{ border:`1px solid ${col}` }:{}), borderLeft:`4px solid ${col}` }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline" }}><span style={{ fontFamily:F, fontWeight:600, fontSize:17, color:P.frost }}>{p.name}</span><span style={{ fontFamily:FM, color:col }}>${p.price}/mo</span></div>
              <div style={{ fontSize:12.5, color:P.dim, margin:"4px 0 10px" }}>{p.storesNote} · {p.seats} · AI assistant included</div>
              {on ? <span style={badge(col)}>CURRENT PLAN</span> : comped ? null
                : !live ? <button disabled={!!planBusy} onClick={()=>pick(p)} style={{ ...primary, opacity:planBusy?.6:1 }}>{planBusy===p.id?"Switching…":`Switch to ${p.name}`}</button>
                : hasSub ? <button disabled={!!bBusy||st==="past_due"} onClick={()=>switchPlan(p)} style={{ ...primary, opacity:(bBusy||st==="past_due")?.6:1 }}>{bBusy==="plan:"+p.id?"Switching…":`Switch to ${p.name}`}</button>
                : <button disabled={!!bBusy} onClick={()=>{ if(!okBox){ setPlanMsg("Tick the box above to agree to the monthly charge first."); return; } toStripe("co:"+p.id,"checkout",{ plan:p.id, autorenew_ok:true }); }} style={{ ...primary, opacity:bBusy||!okBox?.6:1 }}>{bBusy==="co:"+p.id?"Opening checkout…":profile?.trial_used?`Subscribe to ${p.name}`:"Start 7-day free trial"}</button>}
            </div>); })}
        </div>
        {hasSub && !comped && ["supervisor","contractor"].includes(cur) && <div style={{ ...card, padding:15, marginTop:14 }}>
          <div style={{ fontFamily:F, fontWeight:600, fontSize:15, color:P.frost }}>Extra technician seats</div>
          <div style={{ fontSize:12.5, color:P.dim, margin:"4px 0 10px" }}>${SEAT_PRICE}/month each plus tax where required, added to your monthly subscription until you remove them. A new seat is charged for the rest of the billing period right away. You're paying for {seats} extra.</div>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <button disabled={!!bBusy||seats<=0||st==="past_due"} aria-label="Remove one extra technician seat" onClick={()=>setSeats(seats-1)} style={{ ...ghost, padding:"6px 14px", opacity:(bBusy||seats<=0)?.5:1 }}>−</button>
            <span style={{ fontFamily:FM, fontSize:18, color:P.frost, minWidth:28, textAlign:"center" }}>{bBusy==="seats"?"…":seats}</span>
            <button disabled={!!bBusy||seats>=25||st==="past_due"} aria-label="Add one extra technician seat" onClick={()=>setSeats(seats+1)} style={{ ...ghost, padding:"6px 14px", opacity:bBusy?.5:1 }}>+</button>
          </div>
        </div>}
        {live && !!cur && ["active","trialing"].includes(st) && !profile?.parent_id && <div style={{ ...card, padding:15, marginTop:14 }}>
          <div style={{ fontFamily:F, fontWeight:600, fontSize:15, color:P.frost }}>More AI</div>
          <div style={{ fontSize:12.5, color:P.dim, margin:"4px 0 10px" }}>${TOPUP_PRICE} plus tax where required, one time, not a subscription. Adds about {TOPUP_ANSWERS} more answers for your whole team (an estimate: longer questions use more). Non-refundable. It's used after your monthly allowance runs out and it doesn't reset.{credit>0?` Left now: about ${Math.round(credit/22000)} answers.`:""}</div>
          <button disabled={!!bBusy} onClick={()=>toStripe("topup","topup")} style={{ ...ghost, opacity:bBusy?.6:1 }}>{bBusy==="topup"?"Opening checkout…":`Add AI · $${TOPUP_PRICE}`}</button>
        </div>}
        {!comped && <div style={{ ...card, padding:14, marginTop:14 }}>
          <Lab>Have a promo code?</Lab>
          <div style={{ display:"flex", gap:8 }}>
            <input style={inp} value={promoCode} onChange={e=>setPromoCode(e.target.value)} placeholder="PD-XXXX-XXXX" autoCapitalize="characters" autoCorrect="off"/>
            <button disabled={promoBusy||promoCode.trim().length<4} onClick={async()=>{ setPromoBusy(true); setPlanMsg(""); const { error }=await supabase.rpc("redeem_code",{ p_code:promoCode }); if(error){ setPlanMsg(error.message); setPromoBusy(false); return; } setPromoCode(""); await refreshProfile?.(); await reload(); setPromoBusy(false); back(); }} style={{ ...primary, whiteSpace:"nowrap", opacity:(promoBusy||promoCode.trim().length<4)?.5:1 }}>{promoBusy?"Checking…":"Apply"}</button>
          </div>
        </div>}
        {live && <div style={{ fontSize:11.5, color:P.pewter, marginTop:12 }}>Prices are in US dollars, plus tax where required. Payments are handled by Stripe, and we never see your full card number. To cancel, tap Cancel subscription above. <a href="/terms.html" target="_blank" rel="noopener" style={{ color:P.dim }}>Terms</a> · <a href="/refunds.html" target="_blank" rel="noopener" style={{ color:P.dim }}>Refunds and cancellation</a></div>}
        {planMsg && <div role="status" style={{ color:/^(Switched|Your change|Your subscription)/.test(planMsg)?P.cyan:P.crit, fontSize:13, marginTop:12 }}>{planMsg}</div>}
      </Wrap>
    );
  };

  const Team = () => {
    const me=profile; const pl=planById(me?.plan);
    const canSup=me?.role==="contractor", canTech=me?.role==="contractor"||me?.role==="supervisor";
    const countStores=id=>stores.filter(x=>x.ownerId===id).length;
    const link=c=>`${window.location.origin}/?invite=${c}`;
    const make=async(role)=>{
      setInvMsg(""); setInvBusy(role); setCopied(false);
      try{ const code=await createInvite(role,invLabel,role==="technician"&&invUnder?invUnder:null); setFreshInvite({ code, role }); setInvEmail(""); setInvPhone(""); setInvSendMsg(""); setInvLabel(""); setInvites(await loadInvites()); }
      catch(e){ setInvMsg(e.message||"Couldn't create the invite."); }
      setInvBusy("");
    };
    const byId=Object.fromEntries(team.map(m=>[m.id,m]));
    const pend=invites.filter(i=>!i.used&&!i.expired);
    const childrenOf=id=>team.filter(m=>m.parent_id===id);
    const pendingOf=id=>pend.filter(i=>{ const inv=i.inviterId||me.id; const u=i.underId&&byId[i.underId]&&byId[i.underId].parent_id===inv?i.underId:inv; return u===id; });
    const roots=team.filter(m=>!m.parent_id||!byId[m.parent_id]);
    const chip=(txt,col)=><span style={{ fontSize:11, fontFamily:F, letterSpacing:.8, color:col, border:`1px solid ${col}66`, background:col+"14", borderRadius:RB, padding:"1px 8px" }}>{txt}</span>;
    const bubble=m=>{ const n=countStores(m.id); const col=PLAN_COLORS[m.role]||P.cyan; return (
      <div {...tap(()=>go({screen:"member",memberId:m.id}))} className="glow" style={{ ...card, width:136, minHeight:128, padding:"12px 8px 10px", display:"flex", flexDirection:"column", alignItems:"center", gap:5, cursor:"pointer", textAlign:"center", borderTop:`3px solid ${col}`, boxShadow:m.id===me.id?`0 0 0 1px ${col}77`:undefined }}>
        <div style={{ width:40, height:40, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontFamily:F, fontWeight:600, fontSize:13, color:P.bg0, background:`linear-gradient(135deg, ${col}, ${P.pink})` }}>{m.username.slice(0,2).toUpperCase()}</div>
        <div style={{ fontFamily:F, fontWeight:600, color:P.frost, fontSize:13.5, wordBreak:"break-word" }}>{m.username}{m.id===me.id?" (you)":""}</div>
        <div style={{ fontSize:11.5, color:P.dim }}>{ROLE_LABEL[m.role]||"Member"}{(m.relation==="me"||m.relation==="below")?` · ${n} location${n===1?"":"s"}`:""}</div>
        <div style={{ flex:1 }}/>{chip("ACTIVE",P.green)}
      </div>); };
    const pendingBubble=i=>(
      <div key={i.id} style={{ width:136, minHeight:128, padding:"12px 8px 10px", display:"flex", flexDirection:"column", alignItems:"center", gap:5, textAlign:"center", background:"transparent", border:`1px dashed ${P.lineLt}`, borderRadius:R }}>
        <div style={{ width:40, height:40, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontFamily:F, fontWeight:600, fontSize:15, color:P.dim, border:`1px dashed ${P.lineLt}` }}>?</div>
        <div style={{ fontFamily:F, fontWeight:600, color:P.frost, fontSize:13.5, wordBreak:"break-word" }}>{i.label||"Invited"}</div>
        <div style={{ fontSize:11.5, color:P.dim }}>{ROLE_LABEL[i.role]}</div>
        {i.sentTo && <div style={{ fontSize:11, color:P.pewter, wordBreak:"break-all" }}>Sent to {i.sentTo}</div>}
        <div style={{ flex:1 }}/>{chip("PENDING",P.amber)}
        <button onClick={async()=>{ try{ await revokeInvite(i.code); setInvites(await loadInvites()); }catch(e){} }} style={{ background:"none", border:"none", color:P.dim, fontSize:11, cursor:"pointer", textDecoration:"underline", fontFamily:F }}>Cancel invite</button>
      </div>);
    const tree=(m)=>{ const kids=childrenOf(m.id); const pn=pendingOf(m.id); return (
      <div key={m.id} style={{ display:"flex", flexDirection:"column", alignItems:"flex-start" }}>
        {bubble(m)}
        {(kids.length>0||pn.length>0) && <div style={{ marginLeft:20, marginTop:8, paddingLeft:14, borderLeft:`2px solid ${P.lineLt}`, display:"flex", flexWrap:"wrap", gap:10, alignItems:"flex-start" }}>
          {kids.map(tree)}{pn.map(pendingBubble)}
        </div>}
      </div>); };
    return (
      <Wrap>
        <Crumb path={["Team"]} onBack={back}/>
        <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, color:P.frost, marginBottom:4 }}>Team</div>
        <div style={{ fontSize:12.5, color:P.dim, marginBottom:14 }}>{(canSup||canTech)?(me?.role==="contractor"?"Your supervisors and technicians, and the locations they maintain.":"Your technicians and the locations they maintain.")+(pl?` Your package: ${pl.seats}.`:""):"The people above you and the technicians beside you. You can see names and roles only."}</div>
        {joinReqs.length>0 && <>
          <div role="heading" aria-level={2} style={head}>JOIN REQUESTS · {joinReqs.length}</div>
          {joinReqs.map(r=>{ const ovr=(r.over||[]); const busy=joinBusy===r.id; const lab={ locations:"locations", circuits:"circuits", supervisors:"supervisor seats", technicians:"technician seats" };
            const run=async(fn,done)=>{ setJoinBusy(r.id); setJoinMsg(""); try{ await fn(); if(done) setJoinMsg(done); }catch(e){ setJoinMsg(e.message||"Something went wrong."); } await loadReqs(); setJoinBusy(""); };
            return <div key={r.id} style={{ ...card, padding:15, marginBottom:12, borderLeft:`4px solid ${P.amber}` }}>
              <div style={{ fontFamily:F, fontWeight:600, color:P.frost, fontSize:15 }}>{r.applicant} wants to join as a {ROLE_LABEL[r.role]?.toLowerCase()||r.role}</div>
              <div style={{ fontSize:12.5, color:P.dim, margin:"4px 0 10px" }}>Brings {r.mine?.locations||0} location{(r.mine?.locations||0)===1?"":"s"} · {r.mine?.circuits||0} circuits{(r.mine?.technicians||0)>0?` · ${r.mine.technicians} technician${r.mine.technicians===1?"":"s"}`:""}. Their own package ends when they join.</div>
              {ovr.length>0 && <div style={{ background:"#1B1238", border:`1px solid ${P.amber}55`, borderRadius:RB, padding:"10px 12px", fontSize:13, color:P.txt, marginBottom:10 }}>
                <div style={{ color:P.amber, fontFamily:F, fontSize:11, letterSpacing:1, marginBottom:4 }}>YOUR PACKAGE IS FULL</div>
                {ovr.map(o=><div key={o.what}>{o.need} {lab[o.what]||o.what} needed · your package has {o.limit}</div>)}
                <div style={{ color:P.dim, fontSize:12, marginTop:6 }}>Free up room or add space, then tap Check again and they join.</div>
              </div>}
              <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                {ovr.some(o=>o.what==="technicians"||o.what==="supervisors") && <button disabled={busy} onClick={()=>{ setJoinMsg("Open a person below and tap Remove from team. Then come back and tap Check again."); try{ document.getElementById("team-tree")?.scrollIntoView({ behavior:"smooth" }); }catch(e){} }} style={ghost}>Remove people</button>}
                {ovr.length>0 && !r.space_requested && <button disabled={busy} onClick={()=>run(()=>requestSpace(r.id),"Got it. Extra space is added by hand while we're in beta, and you'll be set up shortly. Tap Check again once it's added.")} style={primary}>Add space</button>}
                {ovr.length>0 && r.space_requested && <span style={badge(P.cyan)}>SPACE REQUESTED</span>}
                <button disabled={busy} onClick={()=>run(async()=>{ const c=await checkJoinRequest(r.id); if(c.status==="joined"){ await reload(); setJoinMsg(`${r.applicant} is on your team now.`); } else if(c.status==="blocked") setJoinMsg(c.message||"They can't join right now."); else setJoinMsg("Still no room. Remove people or add space first."); })} style={ghost}>{busy?"Checking…":"Check again"}</button>
                <button disabled={busy} onClick={()=>run(()=>declineJoinRequest(r.id),"Request declined.")} style={{ background:"none", border:"none", color:P.dim, fontSize:12, cursor:"pointer", textDecoration:"underline", fontFamily:F }}>Decline</button>
              </div>
            </div>; })}
        </>}
        {joinMsg && <div role="status" style={{ fontSize:13, color:P.cyan, marginBottom:12 }}>{joinMsg}</div>}
        <div id="team-tree" style={{ display:"flex", flexDirection:"column", gap:12, marginBottom:6 }}>{roots.map(tree)}</div>
        {(canSup||canTech) && <><div role="heading" aria-level={2} style={{ ...head, marginTop:18 }}>INVITE SOMEONE</div>
        <div style={{ ...card, padding:15, marginBottom:14 }}>
          <Lab>Who is this for? (optional)</Lab>
          <input style={inp} value={invLabel} onChange={e=>setInvLabel(e.target.value)} placeholder="e.g. Johnny Appleseed"/>
          {me?.role==="contractor" && team.some(x=>x.relation==="below"&&x.role==="supervisor") && <div style={{ marginTop:12 }}>
            <Lab>A technician reports to</Lab>
            <select style={{ ...inp, appearance:"auto" }} value={invUnder} onChange={e=>setInvUnder(e.target.value)}><option value="" style={OPT}>Me</option>{team.filter(x=>x.relation==="below"&&x.role==="supervisor").map(x=><option key={x.id} value={x.id} style={OPT}>{x.username}</option>)}</select>
          </div>}
          <div style={{ display:"flex", gap:9, marginTop:12, flexWrap:"wrap" }}>
            {canTech && <button disabled={!!invBusy} onClick={()=>make("technician")} style={{ ...primary, opacity:invBusy?.6:1 }}>{invBusy==="technician"?"Creating…":"+ Invite technician"}</button>}
            {canSup && <button disabled={!!invBusy} onClick={()=>make("supervisor")} style={{ ...ghost, opacity:invBusy?.6:1 }}>{invBusy==="supervisor"?"Creating…":"+ Invite supervisor"}</button>}
          </div>
          {invMsg && <div role="alert" style={{ color:P.crit, fontSize:13, marginTop:10 }}>{invMsg}</div>}
          {freshInvite && (()=>{ const L=link(freshInvite.code);
            const msg=`${profile?.username||"Your teammate"} invited you to Pumpdown Refrigeration. Create your account here: ${L}`;
            const phone=invPhone.replace(/[^\d+]/g,"");
            const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent||"");
            const smsHref=`sms:${phone}${ios?"&":"?"}body=${encodeURIComponent(msg)}`;
            const sendMail=async()=>{ setInvSend("email"); setInvSendMsg(""); const r=await sendInviteEmail(freshInvite.code,invEmail); setInvSend(""); if(r.ok){ setInvSendMsg(`Sent to ${invEmail.trim()} ✓`); setInvEmail(""); try{ setInvites(await loadInvites()); }catch(e){} } else setInvSendMsg(r.message); };
            return <div style={{ marginTop:14, padding:12, background:"#0A0818", border:`1px solid ${P.cyan}55`, borderRadius:RB }}>
              <div style={{ fontSize:12, color:P.dim, marginBottom:10 }}>Invite ready for your new {freshInvite.role}. The link works once and expires in 7 days. Send it however you like:</div>
              <Lab>Email it</Lab>
              <div style={{ display:"flex", gap:8, marginBottom:10 }}>
                <input style={inp} type="email" inputMode="email" autoCapitalize="none" value={invEmail} onChange={e=>{ setInvEmail(e.target.value); setInvSendMsg(""); }} placeholder="name@example.com"/>
                <button disabled={invSend==="email"||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(invEmail.trim())} onClick={sendMail} style={{ ...primary, whiteSpace:"nowrap", opacity:(invSend==="email"||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(invEmail.trim()))?.5:1 }}>{invSend==="email"?"Sending…":"Send"}</button>
              </div>
              <Lab>Text it</Lab>
              <div style={{ display:"flex", gap:8, marginBottom:10 }}>
                <input style={inp} type="tel" inputMode="tel" value={invPhone} onChange={e=>setInvPhone(e.target.value)} placeholder="Phone number (optional)"/>
                <a href={smsHref} style={{ ...primary, textDecoration:"none", whiteSpace:"nowrap", display:"inline-flex", alignItems:"center" }}>Open texts</a>
              </div>
              {invSendMsg && <div role="status" style={{ fontSize:12.5, color:invSendMsg.startsWith("Sent")?P.green:P.amber, marginBottom:10 }}>{invSendMsg}</div>}
              <div style={{ fontFamily:FM, fontSize:12, color:P.cyan, wordBreak:"break-all", marginBottom:8 }}>{L}</div>
              <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                <button onClick={async()=>{ try{ await navigator.clipboard.writeText(L); setCopied(true); }catch(e){ setCopied(false); } }} style={seg(true)}>{copied?"Copied ✓":"Copy link"}</button>
                {typeof navigator!=="undefined" && navigator.share && <button onClick={()=>{ navigator.share({ title:"Pumpdown Refrigeration invite", text:msg, url:L }).catch(()=>{}); }} style={seg(false)}>Share…</button>}
              </div>
            </div>; })()}
        </div></>}
        {me?.parent_id && <div style={{ marginTop:22, paddingTop:14, borderTop:`1px solid ${P.line}` }}>
          <button onClick={()=>{ setLeaveMsg(""); go({screen:"leave"}); }} style={{ background:"none", border:"none", color:P.dim, fontSize:13, cursor:"pointer", textDecoration:"underline", fontFamily:F }}>Leave this team</button>
        </div>}
      </Wrap>
    );
  };

  const Member = () => {
    const m=team.find(x=>x.id===node.memberId); if(!m) return <Wrap><Crumb path={["Team"]} onBack={back}/><div style={{ color:P.dim }}>Member not found.</div></Wrap>;
    const theirs=stores.filter(x=>x.ownerId===m.id);
    const kids=team.filter(x=>x.parent_id===m.id&&x.relation!=="above");
    return (
      <Wrap>
        <Crumb path={["Team",m.username]} onBack={back}/>
        <div style={{ ...card, padding:15, marginBottom:14 }}>
          <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, color:P.frost }}>{m.username}</div>
          <div style={{ fontSize:12.5, color:P.dim, marginTop:3 }}>{ROLE_LABEL[m.role]||"Member"}{m.relation==="me"?" · you":""}</div>
        </div>
        {kids.length>0 && <><div role="heading" aria-level={2} style={head}>REPORTS TO {m.username.toUpperCase()}</div>
          {kids.map(k=><div key={k.id} {...tap(()=>go({screen:"member",memberId:k.id}))} className="glow" style={{ ...card, padding:"11px 13px", marginBottom:8, cursor:"pointer", display:"flex", justifyContent:"space-between" }}><span style={{ color:P.frost }}>{k.username} <span style={{ color:P.dim, fontSize:12 }}>· {ROLE_LABEL[k.role]}</span></span><span style={{ color:P.dim }}>›</span></div>)}</>}
        {profile?.role==="contractor" && m.relation==="below" && m.role==="technician" && (()=>{
          const opts=[{ id:profile.id, name:"Me" }, ...team.filter(x=>x.relation==="below"&&x.role==="supervisor").map(x=>({ id:x.id, name:x.username }))].filter(o=>o.id!==m.parent_id);
          if(!opts.length) return null;
          const pick=moveTo&&opts.some(o=>o.id===moveTo)?moveTo:opts[0].id;
          return <div style={{ ...card, padding:14, marginBottom:14 }}>
            <Lab>Reports to {team.find(x=>x.id===m.parent_id)?.id===profile.id?"you":(team.find(x=>x.id===m.parent_id)?.username||"")}. Move under</Lab>
            <div style={{ display:"flex", gap:8 }}>
              <select style={{ ...inp, appearance:"auto" }} value={pick} onChange={e=>setMoveTo(e.target.value)}>{opts.map(o=><option key={o.id} value={o.id} style={OPT}>{o.name}</option>)}</select>
              <button disabled={moveBusy} onClick={async()=>{ setMoveBusy(true); setMoveMsg(""); try{ await moveMember(m.id,pick); await reload(); setMoveMsg("Moved."); }catch(e){ setMoveMsg(e.message||"Couldn't move them."); } setMoveBusy(false); }} style={{ ...primary, whiteSpace:"nowrap", opacity:moveBusy?.6:1 }}>{moveBusy?"Moving…":"Move"}</button>
            </div>
            {moveMsg && <div style={{ fontSize:13, color:moveMsg==="Moved."?P.cyan:P.crit, marginTop:8 }}>{moveMsg}</div>}
          </div>; })()}
        {m.relation==="below" && m.id!==profile?.id && <div style={{ marginBottom:14 }}>
          {!removeAsk ? <button onClick={()=>{ setRemoveAsk(true); setLeaveMsg(""); }} style={{ background:"none", border:"none", color:P.dim, fontSize:12.5, cursor:"pointer", textDecoration:"underline", fontFamily:F }}>Remove from team</button> :
          <div style={{ ...card, padding:14, borderLeft:`4px solid ${P.crit}` }}>
            <div style={{ fontFamily:F, fontWeight:600, color:P.frost, marginBottom:6 }}>Remove {m.username}?</div>
            <div style={{ fontSize:12.5, color:P.dim, marginBottom:12 }}>They go back to their own account and pick a package again.{m.role==="supervisor"?" Their technicians stay on your team and now report to you.":""} Choose what happens to their locations:</div>
            <div style={{ display:"grid", gap:8 }}>
              <button disabled={leaveBusy} onClick={async()=>{ setLeaveBusy(true); setLeaveMsg(""); try{ await removeMember(m.id,true); await reload(); setRemoveAsk(false); back(); }catch(e){ setLeaveMsg(e.message||"Couldn't remove them."); } setLeaveBusy(false); }} style={ghost}>Remove, and keep their locations here</button>
              <button disabled={leaveBusy} onClick={async()=>{ setLeaveBusy(true); setLeaveMsg(""); try{ await removeMember(m.id,false); await reload(); setRemoveAsk(false); back(); }catch(e){ setLeaveMsg(e.message||"Couldn't remove them."); } setLeaveBusy(false); }} style={ghost}>Remove, and they take their locations</button>
              <button onClick={()=>setRemoveAsk(false)} style={{ background:"none", border:"none", color:P.dim, fontSize:12.5, cursor:"pointer", fontFamily:F }}>Cancel</button>
            </div>
            {leaveMsg && <div style={{ color:P.crit, fontSize:13, marginTop:10 }}>{leaveMsg}</div>}
          </div>}
        </div>}
        {!(m.relation==="me"||m.relation==="below") && <div style={{ ...card, padding:"14px 16px", color:P.dim, fontSize:13 }}>Read only. You can see this person's name and role. Their locations aren't shared with you.</div>}
        {(m.relation==="me"||m.relation==="below") && <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
          <div role="heading" aria-level={2} style={head}>LOCATIONS · {theirs.length}</div>
          <button onClick={()=>go({screen:"addloc",ownerId:m.id})} style={{ ...primary, padding:"6px 13px", marginBottom:8 }}>+ Add location</button>
        </div>}
        {(m.relation==="me"||m.relation==="below") && theirs.length===0 && <div style={{ ...card, padding:"20px 16px", textAlign:"center", color:P.dim, fontSize:13 }}>No locations yet.</div>}
        <div style={{ display:"grid", gap:10 }}>
          {(m.relation==="me"||m.relation==="below") && theirs.map(s=>{ const f=flags(s); return <div key={s.id} {...tap(()=>go({screen:"store",storeId:s.id}))} className="glow" style={{ ...card, padding:"12px 14px", cursor:"pointer", borderLeft:`4px solid ${f.crit?P.crit:f.warn?P.amber:P.green}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}><span style={{ fontFamily:F, fontWeight:600, color:P.frost }}>{s.name} <span style={{ color:P.dim, fontSize:12 }}>{s.number}</span></span><span style={{ fontSize:12, color:P.dim }}>{f.crit?`${f.crit} today`:f.warn?`${f.warn} watch`:"nominal"}</span></div>; })}
        </div>
      </Wrap>
    );
  };

  const Leave = () => {
    const boss=team.find(x=>x.id===profile?.parent_id);
    return (
      <Wrap>
        <Crumb path={["Leave team"]} onBack={back}/>
        <div style={{ ...card, padding:16 }}>
          <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:18, color:P.frost, marginBottom:8 }}>Leave {boss?`${boss.username}'s`:"this"} team?</div>
          <div style={{ fontSize:13.5, color:P.txt, lineHeight:1.55, marginBottom:12 }}>
            <div>• You go back to your own account and keep the locations you added.</div>
            <div>• {boss?boss.username:"Your team"} can no longer see them.</div>
            <div>• You'll choose your own package. If you haven't used your free trial yet, it starts then.</div>
            <div>• Anyone who reports to you stays with you.</div>
          </div>
          <div style={{ display:"flex", gap:9, flexWrap:"wrap" }}>
            <button disabled={leaveBusy} onClick={async()=>{ setLeaveBusy(true); setLeaveMsg(""); try{ await leaveTeam(); await refreshProfile?.(); window.location.reload(); }catch(e){ setLeaveMsg(e.message||"Couldn't leave the team."); setLeaveBusy(false); } }} style={{ ...primary, opacity:leaveBusy?.6:1 }}>{leaveBusy?"Leaving…":"Leave team"}</button>
            <button onClick={back} style={ghost}>Stay</button>
          </div>
          {leaveMsg && <div style={{ color:P.crit, fontSize:13, marginTop:10 }}>{leaveMsg}</div>}
        </div>
      </Wrap>
    );
  };

  const PtScreen = () => (<Wrap><Crumb path={["Tools","Superheat & PT"]} onBack={back}/><PTTool key={node.fluid||"x"} initialFluid={node.fluid||null}/></Wrap>);
  const UnitsPage = () => (<Wrap><Crumb path={["Tools","Units"]} onBack={back}/><UnitsScreen/></Wrap>);
  const AlarmScreen = () => (<Wrap><Crumb path={["Tools","Alarm decoder"]} onBack={back}/><AlarmDecoder/></Wrap>);
  const Activity = () => (
    <Wrap>
      <Crumb path={["Activity"]} onBack={back}/>
      <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, color:P.frost, marginBottom:4 }}>Activity</div>
      <div style={{ fontSize:12.5, color:P.dim, marginBottom:14 }}>Every change made to your locations, by you or your team. This log can't be edited.</div>
      <div style={{ ...card, padding:"6px 14px" }}>
        {audit.length===0 && <div style={{ fontSize:12.5, color:P.pewter, padding:"10px 0" }}>Nothing logged yet.</div>}
        {audit.map(a=>(
          <div key={a.id} style={{ padding:"9px 0", borderBottom:`1px solid ${P.line}` }}>
            <div style={{ fontSize:13, color:P.frost }}>{a.summary}</div>
            <div style={{ fontSize:11.5, color:P.dim, marginTop:2 }}>{nameOf(a.actorId)} · {fmtAt(a.at)}{stores.find(x=>x.id===a.storeId)?` · ${stores.find(x=>x.id===a.storeId).name}`:""}</div>
          </div>))}
      </div>
    </Wrap>
  );

  const Rack = () => (
    <Wrap>
      <Crumb path={[aStore.name, aRack.name]} onBack={back} right={<button onClick={()=>{ setRackRef(aRack.refrigerant||rackRefrig(aRack)||""); setRackEdit(v=>!v); }} style={seg(rackEdit,P.magenta)}>{rackEdit?"Close":"Edit"}</button>}/>
      <div style={{ ...card, padding:15, marginBottom:14 }}>
        <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:19, color:P.frost, letterSpacing:.5 }}>{aRack.name}</div>
        <div style={{ fontSize:12.5, color:P.dim, marginTop:3 }}>{rackRefrig(aRack)?<>Refrigerant: <span style={{ color:P.frost }}>{rackRefrig(aRack)}</span></>:<span style={{ color:P.amber }}>Refrigerant not set. Tap Edit to choose it.</span>}</div>
        {rackEdit && <div style={{ marginTop:12, display:"grid", gap:10 }}>
          <div><Lab>Refrigerant in this rack</Lab>
            <select style={{ ...inp, appearance:"auto" }} value={rackRef} onChange={e=>setRackRef(e.target.value)}>
              <option value="" style={OPT}>Not set</option>
              {REFRIGERANTS.map(r=><option key={r} value={r} style={OPT}>{r==="R-744"?"R-744 (CO2)":r}</option>)}
            </select>
            <div style={{ fontSize:11, color:P.pewter, marginTop:4 }}>Set it per rack, since a location can run more than one. It shows on the location page and the assistant uses it for pressure math.</div></div>
          <div style={{ display:"flex", gap:9 }}><button onClick={()=>setRackEdit(false)} style={{ ...ghost, flex:1 }}>Cancel</button><button disabled={saveBusy} onClick={async()=>{ setSaveBusy(true); try{ await updateRack(aRack.dbId,{ refrigerant:rackRef }); setRackEdit(false); await reload(); }catch(e){ alert(e.message||"Couldn't save."); } setSaveBusy(false); }} style={{ ...primary, flex:2, opacity:saveBusy?.6:1 }}>{saveBusy?"Saving…":"Save"}</button></div>
        </div>}
        {aRack.systems.length>0 && <div style={{ fontSize:12.5, color:P.dim, marginTop:3 }}>Controls {aRack.systems.join(" · ")}</div>}
        <div style={{ display:"flex", gap:8, marginTop:12, flexWrap:"wrap" }}>
          {aRack.comps.map(cp=>(
            <div key={cp.n} style={{ flex:"1 1 90px", background:"#0A0818", border:`1px solid ${(cp.on?P.green:P.crit)}55`, borderRadius:RB, padding:"10px 12px", textAlign:"center" }}>
              <div style={{ fontFamily:FM, fontWeight:700, fontSize:16, color:cp.on?P.green:P.crit }}>{cp.on?"RUNNING":"DOWN"}</div>
              <div style={{ fontSize:11, color:P.dim, fontFamily:F, letterSpacing:1, marginTop:3 }}>COMPRESSOR {cp.n}</div>
            </div>
          ))}
        </div>
        {aRack.comps.some(c=>!c.on) && <div style={{ marginTop:10, fontSize:12.5, color:P.amber }}>Compressor {aRack.comps.filter(c=>!c.on).map(c=>c.n).join(", ")} down — combined capacity reduced on {aRack.systems.join(" / ")}.</div>}
      </div>
      {(()=>{ const bySys={}; aRack.cases.forEach(c=>{ (bySys[c.sys] ||= []).push(c); });
        return Object.keys(bySys).sort().map(sysKey=>(
          <div key={sysKey}>
            <div role="heading" aria-level={2} style={head}>{sysLabel(aRack.id,sysKey)}</div>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))", gap:11, marginBottom:6 }}>
              {bySys[sysKey].map(c=>(
                <div key={c.id} {...tap(()=>go({screen:"case",storeId:aStore.id,rackId:aRack.id,caseId:c.id}))} className="glow" style={{ ...card, borderLeft:`3px solid ${sCol(c.status)}`, padding:13, cursor:"pointer" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}><span style={{ fontFamily:F, fontWeight:600, fontSize:14, color:P.frost, letterSpacing:.5 }}>{c.id} {c.name}</span><Dot s={c.status}/></div>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-end", marginTop:8 }}>
                    <div><div style={{ fontSize:11, color:P.pewter, fontFamily:F, letterSpacing:1.2 }}>ACTUAL</div><span style={{ fontFamily:FM, fontSize:22, fontWeight:700, color:sCol(c.status) }}>{tx(c.cur)}</span></div>
                    <div style={{ textAlign:"right" }}><div style={{ fontSize:11, color:P.pewter, fontFamily:F, letterSpacing:1.2 }}>TARGET{c.defrost==="On"?" · DEFROST":""}</div><span style={{ fontFamily:FM, fontSize:15, color:P.dim }}>{tx(c.target)}</span></div>
                  </div>
                </div>
              ))}
            </div>
          </div>)); })()}
    </Wrap>
  );

  const Case = () => {
    const mates=aRack.cases.filter(c=>c.id!==aCase.id);
    const MATE_COLORS=["#38BDF8","#F472B6","#FBBF24","#34D399","#A78BFA","#FB923C","#22D3EE","#E879F9"];
    const mateColor=id=>MATE_COLORS[Math.max(0,mates.findIndex(m=>m.id===id))%MATE_COLORS.length];
    const picked=mates.filter(m=>matePick.includes(m.id));
    const vals=[]; caseData.forEach(r=>Object.keys(r).forEach(k=>{ if(k!=="t"&&Number.isFinite(r[k])) vals.push(r[k]); }));
    const tg=tempOut(Number(aCase.target),units.temp), k=diffOut(1,units.temp), warnAt=tg+2*k, critAt=tg+6*k;   // graph is drawn in the unit shown; the +2°F / +6°F limits don't move
    const lo=Math.floor(Math.min(...vals,tg)-(zoom?2:3)*k), hi=Math.ceil(Math.max(...vals,tg+(zoom?3:8)*k)+2*k);
    const ownColor=picked.length?P.frost:"url(#lg)";
    return (
      <Wrap>
        <Crumb path={[aStore.name, `Rack ${aRack.id}`, sysLabel(aRack.id,aCase.sys), `${aCase.id}`]} onBack={back} right={unitTab==="overview"?editToggle():null}/>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", flexWrap:"wrap", gap:14, marginBottom:14 }}>
          <div><div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:23, letterSpacing:1, color:P.frost }}>{aCase.id} · {aCase.name}</div>
            <div style={{ fontSize:12.5, color:P.dim, marginTop:3 }}>{aStore.name} · Rack {aRack.id} · {sysLabel(aRack.id,aCase.sys)}{aCase.model?` · ${aCase.model}`:""}</div></div>
          <div style={{ display:"flex", gap:18, alignItems:"flex-end" }}>
            <div style={{ textAlign:"right" }}><div style={{ fontFamily:FM, fontSize:36, fontWeight:700, color:sCol(aCase.status), lineHeight:1, letterSpacing:-1, textShadow:`0 0 18px ${sCol(aCase.status)}66` }}>{tx(aCase.cur)}</div>
              <div style={{ fontSize:11, color:P.dim, fontFamily:F, letterSpacing:1, marginTop:6 }}>ACTUAL</div></div>
            <div style={{ textAlign:"right" }}><div style={{ fontFamily:FM, fontSize:21, fontWeight:700, color:P.txt }}>{tx(aCase.target)}</div><div style={{ fontSize:11, color:P.dim, fontFamily:F, letterSpacing:1, marginTop:6 }}>TARGET{aCase.defrost==="On"?" · IN DEFROST":""}</div></div>
          </div>
        </div>
        {unitTabBar()}
        {unitTab==="overview" && <>
          <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center", marginBottom:10 }}>
            {Object.keys(RANGES).map(rk=><button key={rk} onClick={()=>{ setRange(rk); setZoom(null); }} aria-pressed={range===rk} style={seg(range===rk)}>{rk}</button>)}
            {zoom&&<button onClick={()=>setZoom(null)} style={seg(true,P.cyan)} data-testid="reset-zoom">Reset zoom</button>}
            <div style={{ flex:1 }}/><button onClick={()=>setCompare(c=>!c)} aria-expanded={compare} style={seg(compare,P.magenta)}>Compare rack-mates{picked.length?` · ${picked.length}`:""}</button>
          </div>
          {lastRead>0 && <div data-testid="last-update" style={{ fontSize:11.5, color:P.crit, margin:"0 2px 8px" }}>Last update: {new Date(lastRead).toLocaleString([], { month:"short", day:"numeric", ...(new Date(lastRead).getFullYear()!==new Date().getFullYear()?{ year:"numeric" }:{}), hour:"numeric", minute:"2-digit" })}</div>}
          {compare && <div style={{ ...card, padding:"11px 12px", marginBottom:10 }}>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:8 }}>
              <span style={{ fontFamily:F, fontSize:11, letterSpacing:1.2, color:P.dim }}>PICK WHICH TO SHOW</span><div style={{ flex:1 }}/>
              <button onClick={()=>setMatePick(mates.map(m=>m.id))} style={seg(false)}>All</button>
              <button onClick={()=>setMatePick([])} style={seg(false)}>None</button>
            </div>
            {mates.length===0 && <div style={{ fontSize:12.5, color:P.dim }}>No other cases on this rack.</div>}
            <div style={{ display:"flex", gap:7, flexWrap:"wrap" }}>
              {mates.map(m=>{ const on=matePick.includes(m.id); const col=mateColor(m.id); return (
                <button key={m.id} onClick={()=>setMatePick(l=>on?l.filter(x=>x!==m.id):[...l,m.id])} aria-pressed={on} style={{ background:on?col+"22":"transparent", border:`1px solid ${on?col:P.line}`, color:on?P.frost:P.dim, borderRadius:RB, padding:"5px 10px", cursor:"pointer", fontFamily:F, fontSize:12 }}>
                  <span style={{ color:col }}>●</span> {m.id} <span style={{ color:P.dim }}>{m.name}</span>
                </button>); })}
            </div>
          </div>}
          <div style={{ ...card, padding:"14px 8px 8px", marginBottom:14 }}>
            <div data-testid="case-chart" role="img" aria-label={`Temperature graph for ${aCase.id} ${aCase.name}, ${range.toLowerCase()} view. ${caseData.length?`${caseData.length} readings.`:"No readings in this range."} Latest ${tx(aCase.cur)}, setpoint ${tx(aCase.target)}, status ${aCase.status==="crit"?"critical":aCase.status==="warn"?"warning":"in range"}.`} onPointerDown={zDown} onPointerMove={zMove} onPointerUp={zUp} onPointerCancel={zCancel} onDoubleClick={()=>setZoom(null)} style={{ touchAction:"pan-y", userSelect:"none", WebkitUserSelect:"none", cursor:"crosshair" }}>
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={caseData} margin={{ top:6, right:14, left:-8, bottom:0 }}>
                <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor={P.blue}/><stop offset="0.5" stopColor={P.violet}/><stop offset="1" stopColor={P.magenta}/></linearGradient></defs>
                <CartesianGrid stroke={P.line} strokeDasharray="3 3" vertical={false}/>
                <ReferenceArea y1={lo} y2={warnAt} fill={P.green} fillOpacity={0.07} ifOverflow="hidden"/>
                <ReferenceArea y1={warnAt} y2={critAt} fill={P.amber} fillOpacity={0.10} ifOverflow="hidden"/>
                <ReferenceArea y1={critAt} y2={hi} fill={P.crit} fillOpacity={0.12} ifOverflow="hidden"/>
                <ReferenceLine y={tg} stroke={P.dim} strokeDasharray="5 4" label={{ value:`target ${tx(aCase.target)}`, fill:P.dim, fontSize:11, position:"insideTopLeft" }}/>
                <XAxis dataKey="t" tickFormatter={fmtX} tick={{ fill:P.dim, fontSize:11, fontFamily:FM }} stroke={P.line} minTickGap={36}/>
                <YAxis tick={{ fill:P.dim, fontSize:11, fontFamily:FM }} stroke={P.line} width={34} domain={[lo,hi]} allowDataOverflow/>
                <Tooltip contentStyle={{ background:P.bg0, border:`1px solid ${P.lineLt}`, borderRadius:8, fontFamily:FM, fontSize:12 }} labelFormatter={t=>new Date(t).toLocaleString()} formatter={v=>[`${v}°${units.temp}`]}/>
                {sel&&caseData[sel.a]&&caseData[sel.b]&&<ReferenceArea x1={caseData[Math.min(sel.a,sel.b)].t} x2={caseData[Math.max(sel.a,sel.b)].t} fill={P.violet} fillOpacity={0.28} stroke={P.violet} strokeOpacity={0.6}/>}
                <Line type="monotone" dataKey={aCase.id} stroke={ownColor} strokeWidth={2.4} dot={false} isAnimationActive={false}/>
                {compare && picked.map(m=><Line key={m.id} type="monotone" dataKey={m.id} stroke={mateColor(m.id)} strokeWidth={1.4} strokeOpacity={0.8} dot={false} isAnimationActive={false}/>)}
              </LineChart>
            </ResponsiveContainer>
            </div>
            {compare && picked.length>0 && <div style={{ display:"flex", gap:14, flexWrap:"wrap", padding:"4px 10px 6px", fontSize:11, fontFamily:F }}><span style={{ color:P.frost }}>● {aCase.id}</span>{picked.map(m=><span key={m.id} style={{ color:mateColor(m.id) }}>● {m.id} {m.name}</span>)}</div>}
            <div style={{ display:"flex", gap:14, flexWrap:"wrap", padding:"2px 10px 6px", fontSize:11, fontFamily:F, color:P.dim }}><span><span style={{ color:P.green }}>■</span> in range</span><span><span style={{ color:P.amber }}>■</span> warning (over {tx(Number(aCase.target)+2)})</span><span><span style={{ color:P.crit }}>■</span> critical (over {tx(Number(aCase.target)+6)})</span><span style={{ marginLeft:"auto" }}>{zoom?"Zoomed in. Double-click or tap Reset zoom to go back.":"Drag across the graph to zoom in."}</span></div>
          </div>
          {(()=>{ const a=anOf(aCase); const old=aCase.remark&&!String(aCase.remark).startsWith("No analysis")?aCase.remark:""; return (
          <div style={{ background:P.violet+"18", border:`1px solid ${P.violet}66`, borderLeft:`3px solid ${P.violet}`, borderRadius:R, padding:"12px 15px", marginBottom:10 }}>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}><AiMark size={20}/><span style={{ fontFamily:F, fontWeight:600, fontSize:13, color:P.pink }}>Pumpdown · what the readings say</span>
              {a?.loaded && <span style={{ marginLeft:"auto", fontSize:11, letterSpacing:.9, fontFamily:F, fontWeight:700, color:tierCol(a.tier), border:`1px solid ${tierCol(a.tier)}66`, borderRadius:4, padding:"1px 6px" }}>{a.label}</span>}</div>
            {!a?.loaded ? <div style={{ fontSize:13, color:P.dim }}>History isn't loaded yet.</div> : <>
              <div style={{ fontSize:13, color:P.txt, lineHeight:1.55 }}>{a.headline}</div>
              {a.notes.map((n,i)=><div key={i} style={{ fontSize:12.5, color:P.txt, lineHeight:1.5, marginTop:6 }}>• {n}</div>)}
              {a.checks.length>0 && <div style={{ marginTop:10 }}><div style={{ fontSize:11, color:P.pewter, fontFamily:F, letterSpacing:1.2, marginBottom:4 }}>THINGS TO CHECK · general guidance, you make the call</div>{a.checks.map((x,i)=><div key={i} style={{ fontSize:12.5, color:P.txt, lineHeight:1.5, marginBottom:3 }}>{i+1}) {x}</div>)}</div>}
              {a.n>0 && <div style={{ fontSize:11, color:P.pewter, marginTop:8 }}>Based on {a.n} report{a.n===1?"":"s"} in the last 30 days. Readings taken during defrost aren't counted.</div>}
            </>}
            {old && <div style={{ fontSize:12, color:P.dim, marginTop:8 }}>Earlier note: {old}</div>}
            <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginTop:10 }}>
              <button onClick={()=>askCase(aCase.id)} style={seg(false)}>Ask Pumpdown about this case</button>
              <button onClick={()=>setSumOpen({ rackId:aRack.id, caseId:aCase.id })} style={seg(false)}>Service summary</button>
              <button onClick={()=>go({screen:"pt",fluid:matchFluid(aCase.refrig||rackRefrig(aRack))})} style={seg(false)}>Superheat & PT</button>
            </div>
          </div>); })()}
          <div style={{ background:"#0A0818", border:`1px solid ${P.line}`, borderLeft:`3px solid ${P.green}`, borderRadius:R, padding:"11px 15px", marginBottom:16 }}>
            <div style={{ fontSize:11, color:P.pewter, fontFamily:F, letterSpacing:1.2, marginBottom:3 }}>CASE SUMMARY</div>
            <div style={{ fontSize:13.5, color:P.frost, lineHeight:1.5 }}>{aCase.summary}</div>
          </div>
          <div style={{ ...card, padding:15 }}>
            {(()=>{ const ev=(k,v)=>editVals[k]!==undefined?editVals[k]:(v&&v!=="—"?v:"");
              const ro=(k,v)=><div key={k} style={{ background:"#0A0818", border:`1px solid ${P.line}`, borderRadius:RB, padding:"8px 11px" }}><div style={{ fontSize:11, color:P.pewter, fontFamily:F, letterSpacing:1, textTransform:"uppercase" }}>{k}</div><div style={{ fontSize:13.5, color:P.frost, marginTop:2 }}>{v||"—"}</div></div>;
              const ed=(k,key,v,ph)=>editMode==="edit"
                ? <div key={k}><Lab>{k}</Lab><input value={ev(key,v)} placeholder={ph||"optional"} onChange={e=>setEditVals(x=>({...x,[key]:e.target.value}))} style={inp}/></div>
                : ro(k,v);
              return <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))", gap:9 }}>
                {ed("Case model","model",aCase.model,"e.g. Hussmann D5X")}{ed("Serial","serial",aCase.serial)}{ed("Refrigerant","refrig",aCase.refrig,"e.g. R-448A")}{ed("Last PM","pmDate",aCase.pmDate,"YYYY-MM-DD")}
                {ro("Setpoint",tU(aCase.target))}{ro("Controller model",aCase.ctrlModel)}{ro("Rack / System",sysLabel(aRack.id,aCase.sys))}{ro("Defrost (last report)",aCase.defrost)}
              </div>; })()}
            {editMode==="edit" && <div style={{ display:"flex", gap:9, marginTop:14 }}><button onClick={()=>{ setEditVals({}); setEditMode("view"); }} style={{ ...ghost, flex:1 }}>Cancel</button><button onClick={async()=>{ try{ await updateCase(aCase.dbId,{ model:editVals.model??aCase.model, serial:editVals.serial??aCase.serial, refrig:editVals.refrig??aCase.refrig, pmDate:editVals.pmDate??(aCase.pmDate==="—"?"":aCase.pmDate) }); await reload(); setEditVals({}); setEditMode("view"); }catch(e){ alert(e.message||"Couldn't save."); } }} style={{ ...primary, flex:2 }}>Save</button></div>}
          </div>
        </>}
        {unitTab==="updates" && <UpdatesPanel storeId={aStore.id} kind="case" unitId={aCase.dbId} nameOf={nameOf} myId={profile.id}/>}
      </Wrap>
    );
  };

  const Rtu = () => (
    <Wrap>
      <Crumb path={[aStore.name, aRtu.name]} onBack={back} right={editToggle()}/>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:14, marginBottom:14 }}>
        <div><div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:22, letterSpacing:.5, color:P.frost }}>{aRtu.name}</div>
          <div style={{ fontSize:12.5, color:P.dim, marginTop:3 }}>{aRtu.type} · {aRtu.model} · {aRtu.location}</div></div>
        <div style={{ display:"flex", alignItems:"center", gap:8 }}><Dot s={aRtu.status}/><span style={{ fontFamily:F, fontWeight:700, fontSize:12, color:sCol(aRtu.status), letterSpacing:1 }}>{aRtu.status.toUpperCase()}</span></div>
      </div>
      {unitTabBar()}
      {unitTab==="overview" && <>
        {aRtu.note && <div style={{ background:P.amber+"14", border:`1px solid ${P.amber}55`, borderLeft:`3px solid ${P.amber}`, borderRadius:R, padding:"11px 15px", marginBottom:14, fontSize:13, color:P.frost }}>{aRtu.note}</div>}
        <div style={{ ...card, padding:15 }}>{chipsGrid([["Model",aRtu.model],["Serial",aRtu.serial],["Type",aRtu.type],["Location",aRtu.location],["Last PM",aRtu.pmDate],["Status",aRtu.status]])}
          {editMode==="edit" && <div style={{ display:"flex", gap:9, marginTop:14 }}><button onClick={()=>setEditMode("view")} style={{ ...ghost, flex:1 }}>Cancel</button><button onClick={()=>setEditMode("view")} style={{ ...primary, flex:2 }}>Save</button></div>}
        </div>
      </>}
      {unitTab==="updates" && <UpdatesPanel storeId={aStore.id} kind="rtu" unitId={aRtu.dbId} nameOf={nameOf} myId={profile.id}/>}
    </Wrap>
  );

  const Notifications = () => {
    const isA=notifTab==="alarms"; const src=isA?alarms:msgs;
    const acked=src.filter(n=>n.ack), list=ackView?acked:src.filter(n=>!n.ack);
    const unackIds=src.filter(n=>!n.ack).map(n=>n.id), listIds=list.map(n=>n.id);
    const fail=e=>{ setNotifErr(e?.message||"That didn't work. Try again."); };
    const setAck=(ids)=>{ const set=new Set(ids); if(isA) setAlarms(a=>a.map(x=>set.has(x.id)?{...x,ack:true}:x)); else setMsgs(m=>m.map(x=>set.has(x.id)?{...x,ack:true}:x)); };
    const drop=(ids)=>{ const set=new Set(ids); if(isA) setAlarms(a=>a.filter(x=>!set.has(x.id))); else setMsgs(m=>m.filter(x=>!set.has(x.id))); };
    const ackIds=async(ids)=>{ if(!ids.length) return; setNotifErr(""); try{ if(isA) await ackAlarms(ids); else await setNoteStates(ids,"ack"); setAck(ids); }catch(e){ fail(e); } };
    const delIds=async(ids)=>{ if(!ids.length) return; setNotifErr(""); try{ if(isA) await deleteAlarms(ids); else await setNoteStates(ids,"hidden"); drop(ids); }catch(e){ fail(e); } setClearAsk(false); };
    const openTarget=n=>{ if(isA){ go({screen:"case",storeId:n.storeId,rackId:n.rackId,caseId:n.caseId}); } else if(n.target){ go({ ...n.target, tab:"updates" }); if(!n.ack) ackIds([n.id]); } };
    const tabBtn=(key,label,col,count)=><button onClick={()=>{ setNotifTab(key); setAckView(false); setClearAsk(false); setNotifErr(""); }} aria-pressed={notifTab===key} style={{ ...seg(notifTab===key,col), flex:1 }}>{label} {count?`(${count})`:""}</button>;
    return (
      <Wrap>
        <Crumb path={["Notifications"]} onBack={back}/>
        <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, letterSpacing:1, color:P.frost, marginBottom:14 }}>Notifications</div>
        <div style={{ display:"flex", gap:8, marginBottom:12 }}>
          {tabBtn("alarms","Alarms",P.crit,alarms.filter(a=>!a.ack).length)}
          {tabBtn("messages","Recent notes",P.cyan,msgs.filter(m=>!m.ack).length)}
        </div>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:10 }}>
          <span style={{ fontSize:12, color:P.dim, fontFamily:F, letterSpacing:.5 }}>{ackView?"ACKNOWLEDGED":isA?"ACTIVE & UNREAD":"NEW"}</span>
          <button onClick={()=>{ setAckView(v=>!v); setClearAsk(false); }} style={seg(false)}>{ackView?"← Back":`Acknowledged (${acked.length})`}</button>
        </div>
        {list.length>0 && <div style={{ display:"flex", gap:8, marginBottom:12 }}>
          {!ackView && <button onClick={()=>ackIds(unackIds)} style={{ ...seg(false), flex:1 }}>Acknowledge all</button>}
          {!clearAsk
            ? <button onClick={()=>setClearAsk(true)} style={{ ...seg(false), flex:1 }}>{isA?"Delete all":"Clear all"}</button>
            : <button onClick={()=>delIds(listIds)} style={{ ...seg(true,P.crit), flex:1 }}>{isA?`Delete ${list.length}? Tap to confirm`:`Clear ${list.length}? Tap to confirm`}</button>}
        </div>}
        {clearAsk && <div style={{ fontSize:11.5, color:P.dim, margin:"-4px 0 10px" }}>{isA?"This permanently deletes these alarms for your whole team.":"This only clears them from your bell. The notes stay on their cases."} <button onClick={()=>setClearAsk(false)} style={{ ...linkBtn, color:P.dim }}>Cancel</button></div>}
        {notifErr && <div role="alert" style={{ color:P.crit, fontSize:13, marginBottom:10 }}>{notifErr}</div>}
        {list.map(n=>{ const col=isA?sCol(n.sev):P.cyan;
          return (
            <div key={n.id} onClick={()=>openTarget(n)} className="glow" style={{ ...card, borderLeft:`3px solid ${n.ack?P.line:col}`, opacity:n.ack?.65:1, padding:"12px 15px", marginBottom:10, cursor:"pointer" }}>
              <div style={{ display:"flex", justifyContent:"space-between", gap:8, marginBottom:4, alignItems:"center" }}>
                <span style={{ fontFamily:F, fontWeight:600, fontSize:13, color:n.ack?P.dim:col, letterSpacing:.3 }}>{isA?n.store:`${nameOf(n.authorId)} · ${n.unit}`}</span>
                <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                  {isA && <span style={{ fontSize:11, fontWeight:700, fontFamily:F, letterSpacing:.8, padding:"1px 7px", borderRadius:6, color:n.state==="active"?P.crit:P.green, background:(n.state==="active"?P.crit:P.green)+"1A", border:`1px solid ${(n.state==="active"?P.crit:P.green)}55` }}>{n.state==="active"?"ACTIVE":"CLEARED"}</span>}
                  <span style={{ fontSize:11, color:P.pewter, fontFamily:FM }}>{n.time}</span>
                </div>
              </div>
              {!isA && <div style={{ fontSize:11.5, color:P.dim, marginBottom:3 }}>{n.store}</div>}
              <div style={{ fontSize:13, color:P.txt, lineHeight:1.5, ...(isA?{}:{ display:"-webkit-box", WebkitLineClamp:3, WebkitBoxOrient:"vertical", overflow:"hidden" }) }}>{(isA?alarmText(n.text):n.text)||(n.photo?"Sent a photo":"")}{!isA&&n.photo&&n.text?"  📷":""}</div>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginTop:9, gap:8 }}>
                <button onClick={e=>{ e.stopPropagation(); openTarget(n); }} style={{ ...linkBtn, fontSize:12, color:P.cyan }}>{isA?"Open case":"Open note"}</button>
                <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                  {n.ack && <span style={{ fontSize:11, color:P.green, fontFamily:F, letterSpacing:.5 }}>Acknowledged</span>}
                  {!n.ack && <button onClick={e=>{ e.stopPropagation(); ackIds([n.id]); }} style={seg(false)}>Acknowledge</button>}
                  <button onClick={e=>{ e.stopPropagation(); delIds([n.id]); }} style={seg(false)}>{isA?"Delete":"Remove"}</button>
                </div>
              </div>
            </div>
          ); })}
        {list.length===0 && <div style={{ textAlign:"center", color:P.dim, padding:"40px 0" }}>{ackView?"Nothing acknowledged.":isA?"No active alarms from the reports you've imported.":"No new notes from your team."}</div>}
      </Wrap>
    );
  };

  const TruckStock = () => (
    <Wrap>
      <Crumb path={["Truck stock"]} onBack={back}/>
      <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, letterSpacing:1, color:P.frost, marginBottom:6 }}>Truck Stock</div>
      <div style={{ fontSize:12.5, color:P.dim, marginBottom:16 }}>What you're carrying. Update as you use and restock.</div>
      <div style={{ ...card, padding:15 }}>
        {truck.map(t=>(
          <div key={t.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"9px 0", borderTop:`1px solid ${P.line}` }}>
            <span style={{ flex:1, fontSize:13.5, color:P.frost }}>{t.part}</span>
            <div style={{ display:"flex", alignItems:"center", gap:6 }}>
              <button onClick={()=>setTruck(p=>p.map(x=>x.id===t.id?{...x,qty:Math.max(0,x.qty-1)}:x))} aria-label={`Use one ${t.part}`} style={{ ...ghost, padding:"4px 11px" }}>−</button>
              <span style={{ fontFamily:FM, fontWeight:700, color:t.qty<=1?P.amber:P.cyan, minWidth:24, textAlign:"center" }}>{t.qty}</span>
              <button onClick={()=>setTruck(p=>p.map(x=>x.id===t.id?{...x,qty:x.qty+1}:x))} aria-label={`Add one ${t.part}`} style={{ ...ghost, padding:"4px 11px" }}>+</button>
              <button onClick={()=>setTruck(p=>p.filter(x=>x.id!==t.id))} aria-label={`Remove ${t.part}`} style={{ ...ghost, padding:"4px 10px", color:P.crit }}>×</button>
            </div>
          </div>
        ))}
        <div style={{ display:"flex", gap:8, marginTop:16, alignItems:"flex-end" }}>
          <div style={{ flex:1 }}><Lab>Add part</Lab><input value={newPart.part} onChange={e=>setNewPart(f=>({...f,part:e.target.value}))} placeholder="e.g. 16x20x2 filter" style={inp}/></div>
          <div style={{ width:64 }}><Lab>Qty</Lab><input value={newPart.qty} onChange={e=>setNewPart(f=>({...f,qty:e.target.value}))} style={inp}/></div>
          <button onClick={()=>{ if(!newPart.part.trim()) return; setTruck(p=>[...p,{id:Date.now(),part:newPart.part.trim(),qty:Number(newPart.qty)||1}]); setNewPart({part:"",qty:"1"}); }} style={{ ...primary, height:38 }}>Add</button>
        </div>
      </div>
    </Wrap>
  );

  const Setup = () => (
    <Wrap>
      <Crumb path={["Address book"]} onBack={back}/>
      <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, letterSpacing:1, color:P.frost, marginBottom:6 }}>Setup · Address Book</div>
      <div style={{ fontSize:12.5, color:P.dim, marginBottom:18 }}>Technicians on your team and the locations they cover — the universal list everything else pulls from.</div>
      <div style={{ ...card, padding:15, marginBottom:16 }}>
        <div style={{ fontFamily:F, fontWeight:600, fontSize:13, color:P.frost, letterSpacing:1, marginBottom:12 }}>TECHNICIANS · {techs.length}</div>
        {techs.map(t=>(
          <div key={t.id} style={{ display:"flex", alignItems:"center", gap:11, padding:"8px 0", borderTop:`1px solid ${P.line}` }}>
            <div style={{ width:34, height:34, borderRadius:"50%", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:F, fontWeight:600, color:P.bg0, background:`linear-gradient(135deg, ${t.tint}, ${P.pink})` }}>{t.initials}</div>
            <div style={{ flex:1, minWidth:0 }}><div style={{ fontFamily:F, fontWeight:600, color:P.frost }}>{t.name}</div><div style={{ fontSize:11.5, color:P.dim }}>{t.role} · {t.email}</div></div>
          </div>
        ))}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:9, marginTop:14 }}>
          <div><Lab>Name</Lab><input value={newTech.name} onChange={e=>setNewTech(f=>({...f,name:e.target.value}))} style={inp}/></div>
          <div><Lab>Role</Lab><input value={newTech.role} onChange={e=>setNewTech(f=>({...f,role:e.target.value}))} style={inp}/></div>
          <div style={{ gridColumn:"1 / -1" }}><Lab>Email</Lab><input value={newTech.email} onChange={e=>setNewTech(f=>({...f,email:e.target.value}))} style={inp}/></div>
        </div>
        <button onClick={()=>{ if(!newTech.name.trim()) return; const init=newTech.name.split(" ").map(w=>w[0]).join("").slice(0,2).toUpperCase(); setTechs(p=>[...p,{ id:"t"+Date.now(), ...newTech, initials:init, tint:[P.cyan,P.violet,P.magenta,P.sky][p.length%4] }]); setNewTech({name:"",role:"",email:""}); }} style={{ ...primary, marginTop:12, width:"100%" }}>+ Add technician</button>
      </div>
      <div style={{ ...card, padding:15 }}>
        <div style={{ fontFamily:F, fontWeight:600, fontSize:13, color:P.frost, letterSpacing:1, marginBottom:12 }}>LOCATIONS · {stores.length}</div>
        {stores.map(s=>(
          <div key={s.id} style={{ padding:"8px 0", borderTop:`1px solid ${P.line}` }}>
            <div style={{ fontFamily:F, fontWeight:600, color:P.frost }}>{s.name} <span style={{ color:P.dim, fontSize:12 }}>{s.number}</span></div>
            <div style={{ fontSize:11.5, color:P.dim }}>{s.address}{s.phone?` · ${s.phone}`:""}</div>
          </div>
        ))}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:9, marginTop:14 }}>
          <div><Lab>Location #</Lab><input value={newStore.number} onChange={e=>setNewStore(f=>({...f,number:e.target.value}))} placeholder="#0312" style={inp}/></div>
          <div><Lab>Name</Lab><input value={newStore.name} onChange={e=>setNewStore(f=>({...f,name:e.target.value}))} style={inp}/></div>
          <div style={{ gridColumn:"1 / -1" }}><Lab>Address</Lab><input value={newStore.address} onChange={e=>setNewStore(f=>({...f,address:e.target.value}))} style={inp}/></div>
          <div style={{ gridColumn:"1 / -1" }}><Lab>Phone</Lab><input value={newStore.phone} onChange={e=>setNewStore(f=>({...f,phone:e.target.value}))} placeholder="(303) 555-0000" style={inp}/></div>
        </div>
        <button onClick={()=>{ if(!newStore.name.trim()) return; setStores(p=>[...p,{ id:Date.now(), number:newStore.number||"#—", name:newStore.name, address:newStore.address, phone:newStore.phone, overnight:0, racks:[], rtus:[] }]); setNewStore({number:"",name:"",address:"",phone:""}); }} style={{ ...primary, marginTop:12, width:"100%" }}>+ Add location</button>
      </div>
    </Wrap>
  );

  const Connect = () => {
    const rows=rowsToF(imp||[], impInfo.csv?impUnit:"F");   // saved in °F; PDF reports are converted as they are read
    const targetId = (impTarget && stores.find(x=>x.id===impTarget)) ? impTarget : (stores[0]?.id ?? null);
    const byRack = rows.reduce((m,r)=>{ ((m[r.group] ||= {})[r.sys] ||= []).push(r); return m; },{});
    const flagged = rows.filter(r=>r.defrost!=="On" && (r.alarm || r.cur>r.target+2)).sort((a,b)=>(b.cur-b.target)-(a.cur-a.target));
    const save=async()=>{
      setImpBusy(true); setImpMsg("");
      try{ await importReadings(targetId, rows, { racks:impInfo.racks, recordedAt:impInfo.recordedAt, file:impInfo.file }); await reload(); setImp(null); setImpText(""); setImpInfo({}); setStack([{screen:"home"},{screen:"store",storeId:targetId}]); }
      catch(e){ setImpMsg(e.message||"Import failed."); }
      setImpBusy(false);
    };
    const saveAlarms=async()=>{
      setImpBusy(true); setImpMsg("");
      try{ await importAlarms(targetId, alarmRows); await reload(); setAlarmRows(null); setStack([{screen:"home"},{screen:"store",storeId:targetId}]); }
      catch(e){ setImpMsg(e.message||"Import failed."); }
      setImpBusy(false);
    };
    const zone=(title,sub,soon,children)=>(
      <div style={{ ...card, padding:15, marginBottom:14, opacity:soon?.65:1 }}>
        <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:5 }}>
          {soon?<span style={badge(P.pewter)}>COMING SOON</span>:<span style={badge(P.green)}>WORKS NOW</span>}
          <div style={{ fontFamily:F, fontWeight:600, fontSize:15, color:P.frost, letterSpacing:.5 }}>{title}</div>
        </div>
        <div style={{ fontSize:12.5, color:P.dim, marginBottom:soon?0:10 }}>{sub}</div>
        {children}
      </div>);
    const picker=(label,accept,onPick)=>(
      <label style={{ ...ghost, display:"block", textAlign:"center", cursor:"pointer", padding:"18px 14px", border:`1px dashed ${P.lineLt}`, position:"relative" }}>
        {label}<input type="file" accept={accept} onChange={e=>{ onPick(e.target.files?.[0]); e.target.value=""; }} className="file" style={hiddenInput}/>
      </label>);
    if(stores.length===0) return (
      <Wrap>
        <Crumb path={["Import data"]} onBack={back}/>
        <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, letterSpacing:1, color:P.frost, marginBottom:10 }}>Import data</div>
        <div style={{ ...card, padding:"26px 18px", textAlign:"center" }}>
          <div style={{ fontSize:13.5, color:P.dim, marginBottom:14 }}>Add a location first, then import its controller reports here.</div>
          <button onClick={()=>go({screen:"addloc"})} style={primary}>+ Add location</button>
        </div>
      </Wrap>);
    return (
      <Wrap>
        <Crumb path={["Import data"]} onBack={back}/>
        <div role="heading" aria-level={1} style={{ fontFamily:F, fontWeight:600, fontSize:20, letterSpacing:1, color:P.frost, marginBottom:6 }}>Import data</div>
        <div style={{ fontSize:12.5, color:P.dim, marginBottom:14 }}>Drop in reports from the controller or system manager. Import on a regular schedule and Pumpdown builds a real trend for every case.</div>
        {!acked ? (
          <div style={{ ...card, padding:16, borderColor:P.amber+"66" }}>
            <div style={{ fontFamily:F, fontWeight:600, fontSize:15, color:P.amber, marginBottom:8, letterSpacing:.5 }}>BEFORE YOU IMPORT</div>
            <label style={{ display:"flex", gap:10, alignItems:"flex-start", fontSize:13.5, color:P.txt, lineHeight:1.5, cursor:"pointer" }}>
              <input type="checkbox" checked={ackBox} onChange={e=>setAckBox(e.target.checked)} style={{ marginTop:3, width:18, height:18, flexShrink:0 }}/>
              <span>I confirm my employer or the site owner has authorized me to use this controller and system data in Pumpdown. I'm responsible for the files I upload.</span>
            </label>
            {impMsg && <div style={{ color:P.crit, fontSize:13, marginTop:10 }}>{impMsg}</div>}
            <button disabled={!ackBox} onClick={acknowledge} style={{ ...primary, marginTop:14, opacity:ackBox?1:.45 }}>Continue</button>
          </div>
        ) : (<>
          <div style={{ marginBottom:14 }}>
            <Lab>This import is for</Lab>
            <select value={targetId||""} onChange={e=>{ setImpTarget(e.target.value); setImp(null); setAlarmRows(null); }} style={{ ...inp, appearance:"auto" }}>
              {stores.map(x=><option key={x.id} value={x.id} style={OPT}>{x.name} {x.number}{x.ownerId!==profile.id?` (${nameOf(x.ownerId)})`:""}</option>)}
            </select>
          </div>

          {zone("Controller report (PDF or CSV)","Danfoss SM800A report PDFs and CSV exports. Cases are sorted Rack → System → Case from their IDs (B06a = Rack B, System 06, case a).",false,<>
            {picker(impBusy?"Reading file…":"Tap to choose a PDF or CSV",".csv,.txt,.tsv,.pdf,application/pdf,text/csv,text/plain",onFile)}
            <div style={{ marginTop:10 }}><button onClick={()=>setShowPaste(v=>!v)} style={seg(false)}>{showPaste?"Hide paste box":"Or paste rows"}</button></div>
            {showPaste && <div style={{ marginTop:10 }}>
              <textarea aria-label="Paste report rows" value={impText} onChange={e=>setImpText(e.target.value)} placeholder={"Case,Temp,Target\nB06a Dairy,34,34"} style={{ ...inp, height:94, fontFamily:FM, resize:"vertical" }}/>
              <div style={{ display:"flex", gap:8, marginTop:8 }}><button onClick={()=>setImpText(SAMPLE_CSV)} style={ghost}>Load sample</button><button onClick={()=>{ loadCsv(impText,{}); }} style={seg(true)}>Preview</button></div>
            </div>}
            {impMsg && <div role="alert" style={{ fontSize:12.5, color:P.amber, marginTop:10 }}>{impMsg}</div>}
            {imp!=null && rows.length===0 && !impMsg && <div style={{ fontSize:12.5, color:P.amber, marginTop:10 }}>Couldn't read any cases. Check the columns (case name, temperature, setpoint).</div>}
            {rows.length>0 && <div style={{ marginTop:14 }}>
              <div style={{ fontFamily:F, fontSize:11, letterSpacing:1.2, color:P.dim, marginBottom:8 }}>PREVIEW · {rows.length} CASES{impInfo.recordedAt?` · REPORT DATED ${impInfo.recordedAt.toLocaleDateString()}`:""}</div>
              {impInfo.csv && <div style={{ background:"#0A0818", border:`1px solid ${impInfo.said?P.line:P.amber+"66"}`, borderRadius:RB, padding:"10px 11px", marginBottom:8 }}>
                <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}><span style={{ fontSize:13, color:P.frost, flex:1 }}>Temperatures in this file are in</span>
                  {["F","C"].map(x=><button key={x} aria-pressed={impUnit===x} onClick={()=>setImpUnit(x)} style={seg(impUnit===x)}>°{x}</button>)}</div>
                <div style={{ fontSize:11.5, color:impInfo.said?P.dim:P.amber, marginTop:6 }}>{impInfo.said?`The file says °${impInfo.said}.`:"The file doesn't say, so check this before you save."} First row: {imp[0].id}, {imp[0].cur}°{impUnit} with a {imp[0].target}°{impUnit} setpoint.</div>
              </div>}
              {Object.entries(byRack).map(([g,systems])=>(
                <div key={g} style={{ display:"flex", justifyContent:"space-between", padding:"7px 11px", background:"#0A0818", border:`1px solid ${P.line}`, borderRadius:RB, marginBottom:5, fontSize:13, color:P.frost }}>
                  <span style={{ fontFamily:F, fontWeight:600, color:P.cyan }}>{g==="UNGROUPED"?"Ungrouped":`Rack ${g}`}</span>
                  <span style={{ color:P.dim }}>{Object.keys(systems).length} systems · {Object.values(systems).flat().length} cases{impInfo.racks?.[g]?.suction?` · ${rackText(impInfo.racks[g].suction)}`:""}</span>
                </div>))}
              {flagged.length>0 && <div style={{ marginTop:10 }}>
                <div style={{ fontFamily:F, fontSize:11, letterSpacing:1.2, color:P.amber, marginBottom:6 }}>OUT OF RANGE (NOT IN DEFROST) · {flagged.length}</div>
                {flagged.slice(0,8).map(c=>{ const st=c.cur>c.target+6?"crit":"warn"; return (
                  <div key={c.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 11px", background:"#0A0818", border:`1px solid ${P.line}`, borderRadius:RB, marginBottom:4 }}>
                    <Dot s={st}/><span style={{ flex:1, fontSize:13, color:P.frost }}>{c.id} {c.name}</span><span style={{ fontFamily:FM, color:sCol(st), fontSize:13 }}>{tx(c.cur)}</span><span style={{ fontSize:11, color:P.dim, fontFamily:FM }}>/ {tx(c.target)}</span>
                  </div>); })}
                {flagged.length>8 && <div style={{ fontSize:11.5, color:P.dim }}>+ {flagged.length-8} more</div>}
              </div>}
              <button onClick={save} disabled={impBusy} style={{ ...primary, width:"100%", padding:"12px 16px", marginTop:14, opacity:impBusy?.6:1 }}>{impBusy?"Saving…":`Save ${rows.length} cases to this location`}</button>
            </div>}
          </>)}

          {zone("Alarm history (CSV)","Export the alarm log from the system manager. Pumpdown keeps it so repeat offenders show up on the location page.",false,<>
            {picker("Tap to choose an alarm CSV",".csv,.txt,.tsv,text/csv,text/plain",onAlarmFile)}
            {alarmRows && alarmRows.length>0 && <div style={{ marginTop:12 }}>
              <div style={{ fontSize:13, color:P.frost, marginBottom:8 }}>{alarmRows.length} alarm events found.</div>
              <button onClick={saveAlarms} disabled={impBusy} style={{ ...primary, width:"100%", padding:"12px 16px", opacity:impBusy?.6:1 }}>{impBusy?"Saving…":`Save ${alarmRows.length} alarms`}</button>
            </div>}
          </>)}

          {zone("Temperature graph PDFs","Graph printouts need the AI reader (next update, needs the AI connection). Report PDFs with readings already work above.",true)}
        </>)}
      </Wrap>
    );
  };

  const screen = node.screen==="home" ? Home() : node.screen==="store" ? Store() : node.screen==="issues" ? Issues() : node.screen==="rack" ? Rack() : node.screen==="case" ? Case() : node.screen==="rtu" ? Rtu() : node.screen==="notifications" ? Notifications() : node.screen==="truck" ? TruckStock() : node.screen==="connect" ? Connect() : node.screen==="setup" ? Setup() : node.screen==="addloc" ? AddLoc() : node.screen==="plan" ? PlanScreen() : node.screen==="team" ? Team() : node.screen==="member" ? Member() : node.screen==="leave" ? Leave() : node.screen==="activity" ? Activity() : node.screen==="pt" ? PtScreen() : node.screen==="units" ? UnitsPage() : node.screen==="alarms" ? AlarmScreen() : Home();

  return (
    <div style={{ minHeight:"100vh", background:`radial-gradient(130% 90% at 80% -10%, #1A0E2E 0%, ${P.bg1} 45%, ${P.bg0} 100%)`, color:P.txt, fontFamily:FB, position:"relative", overflow:"hidden" }}>
      <style>{`
        .glow{ transition:transform .16s, box-shadow .16s; } .glow:hover{ transform:translateY(-2px); box-shadow:0 0 0 1px ${P.violet}88, 0 10px 26px -10px ${P.magenta}66; }
        ::-webkit-scrollbar{ width:9px; } ::-webkit-scrollbar-thumb{ background:${P.line}; border-radius:8px; }
        @keyframes orbpulse{ 0%,100%{ box-shadow:0 0 0 0 ${P.magenta}55, 0 8px 30px -6px ${P.magenta}; } 50%{ box-shadow:0 0 0 10px ${P.magenta}00, 0 8px 30px -6px ${P.magenta}; } }
        @keyframes blink{ 0%,80%,100%{ opacity:.25; } 40%{ opacity:1; } }
        .tdot{ width:6px; height:6px; border-radius:50%; background:${P.pink}; display:inline-block; margin-right:4px; animation:blink 1.2s infinite; }`}</style>
      <DotWave/>
      <div style={{ position:"relative", zIndex:1 }}>
        <header style={{ position:"sticky", top:0, zIndex:20, height:54, display:"flex", alignItems:"center", justifyContent:"space-between", padding:"0 14px", background:"rgba(10,8,22,.72)", backdropFilter:"blur(12px)", borderBottom:`1px solid ${P.line}` }}>
          <div style={{ position:"absolute", left:0, right:0, top:0, height:2, background:`linear-gradient(90deg, ${P.blue}, ${P.violet}, ${P.magenta})` }}/>
          <button onClick={()=>setDrawer(true)} aria-label="Open menu" aria-haspopup="dialog" style={{ background:"none", border:"none", cursor:"pointer", padding:8, display:"flex", flexDirection:"column", gap:4 }}>{[0,1,2].map(i=><div key={i} style={{ width:20, height:2, background:P.dim, borderRadius:2 }}/>)}</button>
          <a href={SITE_URL} target="_blank" rel="noopener noreferrer" aria-label="Pumpdown Refrigeration website (opens in a new tab)" style={{ display:"flex", alignItems:"center", textDecoration:"none", cursor:"pointer" }}><img src="/lockup.png" alt="Pumpdown" width="138" height="19" style={{ display:"block", height:19, width:"auto" }} /></a>
          <button onClick={()=>go({screen:"notifications"})} aria-label={unread>0?`Notifications, ${unread} new`:"Notifications"} style={{ background:"none", border:"none", cursor:"pointer", position:"relative", padding:8 }}>
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke={P.dim} strokeWidth="2" strokeLinecap="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
            {unread>0 && <span style={{ position:"absolute", top:3, right:3, background:P.btn2, color:"#fff", borderRadius:9, minWidth:18, height:18, padding:"0 3px", boxSizing:"border-box", fontSize:11, fontWeight:700, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:F, boxShadow:`0 0 8px ${P.magenta}` }}>{unread}</span>}
          </button>
        </header>
        {screen}
      </div>

      {/* drawer */}
      {sumOpen && aStore && (()=>{ const r=sumOpen.rackId?(aStore.racks||[]).find(x=>x.id===sumOpen.rackId):null; const c=r&&sumOpen.caseId?r.cases.find(x=>x.id===sumOpen.caseId):null; return <SummarySheet store={aStore} caseSel={c?{c,r}:null} analysis={AN} histories={histories} updates={storeUpd} nameOf={nameOf} tech={user.name} onClose={()=>setSumOpen(null)}/>; })()}
      {drawer && (<>
        <div onClick={()=>setDrawer(false)} style={{ position:"fixed", inset:0, background:"rgba(4,2,10,.6)", zIndex:40 }}/>
        <Overlay label="Menu" onClose={()=>setDrawer(false)} style={{ position:"fixed", top:0, left:0, bottom:0, width:"90%", maxWidth:460, background:P.bg1, borderRight:`1px solid ${P.lineLt}`, zIndex:50, padding:"18px 16px", overflowY:"auto", boxShadow:`0 0 60px ${P.magenta}22` }}>
          <div style={{ display:"flex", alignItems:"center", gap:11, paddingBottom:16, borderBottom:`1px solid ${P.line}`, marginBottom:14 }}>
            <div style={{ width:42, height:42, borderRadius:"50%", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:F, fontWeight:600, fontSize:15, color:P.bg0, background:`linear-gradient(135deg, ${user.tint}, ${P.pink})` }}>{user.initials}</div>
            <div style={{ flex:1, minWidth:0 }}><div style={{ fontFamily:F, fontWeight:600, color:P.frost }}>{user.name}</div><div style={{ fontSize:11.5, color:P.dim }}>{user.role}</div></div>
            <button onClick={()=>{ setDrawer(false); onSignOut&&onSignOut(); }} style={seg(false)}>Sign out</button>
            <button onClick={()=>setDrawer(false)} style={seg(false)}>Close menu</button>
          </div>
          {!profile?.plan && profile?.parent_id && <div style={{ ...card, borderLeft:`4px solid ${PLAN_COLORS[profile.role]||P.cyan}`, padding:"12px 14px", marginBottom:12 }}>
            <div style={{ fontFamily:F, fontWeight:600, fontSize:15, color:P.frost }}>{ROLE_LABEL[profile.role]||"Member"}</div>
            <div style={{ fontSize:12, color:P.dim, marginTop:4 }}>On {nameOf(profile.parent_id)}'s team · {stores.length} location{stores.length===1?"":"s"}</div>
          </div>}
          {(()=>{ const pl=planById(profile?.plan); if(!pl) return null; const col=PLAN_COLORS[pl.id]; const left=profile.trial_ends_at?Math.max(0,Math.ceil((new Date(profile.trial_ends_at)-Date.now())/86400000)):null;
            return <div style={{ ...card, borderLeft:`4px solid ${col}`, padding:"12px 14px", marginBottom:12 }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline" }}><span style={{ fontFamily:F, fontWeight:600, fontSize:15, color:P.frost }}>{pl.name} package</span><span style={{ fontFamily:FM, fontSize:12, color:col }}>${pl.price}/mo</span></div>
              <div style={{ fontSize:12, color:P.dim, marginTop:4 }}>{stores.length} of {pl.limit} locations used{pl.id!=="technician"?" (whole team)":""}{circuit?` · ${circuit.used.toLocaleString()} of ${circuit.limit.toLocaleString()} circuits`:""}{profile.subscription_status==="trialing"&&left!=null?` · trial: ${left} day${left===1?"":"s"} left`:""}</div>
              <button onClick={()=>{ go({screen:"plan"}); setDrawer(false); }} style={{ ...seg(true,col), marginTop:10 }}>Package and billing</button>
            </div>; })()}
          {[["All locations", goHome],["Import data", ()=>{ go({screen:"connect"}); setDrawer(false); }],["Team", ()=>{ go({screen:"team"}); setDrawer(false); }],["Activity", ()=>{ go({screen:"activity"}); setDrawer(false); }],["Superheat & PT chart", ()=>{ go({screen:"pt"}); setDrawer(false); }],["Alarm decoder", ()=>{ go({screen:"alarms"}); setDrawer(false); }],["Units & converter", ()=>{ go({screen:"units"}); setDrawer(false); }],...(isAdmin?[["Owner dashboard", ()=>{ setDrawer(false); window.location.hash="admin"; }]]:[]),...(installAvailable()?[["Add to Home Screen", ()=>{ setDrawer(false); openInstallHelp(); }]]:[])] .map(([t,fn])=>(
            <button key={t} onClick={fn} style={{ ...primary, width:"100%", textAlign:"left", marginBottom:8, padding:"12px 14px" }}>{t}</button>
          ))}
          <div style={{ fontFamily:F, fontSize:11, letterSpacing:2, color:P.pewter, margin:"16px 4px 10px" }}>LOCATIONS</div>
          {stores.map(s=>(
            <button key={s.id} onClick={()=>{ setStack([{screen:"home"},{screen:"store",storeId:s.id}]); setDrawer(false); }} style={{ ...ghost, width:"100%", textAlign:"left", marginBottom:7, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
              <span>{s.name} <span style={{ color:P.dim, fontSize:11 }}>{s.number}</span></span>{flags(s).crit>0 && <Dot s="crit"/>}
            </button>
          ))}
          <button onClick={()=>{ go({screen:"addloc"}); setDrawer(false); }} style={{ ...primary, padding:"6px 13px", fontSize:12, marginTop:4 }}>+ Add location</button>
          <div style={{ marginTop:20, paddingTop:14, borderTop:`1px solid ${P.line}` }}><MotionToggle/><LegalLinks style={{ marginTop:10 }}/><div style={{ fontSize:11.5, color:P.pewter, marginTop:10, lineHeight:1.5 }}>Pumpdown Software LLC, doing business as Pumpdown Refrigeration. <a href={`mailto:${CONTACT_EMAIL}`} style={{ color:P.dim }}>{CONTACT_EMAIL}</a></div></div>
        </Overlay>
      </>)}

      {/* Pumpdown floating orb */}
      {!aiOpen && (
        <button onClick={()=>setAiOpen(true)} style={{ position:"fixed", right:18, bottom:64, zIndex:35, display:"flex", alignItems:"center", gap:10, background:"none", border:"none", cursor:"pointer" }}>
          <span style={{ fontFamily:F, fontWeight:600, letterSpacing:.5, fontSize:13, color:P.frost, background:"rgba(10,8,22,.7)", border:`1px solid ${P.line}`, borderRadius:999, padding:"7px 13px", backdropFilter:"blur(8px)" }}>Ask&nbsp;Pumpdown</span>
          <span aria-hidden="true" style={{ width:58, height:58, borderRadius:"50%", background:`conic-gradient(from 0deg, ${P.blue}, ${P.violet}, ${P.magenta}, ${P.cyan}, ${P.blue})`, display:"flex", alignItems:"center", justifyContent:"center", animation:"orbpulse 2.4s ease-in-out infinite" }}>
            <span style={{ width:24, height:24, borderRadius:"50%", background:P.bg0, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:F, color:P.frost, fontWeight:700, fontSize:13 }}>P</span>
          </span>
        </button>
      )}

      {/* Pumpdown panel */}
      {aiOpen && (<>
        <div onClick={()=>setAiOpen(false)} style={{ position:"fixed", inset:0, background:"rgba(4,2,10,.55)", zIndex:60 }}/>
        <Overlay label="Ask Pumpdown, the AI assistant" onClose={()=>setAiOpen(false)} style={{ position:"fixed", right:0, left:0, bottom:0, zIndex:70, margin:"0 auto", maxWidth:520, background:P.bg1, borderTop:`1px solid ${P.lineLt}`, borderRadius:"18px 18px 0 0", boxShadow:`0 -20px 60px -20px #000`, display:"flex", flexDirection:"column", maxHeight:"80vh" }}>
          <div style={{ height:3, background:`linear-gradient(90deg, ${P.blue}, ${P.violet}, ${P.magenta})`, borderRadius:"18px 18px 0 0" }}/>
          <div style={{ display:"flex", alignItems:"center", gap:11, padding:"14px 16px", borderBottom:`1px solid ${P.line}` }}>
            <AiMark size={32}/>
            <div style={{ flex:1 }}><div style={{ fontFamily:F, fontWeight:600, fontSize:15, letterSpacing:1, color:P.frost }}>PUMPDOWN</div><div style={{ fontSize:11, color:P.cyan }}>AI assistant · can be wrong, check your gauges</div></div>
            <button onClick={()=>setAiOpen(false)} style={seg(false)}>Close</button>
          </div>
          {aiStatus && (()=>{ const pct=Math.min(100,Number(aiStatus.pct)||0); const col=pct>=90?P.crit:pct>=70?P.amber:P.cyan;
            const d=aiStatus.resets_at?new Date(aiStatus.resets_at).toLocaleDateString([], { month:"short", day:"numeric", timeZone:"UTC" }):"";
            return <div style={{ padding:"9px 16px 10px", borderBottom:`1px solid ${P.line}` }}>
              <div style={{ display:"flex", justifyContent:"space-between", fontSize:11.5, color:P.dim }}><span>AI allowance this month{team.length>1?" · shared with your team":""}</span><span style={{ color:col, fontFamily:FM }}>{pct<=0?"0":pct<1?"<1":pct<10?pct.toFixed(1):Math.round(pct)}% used</span></div>
              <div style={{ height:6, borderRadius:3, background:P.line, marginTop:6, overflow:"hidden" }}><div style={{ width:`${Math.max(pct>0?2:0,pct)}%`, height:"100%", background:col, transition:"width .4s" }}/></div>
              <div style={{ fontSize:11, color:P.pewter, marginTop:5 }}>{aiStatus.ok||aiStatus.reason==="rate"?`Resets ${d}`:aiStatus.reason==="month_limit"?`Allowance used. Resets ${d}`:aiStatus.reason==="day_limit"?"Daily limit reached. Try again tomorrow":"Needs an active package"}</div>
            </div>; })()}
          <div role="log" aria-live="polite" aria-label="Conversation" tabIndex={0} style={{ flex:1, overflowY:"auto", padding:"14px 16px", display:"flex", flexDirection:"column", gap:10 }}>
            {chat.map((m,i)=>(
              <div key={i} style={{ display:"flex", justifyContent:m.role==="user"?"flex-end":"flex-start" }}>
                <div style={{ maxWidth:"82%" }}>
                  <div style={{ whiteSpace:"pre-line", fontSize:13.5, lineHeight:1.5, padding:"10px 13px", borderRadius:13, background:m.role==="user"?P.panel2:`linear-gradient(180deg, ${P.violet}1F, ${P.panel})`, border:`1px solid ${m.role==="user"?P.line:P.violet+"55"}`, color:P.txt }}>{m.text}</div>
                  {m.action && <button onClick={()=>{ go(m.action.node); setAiOpen(false); }} style={{ ...primary, marginTop:7 }}>{m.action.label} →</button>}
                </div>
              </div>
            ))}
            {thinking && <div style={{ fontSize:13, color:P.pink, padding:"4px 2px" }}><span className="tdot"/><span className="tdot" style={{ animationDelay:".2s" }}/><span className="tdot" style={{ animationDelay:".4s" }}/> Pumpdown is thinking…</div>}
          </div>
          <div style={{ padding:"10px 12px", borderTop:`1px solid ${P.line}` }}>
            <div style={{ display:"flex", gap:7, overflowX:"auto", paddingBottom:9 }}>
              {SUGGEST.map(s=><button key={s} disabled={thinking} onClick={()=>send(s)} style={{ ...seg(false), whiteSpace:"nowrap", flexShrink:0 }}>{s}</button>)}
            </div>
            <div style={{ display:"flex", gap:8, alignItems:"center" }}>
              <button onClick={mic} aria-label="Speak your question" title="Your browser's speech service turns your voice into text" style={{ ...ghost, padding:"9px 11px", display:"flex", alignItems:"center" }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={P.cyan} strokeWidth="2" strokeLinecap="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
              {(()=>{ const blocked=!!aiStatus&&!aiStatus.ok&&aiStatus.reason!=="rate"; return <>
              <input aria-label="Ask the AI assistant a question" value={chatIn} maxLength={1500} disabled={blocked} onChange={e=>setChatIn(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter") send(); }} placeholder={blocked?"AI allowance used":"Ask Pumpdown anything…"} style={{ ...inp, flex:1, opacity:blocked?.5:1 }}/>
              <button onClick={()=>send()} disabled={blocked||thinking} aria-label="Send question" style={{ ...primary, opacity:blocked||thinking?.5:1 }}>Send</button></>; })()}
            </div>
            <div style={{ fontSize:11.5, color:P.pewter, marginTop:8, lineHeight:1.45 }}>You're chatting with AI. It can be wrong. Your question and related account data go to our AI provider, Anthropic. <a href="/privacy.html" target="_blank" rel="noopener" style={{ color:P.dim }}>Privacy</a></div>
          </div>
        </Overlay>
      </>)}
    </div>
  );
}

function Wrap({ children }){ return <main style={{ maxWidth:860, margin:"0 auto", padding:"14px 14px 120px" }}>{children}</main>; }

// Notes and photos on one case or RTU. Anyone on the team can read and add; only the author can delete.
function UpdatesPanel({ storeId, kind, unitId, nameOf, myId }){
  const [list,setList]=useState(null); const [err,setErr]=useState(""); const [mode,setMode]=useState(""); const [text,setText]=useState("");
  const [file,setFile]=useState(null); const [preview,setPreview]=useState(""); const [busy,setBusy]=useState(false); const [big,setBig]=useState(null);
  const load=async()=>{ try{ setList(await loadUpdates(unitId)); setErr(""); }catch(e){ setList([]); setErr(e.message||"Couldn't load updates."); } };
  useEffect(()=>{ setList(null); setMode(""); setText(""); setFile(null); setPreview(""); if(unitId) load(); },[unitId]);
  useEffect(()=>()=>{ if(preview) URL.revokeObjectURL(preview); },[preview]);
  const pick=f=>{ if(!f) return; if(preview) URL.revokeObjectURL(preview); setFile(f); setPreview(URL.createObjectURL(f)); setMode("photo"); setErr(""); };
  const reset=()=>{ if(preview) URL.revokeObjectURL(preview); setMode(""); setText(""); setFile(null); setPreview(""); setErr(""); };
  const post=async()=>{
    if(busy) return; if(mode==="note"&&!text.trim()){ setErr("Type a note first."); return; } if(mode==="photo"&&!file){ setErr("Choose a photo first."); return; }
    setBusy(true); setErr("");
    try{ await addUpdate({ storeId, kind, unitId, body:text, file:mode==="photo"?file:null }); reset(); await load(); }
    catch(e){ setErr(e.message||"Couldn't post that."); }
    setBusy(false);
  };
  const del=async u=>{ if(!window.confirm(u.photoPath?"Delete this photo?":"Delete this note?")) return; try{ await deleteUpdate(u); await load(); }catch(e){ setErr(e.message||"Couldn't delete that."); } };
  const when=t=>new Date(t).toLocaleString([], { month:"short", day:"numeric", hour:"numeric", minute:"2-digit" });
  const photoAlt=u=>u.body?`photo: ${u.body.slice(0,120)}`:`photo added by ${u.authorId===myId?"you":nameOf(u.authorId)} on ${when(u.at)}`;
  return (
    <div>
      <div style={{ display:"flex", gap:8, marginBottom:12, flexWrap:"wrap" }}>
        <button onClick={()=>{ setMode(m=>m==="note"?"":"note"); setErr(""); }} style={mode==="note"?seg(true,P.magenta):primary}>Add a note</button>
        <label style={{ ...(mode==="photo"?seg(true,P.magenta):primary), display:"inline-block", cursor:"pointer", position:"relative" }}>Add a photo
          <input type="file" accept="image/*" onChange={e=>{ pick(e.target.files?.[0]); e.target.value=""; }} className="file" style={hiddenInput}/>
        </label>
      </div>
      {mode!=="" && <div style={{ ...card, padding:14, marginBottom:12 }}>
        {mode==="photo" && preview && <img src={preview} alt="Preview of the photo you chose" style={{ width:"100%", maxHeight:260, objectFit:"contain", borderRadius:RB, background:"#0A0818", marginBottom:10 }}/>}
        <textarea aria-label={mode==="photo"?"Photo caption (optional)":"Note"} value={text} onChange={e=>setText(e.target.value)} maxLength={2000} placeholder={mode==="photo"?"Add a caption (optional)":"What did you find, do or change?"} style={{ ...inp, height:mode==="photo"?60:90, resize:"vertical", fontFamily:FB }}/>
        {err && <div role="alert" style={{ color:P.crit, fontSize:13, marginTop:8 }}>{err}</div>}
        <div style={{ display:"flex", gap:9, marginTop:10 }}>
          <button onClick={reset} style={{ ...ghost, flex:1 }}>Cancel</button>
          <button onClick={post} disabled={busy} style={{ ...primary, flex:2, opacity:busy?.6:1 }}>{busy?(mode==="photo"?"Uploading…":"Posting…"):"Post"}</button>
        </div>
      </div>}
      {mode==="" && err && <div style={{ color:P.crit, fontSize:13, marginBottom:10 }}>{err}</div>}
      {list===null && <div style={{ color:P.dim, fontSize:13 }}>Loading…</div>}
      {list && list.length===0 && !err && <div style={{ ...card, padding:"22px 16px", textAlign:"center", color:P.dim, fontSize:13 }}>No updates yet. Add a note or a photo so the next tech knows what happened here.</div>}
      {(list||[]).map(u=>(
        <div key={u.id} style={{ ...card, padding:13, marginBottom:10 }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", fontSize:11.5, color:P.dim }}>
            <span><span style={{ color:u.authorId===myId?P.cyan:P.pink }}>{u.authorId===myId?"You":nameOf(u.authorId)}</span> · {when(u.at)}</span>
            {u.authorId===myId && <button onClick={()=>del(u)} style={{ background:"none", border:"none", color:P.dim, cursor:"pointer", fontSize:11.5 }}>Delete</button>}
          </div>
          {u.photoPath && (u.url
            ? <button type="button" onClick={()=>setBig(u)} aria-label={`Enlarge ${photoAlt(u)}`} style={{ display:"block", width:"100%", padding:0, border:"none", background:"none", marginTop:8, cursor:"zoom-in" }}><img src={u.url} alt={photoAlt(u)} style={{ display:"block", width:"100%", maxHeight:300, objectFit:"cover", borderRadius:RB }}/></button>
            : <div style={{ marginTop:8, padding:"22px 0", textAlign:"center", color:P.dim, fontSize:12.5, background:"#0A0818", borderRadius:RB }}>Photo unavailable</div>)}
          {u.body && <div style={{ fontSize:13.5, color:P.frost, marginTop:8, whiteSpace:"pre-line", lineHeight:1.5 }}>{u.body}</div>}
        </div>))}
      {big && <Overlay label="Enlarged photo" onClose={()=>setBig(null)} style={{ position:"fixed", inset:0, background:"rgba(4,2,10,.92)", zIndex:90, display:"flex", alignItems:"center", justifyContent:"center", padding:14,  }}><img src={big.url} alt={photoAlt(big)} style={{ maxWidth:"100%", maxHeight:"100%", borderRadius:RB }} onClick={()=>setBig(null)}/><button onClick={()=>setBig(null)} style={{ ...ghost, position:"absolute", top:14, right:14 }}>Close photo</button></Overlay>}
    </div>
  );
}

function Crumb({ path, onBack, right }){ return (
  <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:14 }}>
    <button onClick={onBack} aria-label="Back" style={{ background:P.panel, border:`1px solid ${P.line}`, color:P.txt, borderRadius:RB, padding:"6px 11px", cursor:"pointer", fontFamily:F, flexShrink:0 }}>←</button>
    <div style={{ fontSize:11.5, color:P.dim, fontFamily:F, letterSpacing:.5, minWidth:0 }}>{path.map((p,i)=><span key={i}>{i>0&&<span aria-hidden="true" style={{ color:P.pewter }}> › </span>}<span style={{ color:i===path.length-1?P.pink:P.cyan }}>{p}</span></span>)}</div>
    {right && <><div style={{ flex:1 }}/>{right}</>}
  </div>
); }

export { P, F, FB, R, RB, card, inp, lbl, primary, ghost, seg, DotWave };

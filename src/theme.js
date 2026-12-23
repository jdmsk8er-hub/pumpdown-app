// Shared look: colors, fonts and small style helpers used across screens.
export const P = {
  bg0:"#080611", bg1:"#0C0A1A", panel:"#141029", panel2:"#191338",
  line:"#2A2150", lineLt:"#3C2F70",
  blue:"#3B82F6", cyan:"#38BDF8", sky:"#5B9DF9",
  violet:"#8B5CF6", purple:"#A855F7", magenta:"#E83FB0", pink:"#F472D0", btn1:"#7C3AED", btn2:"#BE2A8F", field:"#7468AE",
  txt:"#ECE8FB", frost:"#F6F3FF", dim:"#8B83B0", pewter:"#958DB8",
  green:"#34D399", amber:"#FBBF24", orange:"#FB923C", crit:"#FB5773",
};
const F=`'Oswald','Segoe UI',sans-serif`, FB=`'Inter','Segoe UI',sans-serif`, FM=`'Space Mono',ui-monospace,monospace`;
export { F, FB, FM };
export const R=14, RB=10;
export const sCol = s => ({ ok:P.green, warn:P.amber, crit:P.crit }[s] || P.dim);
export const card={ background:`linear-gradient(180deg, ${P.panel2}, ${P.panel})`, border:`1px solid ${P.line}`, borderRadius:R };
export const lbl={ display:"block", color:P.dim, fontSize:11, fontWeight:600, textTransform:"uppercase", letterSpacing:1.2, marginBottom:5, fontFamily:F };
export const inp={ colorScheme:"dark", width:"100%", background:"#0A0818", border:`1px solid ${P.field}`, borderRadius:RB, color:P.txt, padding:"9px 11px", fontSize:13, boxSizing:"border-box", outline:"none", fontFamily:FB };
export const seg=(on,tint=P.cyan)=>({ background:on?P.panel2:"transparent", border:`1px solid ${on?tint:P.line}`, color:on?tint:P.dim, borderRadius:RB, padding:"7px 13px", cursor:"pointer", fontFamily:F, fontWeight:600, fontSize:12.5, letterSpacing:.5 });
export const primary={ background:`linear-gradient(135deg, ${P.btn1}, ${P.btn2})`, border:"none", color:"#fff", borderRadius:RB, padding:"9px 16px", cursor:"pointer", fontWeight:600, fontFamily:F, letterSpacing:.5, fontSize:13 };
export const ghost={ background:P.panel, border:`1px solid ${P.line}`, color:P.txt, borderRadius:RB, padding:"9px 14px", cursor:"pointer", fontWeight:600, fontFamily:F, letterSpacing:.5, fontSize:13 };
export const head={ fontFamily:F, fontWeight:600, fontSize:13, letterSpacing:1.5, color:P.dim, margin:"4px 2px 12px" };
export const badge=col=>({ fontFamily:F, fontWeight:700, fontSize:11, letterSpacing:.8, padding:"2px 7px", borderRadius:6, color:col, background:col+"1A", border:`1px solid ${col}55` });

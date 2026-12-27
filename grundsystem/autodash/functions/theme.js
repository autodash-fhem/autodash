function hexToRgb(hex){
  hex=(hex||'').replace('#','');
  if(hex.length===3) hex=hex.split('').map(c=>c+c).join('');
  const n=parseInt(hex,16)||0;
  return {r:(n>>16)&255,g:(n>>8)&255,b:n&255};
}
function mixHex(hex,targetHex,amount){
  const c=hexToRgb(hex), t=hexToRgb(targetHex);
  const m=v=>Math.max(0,Math.min(255,Math.round(v)));
  const r=m(c.r+(t.r-c.r)*amount), g=m(c.g+(t.g-c.g)*amount), b=m(c.b+(t.b-c.b)*amount);
  return '#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
}

// ── Hell/Dunkel ───────────────────────────────────────────
const MEDIA_DARK = window.matchMedia('(prefers-color-scheme: dark)');
function effectiveIsDark(){ return document.documentElement.classList.contains('mode-dark'); }
function applyMode(mode){
  const dark = mode==='dark' || (mode==='system' && MEDIA_DARK.matches);
  document.documentElement.classList.toggle('mode-dark', dark);
  // Bei freier Akzentfarbe die Hell/Dunkel-Tönung neu berechnen
  if(S.accent==='custom' && S.accentCustom) applyCustomAccent(S.accentCustom);
}
function setMode(mode){
  S.themeMode=mode;
  applyMode(mode);
  localStorage.setItem('fhem_theme_mode',mode);
  saveConfig();
  render();
}
MEDIA_DARK.addEventListener('change',()=>{ if(S.themeMode==='system') applyMode('system'); });

// ── Akzentfarben ─────────────────────────────────────────
// Die 5 eingebauten Themes haben fertige CSS-Regeln in style.css
// (html[data-accent="..."], inkl. eigener Dark-Mode-Werte) und werden
// daher nur per Attribut aktiviert (attr:true). Themes aus Modulen
// liefern stattdessen "vars"/"darkVars" und werden inline gesetzt –
// so kann ein Style-Modul ganz ohne Anfassen von style.css ein neues
// Farbthema registrieren.
[
  {id:'karamell', label:'Karamell', dot:'#C07A3A', attr:true},
  {id:'ozean',    label:'Ozean',    dot:'#2E7CB8', attr:true},
  {id:'wald',     label:'Wald',     dot:'#4C8C5B', attr:true},
  {id:'beere',    label:'Beere',    dot:'#A6467A', attr:true},
  {id:'graphit',  label:'Graphit',  dot:'#5B6B7A', attr:true},
].forEach(t=>FHEM.registerTheme({kind:'accent',...t}));
function applyCustomAccent(hex){
  const st=document.documentElement.style;
  st.setProperty('--a',hex);
  st.setProperty('--a2',mixHex(hex,'#000000',0.35));
  if(effectiveIsDark()){
    st.setProperty('--a3',mixHex(hex,'#000000',0.78));
    st.setProperty('--a4',mixHex(hex,'#000000',0.86));
  }else{
    st.setProperty('--a3',mixHex(hex,'#FFFFFF',0.85));
    st.setProperty('--a4',mixHex(hex,'#FFFFFF',0.94));
  }
}
function clearCustomAccent(){
  const st=document.documentElement.style;
  ['--a','--a2','--a3','--a4'].forEach(p=>st.removeProperty(p));
}
function applyAccent(id,customHex){
  clearCustomAccent();
  document.documentElement.removeAttribute('data-accent');
  if(id==='custom' && customHex){
    applyCustomAccent(customHex);
    return;
  }
  const t=themeRegistry.accent.find(t=>t.id===id);
  if(t && t.attr){
    if(id!=='karamell') document.documentElement.setAttribute('data-accent',id);
  }else if(t && t.vars){
    const vars = (effectiveIsDark() && t.darkVars) ? {...t.vars,...t.darkVars} : t.vars;
    const st=document.documentElement.style;
    for(const [k,v] of Object.entries(vars)) st.setProperty(k,v);
  }
  // Unbekannte/noch nicht geladene Modul-Theme-ID: bewusst kein Fallback
  // auf Karamell, damit reapplyThemesAfterModuleLoad() sie nachträglich
  // greifen lassen kann, sobald das Modul geladen ist.
}
function setAccent(id,customHex){
  S.accent=id;
  if(id==='custom') S.accentCustom=customHex||S.accentCustom||'#7A4FBF';
  applyAccent(id,S.accentCustom);
  localStorage.setItem('fhem_accent',id);
  if(id==='custom') localStorage.setItem('fhem_accent_custom',S.accentCustom);
  saveConfig();
  render();
}

// ── Hintergrund-Farbwelten ────────────────────────────────
[
  {id:'warm',     label:'Warm',     bg:'#F7F1E8', text:'#2C1F10', attr:true},
  {id:'kuehl',    label:'Kühl',     bg:'#F3F6F8', text:'#1B2733', attr:true},
  {id:'kontrast', label:'Kontrast', bg:'#FFFFFF', text:'#000000', attr:true},
  {id:'sanft',    label:'Sanft',    bg:'#F6F3F9', text:'#2A2035', attr:true},
].forEach(t=>FHEM.registerTheme({kind:'bg',...t}));
function applyBg(id){
  document.documentElement.removeAttribute('data-bg');
  const t=themeRegistry.bg.find(t=>t.id===id);
  if(t && t.attr){
    if(id!=='warm') document.documentElement.setAttribute('data-bg',id);
  }else if(t && t.vars){
    const vars = (effectiveIsDark() && t.darkVars) ? {...t.vars,...t.darkVars} : t.vars;
    const st=document.documentElement.style;
    for(const [k,v] of Object.entries(vars)) st.setProperty(k,v);
  }
}
// Nach dem Laden von Modulen werden aktuell gewählte Themes erneut
// angewendet, falls ihre Definition erst durch ein Modul nachgeliefert
// wurde (verhindert, dass ein Modul-Theme beim Boot kurz nicht greift).
function reapplyThemesAfterModuleLoad(){
  if(S.accent) applyAccent(S.accent,S.accentCustom);
  if(S.bgTheme) applyBg(S.bgTheme);
}
function setBg(id){
  S.bgTheme=id;
  applyBg(id);
  localStorage.setItem('fhem_bg',id);
  saveConfig();
  render();
}

// ── Dichte: kompakt vs. komfortabel ───────────────────────
function applyDensity(id){
  app.classList.toggle('density-compact', id==='compact');
}
function setDensity(id){
  S.density=id;
  applyDensity(id);
  localStorage.setItem('fhem_density',id);
  saveConfig();
  render();
}

// Sofort die zuletzt bekannten Einstellungen anwenden (aus localStorage),
// damit beim Neuladen kein kurzes Aufblitzen der Standardwerte passiert,
// bevor die FHEM-Konfig geladen ist.
applyMode(localStorage.getItem('fhem_theme_mode')||'system');
{
  const savedAccent=localStorage.getItem('fhem_accent')||'karamell';
  const savedCustom=localStorage.getItem('fhem_accent_custom')||'';
  S.accent=savedAccent;
  if(savedCustom) S.accentCustom=savedCustom;
  applyAccent(savedAccent,savedCustom);
}
S.bgTheme=localStorage.getItem('fhem_bg')||'warm';
applyBg(S.bgTheme);
S.density=localStorage.getItem('fhem_density')||'comfortable';
applyDensity(S.density);

// ── Konfiguration: FHEM-Dummy als Speicher ───────────────

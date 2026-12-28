// Die vier Bereiche Start, Geräte, Automatik und Mehr: untere Leiste, die Seiten
// "Automatik" und "Mehr" und der Rückweg. Start und Geräte stehen in dash-screen.js.
//
// Eine Seite meldet sich mit menu:{where, icon, farbe, label, sub, reihe} an:
//   where:'automatik'   Kachel unter Automatik
//   where:'admin'       Kachel im Werkzeugkasten (gruppe:'dateien'|'geraete'|'autodash')
//   where:'settings'    unter Mehr, gruppe:'aussehen'|'zugang'; ohne Gruppe unter "Weitere"
//   geraete:['shutter'] erst zeigen, wenn es so ein Gerät gibt
//   wenn:()=>bool       nur zeigen, wenn es passt
//   bereich:'geraete'   an der Seite selbst: welcher Reiter der Leiste leuchtet
const BEREICHE=[['start','Start','ti-home-2','goHome()'],['geraete','Geräte','ti-layout-grid','goGeraete()'],['automatik','Automatik','ti-clock-play',"goScreen('automatik')"],['mehr','Mehr','ti-dots','goMehr()']];
const BEREICH_VON={verwaltung:'geraete',geraete:'geraete',devicecategories:'geraete'};
function menuVon(id){ const s=screenRegistry[id]; return s?.menu||null; }
function menuPasst(menu){
  return !menu.geraete || !S.allDevices.length || S.allDevices.some(d=>menu.geraete.includes(detectNaturalType(d).type));
}
function menueEintraege(where){
  return Object.keys(screenRegistry).map(id=>({id,...menuVon(id)})).filter(m=>m.where===where&&menuPasst(m)&&(!m.wenn||m.wenn())).sort((a,b)=>(a.reihe??50)-(b.reihe??50));
}
function bereichVon(s){
  if(s==='dash') return S.activeTab==='__home__'||S.dashVon==='start'?'start':'geraete';
  return BEREICH_VON[s]||screenRegistry[s]?.bereich||(s==='automatik'||menuVon(s)?.where==='automatik'?'automatik':'mehr');
}
// ── Untere Leiste ────────────────────────────────────────
// Sie steht neben #app und bleibt damit auf allen Seiten stehen
function leisteZeigen(){
  let n=$('bnav'); const ohne=['loading','setup','pick'].includes(S.screen)&&!S.selectedIds.size||['loading','einrichtung'].includes(S.screen);
  document.documentElement.classList.toggle('mit-leiste',!ohne);
  document.documentElement.classList.toggle('werkzeug',S.screen==='admin');
  if(ohne){ n?.remove(); return; }
  if(!n){ n=document.createElement('nav'); n.id='bnav'; n.className='bnav'; n.setAttribute('aria-label','Hauptmenü'); document.body.appendChild(n); }
  const an=bereichVon(S.screen);
  if(n.dataset.an!==an){ n.dataset.an=an; n.innerHTML=BEREICHE.map(([id,t,i,js])=>`<button class="bnav-item${id===an?' active':''}" ${id===an?'aria-current="page"':''} onclick="${js};scrollTo(0,0)"><span>${bIcon(i)}</span>${t}</button>`).join(''); }
}
function goGeraete(){
  S.dashVon='geraete'; S.activeTab='__geraete__'; goScreen('dash'); scrollTo(0,0);
}
// Über die Leiste, nicht als Rückweg: deshalb ohne die Umleitung in goScreen
function goMehr(){ S.screen='settings'; goScreen('settings'); }
// Zurück aus Unterseiten. Vor der Einrichtung folgt es der Kette der ersten Schritte.
function settingsBack(onboardingFallback){
  goScreen(S.selectedIds.size?'settings':onboardingFallback);
}

// ── Automatik ────────────────────────────────────────────
// Was heute von selbst passiert, als [Stunde, Symbol, Farbe, Text]; die Funktionen melden es
const heuteEreignisse=()=>FHEM.alle('heute').flat().sort((a,b)=>a[0]-b[0]);
function heuteHtml(){
  const l=heuteEreignisse(); if(!l.length) return '';
  const j=bJetzt(), n=l.find(x=>x[0]>j), r=astroDevice()?.Readings||{}, auf=bStd(r.SunRise?.Value||r.ObsSunrise?.Value)??7, unter=bStd(r.SunSet?.Value||r.ObsSunset?.Value)??18, p=t=>t/24*100;
  // Liegen Zeiten eng beieinander, rücken die Zeichen auseinander
  const x=l.map(e=>p(e[0])); for(let i=0;i<x.length;i++) x[i]=Math.max(x[i],i?x[i-1]+13:6); for(let i=x.length-1;i>=0;i--) x[i]=Math.min(x[i],i===x.length-1?94:x[i+1]-13);
  return `<div class="b-karte b-heute"><div class="b-zwei"><b>Heute</b><small>${n?`Als Nächstes: ${bUhr(n[0])}, ${n[3]}`:'Für heute ist alles erledigt'}</small></div>
    <div class="b-punkte">${l.map((e,i)=>`<span style="left:${x[i].toFixed(1)}%" title="${e[3]}">${bFleck(e[1],e[2],true)}<b>${bUhr(e[0])}</b></span>`).join('')}</div>
    <div class="b-sonne" style="--auf:${p(auf).toFixed(1)}%;--unter:${p(unter).toFixed(1)}%"><i style="left:${p(j).toFixed(1)}%"></i></div></div>`;
}
function renderAutomatik(){
  const modus=FHEM.run('automatik.modus')||'';
  app.innerHTML=bKopf('Automatik','Was von selbst passiert')+`<div class="b-seite">${heuteHtml()}
    ${modus?bUeber('So läuft das Haus')+modus:''}
    <div class="b-raster">${menueEintraege('automatik').map(m=>bKachel(m.icon||'ti-puzzle',m.farbe||'grau',m.label,(typeof m.stand==='function'&&m.stand())||m.sub||'',`goScreen('${m.id}')`)).join('')}${FHEM.alle('automatik.kacheln').join('')}</div>${menueEintraege('automatik').length?'':`<div class="b-karte"><b>Noch läuft nichts von selbst</b><p class="ga-text" style="margin:6px 0 14px">Zeitpläne, Regeln, Heizung und Sonnenschutz sind Module. Hol dir nur, was du brauchst.</p><button class="btn-primary" style="width:100%" onclick="goScreen('store')">Zum Store</button></div>`}</div>`;
}

// ── Mehr ─────────────────────────────────────────────────
function renderMehr(){
  const alle=menueEintraege('settings'), gr=g=>alle.filter(m=>m.gruppe===g).map(m=>bMini(m.icon,m.farbe||'grau',m.label,m.js||`goScreen('${m.id}')`)), kasten=!!screenRegistry.admin, rest=[...alle.filter(m=>!m.gruppe),...(S.adminMode&&!kasten?[...menueEintraege('admin'),{id:'setup',icon:'ti-plug-connected',label:'Verbindung',sub:'Adresse von FHEM'}]:[])];
  const zugang=gr('zugang');
  const breit=(icon,f,t,s,js,marke='')=>`<button class="b-breit" onclick="${js}">${bFleck(icon,f)}<span><b>${t}</b><small>${s}</small></span>${marke}</button>`;
  const korb=typeof GV!=='undefined'&&GV.korb?GV.korb.length:null;
  if(korb===null&&typeof gvKorbLesen==='function') gvKorbLesen().then(()=>{ if(S.screen==='settings') renderMehr(); }).catch(()=>{ GV.korb=[]; });
  app.innerHTML=bKopf('Mehr','Dein AutoDash einrichten')+`<div class="b-seite">
    <button class="b-breit" onclick="enOeffnen()">${bFleck('ti-adjustments-horizontal','grau')}<span><b>Einrichtung</b><small>Standort, Geräte, Räume, Darstellung</small></span>${bIcon('ti-chevron-right')}</button>
    ${bUeber('Aussehen')}<div class="b-raster drei">${gr('aussehen').join('')}</div>
    ${bUeber('Zugang')}<div class="b-raster ${zugang.length>2?'drei':''}">${zugang.join('')}</div>
    ${S.adminMode?`<button class="b-breit" onclick="goScreen('store')">${bFleck('ti-download','regel')}<span><b>Store</b><small>Module herunterladen</small></span>${bIcon('ti-chevron-right')}</button><button class="b-breit" onclick="goScreen('module')">${bFleck('ti-apps','grau')}<span><b>Module</b><small>Installierte öffnen, ausschalten, entfernen</small></span>${bIcon('ti-chevron-right')}</button>`:''}
    ${bUeber('Pflege')}<div class="b-raster">${S.adminMode?breit('ti-cloud-download','sensor','Updates','AutoDash und FHEM',"goScreen('updates')"):''}${breit('ti-trash','grau','Papierkorb',korb?`${korb} ${korb===1?'Eintrag':'Einträge'}`:'Leer',"gvHeim();gvZeige('korb')")}${breit('ti-refresh','grau','App neu laden','Holt die neueste Version','nvNeuLaden()')}</div>
    ${rest.length?bUeber('Weitere')+`<div class="b-raster">${rest.map(m=>breit(m.icon||'ti-puzzle',m.farbe||'regel',m.label,m.sub||'',`goScreen('${m.id}')`)).join('')}</div>`:''}
    ${S.adminMode&&kasten?`<button class="b-breit dunkel" onclick="goScreen('admin')"><span class="b-fleck">${bIcon('ti-shield-lock')}</span><span><b>Werkzeugkasten</b><small>FHEM direkt, für Verwalter</small></span>${bIcon('ti-chevron-right')}</button>`:''}
    <div class="b-karte b-zwei"><span><b>Verwalter auf diesem Gerät</b><small>Schaltet Updates, Technik und den Werkzeugkasten frei</small></span>${bSchalter(S.adminMode,'Verwalter auf diesem Gerät','toggleAdminMode(this.checked)')}</div>
    <p class="b-version">Version ${BUILD_VERSION.replace(/^.*-(v\d+)$/,'$1')}</p></div>`;
}

function schalterMerken(key,feld,on){ S[feld]=!!on; localStorage.setItem(key,on?'1':'0'); render(); }
function toggleAdminMode(on){ schalterMerken('fhem_admin','adminMode',on); }
function toggleShowExtraReadings(on){ schalterMerken('fhem_extra_readings','showExtraReadings',on); }
function toggleShowHomeCmdBar(on){ schalterMerken('fhem_home_cmdbar','showHomeCmdBar',on); }

// Ältere Seiten haben ihren Zurück-Knopf rechts. Er wandert bei jedem Zeichnen nach links.
new MutationObserver(()=>{
  const k=app.querySelector('.dash-header'), i=k?.querySelector('.ti-arrow-left'), b=i?.closest('.icon-btn'); if(!b) return;
  const js=b.getAttribute('onclick'), z=document.createElement('button'), h=b.parentElement;
  z.className='b-zurueck'; z.setAttribute('aria-label','Zurück'); z.setAttribute('onclick',js); z.innerHTML=bIcon('ti-chevron-left');
  b.remove(); k.prepend(z); if(h!==k&&!h.children.length) h.remove();
}).observe(app,{childList:true});

// Tippen auf den Namen einer Karte öffnet die Seite des Geräts
app.addEventListener('click',e=>{
  if(S.screen!=='dash'||!e.target.closest('.card-name')||e.target.closest('button,input,label,.card-config-btn')) return;
  const n=e.target.closest('[data-dev]')?.dataset.dev; if(n&&typeof gvOeffnen==='function') gvOeffnen(n);
});

[
  {id:'setup',    render:renderSetup},
  {id:'loading',  render:renderLoading},
  {id:'pick',     render:renderPick},
  {id:'dash',     render:renderDash},
  {id:'automatik',render:renderAutomatik},
  {id:'settings', render:renderMehr},
  {id:'modules',  render:renderModulesScreen},
].forEach(s=>FHEM.registerScreen(s));

// Die vier Bereiche Start, Geräte, Automatik und Mehr: untere Leiste, die Seiten
// "Automatik" und "Mehr" und der Rückweg. Start und Geräte stehen in dash-screen.js.
//
// Eine Seite meldet sich mit menu:{where, icon, farbe, label, sub, reihe} an:
//   where:'automatik'   Kachel unter Automatik
//   where:'admin'       Kachel im Werkzeugkasten (gruppe:'dateien'|'geraete'|'autodash')
//   where:'settings'    unter Mehr, gruppe:'aussehen'|'zugang'; ohne Gruppe unter "Weitere"
//   geraete:['shutter'] erst zeigen, wenn es so ein Gerät gibt
const BEREICHE=[['start','Start','ti-home-2','goHome()'],['geraete','Geräte','ti-layout-grid','goGeraete()'],['automatik','Automatik','ti-clock-play',"goScreen('automatik')"],['mehr','Mehr','ti-dots','goMehr()']];
// Funktionen, die vor den vier Bereichen entstanden sind, kennen nur 'settings'
const MENUE_FEST={ferienmodus:{where:'automatik',farbe:'ferien',label:'Ferien',reihe:20}};
const BEREICH_VON={verwaltung:'geraete',geraete:'geraete',devicecategories:'geraete',weekprofile:'geraete',zeitplaene:'automatik',shuttertimers:'automatik',timerprofiles:'automatik',sonnenschutz:'automatik',sonnenschutzfassaden:'automatik',sonnenschutzbedingungen:'automatik',sonnenschutzausrichtung:'automatik',ferienheizung:'automatik'};
function menuVon(id){ const s=screenRegistry[id]; return s?.menu?{...s.menu,...MENUE_FEST[id]}:null; }
function menuPasst(menu){
  return !menu.geraete || !S.allDevices.length || S.allDevices.some(d=>menu.geraete.includes(detectNaturalType(d).type));
}
function menueEintraege(where){
  return Object.keys(screenRegistry).map(id=>({id,...menuVon(id)})).filter(m=>m.where===where&&menuPasst(m)).sort((a,b)=>(a.reihe??50)-(b.reihe??50));
}
function bereichVon(s){
  if(s==='dash') return S.activeTab==='__home__'||S.dashVon==='start'?'start':'geraete';
  return BEREICH_VON[s]||(s==='automatik'||menuVon(s)?.where==='automatik'?'automatik':'mehr');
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
// Was heute von selbst passiert, als [Stunde, Symbol, Farbe, Text]
function heuteEreignisse(){
  const tag=String(new Date().getDay()), auf={}, zu={}, plus=(o,t)=>{ if(t!==null) o[t]=(o[t]||0)+1; }, out=[];
  shutterWeekdayTimers().filter(d=>d.Attributes?.disable!=='1').forEach(d=>parseWeekdayTimerDef(d.Internals.DEF).segs.filter(s=>s.weekdays.includes(tag)).forEach(s=>plus(s.action==='Hoch'?auf:s.action==='Runter'?zu:{},bStd(s.time))));
  const oft=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,1).map(x=>+x[0]);
  oft(auf).forEach(t=>out.push([t,'ti-arrow-up','rollo','Rollläden auf']));
  oft(zu).forEach(t=>out.push([t,'ti-arrow-down','rollo','Rollläden zu']));
  const sommer=/^an$/i.test(sommermodusDevice()?.Internals?.STATE||''), sm=/(\d{2}:\d{2}):\d{2}/.exec(sonnenuntergangCheckTimeText(sonnenuntergangCheckDevice())||'');
  if(sm&&!sommer&&!Object.keys(zu).length) out.push([bStd(sm[1]),'ti-arrow-down','rollo','Rollläden zu']);
  const kurz=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][+tag], warm={}, kalt={};
  S.allDevices.filter(d=>d.Internals?.TYPE==='MAX').forEach(d=>{ const l=maxPlan(d,kurz); let a=null,k=null; l.forEach(([t,g],i)=>{ if(i&&g>l[i-1][1]&&a===null) a=t; if(i&&g<l[i-1][1]) k=t; }); plus(warm,a); plus(kalt,k); });
  oft(warm).forEach(t=>out.push([t,'ti-temperature','heiz','Heizung wärmer']));
  oft(kalt).forEach(t=>out.push([t,'ti-moon','heiz','Heizung kühler']));
  return out.sort((a,b)=>a[0]-b[0]);
}
// Wochenplan, wie ihn ein MAX-Ventil selbst meldet
function maxPlan(d,tag){
  const nr=['Sat','Sun','Mon','Tue','Wed','Thu','Fri'].indexOf(tag), r=d.Readings||{}, z=r[`weekprofile-${nr}-${tag}-time`]?.Value, g=r[`weekprofile-${nr}-${tag}-temp`]?.Value;
  if(!z||!g) return [];
  const T=g.split('/').map(parseFloat); return z.split('/').map((x,i)=>[bStd(x.trim()),T[i]]).filter(x=>x[0]!==null&&!isNaN(x[1])&&(x[0]<23.9||!x[0])); // ohne die technische Schaltzeit 23:55
}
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
  const s=sommermodusDevice(), an=/^an$/i.test(s?.Internals?.STATE||''), modus=FHEM.run('automatik.modus')||'';
  if(!S._sunsetCheckPending){ S._sunsetCheckPending=true; refreshSonnenuntergangCheck().finally(()=>{ setTimeout(()=>{ S._sunsetCheckPending=false; },60000); }); }
  app.innerHTML=bKopf('Automatik','Was von selbst passiert')+`<div class="b-seite">${heuteHtml()}
    ${modus?bUeber('So läuft das Haus')+modus:''}
    <div class="b-raster">${menueEintraege('automatik').map(m=>bKachel(m.icon||'ti-puzzle',m.farbe||'grau',m.label,(typeof m.stand==='function'&&m.stand())||m.sub||'',`goScreen('${m.id}')`)).join('')}
    ${s?bKachel('ti-sunset-2','heiz','Sommermodus',an?'An, abends bleibt offen':'Aus, abends geht zu',`toggleSommermodus(${!an})`,an?'An':''):''}</div></div>`;
}

// ── Mehr ─────────────────────────────────────────────────
function renderMehr(){
  const alle=menueEintraege('settings'), gr=g=>alle.filter(m=>m.gruppe===g).map(m=>bMini(m.icon,m.farbe||'grau',m.label,m.js||`goScreen('${m.id}')`)), rest=alle.filter(m=>!m.gruppe);
  const zugang=gr('zugang'); if(S.allDevices.find(d=>d.Internals?.NAME===CFG_DEVICE)?.Readings?.aussen?.Value) zugang.push(bMini('ti-users','licht','Personen','mehrPersonen()'));
  const breit=(icon,f,t,s,js,marke='')=>`<button class="b-breit" onclick="${js}">${bFleck(icon,f)}<span><b>${t}</b><small>${s}</small></span>${marke}</button>`;
  const korb=typeof GV!=='undefined'&&GV.korb?GV.korb.length:null;
  if(korb===null&&typeof gvKorbLesen==='function') gvKorbLesen().then(()=>{ if(S.screen==='settings') renderMehr(); }).catch(()=>{ GV.korb=[]; });
  app.innerHTML=bKopf('Mehr','Dein AutoDash einrichten')+`<div class="b-seite">
    <button class="b-breit" onclick="enOeffnen()">${bFleck('ti-adjustments-horizontal','grau')}<span><b>Einrichtung</b><small>Standort, Geräte, Räume, Darstellung</small></span>${bIcon('ti-chevron-right')}</button>
    ${bUeber('Aussehen')}<div class="b-raster drei">${gr('aussehen').join('')}</div>
    ${bUeber('Zugang')}<div class="b-raster ${zugang.length>2?'drei':''}">${zugang.join('')}</div>
    ${bUeber('Pflege')}<div class="b-raster">${S.adminMode?breit('ti-cloud-download','sensor','Updates','AutoDash und FHEM',"goScreen('updates')"):''}${breit('ti-trash','grau','Papierkorb',korb?`${korb} ${korb===1?'Eintrag':'Einträge'}`:'Leer',"gvHeim();gvZeige('korb')")}${breit('ti-refresh','grau','App neu laden','Holt die neueste Version','nvNeuLaden()')}</div>
    ${rest.length?bUeber('Weitere')+`<div class="b-raster">${rest.map(m=>breit(m.icon||'ti-puzzle',m.farbe||'regel',m.label,m.sub||'',`goScreen('${m.id}')`)).join('')}</div>`:''}
    ${S.adminMode?`<button class="b-breit dunkel" onclick="goScreen('admin')"><span class="b-fleck">${bIcon('ti-shield-lock')}</span><span><b>Werkzeugkasten</b><small>FHEM direkt, für Verwalter</small></span>${bIcon('ti-chevron-right')}</button>`:''}
    <div class="b-karte b-zwei"><span><b>Verwalter auf diesem Gerät</b><small>Schaltet Updates, Technik und den Werkzeugkasten frei</small></span>${bSchalter(S.adminMode,'Verwalter auf diesem Gerät','toggleAdminMode(this.checked)')}</div>
    <p class="b-version">Version ${BUILD_VERSION.replace(/^.*-(v\d+)$/,'$1')}</p></div>`;
}
function mehrPersonen(){ try{ location.href=JSON.parse(S.allDevices.find(d=>d.Internals?.NAME===CFG_DEVICE).Readings.aussen.Value).adresse+'_aussen/#verwalten'; }catch{ goScreen('aussen'); } }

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

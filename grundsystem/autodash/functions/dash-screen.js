async function startDash(){
  S.screen='loading'; render();
  await pollAll();
  S.screen='dash';
  S.activeTab='__home__'; S.dashVon='start';
  render();
  clearInterval(S.pollTimer);
  S.pollTimer=setInterval(pollAll,30000);
}

function updateClock(){
  const el=$('clock'); if(!el) return; const j=new Date();
  el.textContent=j.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'})+', '+j.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})+' Uhr';
}
// Raum-Icons
const ROOM_ICONS = {
  wohnzimmer:'ti-sofa', schlafzimmer:'ti-bed', bad:'ti-bath',
  kueche:'ti-chef-hat', küche:'ti-chef-hat', arbeitszimmer:'ti-desk',
  buero:'ti-desk', büro:'ti-desk', kinder:'ti-building-playground',
  dg:'ti-stairs-up', og:'ti-stairs-up', eg:'ti-home-2',
  garten:'ti-plant', keller:'ti-stairs-down', garage:'ti-car',
  flur:'ti-door', diele:'ti-door', bad:'ti-bath',
};
function roomIcon(name){
  const key=name.toLowerCase();
  for(const [k,v] of Object.entries(ROOM_ICONS)) if(key.includes(k)) return v;
  return 'ti-home-2';
}

// TYPE_ORDER/TYPE_LABELS werden aus der Geräteklassen-Registry UND den
// benutzerdefinierten Kategorien (S.deviceCategories) abgeleitet, nicht
// mehr als feste Liste gepflegt — jeder per Modul registrierte Gerätetyp
// UND jede vom Nutzer angelegte Kategorie taucht damit automatisch in
// Gruppierung, Filter-Chips und der "Geräteklassen-Kacheln"-Auswahl auf,
// ohne dass diese Datei angefasst werden muss. 'generic' bleibt als
// Auffangkategorie für unbekannte Geräte fest am Ende.
function currentTypeOrder(){
  const catOrder=[...(S.deviceCategories||[])].sort((a,b)=>(a.order??50)-(b.order??50)).map(c=>'cat:'+c.id);
  return [...deviceTypes.map(t=>t.type), ...catOrder, 'generic'];
}
function currentTypeLabels(){
  const out={generic:'Weitere'};
  for(const t of deviceTypes) out[t.type]=t.label||t.type;
  for(const c of (S.deviceCategories||[])) out['cat:'+c.id]=c.name;
  return out;
}

// Überschrift einer Geräteart, überall in der Mehrzahl
const ART_NAMEN={shutter:'Rollläden',thermostat:'Heizung',sensor:'Sensoren',light:'Licht',switch:'Schalter',button:'Taster',cul_tcm97001:'Funk-Außensensoren',generic:'Alle anderen'};
const artName=t=>ART_NAMEN[t]||currentTypeLabels()[t]||t;
// Ein Heizkörper mit "Zusätzlich als Sensor zeigen" steht zweimal in der Liste. Hat nur einer der
// beiden Einträge einen Raum, gilt er für beide, sonst bliebe der andere immer unter "Ohne Raum".
const zwilling=id=>isSensorDupId(id)?realNameFromDupId(id):sensorDupId(id);
const raumFuer=id=>S.rooms.find(r=>r.deviceIds.includes(id))||S.rooms.find(r=>r.deviceIds.includes(zwilling(id)));
// Alle Geräte des Dashboards, nach Art sortiert
function dashListen(){
  const ids=allAssignableIds(), alle=new Set(ids);
  // Gruppen-Schalter aus FHEM (Raum "Gruppen", structure oder so benannt) sind keine einzelnen Geräte
  const gruppe=id=>!isSensorDupId(id)&&(/(^|[._])gruppe([._]|$)/i.test(id)||geraetZu(id)?.Internals?.TYPE==='structure'||(geraetZu(id)?.Attributes?.room||'').split(',').some(r=>r.trim().toLowerCase()==='gruppen'));
  // detectNaturalType statt detectType: Eine eigene Kategorie soll ein Gerät
  // nicht aus diesen festen Listen nehmen
  const typ=id=>{ if(isSensorDupId(id)) return 'sensor'; const d=geraetZu(id); return d?detectNaturalType(d).type:null; };
  const T=new Map(ids.map(id=>[id,typ(id)])), von=t=>ids.filter(id=>T.get(id)===t), zugeordnet=new Set(S.rooms.flatMap(r=>r.deviceIds));
  return {ids,alle,von,gruppen:ids.filter(gruppe),rollo:von('shutter').filter(id=>!gruppe(id)),
    // Von Hand gewählt (Anzeige eines Geräts) geht vor der Erkennung
    sensor:ids.filter(id=>S.sensorTabOverride?.[id]??isSensorLikeType(T.get(id))),
    heizung:ids.filter(id=>S.heatingTabOverride?.[id]??isThermostatLikeType(T.get(id))),
    licht:ids.filter(id=>['light','switch'].includes(T.get(id))&&!gruppe(id)),
    ohneRaum:ids.filter(id=>!zugeordnet.has(id)&&!zugeordnet.has(zwilling(id)))};
}
const dashRaeume=L=>S.rooms.filter(r=>!r.hideFromHome&&r.deviceIds.some(id=>L.alle.has(id)));
const raumSymbol=r=>r.icon||roomIcon(r.name);
const RAUM_FARBEN=['rollo','heiz','regel','sensor','ferien','licht'];
const viele=(n,e,m)=>`${n} ${n===1?e:m}`;

function renderDash(){
  const L=dashListen(), t=S.activeTab;
  const kopf=t==='__home__'?startHtml(L):t==='__geraete__'?geraeteHtml(L):t==='__shutters__'?rollosHtml(L):t==='__heating__'?heizungHtml(L):listeHtml(L);
  app.innerHTML=kopf;
  updateClock(); clearInterval(S.clock); S.clock=setInterval(updateClock,20000);
  $('home-cmd-input')?.addEventListener('keydown',e=>{ if(e.key==='Enter') runHomeCmd(); });
  leisteZeigen();
}

// ── Start ────────────────────────────────────────────────
// Temperatur eines beliebigen FHEM-Geräts, auch wenn es nicht im Dashboard liegt
function fuehlerWert(id){
  let t=temperaturVon(id); if(!isNaN(t)) return t;
  const R=geraetZu(id)?.Readings||{}, k=Object.keys(R).find(k=>/^(temperature|temperatur|temp|temp_?c|tc|measured-temp|(temp\w*_?)?(outdoor|out|au(ß|ss)en)(_?temp\w*)?)$/i.test(k)&&!isNaN(parseFloat(R[k].Value)));
  return k?parseFloat(R[k].Value):NaN;
}
// Ohne eigene Wahl: der Fühler, den eine Funktion nennt, sonst ein Sensor mit passendem Namen oder Raum
function aussenAutomatisch(L){
  return [FHEM.run('aussen'),...L.sensor.filter(id=>/(au(ß|ss)en|outdoor|vordach|garten|balkon)/i.test([id,nameVon(id),S.rooms.find(r=>r.deviceIds.includes(id))?.name].join(' ')))].filter(id=>id&&!isNaN(fuehlerWert(id))).sort((a,b)=>messFrisch(b)-messFrisch(a))[0];
}
function aussenTemperatur(L){
  if(S.aussenSensor==='-') return NaN;
  const id=S.aussenSensor||aussenAutomatisch(L); return id&&messFrisch(id)?fuehlerWert(id):NaN;
}
// Tageslauf der Sonne als Bogen, auch für die Wetterfunktion
function sonnenBogenHtml(){
  const r=astroDevice()?.Readings||{}, auf=bStd(r.SunRise?.Value||r.ObsSunrise?.Value), unter=bStd(r.SunSet?.Value||r.ObsSunset?.Value);
  let bogen='';
  if(auf!==null&&unter!==null){
    const a=Math.max(0,Math.min(1,(bJetzt()-auf)/(unter-auf))), w=Math.PI*(1-a), x=75+67*Math.cos(w), y=62-54*Math.sin(w), tag=a>0&&a<1;
    bogen=`<svg class="b-bogen" role="img" aria-label="Sonnenaufgang ${bUhr(auf)}, Untergang ${bUhr(unter)}" width="150" height="80" viewBox="0 0 150 80"><path class="ganz" d="M8 62A67 54 0 0 1 142 62"></path>${tag?`<path class="weg" d="M8 62A67 54 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}"></path><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9"></circle>`:''}<path class="boden" d="M2 62h146"></path><text x="2" y="77">${bUhr(auf)}</text><text x="148" y="77" text-anchor="end">${bUhr(unter)}</text></svg>`;
  }
  return bogen;
}
function wetterHtml(L){
  const eigen=FHEM.run('start.wetter',L); if(eigen!==undefined) return eigen;
  const t=aussenTemperatur(L), bogen=sonnenBogenHtml(), id=S.aussenSensor==='-'?'':S.aussenSensor||aussenAutomatisch(L), a=id&&messAlter(id); if(isNaN(t)&&!bogen&&!a?.alt) return '';
  return `<button class="b-karte b-wetter" onclick="goScreen('startseite')" aria-label="Außentemperatur und Sonnenstand, Anzeige ändern">${isNaN(t)?`<span>${a?.alt?`<b>–</b><small>draußen, letzter Wert ${a.text}</small>`:''}</span>`:`<span><b>${bGrad(t)}</b><small>draußen</small></span>`}${bogen}</button>`;
}
// Kacheln für Gerätearten. Ohne eigene Auswahl: Rollläden, Heizung, Licht
function artKacheln(L){
  const wahl=S.homeDeviceClasses?.length?S.homeDeviceClasses:['shutter','thermostat','light'], out=[], k=(bild,t,s,tab)=>out.push(`<button class="b-art" onclick="switchTab('${tab}','start')">${bild}<b>${t}</b><small>${s}</small></button>`);
  const erst=['shutter','thermostat','light','switch','sensor'], rang=t=>(erst.indexOf(t)+1)||9;
  for(const t of currentTypeOrder().filter(t=>wahl.includes(t)||(t==='light'&&wahl.includes('switch'))).sort((a,b)=>rang(a)-rang(b))){
    if(t==='shutter'){ if(L.rollo.length){ const P=L.rollo.map(rolloPct), w=P.filter(p=>p!==null), auf=w.filter(p=>p>5).length; k(bFenster(w.length?w.reduce((a,b)=>a+b,0)/w.length:null,50,58),'Rollläden',w.length?auf+' offen':viele(L.rollo.length,'Gerät','Geräte'),'__shutters__'); } }
    else if(t==='thermostat'){ if(L.heizung.length){ const W=L.heizung.map(id=>thermoWerte(isSensorDupId(id)?realNameFromDupId(id):id)), I=W.filter((w,i)=>messFrisch(L.heizung[i])).map(w=>w.ist).filter(x=>!isNaN(x)), m=I.reduce((a,b)=>a+b,0)/I.length, n=W.filter(w=>w.heizt).length; k(bRing(I.length?bGrad(m):'–',(m-10)/20,'heiz',58,7,15),'Heizung',n?viele(n,'heizt','heizen'):'Alle warm genug','__heating__'); } }
    else if(t==='light'||t==='switch'){ if(L.licht.length&&!out.licht){ out.licht=true; const n=L.licht.filter(lichtAn).length; k(`<span class="b-lampe f-licht${n?' an':''}">${bIcon('ti-bulb')}</span>`,'Licht und Schalter',n?n+' an':'Alles aus','__licht__'); } }
    else{ const l=t==='sensor'?L.sensor:t.startsWith('cat:')?L.ids.filter(id=>S.deviceCategoryOverride?.[id]===t.slice(4)):L.von(t); if(l.length) k(`<span class="b-lampe f-${t==='sensor'?'sensor':'grau'}">${bIcon(typeIcon(t))}</span>`,escapeHtml(artName(t)),viele(l.length,'Gerät','Geräte'),t==='sensor'?'__sensors__':'__type__'+t); }
  }
  return out.length?`<div class="b-raster ${out.length===1?'eins':out.length===2||out.length===4?'':'drei'}">${out.join('')}</div>`:'';
}
function startHtml(L){
  const R=dashRaeume(L), pins=(S.homePinnedDevices||[]).filter(id=>L.alle.has(id));
  const cmd=S.adminMode&&S.showHomeCmdBar&&window.runHomeCmd?`<div class="b-karte"><div class="url-row" style="margin:0"><input id="home-cmd-input" type="text" aria-label="FHEM-Befehl" placeholder="FHEM-Befehl" autocomplete="off" spellcheck="false"><button class="btn-primary" onclick="runHomeCmd()">Senden</button></div><div class="cmd-log" id="home-cmd-log"></div></div>`:'';
  const kachel=(r,i)=>{ const w=raumWerte(r,L); return `<button class="b-raum${w.licht?' hell':''}" onclick="switchTab('${r.id}','start')"><span>${bFleck(raumSymbol(r),RAUM_FARBEN[i%6])}<b>${escapeHtml(r.name)}</b><small>${w.temp===undefined?viele(w.anzahl,'Gerät','Geräte'):bGrad(w.temp)}</small><span class="b-arten">${w.arten}</span></span></button>`; };
  const raeume=S.startAnsicht==='haus'&&R.length?hausHtml(R,L):`<div class="b-raster raeume">${R.map(kachel).join('')}</div>`;
  return bKopf(escapeHtml(S.hausName||'Zuhause'),'<span id="clock"></span>',{rechts:`<span class="status-dot" id="status-dot"></span><button class="icon-btn" id="refresh-btn" onclick="softReload()" aria-label="Aktualisieren">${bIcon('ti-refresh')}</button>`})
   +(FHEM.run('start.hinweis')||'')+`<div class="b-seite" id="dash-content">${cmd}${wetterHtml(L)+(FHEM.run('start.anwesend')||'')+(FHEM.run('start.kalender')||'')+(FHEM.run('start.auto')||'')+FHEM.alle('start.karte',L).join('')+(FHEM.run('start.band')||'')+artKacheln(L)}
   ${pins.length?bUeber('Angeheftet')+`<div class="b-karten">${pins.map(renderPinnedDeviceCard).join('')}</div>`:''}
   ${!R.length?'':S.startAnsicht==='haus'?raeume:bUeber('Räume')+raeume}
   ${L.ohneRaum.length?`<button class="b-text" onclick="switchTab('__unassigned__','start')">${viele(L.ohneRaum.length,'Gerät','Geräte')} ohne Raum</button>`:''}
   ${L.ids.length?`<button class="b-text" onclick="goScreen('startseite')">Startseite anpassen</button>`:`<div class="b-karte"><b>Noch keine Geräte</b><p class="ga-text">Der Assistent sucht, was FHEM schon kennt, und hilft beim Anlernen.</p><button class="btn-primary" style="width:100%" onclick="gaZeige('start')">Geräte hinzufügen</button></div>`}</div>`;
}
// ── Räume nach Stockwerk ──────────────────────────────────
const ETAGEN=[[2,'Dachgeschoss'],[1,'Obergeschoss'],[0,'Erdgeschoss'],[-1,'Keller'],['d','Draußen']];
// Solange nichts gewählt ist, entscheidet der Name
function etageVon(r){
  if(r.etage!==undefined) return r.etage;
  const n=r.name.toLowerCase();
  return /garten|terrasse|balkon|drau|au(ß|ss)en|garage|hof|vordach/.test(n)?'d':/keller|^kg|wasch|hobby/.test(n)?-1:/dach|^dg|\bdg\b|studio/.test(n)?2:/schlaf|kind|^og|\bog\b|ober|arbeit|büro|buero|gäste/.test(n)?1:0;
}
function hausHtml(R,L){
  const zimmer=r=>{ const w=raumWerte(r,L); return `<button class="${w.licht?'hell':''}" onclick="switchTab('${r.id}','start')"><b>${escapeHtml(r.name)}</b><small>${w.temp===undefined?viele(w.anzahl,'Gerät','Geräte'):bGrad(w.temp)}</small><span class="b-arten">${w.arten}</span></button>`; };
  // Höchstens drei Räume nebeneinander, eine letzte Reihe füllt die ganze Breite
  const reihen=l=>{ const n=l.length<=3?1:Math.ceil(l.length/3), out=[]; let i=0; for(let k=0;k<n;k++){ const m=Math.ceil((l.length-i)/(n-k)); out.push(l.slice(i,i+m)); i+=m; } return out; };
  const etage=e=>{ const l=R.filter(r=>String(etageVon(r))===String(e)); return l.length?reihen(l).map(x=>`<div class="b-etage${e===-1?' keller':''}${x.length>2?' eng':''}">${x.map(zimmer).join('')}</div>`).join(''):''; };
  return `<div class="b-haus">${ETAGEN.map(([e,name])=>{ const x=etage(e); return x?`${bUeber(name)}<div class="b-waende">${x}</div>`:''; }).join('')}</div>`;
}

// ── Geräte ───────────────────────────────────────────────
const KURVE='<svg class="b-kurve" aria-hidden="true" width="120" height="52" viewBox="0 0 120 52"><path class="fl" d="M2 40C14 38 18 18 32 20S52 42 66 34 86 8 98 12 112 24 118 20V52H2Z"></path><path class="li" d="M2 40C14 38 18 18 32 20S52 42 66 34 86 8 98 12 112 24 118 20"></path></svg>';
function geraeteHtml(L){
  const nachRaum=S.geraeteAnsicht==='raum', gross=(bild,t,s,tab)=>`<button class="b-gross" onclick="switchTab('${tab}','geraete')"><span>${bild}</span><b>${t}</b><small>${s}</small></button>`, fl=(i,f)=>`<span class="b-lampe f-${f}">${bIcon(i)}</span>`;
  let kacheln='';
  if(nachRaum) kacheln=S.rooms.filter(r=>r.deviceIds.some(id=>L.alle.has(id))).map((r,i)=>gross(fl(raumSymbol(r),RAUM_FARBEN[i%6]),escapeHtml(r.name),viele(r.deviceIds.filter(id=>L.alle.has(id)).length,'Gerät','Geräte'),r.id)).join('')+(L.ohneRaum.length?gross(fl('ti-dots','grau'),'Ohne Raum',viele(L.ohneRaum.length,'Gerät','Geräte'),'__unassigned__'):'')+gross(fl('ti-layout-grid','grau'),'Alle',viele(L.ids.length,'Gerät','Geräte'),'__all__');
  else{
    const P=L.rollo.map(rolloPct).filter(p=>p!==null), I=L.heizung.filter(messFrisch).map(temperaturVon).filter(x=>!isNaN(x)), m=I.reduce((a,b)=>a+b,0)/I.length, an=L.licht.filter(lichtAn).length, T=currentTypeLabels();
    if(L.rollo.length) kacheln+=gross(bFenster(100,38,50)+bFenster(50,38,50)+bFenster(0,38,50),'Rollläden',L.rollo.length+(P.length?`, davon ${P.filter(p=>p>5).length} offen`:''),'__shutters__');
    if(L.heizung.length) kacheln+=gross(bRing(I.length?bGrad(m):'–',(m-10)/20,'heiz',56,7,14),'Heizung',viele(L.heizung.length,'Thermostat','Thermostate'),'__heating__');
    if(L.licht.length) kacheln+=gross(fl('ti-bulb','licht')+fl('ti-plug-connected','grau'),'Licht und Schalter',L.licht.length+(an?`, davon ${an} an`:', alle aus'),'__licht__');
    if(L.sensor.length) kacheln+=gross(KURVE,'Sensoren',viele(L.sensor.length,'Gerät','Geräte'),'__sensors__');
    if(L.gruppen.length) kacheln+=gross(fl('ti-stack-2','regel'),'Gruppen',viele(L.gruppen.length,'Gruppe','Gruppen'),'__gruppen__');
    for(const t of currentTypeOrder()) if(!['shutter','thermostat','sensor','light','switch'].includes(t)){ const l=t.startsWith('cat:')?L.ids.filter(id=>S.deviceCategoryOverride?.[id]===t.slice(4)):L.von(t); if(l.length) kacheln+=gross(fl(t==='generic'?'ti-dots':typeIcon(t),t.startsWith('cat:')?'ferien':'grau'),escapeHtml(artName(t)),viele(l.length,'Gerät','Geräte'),'__type__'+t); }
  }
  const probleme=typeof gvProblem==='function'?gvGeraete().filter(d=>S.selectedIds.has(d.Internals.NAME)&&gvProblem(d)):[], p=probleme[0];
  return bKopf('Geräte',viele(L.ids.length,'Gerät','Geräte'),{rechts:`<button class="b-neu" onclick="gaZeige('start')">${bIcon('ti-plus')}Neu</button>`})+`<div class="b-seite">
    ${FHEM.run('geraete.hinweis')||''}
    <button class="b-suche" onclick="geraeteSuchen()">${bIcon('ti-search')}Gerät suchen</button>
    ${bSeg([['art','Nach Art','',"geraeteAnsicht('art')"],['raum','Nach Raum','',"geraeteAnsicht('raum')"]],nachRaum?'raum':'art')}
    ${p?`<button class="b-breit f-heiz voll" onclick="gvHeim();gvFilter('probleme')">${bIcon('ti-alert-triangle')}<span><b>${probleme.length===1?escapeHtml(gvProblem(p)):probleme.length+' Geräte brauchen dich'}</b><small>${escapeHtml(probleme.slice(0,3).map(d=>gvTitel(d.Internals.NAME)).join(', '))}</small></span>${bIcon('ti-chevron-right')}</button>`:''}
    <div class="b-raster">${kacheln}</div>
    <button class="b-text" onclick="gvHeim()">Alle Geräte verwalten</button></div>`;
}
function geraeteAnsicht(a){ S.geraeteAnsicht=a; renderDash(); }
function geraeteSuchen(){ gvHeim(); $('gv-suche')?.focus(); }

// ── Rollläden und Heizung ────────────────────────────────
function nachRaum(ids){
  const g=new Map(); sortIdsByRoomThenAlpha(ids).forEach(id=>{ const r=raumFuer(id)?.name||'Ohne Raum'; if(!g.has(r)) g.set(r,[]); g.get(r).push(id); });
  return [...g];
}
const gesperrt=id=>!!S.deviceConfig?.[id]?.locked;
// Eine Zeile je Gerät, überall gleich: in den Listen, im Raum und angeheftet
const rolloZeile=id=>{ const p=rolloPct(id), z=FHEM.run('rollo.zeile',id); return `<div class="b-zeile"><button class="b-haupt" onclick="gvOeffnen('${id}')">${bFenster(p,40,48)}<span><b>${nameHtml(id)}</b><small>${gesperrt(id)?'Gesperrt':z||rolloText(p)}</small></span></button>${gesperrt(id)?bIcon('ti-lock','leise'):bRund('ti-arrow-up',nameVon(id)+' auf',`rolloFahr('${id}','auf')`)+bRund(isSomfy(id)?'My':'50',nameVon(id)+(isSomfy(id)?' My: anhalten oder Lieblingsposition':' halb'),`rolloFahr('${id}','my')`)+bRund('ti-arrow-down',nameVon(id)+' zu',`rolloFahr('${id}','zu')`)}</div>`; };
const heizZeile=id=>{ const n=isSensorDupId(id)?realNameFromDupId(id):id, w=thermoWerte(n), a=messAlter(n); return `<div class="b-zeile${a?.alt?' ak-alt':''}"><button class="b-haupt" onclick="gvOeffnen('${n}')">${bRing(isNaN(w.ist)?'–':w.ist.toFixed(1).replace('.',','),(w.ist-10)/20,'heiz',52,6,14)}<span><b>${nameHtml(id)}</b><small>${isNaN(w.soll)?'':'Ziel '+bGrad(w.soll)}${FHEM.run('heizung.abgesenkt',n)?', abgesenkt':FHEM.run('heizung.vorheizen',n)?', heizt vor':''}${w.heizt?`${bIcon('ti-flame','flamme')}heizt`:''}${a?.alt?`<span class="ak-klein">Messwert ${a.text}</span>`:FHEM.alle('geraet.zeile',n,'thermostat').map(v=>`<span class="ak-klein">${v}</span>`).join('')}</small></span></button>${gesperrt(n)?bIcon('ti-lock','leise'):bRund('ti-minus',nameVon(id)+' kälter',`thermoUm('${n}',-.5)`)+bRund('ti-plus',nameVon(id)+' wärmer',`thermoUm('${n}',.5)`)}${FHEM.run('heizung.zeile',n)||''}</div>`; };
function wertZeile(id,x){
  const n=isSensorDupId(id)?realNameFromDupId(id):id, st=S.deviceStates[n]||{}, d=geraetZu(n), a=x==='button'?null:messAlter(d), t=x==='sensor'?temperaturVon(n):NaN, zahl=(...k)=>{ const f=k.find(k=>st[k]!==undefined&&!isNaN(parseFloat(st[k]))); return f?Math.round(parseFloat(st[f])):null; };
  const f=x==='sensor'?zahl('humidity','hum','rh','params_humidity_0_rh'):null, b=zahl('battery','batteryPercent','params_devicepower_0_battery_percent','battery_percent'), k=x==='button'?tasterDruck(d,st):null;
  const klein=k?(k.art?[k.taste,k.wann].filter(Boolean).join(', '):'Noch nicht gedrückt'):[f===null?'':`Luftfeuchte ${f} %`,b===null?'':`Batterie ${b} %`,a?a.text:''].filter(Boolean).join(', '), wert=k?k.art:isNaN(t)?(/_interface$/.test(x)&&window.fsStand?fsStand(String(st.state||''))[0]:st.state||'–'):bGrad(t);
  return `<div class="b-zeile${a?.alt?' ak-alt':''}"><button class="b-haupt" onclick="gvOeffnen('${n}')">${bFleck(S.deviceConfig?.[n]?.icon||(isNaN(t)?typeIcon(x):'ti-temperature'),'sensor')}<span><b>${nameHtml(id)}</b>${klein?`<small>${escapeHtml(klein)}</small>`:''}</span></button>${isNaN(t)?'':FHEM.run('sensor.kurve',n)||''}<strong class="b-wert${isNaN(t)?' text':''}">${escapeHtml(wert)}</strong></div>`;
}
function lichtZeile(id,x){
  const an=lichtAn(id);
  return `<div class="b-zeile"><button class="b-haupt" onclick="gvOeffnen('${id}')">${bFleck(S.deviceConfig?.[id]?.icon||typeIcon(x),an?'licht':'grau')}<span><b>${nameHtml(id)}</b><small>${gesperrt(id)?'Gesperrt':an?'An':'Aus'}</small></span></button>${gesperrt(id)?bIcon('ti-lock','leise'):bSchalter(an,nameVon(id),`sendCmdRefresh('set ${id} '+(this.checked?'on':'off'),'${id}','state',this.checked?'on':'off')`)}</div>`;
}
// null: Das Gerät braucht mehr Platz (mehrere Kanäle, Dimmer, eigene Gerätetypen) und bekommt eine Karte
function geraetZeile(id,x){
  const n=isSensorDupId(id)?realNameFromDupId(id):id, st=S.deviceStates[n]||{}, d=geraetZu(n), art=x.startsWith('cat:')&&d?detectNaturalType(d).type:x;
  let z=null;
  if(art==='shutter') z=rolloZeile(id); else if(art==='thermostat') z=heizZeile(id); else if(isSensorLikeType(art)||(['button','presence','generic','gateway'].includes(art)||/_interface$/.test(art))) z=wertZeile(id,isSensorLikeType(art)?'sensor':art);
  else if(art==='light'||art==='switch'){ const dimmer=art==='light'&&(st.brightness!==undefined||st.pct!==undefined)&&(d?.Attributes?.subType||d?.Internals?.SUBTYPE||'').toLowerCase()!=='switch'; if(!dimmer&&switchChannels(st).length<2) z=lichtZeile(id,art); }
  if(!z) return null;
  const pause=art==='shutter'&&String(st.manuellUebersteuerung)==='1'?`<div class="b-zwei b-pause"><small>Automatik pausiert, weil du von Hand gefahren bist</small><button class="gv-knopf" onclick="resetAutomatik('${n}')">Wieder an</button></div>`:'';
  return z+pause+extraFieldsHtml(n,st);
}
function rollosHtml(L){
  const P=L.rollo.map(rolloPct), da=P.filter(p=>p!==null);
  return bKopf('Rollläden',da.length?`${da.filter(p=>p>5).length} von ${L.rollo.length} offen`:viele(L.rollo.length,'Rollladen','Rollläden'),{zurueck:'dashZurueck()'})+`<div class="b-seite">${FHEM.run('rollo.band')||''}
    <div class="b-karte b-zwei"><b>Alle zusammen</b><span class="b-knoepfe">${bRund('ti-arrow-up','Alle auf',"rolloAlle('auf')")}${bRund(L.rollo.every(isSomfy)?'My':'50','Alle auf Zwischenstellung',"rolloAlle('my')")}${bRund('ti-arrow-down','Alle zu',"rolloAlle('zu')")}</span></div>
    ${nachRaum(L.rollo).map(([r,l])=>bUeber(escapeHtml(r))+`<div class="b-karte b-liste">${l.map(rolloZeile).join('')}</div>`).join('')}
    ${L.gruppen.filter(id=>L.von('shutter').includes(id)).length?bUeber('Gruppen')+`<div class="b-karte b-liste">${L.gruppen.filter(id=>L.von('shutter').includes(id)).map(rolloZeile).join('')}</div>`:''}</div>`;
}
function heizungHtml(L){
  const n=L.heizung.filter(id=>thermoWerte(isSensorDupId(id)?realNameFromDupId(id):id).heizt).length;
  return bKopf('Heizung',n?viele(n,'Thermostat heizt','Thermostate heizen'):'Alle Räume sind warm genug',{zurueck:'dashZurueck()'})+`<div class="b-seite">${FHEM.run('heizung.band')||''}${nachRaum(L.heizung).map(([r,l])=>bUeber(escapeHtml(r))+`<div class="b-karte b-liste">${l.map(heizZeile).join('')}</div>`).join('')}</div>`;
}
// FHEM meldet die neue Stellung erst nach der Fahrt
function rolloFahr(id,wohin){
  ({auf:shutterAuf,zu:shutterZu,my:shutterMy})[wohin](id);
  if(isSomfy(id)) S.deviceStates[id]={...S.deviceStates[id],state:{auf:'Hoch',zu:'Runter',my:'my'}[wohin]}; else if(wohin==='my') S.deviceStates[id]={...S.deviceStates[id],pct:'50'};
  render(); setTimeout(async()=>{ S.deviceStates[id]=await readState(id); if(S.screen==='dash'||S.screen==='verwaltung'&&GV.v==='geraet'&&GV.dev===id) render(); },4000);
}
async function rolloAlle(wohin){
  const L=dashListen(), l=L.rollo.filter(id=>!gesperrt(id));
  if(!l.length||!confirm(`${l.length===1?'Den Rollladen':`Alle ${l.length} Rollläden`} ${({auf:'öffnen',zu:'schließen',my:'auf Zwischenstellung fahren'})[wohin]}?`)) return;
  // Nacheinander: Funkgeräte senden nur einen Befehl auf einmal
  for(const id of l){ ({auf:shutterAuf,zu:shutterZu,my:shutterMy})[wohin](id); if(isSomfy(id)) S.deviceStates[id]={...S.deviceStates[id],state:{auf:'Hoch',zu:'Runter',my:'my'}[wohin]}; await new Promise(r=>setTimeout(r,250)); }
  if(S.screen==='dash') renderDash();
}

// ── Raum oder Art als Kartenliste ────────────────────────
function listeHtml(L){
  const t=S.activeTab, T=currentTypeLabels(), raum=S.rooms.find(r=>r.id===t);
  let ids, titel, unter='';
  if(raum){ ids=raum.deviceIds.filter(id=>L.alle.has(id)); titel=raum.name; const w=raumWerte(raum,L); unter=[w.temp===undefined?'':bGrad(w.temp),w.pct===null?'':'Rollläden '+(w.pct>=99?'offen':w.pct<=1?'zu':'teils offen'),w.licht?'Licht an':''].filter(Boolean).join(', '); }
  else if(t==='__all__') [ids,titel]=[L.ids,'Alle Geräte']; else if(t==='__unassigned__') [ids,titel]=[L.ohneRaum,'Ohne Raum'];
  else if(t==='__gruppen__') [ids,titel]=[L.gruppen,'Gruppen']; else if(t==='__sensors__') [ids,titel]=[L.sensor,'Sensoren']; else if(t==='__licht__') [ids,titel]=[L.licht,'Licht und Schalter'];
  else if(t.startsWith('__type__')){ const k=t.slice(8); ids=k.startsWith('cat:')?L.ids.filter(id=>S.deviceCategoryOverride?.[id]===k.slice(4)):L.von(k); titel=artName(k); }
  else { S.activeTab='__home__'; return startHtml(L); }
  if(!raum) ids=sortIdsByRoomThenAlpha(ids);
  const typ=id=>isSensorDupId(id)?'sensor':detectType(geraetZu(id)||{}).type;
  ids=ids.filter(id=>geraetZu(id));
  const da=new Set(ids.map(typ)); if(!da.has(S.activeTypeFilter)) S.activeTypeFilter='__all__';
  const chips=(raum||/^__(all|unassigned)__$/.test(t))&&da.size>1?`<div class="chip-bar">${[['__all__','Alle'],...currentTypeOrder().filter(x=>da.has(x)).map(x=>[x,artName(x)])].map(([x,l])=>`<button class="chip${S.activeTypeFilter===x?' on':''}" onclick="setTypeFilter('${x}')">${escapeHtml(l)}</button>`).join('')}</div>`:'';
  const zeig=S.activeTypeFilter==='__all__'?ids:ids.filter(id=>typ(id)===S.activeTypeFilter);
  // Im Raum selbst lässt sich die Reihenfolge durch Ziehen ändern (am Computer)
  const ziehen=raum&&S.activeTypeFilter==='__all__';
  const zug=(id,k)=>ziehen?`<div class="dev-card-drag" draggable="true" ondragstart="dashDragStart(event,'${id}')" ondragover="dashDragOver(event)" ondrop="dashDragDrop(event,'${id}')" ondragend="dashDragEnd()">${k}</div>`:`<div class="b-eintrag">${k}</div>`;
  let karten='';
  for(const x of currentTypeOrder()){
    const l=zeig.filter(id=>typ(id)===x); if(!l.length) continue;
    const Z=l.map(id=>[id,geraetZeile(id,x)]), zeilen=Z.filter(z=>z[1]), rest=Z.filter(z=>!z[1]);
    karten+=bUeber(escapeHtml(artName(x)))+(zeilen.length?`<div class="b-karte b-liste">${zeilen.map(([id,z])=>zug(id,z)).join('')}</div>`:'')+(rest.length?`<div class="b-karten">${rest.map(([id])=>zug(id,renderDevCard(geraetZu(id),x))).join('')}</div>`:'');
  }
  return bKopf(escapeHtml(titel),unter||viele(ids.length,'Gerät','Geräte'),{zurueck:'dashZurueck()'})+chips+`<div class="b-seite" id="dash-content">${karten||'<div class="empty">Keine Geräte</div>'}${raum?`<button class="b-text" onclick="editRoomAssign('${raum.id}','raum')">Geräte für diesen Raum wählen</button>`:''}</div>`;
}

// ── Drag & Drop: Geräte-Reihenfolge innerhalb eines Raums ────
// Analog zur Raum-Sortierung in rooms.js, hier für die Geräte-Karten
// innerhalb eines einzelnen Raum-Tabs (nur wenn kein Typ-Filter aktiv ist,
// siehe isDraggableRoomView in renderDash()).
let _dashDragId=null;
function dashDragStart(e,id){ _dashDragId=id; e.currentTarget.style.opacity='.4'; e.dataTransfer.effectAllowed='move'; }
function dashDragEnd(){ document.querySelectorAll('.dev-card-drag').forEach(el=>el.style.opacity=''); }
function dashDragOver(e){ e.preventDefault(); e.dataTransfer.dropEffect='move'; }
function dashDragDrop(e,targetId){
  e.preventDefault();
  if(!_dashDragId||_dashDragId===targetId) return;
  const room=S.rooms.find(r=>r.id===S.activeTab);
  if(!room) return;
  const from=room.deviceIds.indexOf(_dashDragId);
  const to=room.deviceIds.indexOf(targetId);
  if(from<0||to<0) return;
  const [moved]=room.deviceIds.splice(from,1);
  room.deviceIds.splice(to,0,moved);
  saveRooms(); renderDash();
}

function switchTab(id,von){
  if(von) S.dashVon=von;
  S.activeTab=id; S.activeTypeFilter='__all__';
  if(S.screen==='dash') renderDash(); else goScreen('dash');
  scrollTo(0,0);
}
function dashZurueck(){ if(S.dashVon==='geraete') goGeraete(); else goHome(); scrollTo(0,0); }
function setTypeFilter(id){ S.activeTypeFilter=id; renderDash(); }

// ── Einzelne Geräte auf der Startseite anheften ───────────
function idLabel(id){
  if(isSensorDupId(id)){
    const real=realNameFromDupId(id);
    const dev=S.allDevices.find(d=>d.Internals?.NAME===real);
    return (dev?.Attributes?.alias||real)+' (Sensor)';
  }
  const dev=S.allDevices.find(d=>d.Internals?.NAME===id);
  return dev?.Attributes?.alias||id;
}
function idType(id){
  if(isSensorDupId(id)) return 'sensor';
  const dev=S.allDevices.find(d=>d.Internals?.NAME===id);
  return dev?detectType(dev).type:'generic';
}
function renderCardForId(id){
  if(isSensorDupId(id)){
    const dev=S.allDevices.find(d=>d.Internals?.NAME===realNameFromDupId(id));
    return dev?renderDevCard(dev,'sensor'):'';
  }
  const dev=S.allDevices.find(d=>d.Internals?.NAME===id);
  return dev?renderDevCard(dev,detectType(dev).type):'';
}
function openPinDevicePicker(){
  const pinned=new Set(S.homePinnedDevices||[]);
  const candidates=allAssignableIds().filter(id=>!pinned.has(id)).sort((a,b)=>idLabel(a).localeCompare(idLabel(b),'de'));
  let ov=$('pin-device-overlay');
  if(!ov){
    ov=document.createElement('div');
    ov.id='pin-device-overlay';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:200;display:flex;align-items:flex-end;justify-content:center';
    ov.onclick=e=>{if(e.target===ov)ov.remove();};
    document.body.appendChild(ov);
  }
  ov.innerHTML=`<div style="background:var(--s);border-radius:var(--rx) var(--rx) 0 0;padding:1.25rem 1.25rem 2rem;width:100%;max-width:480px;max-height:70vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.875rem">
      <span style="font-size:15px;font-weight:600;color:var(--t1)">Gerät zur Startseite hinzufügen</span>
      <div class="icon-btn" onclick="$('pin-device-overlay').remove()"><i class="ti ti-x" aria-hidden="true"></i></div>
    </div>
    ${candidates.length===0?`<p class="hint">Keine weiteren Geräte verfügbar — entweder sind alle schon angeheftet, oder es wurden noch keine Geräte ausgewählt (siehe „Geräte wählen").</p>`:
    candidates.map(id=>`<div class="assign-row" style="cursor:pointer;margin-bottom:.5rem" onclick="pinDeviceToHome('${id}')">
      <i class="ti ${typeIcon(idType(id))}" style="margin-right:10px;color:var(--a)" aria-hidden="true"></i>
      <div style="font-size:14px">${idLabel(id)}</div>
    </div>`).join('')}
  </div>`;
}
function pinDeviceToHome(id){
  $('pin-device-overlay')?.remove();
  const set=new Set(S.homePinnedDevices||[]);
  set.add(id);
  S.homePinnedDevices=[...set];
  saveConfig();
  render();
}
function unpinDeviceFromHome(id){
  const set=new Set(S.homePinnedDevices||[]);
  set.delete(id);
  S.homePinnedDevices=[...set];
  saveConfig();
  render();
}
function renderPinnedDeviceCard(id){
  const d=geraetZu(id), z=d&&geraetZeile(id,isSensorDupId(id)?'sensor':detectType(d).type); if(z) return `<div class="b-karte b-liste">${z}</div>`;
  const inner=renderCardForId(id);
  if(!inner) return '';
  return `<div>
    ${inner}
    
  </div>`;
}


// ── Device Cards ─────────────────────────────────────────

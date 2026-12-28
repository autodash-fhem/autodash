// Screen-Modul: Einrichtung. Führt beim ersten Start durch Zuhause, Geräte, Räume, Aussehen
// und Extras. Später zeigt dieselbe Seite, was eingestellt ist, und jeder Punkt lässt sich
// einzeln ändern. Alles wird sofort gespeichert, es gibt keinen eigenen Zwischenstand.
const E=escapeHtml;
const EN={s:'start',reihe:false,erst:false,orte:null,ort:'',lage:null,fehler:'',laden:'',auf:new Set(),q:'',hand:false,war:new Set(),module:null,modWahl:new Set()};
const EN_WEG=['zuhause','geraete','raeume','aussehen','extras'];

// Kopf mit den Eckdaten der Anlage; zahlen = [[Wert, Bezeichnung],…]
const enKopf=(t,s,zahlen=[])=>`<header class="en-kopf"><small>AutoDash ${BUILD_VERSION.replace(/^.*-(v\d+)$/,'$1')}</small><h1>${t}</h1><p>${s}</p>${zahlen.length?`<dl>${zahlen.map(([w,b])=>`<div><dd>${w}</dd><dt>${b}</dt></div>`).join('')}</dl>`:''}</header>`;

// ── Was ist schon eingestellt? ──
const enName=n=>geraetZu(n)?nameVon(n):n;
const enWahl=()=>[...S.selectedIds].filter(n=>geraetZu(n));
const enKoord=l=>`${Math.abs(l.lat).toFixed(2).replace('.',',')}° ${l.lat<0?'S':'N'}, ${Math.abs(l.lon).toFixed(2).replace('.',',')}° ${l.lon<0?'W':'O'}`;
const enSonne=()=>{ const r=astroDevice()?.Readings||{}, a=bStd(r.SunRise?.Value||r.ObsSunrise?.Value), u=bStd(r.SunSet?.Value||r.ObsSunset?.Value); return a!==null&&u!==null?`Sonne heute ${bUhr(a)} bis ${bUhr(u)} Uhr`:''; };
const enOrt=()=>!EN.lage?'':S.ortName||enKoord(EN.lage);
async function enLageLesen(){
  const a=(await fhemJson('jsonlist2 global')).Results?.[0]?.Attributes||{}, lat=parseFloat(a.latitude), lon=parseFloat(a.longitude);
  EN.lage=isNaN(lat)||isNaN(lon)?null:{lat,lon}; EN.gelesen=true;
}
const enExtras=()=>[...menueEintraege('automatik'),...menueEintraege('settings').filter(m=>m.gruppe==='zugang')];
function enStand(k){
  const ids=enWahl(), ohne=ids.filter(id=>!raumFuer(id)).length;
  return {
    zuhause:()=>[[S.hausName,EN.lage?enOrt():EN.gelesen?'Ort fehlt noch':'Wird gelesen …'].filter(Boolean).join(', '),!!EN.lage],
    geraete:()=>[ids.length?viele(ids.length,'Gerät','Geräte')+' im Dashboard':'Noch keine Geräte',!!ids.length],
    raeume:()=>[S.rooms.length?viele(S.rooms.length,'Raum','Räume')+(ohne?`, ${viele(ohne,'Gerät','Geräte')} ohne Raum`:''):'Noch keine Räume',!!S.rooms.length],
    aussehen:()=>[`${{light:'Hell',dark:'Dunkel'}[S.themeMode]||'Hell und dunkel wie das Gerät'}, Start als ${S.startAnsicht==='haus'?'Stockwerke':'Kacheln'}`,true],
    extras:()=>[enExtras().map(m=>m.label.replace(/&shy;/g,'')).slice(0,3).join(', ')||'Module auswählen',true]
  }[k]();
}
const EN_TITEL={zuhause:['Name und Standort','ti-map-pin','grau'],geraete:['Geräte','ti-devices','grau'],raeume:['Räume','ti-layout-grid','grau'],aussehen:['Darstellung','ti-contrast','grau'],extras:['Module','ti-adjustments-horizontal','grau']};

// ── Rahmen ──
function renderEinrichtung(){
  if(S.screen!=='einrichtung') return;
  if(!EN.gelesen&&!EN.liest){ EN.liest=true; enLageLesen().catch(()=>{ EN.gelesen=true; }).finally(()=>{ EN.liest=false; if(!app.contains(document.activeElement)||document.activeElement.tagName!=='INPUT') renderEinrichtung(); }); }
  if(EN.s==='start'){ app.innerHTML=enStart(); return; }
  if(EN.s==='fertig'){ app.innerHTML=enFertig(); return; }
  const i=EN_WEG.indexOf(EN.s), [t]=EN_TITEL[EN.s], [sub,html]={zuhause:enZuhause,geraete:enGeraete,raeume:enRaeume,aussehen:enAussehen,extras:enExtrasSeite}[EN.s]();
  app.innerHTML=`${EN.reihe?`<div class="en-weg" role="img" aria-label="Schritt ${i+1} von ${EN_WEG.length}">${EN_WEG.map((_,k)=>`<i class="${k<=i?'an':''}"></i>`).join('')}</div>`:''}
    ${bKopf(t,sub,{zurueck:'enZurueck()'})}<div class="b-seite en-seite">${EN.fehler?`<div class="info-box err" role="alert">${E(EN.fehler)}</div>`:''}${html}</div>
    <div class="en-fuss">${EN.reihe?`<button class="go-btn" onclick="enWeiter()">${i===EN_WEG.length-1?'Fertigstellen':'Weiter'}</button>`:`<button class="go-btn" onclick="enGeh('start')">Fertig</button>`}</div>`;
}
function enGeh(s,reihe=false){ Object.assign(EN,{s,reihe,fehler:'',orte:null,ort:'',q:'',hand:false}); if(S.screen!=='einrichtung') goScreen('einrichtung'); else renderEinrichtung(); scrollTo(0,0);
  app.classList.remove('auf'); void app.offsetWidth; app.classList.add('auf'); setTimeout(()=>app.classList.remove('auf'),400); }
function enOeffnen(){ EN.erst=!S.selectedIds.size; EN.gelesen=false; enGeh('start'); }
function enZurueck(){ const i=EN_WEG.indexOf(EN.s); enGeh(EN.reihe&&i>0?EN_WEG[i-1]:'start',EN.reihe&&i>0); }
function enWeiter(){
  const i=EN_WEG.indexOf(EN.s);
  if(EN.s==='geraete') enRaeumeVorschlagen();
  i<EN_WEG.length-1?enGeh(EN_WEG[i+1],true):enGeh('fertig');
}
// Erster Start: Hat ein anderes Gerät schon alles eingerichtet, übernimmt AutoDash das,
// statt eine zweite Einrichtung darüberzulegen.
async function enLos(){
  if(EN.laden) return;
  if(EN.erst&&!S.selectedIds.size){
    EN.laden='Einen Moment …'; EN.fehler=''; renderEinrichtung();
    try{
      const c=await readRemoteConfig(); EN.laden='';
      if(c?.selectedIds?.length){ applyConfig(c); showToast('Deine Einrichtung ist schon da'); goHome(); return; }
      S.allDevices.filter(gaRelevant).forEach(d=>S.selectedIds.add(d.Internals.NAME)); if(S.selectedIds.size) saveSelected();
    }catch(e){ EN.laden=''; EN.fehler='FHEM antwortet nicht: '+e.message; renderEinrichtung(); return; }
  }
  enGeh('zuhause',true);
}

// ── Willkommen und Übersicht ──
function enStart(){
  const z=(l)=>`<div class="b-karte en-tab">${l}</div>`, sonne=/bis ([\d:]+)/.exec(enSonne())?.[1];
  if(EN.erst){
    const n=S.allDevices.filter(gaRelevant).length;
    return enKopf('AutoDash einrichten','Fünf Schritte. Jede Angabe lässt sich später ändern.',[['Verbunden','FHEM'],[n,n===1?'Gerät erkannt':'Geräte erkannt']])+`<div class="b-seite en-seite">
    ${EN.fehler?`<div class="info-box err" role="alert">${E(EN.fehler)}</div>`:''}
    ${z(EN_WEG.map((k,i)=>`<div class="en-z"><i class="en-nr">${i+1}</i><span><b>${EN_TITEL[k][0]}</b><small>${{zuhause:'Grundlage für Sonnenauf- und -untergang',geraete:'Auswahl für das Dashboard',raeume:'Zuordnung der Geräte',aussehen:'Hell oder dunkel, Farbe, Startseite',extras:'Zeitpläne, Regeln, Fernzugriff und mehr'}[k]}</small></span></div>`).join(''))}</div>
    <div class="en-fuss"><button class="go-btn" ${EN.laden?'disabled':''} onclick="enLos()">${EN.laden||'Einrichtung starten'}</button></div>`;
  }
  const zeile=(ic,t,w,js,fehlt)=>`<button class="en-z" onclick="${js}">${bIcon(ic)}<span><b>${t}</b><small${fehlt?' class="fehlt"':''}>${E(w)}</small></span>${bIcon('ti-chevron-right')}</button>`;
  return enKopf(S.hausName?E(S.hausName):'Einrichtung','Aktuelle Einstellungen. Zum Ändern antippen.',[[enWahl().length,'Geräte'],[S.rooms.length,'Räume'],...(sonne?[[sonne,'Sonne bis']]:[])])+`<div class="b-seite en-seite">
    ${z(EN_WEG.map(k=>{ const [w,ok]=enStand(k); return zeile(EN_TITEL[k][1],EN_TITEL[k][0],w,`enGeh('${k}')`,!ok&&(k!=='zuhause'||EN.gelesen)); }).join('')+(S.adminMode?zeile('ti-server','Verbindung zu FHEM',S.fhemUrl.replace(/^https?:\/\//,''),"enWeg('setup')"):''))}
    <button class="back-btn" onclick="enGeh('zuhause',true)">Alle Schritte nacheinander durchgehen</button><button class="b-text" onclick="goMehr()">Schließen</button></div>`;
}

// ── Zuhause ──
function enZuhause(){
  const l=EN.lage, o=EN.orte;
  return ['Für Startseite und Sonnenzeiten',`
    <div><label class="field-label" for="en-name">Anzeigename</label><input id="en-name" class="ga-feld" type="text" maxlength="30" placeholder="Zuhause" value="${E(S.hausName||'')}" onchange="enNameSetzen(this.value)" autocomplete="off"><p class="ga-text">Titel der Startseite.</p></div>
    ${bUeber('Standort')}
    ${l?`<div class="b-karte en-ort">${bFleck('ti-map-pin','grau')}<span><b>${E(enOrt())}</b><small>${E([S.ortName?enKoord(l):'',enSonne()].filter(Boolean).join(' · '))}</small></span></div>`:EN.gelesen?'<div class="info-box warn">Noch kein Standort. Ohne ihn stimmen Sonnenauf- und -untergang nicht, und Rollläden fahren zur falschen Zeit.</div>':''}
    <div><label class="field-label" for="en-ort">${l?'Anderer Ort oder Postleitzahl':'Ort oder Postleitzahl'}</label><div class="en-suche"><input id="en-ort" class="ga-feld" type="search" value="${E(EN.ort)}" oninput="EN.ort=this.value" onkeydown="if(event.key==='Enter')enSuchen()" autocomplete="off"><button class="btn-primary" ${EN.laden?'disabled':''} onclick="enSuchen()">Suchen</button></div>
    ${o?o.length?`<div class="b-karte b-liste">${o.map((x,i)=>`<button class="ga-zeile" onclick="enOrtNehmen(${i})"><span><b>${E(x.name)}</b><small>${E(x.region)}</small></span>${bIcon('ti-chevron-right')}</button>`).join('')}</div>`:'<div class="info-box">Nichts gefunden. Versuch es mit dem nächstgrößeren Ort.</div>':''}
    <p class="ga-text">Für die Suche geht nur der eingegebene Ortsname an den Dienst Open-Meteo.</p></div>
    <details class="b-karte te-klappe" ${EN.hand?'open':''} ontoggle="EN.hand=this.open"><summary><b>Koordinaten selbst eintragen</b><i class="ti ti-chevron-down" aria-hidden="true"></i></summary><div class="en-koord"><label>Breitengrad<input id="en-lat" class="ga-feld" inputmode="decimal" placeholder="49,87" value="${l?String(l.lat).replace('.',','):''}"></label><label>Längengrad<input id="en-lon" class="ga-feld" inputmode="decimal" placeholder="8,65" value="${l?String(l.lon).replace('.',','):''}"></label><button class="back-btn" onclick="enHand()">Übernehmen</button></div></details>`];
}
function enNameSetzen(v){ S.hausName=v.trim(); saveConfig(); }
async function enSuchen(){
  const q=EN.ort.trim(); if(q.length<2||EN.laden) return; EN.laden='…'; EN.fehler=''; renderEinrichtung();
  try{
    const r=await fetch('https://geocoding-api.open-meteo.com/v1/search?'+new URLSearchParams({name:q,count:6,language:'de',format:'json'})); if(!r.ok) throw 0;
    EN.orte=((await r.json()).results||[]).map(o=>({name:o.name,region:[...new Set([o.admin3,o.admin1,o.country].filter(x=>x&&x!==o.name))].join(', '),lat:o.latitude,lon:o.longitude}));
  }catch{ EN.orte=null; EN.hand=true; EN.fehler='Die Ortssuche antwortet nicht. Du kannst die Koordinaten unten selbst eintragen.'; }
  EN.laden=''; renderEinrichtung();
}
async function enLageSetzen(lat,lon,name){
  if(EN.lage&&!confirm(`Standort ändern auf ${name||enKoord({lat,lon})}? Sonnenauf- und -untergang und alles, was sich danach richtet, stellen sich um.`)) return;
  try{
    for(const [k,v] of [['latitude',lat],['longitude',lon]]) await gaOk(`attr global ${k} ${v.toFixed(4)}`);
    await fhemPost('save'); EN.lage={lat:+lat.toFixed(4),lon:+lon.toFixed(4)}; S.ortName=name||''; EN.orte=null; EN.ort=''; EN.fehler=''; EN.hand=false; await saveConfig();
    // Astro rechnet sonst erst beim nächsten Takt neu
    const a=astroDevice()?.Internals?.NAME; if(a){ await fhemPost(`set ${a} update`).catch(()=>{}); await gaNachladen([a]).catch(()=>{}); }
    showToast('Standort gespeichert');
  }catch(e){ EN.fehler='Nicht gespeichert: '+e.message; }
  renderEinrichtung();
}
function enOrtNehmen(i){ const o=EN.orte[i]; return enLageSetzen(o.lat,o.lon,o.name); }
function enHand(){
  const z=id=>parseFloat($(id).value.trim().replace(',','.')), a=z('en-lat'), o=z('en-lon');
  if(isNaN(a)||isNaN(o)||Math.abs(a)>90||Math.abs(o)>180){ EN.fehler='Die Koordinaten passen nicht. Beispiel: 49,87 und 8,65.'; renderEinrichtung(); scrollTo(0,0); return; }
  return enLageSetzen(a,o,'');
}

// ── Geräte ──
const EN_ART={shutter:['Rollläden',typeIcon('shutter'),'rollo'],thermostat:['Heizung','ti-temperature','heiz'],light:['Licht','ti-bulb','licht'],switch:['Schalter und Steckdosen','ti-plug-connected','licht'],sensor:['Sensoren','ti-droplet','sensor'],button:['Taster','ti-hand-finger','regel']};
function enGruppen(){
  const g={}; S.allDevices.filter(d=>d.Internals?.NAME!==CFG_DEVICE&&(S.selectedIds.has(d.Internals?.NAME)||EN.war.has(d.Internals?.NAME)||gaRelevant(d))).forEach(d=>{ EN.war.add(d.Internals.NAME); const t=detectNaturalType(d); let k=t.type; if(!EN_ART[k]) k=isThermostatLikeType(k)?'thermostat':isSensorLikeType(k)?'sensor':'andere'; (g[k]??=[]).push(d.Internals.NAME); });
  return [...Object.keys(EN_ART),'andere'].filter(k=>g[k]).map(k=>[k,...(EN_ART[k]||['Weitere','ti-dots','grau']),g[k].sort((a,b)=>enName(a).localeCompare(enName(b),'de'))]);
}
function enGeraeteListe(){
  const q=EN.q.toLowerCase().trim(), raum=n=>S.rooms.find(r=>r.deviceIds.includes(n))?.name;
  return enGruppen().map(([k,t,ic,f,l])=>{
    const da=l.filter(n=>!q||(enName(n)+' '+n+' '+(raum(n)||'')).toLowerCase().includes(q)), an=l.filter(n=>S.selectedIds.has(n)).length; if(!da.length) return '';
    return `<details class="b-karte en-gruppe" ${q||EN.auf.has(k)?'open':''} ontoggle="if(!EN.q)EN.auf[this.open?'add':'delete']('${k}')"><summary>${bFleck(ic,f)}<span><b>${t}</b><small>${an===l.length?(l.length===1?'1 Gerät, ausgewählt':`Alle ${l.length} ausgewählt`):`${an} von ${l.length} ausgewählt`}</small></span>${bIcon('ti-chevron-down')}</summary>
      ${da.map(n=>`<div class="b-zeile"><span class="b-haupt"><span><b>${E(enName(n))}</b><small>${E(raum(n)||(geraetZu(n)?.Attributes?.room||'').split(',')[0]||'Ohne Raum')}</small></span></span>${bSchalter(S.selectedIds.has(n),enName(n),`enGeraet('${n}',this.checked)`)}</div>`).join('')}
      ${l.length>1&&!q?`<button class="b-text" onclick="enAlle('${k}',${an<l.length})">${an<l.length?'Alle auswählen':'Alle abwählen'}</button>`:''}</details>`; }).join('')||(q?'<p class="ga-text">Nichts gefunden.</p>':'');
}
function enGeraete(){
  const liste=enGruppen().length?`<input class="ga-feld en-frei" type="search" aria-label="Gerät suchen" placeholder="Gerät suchen" value="${E(EN.q)}" oninput="EN.q=this.value;$('en-l').innerHTML=enGeraeteListe()" autocomplete="off"><div id="en-l" class="en-stapel">${enGeraeteListe()}</div>
      <p class="ga-text">Abwählen blendet ein Gerät nur aus. In FHEM bleibt es, wie es ist.</p>`
    :`<div class="b-karte en-leer">${bFleck('ti-antenna','sensor',true)}<b>FHEM kennt noch keine Geräte</b><p class="ga-text">Verbinde dein erstes Gerät. Du kannst das auch später machen und hier einfach weitergehen.</p></div>`;
  return ['Auswahl für das Dashboard',liste+`<button class="b-breit" onclick="enGeraetNeu()">${bFleck('ti-plus','ferien')}<span><b>Gerät verbinden</b><small>WLAN, Bluetooth oder Funk</small></span>${bIcon('ti-chevron-right')}</button>${S.adminMode?`<button class="b-text" onclick="S.pickAlle=true;enWeg('pick')">Aus allen FHEM-Einträgen wählen</button>`:''}`];
}
function enMalen(){ const y=scrollY; $('en-l').innerHTML=enGeraeteListe(); scrollTo(0,y); }
function enGeraet(n,an){ S.selectedIds[an?'add':'delete'](n); saveSelected(); enMalen(); }
function enAlle(k,an){ enGruppen().find(g=>g[0]===k)[4].forEach(n=>S.selectedIds[an?'add':'delete'](n)); saveSelected(); enMalen(); }
function enGeraetNeu(){ S.zurueckZu='einrichtung'; gaZeige('start'); }

// ── Räume ──
const EN_RAUM=['Wohnzimmer','Küche','Schlafzimmer','Bad','Kinderzimmer','Arbeitszimmer','Flur','Garten'];
const enFhemRaum=n=>(geraetZu(n)?.Attributes?.room||'').split(',').map(x=>x.trim()).find(x=>x&&!/^(CUL|CUL_HM|MAX|EnOcean|IT|Shelly|MQTT2_DEVICE|hidden|System|Unsorted|Everything|autocreated|Heizung|Rollos?|Roll(l)?(ä|ae)den|Licht(er)?|Schalter|Steckdosen|Sensoren|Gruppen|Ereignisse|Logs?|Technik)$/i.test(x)&&!/->/.test(x));
// Räume aus FHEM, solange es noch gar keine gibt
function enRaeumeVorschlagen(){
  if(S.rooms.length) return; const m=new Map();
  enWahl().forEach(n=>{ const r=enFhemRaum(n); if(r){ if(!m.has(r)) m.set(r,[]); m.get(r).push(n); } });
  if(!m.size) return;
  S.rooms=[...m].map(([name,deviceIds],i)=>({id:'r'+Date.now()+'_'+i,name,deviceIds})); saveRooms();
}
function enRaeume(){
  const da=new Set(allAssignableIds()), n=r=>r.deviceIds.filter(id=>da.has(id)).length, namen=new Set(S.rooms.map(r=>r.name.toLowerCase())), vor=EN_RAUM.filter(x=>!namen.has(x.toLowerCase())).slice(0,6), ohne=enWahl().filter(id=>!raumFuer(id));
  return ['Name antippen zum Ändern',`
    ${S.rooms.length?`<div class="b-karte b-liste">${S.rooms.map(r=>`<div class="b-zeile en-raum"><button class="en-sym" aria-label="Symbol für ${E(r.name)} ändern" onclick="openIconPicker('${r.id}')">${bFleck(raumSymbol(r),'rollo')}</button><input type="text" maxlength="40" aria-label="Name des Raums" value="${E(r.name)}" onchange="enRaumName('${r.id}',this)"><button class="en-zahl" onclick="enRaumGeraete('${r.id}')">${viele(n(r),'Gerät','Geräte')}</button><button class="icon-btn" aria-label="${E(r.name)} löschen" onclick="enRaumWeg('${r.id}')">${bIcon('ti-trash')}</button></div>`).join('')}</div>`:'<p class="ga-text">Leg deine Räume an. Danach wählst du aus, welche Geräte darin stehen.</p>'}
    ${ohne.length&&S.rooms.length?`<p class="ga-text">${viele(ohne.length,'Gerät hat','Geräte haben')} noch keinen Raum: ${E(ohne.slice(0,3).map(enName).join(', '))}${ohne.length>3?' und mehr':''}. Tippe bei einem Raum auf die Zahl, um Geräte dazuzuholen.</p>`:''}
    <div><label class="field-label" for="en-rneu">Raum hinzufügen</label><div class="en-suche"><input id="en-rneu" class="ga-feld" type="text" maxlength="40" placeholder="Name" onkeydown="if(event.key==='Enter')enRaumNeu(this.value)" autocomplete="off"><button class="btn-primary" onclick="enRaumNeu($('en-rneu').value)">Hinzufügen</button></div>
    ${vor.length?`<div class="en-chips">${vor.map(x=>`<button class="chip" onclick="enRaumNeu('${x}')">${bIcon('ti-plus')} ${x}</button>`).join('')}</div>`:''}</div>`];
}
function enRaumNeu(v){
  v=v.trim(); if(!v) return; if(S.rooms.some(r=>r.name.trim().toLowerCase()===v.toLowerCase())){ showToast('Diesen Raum gibt es schon',true); return; }
  S.rooms.push({id:'r'+Date.now(),name:v,deviceIds:[]}); saveRooms(); renderEinrichtung();
}
function enRaumName(id,el){
  const r=S.rooms.find(x=>x.id===id), v=el.value.trim(); if(!r||v===r.name) return;
  if(!v||S.rooms.some(x=>x!==r&&x.name.trim().toLowerCase()===v.toLowerCase())){ el.value=r.name; showToast(v?'Diesen Raum gibt es schon':'Ein Raum braucht einen Namen',true); return; }
  r.name=v; saveRooms(); showToast('Gespeichert');
}
function enRaumWeg(id){
  const r=S.rooms.find(x=>x.id===id); if(!r||!confirm(`Raum „${r.name}“ löschen?${r.deviceIds.length?' Die Geräte darin bleiben, sie haben dann keinen Raum.':''}`)) return;
  S.rooms=S.rooms.filter(x=>x!==r); saveRooms(); renderEinrichtung();
}
function enRaumGeraete(id){ editRoomAssign(id,'einrichtung'); }

// ── Aussehen und Extras ──
function enAussehen(){
  return ['Änderungen wirken sofort',`
    ${bSeg([['system','Automatisch','ti-device-mobile',"setMode('system')"],['light','Hell','ti-sun',"setMode('light')"],['dark','Dunkel','ti-moon',"setMode('dark')"]],S.themeMode||'system')}
    ${bUeber('Farbe')}<div class="en-farben">${themeRegistry.accent.map(t=>`<button aria-pressed="${(S.accent||'karamell')===t.id}" aria-label="${E(t.label)}" title="${E(t.label)}" onclick="setAccent('${t.id}')"><i style="background:${t.dot}"></i></button>`).join('')}</div>
    ${bUeber('Startseite auf diesem Gerät')}${startWahlHtml()}
    <button class="b-text" onclick="enWeg('theme')">Mehr Farben und Abstände</button>
    ${bUeber('Temperatur draußen')}${aussenWahl(dashListen()).replace(/^<div class="b-ueber">.*?<\/div>/,'')}`];
}
// Module, die es gibt und die hier noch fehlen; ausgewählt wird gesammelt, geladen in einem Schritt
function enModule(){
  if(!EN.module){ if(!EN.holt){ EN.holt=true; gaAngebote().then(l=>{ EN.module=l; EN.holt=false; l.filter(a=>a.vorschlag&&!a.zuNeu).forEach(a=>enModMit(a.id,true)); if(S.screen==='einrichtung'&&EN.s==='extras') renderEinrichtung(); }); } return '<p class="ga-text">Die Liste der Module wird geladen …</p>'; }
  const l=EN.module.filter(a=>!a.da&&!a.zuNeu&&!a.nurAufWunsch), n=EN.modWahl.size;
  if(!l.length) return EN.module.length?'':'<div class="info-box warn">Die Liste der Module ist gerade nicht erreichbar. Du findest sie später unter „Mehr, Module“.</div>';
  return `${bUeber('Module dazuholen')}<p class="ga-text">Was zu deinem Haus passt, ist schon ausgewählt. Alles lässt sich später ergänzen oder wieder entfernen.</p>
    ${quNachArt(l).map(([t,x])=>`${bUeber(E(t))}<div class="b-karte b-liste">${x.map(a=>`<div class="b-zeile"><span class="b-haupt"><span><b>${E(a.titel)}</b><small style="white-space:normal">${E(a.vorschlag?'Empfohlen: '+a.vorschlag:a.text)}${a.passt?'':' (Du hast noch kein passendes Gerät.)'}${(a.fehlt||[]).some(id=>!EN.modWahl.has(id))?`<br><b style="font-weight:600">Braucht noch: ${E(a.fehlt.map(id=>EN.module.find(x=>x.id===id)?.titel||id).join(', '))}</b>`:''}</small></span></span>${bSchalter(EN.modWahl.has(a.id),E(a.titel),`enModul('${a.id}',this.checked)`)}</div>`).join('')}</div>`).join('')}
    <button class="btn-primary" id="en-mod" ${n?'':'disabled'} onclick="enModuleHolen()">${enModText()}</button>`;
}
const enModText=()=>EN.modWahl.size?`${viele(EN.modWahl.size,'Modul','Module')} laden`:'Noch nichts ausgewählt';
// Was ein Modul braucht, wird mit ausgewählt; fällt es weg, fällt auch weg, was darauf baut
function enModMit(id,an){
  if(an) [id,...(EN.module.find(a=>a.id===id)?.fehlt||[])].forEach(x=>EN.modWahl.add(x));
  else [id,...EN.module.filter(a=>a.fehlt?.includes(id)).map(a=>a.id)].forEach(x=>EN.modWahl.delete(x));
}
function enModul(id,an){ enModMit(id,an); const y=scrollY; renderEinrichtung(); scrollTo(0,y); }
async function enModuleHolen(){ const l=[...EN.modWahl]; EN.modWahl.clear(); goScreen('updates'); scrollTo(0,0); await upHolen(l); }
function enExtrasSeite(){
  return ['Optional',`${enExtras().map(m=>`<button class="b-breit" onclick="enWeg('${m.id}')">${bFleck(m.icon||'ti-puzzle',m.farbe||'grau')}<span><b>${m.label}</b><small>${E((typeof m.stand==='function'&&m.stand())||m.sub||{webapp:'AutoDash auf den Startbildschirm legen',aussen:'Sicher von unterwegs bedienen'}[m.id]||'')}</small></span>${bIcon('ti-chevron-right')}</button>`).join('')}${enModule()}`];
}
// Andere Seiten öffnen; ihr Zurück führt wieder hierher (siehe goScreen)
function enWeg(id){ S.zurueckZu='einrichtung'; goScreen(id); scrollTo(0,0); }

function enFertig(){
  return enKopf('Einrichtung abgeschlossen','Änderungen jederzeit unter „Mehr, Einrichtung“.')+`<div class="b-seite en-seite"><div class="b-karte en-tab">${EN_WEG.slice(0,4).map(k=>`<div class="en-z">${bIcon(EN_TITEL[k][1])}<span><b>${EN_TITEL[k][0]}</b><small>${E(enStand(k)[0])}</small></span></div>`).join('')}</div></div>
    <div class="en-fuss"><button class="go-btn" onclick="goHome();scrollTo(0,0)">Zur Startseite</button></div>`;
}
FHEM.registerScreen({id:'einrichtung',render:renderEinrichtung});
Object.assign(window,{EN,enKopf});
[renderEinrichtung,enModul,enModuleHolen,enGeh,enOeffnen,enZurueck,enWeiter,enLos,enNameSetzen,enSuchen,enOrtNehmen,enHand,enGeraeteListe,enGeraet,enAlle,enGeraetNeu,enRaumNeu,enRaumName,enRaumWeg,enRaumGeraete,enWeg].forEach(f=>{ window[f.name]=f; });

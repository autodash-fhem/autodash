// Screen-Modul: Startseite gestalten. Kacheln oder Haus, Stockwerke der Räume,
// Kacheln für Gerätearten, angeheftete Geräte.
// Kacheln oder Haus, auch in der Einrichtung
function startWahlHtml(){
  const bild={kacheln:'<svg viewBox="0 0 120 84" aria-hidden="true"><rect x="8" y="6" width="104" height="18" rx="5"></rect><rect x="8" y="30" width="49" height="22" rx="5"></rect><rect x="63" y="30" width="49" height="22" rx="5"></rect><rect x="8" y="58" width="49" height="22" rx="5"></rect><rect x="63" y="58" width="49" height="22" rx="5"></rect></svg>',
    haus:'<svg viewBox="0 0 120 84" aria-hidden="true"><rect x="8" y="4" width="34" height="5" rx="2.5"></rect><rect x="8" y="14" width="49" height="20" rx="5"></rect><rect x="63" y="14" width="49" height="20" rx="5"></rect><rect x="8" y="44" width="34" height="5" rx="2.5"></rect><rect x="8" y="54" width="31" height="26" rx="5"></rect><rect x="44.5" y="54" width="31" height="26" rx="5"></rect><rect x="81" y="54" width="31" height="26" rx="5"></rect></svg>'};
  const wahlB=(id,t,s)=>`<button class="b-wahl${S.startAnsicht===id?' an':''}" aria-pressed="${S.startAnsicht===id}" onclick="startAnsicht('${id}')">${bild[id]}<b>${t}</b><small>${s}</small></button>`;
  return `<div class="b-raster">${wahlB('kacheln','Kacheln','Räume nebeneinander')}${wahlB('haus','Stockwerke','Räume nach Etage')}</div>
    <p class="ga-text">Diese Wahl gilt nur für dieses Gerät. Tablet und Handy können verschieden aussehen.</p>`;
}
function renderStartseite(){
  const R=S.rooms.filter(r=>!r.hideFromHome), an=S.startAnsicht, L=dashListen(), T=currentTypeLabels(), wahl=new Set(S.homeDeviceClasses?.length?S.homeDeviceClasses:['shutter','thermostat','light']);
  const arten=currentTypeOrder().filter(t=>t!=='switch'||!L.von('light').length).map(t=>[t,t==='shutter'?L.rollo.length:t==='thermostat'?L.heizung.length:t==='sensor'?L.sensor.length:t==='light'||t==='switch'?L.licht.length:t.startsWith('cat:')?L.ids.filter(id=>S.deviceCategoryOverride?.[id]===t.slice(4)).length:L.von(t).length]).filter(x=>x[1]&&x[0]!=='generic');
  app.innerHTML=bKopf('Startseite','Aufbau und Inhalt',{zurueck:"goScreen('settings')"})+`<div class="b-seite">
    ${startWahlHtml()}
    ${aussenWahl(L)}
    ${R.length?bUeber('Wo liegen die Räume?')+`<div class="b-karte b-liste">${R.map(r=>`<label class="b-zeile"><span class="b-haupt">${bFleck(raumSymbol(r),'rollo')}<b>${escapeHtml(r.name)}</b></span><select onchange="etageSetzen('${r.id}',this.value)">${ETAGEN.map(([e,t])=>`<option value="${e}" ${String(etageVon(r))===String(e)?'selected':''}>${t}</option>`).join('')}</select></label>`).join('')}</div>`:''}
    ${arten.length?bUeber('Übersicht oben')+`<div class="b-karte b-liste">${arten.map(([t,n])=>`<label class="b-zeile"><span class="b-haupt">${bFleck(typeIcon(t),{shutter:'rollo',thermostat:'heiz',light:'licht',switch:'licht',sensor:'sensor'}[t]||'grau')}<span><b>${escapeHtml(t==='light'||t==='switch'?'Licht und Schalter':artName(t))}</b><small>${viele(n,'Gerät','Geräte')}</small></span></span>${bSchalter(wahl.has(t),T[t]||t,`toggleHomeDeviceClass('${t}')`)}</label>`).join('')}</div>`:''}
    ${bUeber('Angeheftet')}<div class="b-karte b-liste">${(S.homePinnedDevices||[]).filter(id=>L.alle.has(id)).map(id=>`<div class="b-zeile"><span class="b-haupt">${bFleck(typeIcon(idType(id)),'rollo')}<b>${escapeHtml(idLabel(id))}</b></span>${bRund('ti-x',idLabel(id)+' lösen',`unpinDeviceFromHome('${id}')`)}</div>`).join('')}<button class="ga-zeile" onclick="openPinDevicePicker()"><span><b>Gerät anheften</b></span>${bIcon('ti-plus')}</button></div></div>`;
}
// Welcher Fühler liefert "draußen"? Zur Wahl steht jedes FHEM-Gerät mit einer Temperatur
function aussenWahl(L){
  const wert=id=>nameVon(id)+(isNaN(fuehlerWert(id))?'':` (${bGrad(fuehlerWert(id))})`), auto=aussenAutomatisch(L), an=S.aussenSensor||'';
  const alle=S.allDevices.map(d=>d.Internals.NAME).filter(n=>!isNaN(fuehlerWert(n))||n===an).sort((a,b)=>nameVon(a).localeCompare(nameVon(b),'de'));
  const draussen=n=>/(au(ß|ss)en|outdoor|vordach|garten|balkon|terrasse|wetter|weather)/i.test(n+' '+nameVon(n)), o=l=>l.map(n=>`<option value="${escapeHtml(n)}" ${an===n?'selected':''}>${escapeHtml(wert(n))}</option>`).join(''), a=alle.filter(draussen), b=alle.filter(n=>!draussen(n)&&n!=='-');
  return bUeber('Temperatur draußen')+`<label class="b-karte b-aussen">${bFleck('ti-temperature','sensor')}<select id="aussen-sensor" aria-label="Sensor für die Außentemperatur" onchange="aussenSetzen(this.value)">
    <option value="">Automatisch${auto?': '+escapeHtml(wert(auto)):', nichts gefunden'}</option><option value="-" ${an==='-'?'selected':''}>Nicht anzeigen</option>
    ${a.length?`<optgroup label="Draußen">${o(a)}</optgroup>`:''}${b.length?`<optgroup label="Alle anderen">${o(b)}</optgroup>`:''}</select></label>
    <p class="ga-text">Steht auf der Startseite neben dem Sonnenstand. Der Sonnenschutz behält seinen eigenen Fühler.</p>`;
}
function aussenSetzen(id){ S.aussenSensor=id; saveConfig(); render(); }
function startAnsicht(a){ S.startAnsicht=a; localStorage.setItem('fhem_start',a); render(); }
function etageSetzen(id,e){ const r=S.rooms.find(r=>r.id===id); if(!r) return; r.etage=e==='d'?'d':+e; saveConfig(); }
function toggleHomeDeviceClass(t){
  const s=new Set(S.homeDeviceClasses?.length?S.homeDeviceClasses:['shutter','thermostat','light']); s.delete('keine'); s.has(t)?s.delete(t):s.add(t);
  // Eine leere Liste hieße "Standard", deshalb ein Platzhalter für "gar keine"
  S.homeDeviceClasses=s.size?[...s]:['keine']; saveConfig(); renderStartseite();
}
FHEM.registerScreen({id:'startseite',render:renderStartseite,menu:{where:'settings',gruppe:'aussehen',reihe:20,icon:'ti-home-2',farbe:'heiz',label:'Startseite'}});
[startWahlHtml,aussenWahl,renderStartseite,aussenSetzen,startAnsicht,etageSetzen,toggleHomeDeviceClass].forEach(f=>{ window[f.name]=f; });

function renderDevCard(dev,type){
  const name=dev.Internals?.NAME||'?';
  const alias=dev.Attributes?.alias||name;
  const st=S.deviceStates[name]||{};
  // Erst den übergebenen type-String direkt in der Registry suchen — das
  // deckt sowohl normale Typen als auch ABSICHTLICHE Überschreibungen ab,
  // bei denen type vom natürlichen Typ des Geräts abweicht: z.B. ein
  // Sensor-Duplikat, dessen zugrundeliegendes dev ein Thermostat ist, aber
  // hier als Sensor (type='sensor') dargestellt werden soll. detectType(dev)
  // würde in diesem Fall fälschlich wieder die Thermostat-Karte liefern.
  let def=deviceTypes.find(t=>t.type===type);
  let renderFn=def?.renderCard;
  let iconFallback=def?.icon;
  // Nur wenn das fehlschlägt (z.B. bei einer Kategorie-Überschreibung wie
  // "cat:xxx", die nicht als eigener Typ in der Registry steht), auf
  // detectType(dev) zurückfallen — das trägt die renderCard-Funktion des
  // natürlich erkannten Typs korrekt weiter.
  if(!renderFn){
    const detected=detectType(dev);
    renderFn=detected.renderCard;
    iconFallback=detected.icon;
  }
  const icon=S.deviceConfig?.[name]?.icon||Icons.resolve(type,iconFallback);
  // Gesperrt: Bedienelemente der Karte sind wirkungslos (Schalter bringen das selbst mit)
  const sperre=html=>S.deviceConfig?.[name]?.locked?html.replace('class="dev-card"','class="dev-card gesperrt"'):html;
  // Tippen auf den Namen öffnet die Seite des Geräts (settings-menu.js)
  const mitName=html=>html.replace('class="dev-card','data-dev="'+escapeHtml(name)+'" class="dev-card');
  if(typeof renderFn==='function') return messKarte(mitName(sperre(renderFn(dev,{name,alias,icon,st}))),dev);
  // Kein renderCard gefunden: ein echter Fallback-Fall — kein registriertes
  // Geräteklassen-Modul erkennt diesen FHEM-Modultyp (anders als z.B.
  // "presence", das bewusst cardGeneric nutzt, aber eine eigene renderCard
  // registriert hat und diesen Zweig daher nie erreicht). Zusätzlich zur
  // generischen Karte ein Hinweis, dass ein eigenes Modul fehlt.
  return mitName(cardGeneric(name,alias,icon,st)) + (S.adminMode?unknownTypeHint(dev):'');
}
function unknownTypeHint(dev){
  const type=dev.Internals?.TYPE||'?';
  return `<div class="info-box warn" style="margin:0 1.25rem .75rem;font-size:12px;display:flex;align-items:center;gap:8px;justify-content:space-between;flex-wrap:wrap">
    <span><i class="ti ti-puzzle" style="margin-right:4px" aria-hidden="true"></i>AutoDash weiß nicht, was für ein Gerät das ist (${escapeHtml(type)}).</span>
    <span style="text-decoration:underline;cursor:pointer;white-space:nowrap;flex-shrink:0" onclick="gvOeffnen('${dev.Internals?.NAME||''}');gvZeige('anzeige')">Typ wählen</span>
  </div>`;
}
// Bestehende Kartenfunktionen bleiben hier im Kern (sie greifen auf viele
// interne Helfer zu), werden aber den Geräteklassen-Modulen als API
// zur Verfügung gestellt, damit z.B. modules/devicetypes/thermostat.js
// renderCard darauf verweisen kann, statt die Darstellung zu duplizieren.
FHEM.cards = {
  get thermostat(){return cardThermostat;},
  get shutter(){return cardShutter;},
  get light(){return cardLight;},
  get switch(){return cardSwitch;},
  get sensor(){return cardSensor;},
  get generic(){return cardGeneric;},
  get button(){return cardButton;},
};

// Name und Einstellungen stehen auf der Seite des Geräts (Tippen auf den Namen).
// Eigene Gerätetypen rufen diese beiden noch auf.
const aliasEditBtn=()=>'', adminConfigBtn=()=>'';

// Zeitstempel aus FHEM als Abstand zu jetzt: "vor 5 Min.", "gestern"
const alterText=z=>{ const t=Date.parse(String(z||'').replace(' ','T')); if(!t) return ''; const m=Math.max(0,Math.round((Date.now()-t)/60000)); return m<1?'gerade eben':m<60?`vor ${m} Min.`:m<1440?`vor ${Math.round(m/60)} Std.`:m<2880?'gestern':m<60*24*60?`vor ${Math.round(m/1440)} Tagen`:new Date(t).toLocaleDateString('de-DE'); };

// Farbe je Temperatur: kalt=blau, angenehm=grün, warm=orange, heiß=rot
function tempColor(t){
  if(t<=16) return '#5B9BD5';
  if(t<=19) return '#70B8A8';
  if(t<=22) return '#6BBF6B';
  if(t<=25) return '#E8A838';
  return '#D85A30';
}

// Erkennt virtuelle Ventile (dummy mit ECO/IST/SOLL-Readings) – die sollen
// NICHT zusätzlich als eigenständige Sensor-Karte auftauchen
function isVirtualValveDevice(dev){
  const r=dev.Readings||{};
  return r.SOLL!==undefined||r.IST!==undefined;
}
// Gängige Namen, unter denen Geräte ihre Temperatur als Reading führen
const TEMP_READING_KEYS=['temperature','measured_temperature','measuredTemperature','temp','params_temperature_0_tC','tC'];
function hasTemperatureReading(dev){
  const r=dev.Readings||{};
  return TEMP_READING_KEYS.some(k=>r[k]!==undefined);
}

// ── Sensor-Duplikate: virtuelle IDs für Ventile, die zusätzlich als eigene
// Sensor-Karte einem (ggf. anderen) Raum zugeordnet werden können ──────────
function sensorDupId(name){ return 'sensor:'+name; }
function isSensorDupId(id){ return typeof id==='string' && id.startsWith('sensor:'); }
function realNameFromDupId(id){ return id.slice(7); }
// Alle zuweisbaren IDs: normale Geräte, direkt gefolgt von ihrem Sensor-Duplikat (falls freigeschaltet)
function allAssignableIds(){
  const out=[];
  for(const id of S.selectedIds){
    out.push(id);
    if(S.sensorDuplicates?.has(id)) out.push(sensorDupId(id));
  }
  return out;
}

// Sortierung für raumübergreifende Ansichten ("Alle", "Sensoren", eigene
// Kategorien über mehrere Räume, …): zuerst nach Raum-Reihenfolge (also der
// in "Räume einrichten" per Drag&Drop festgelegten Sortierung; Geräte ohne
// Raum landen ans Ende), dann alphabetisch nach Anzeigenamen. Innerhalb
// eines einzelnen Raums bleibt stattdessen die Reihenfolge von
// room.deviceIds maßgeblich — dort kann per Drag&Drop direkt im Dashboard
// umsortiert werden (siehe dashDragDrop()).
function roomOrderIndexFor(id){
  const realId=isSensorDupId(id)?realNameFromDupId(id):id;
  const idx=S.rooms.findIndex(r=>r.deviceIds.includes(id)||r.deviceIds.includes(realId));
  return idx<0?Number.MAX_SAFE_INTEGER:idx;
}
function deviceSortLabelFor(id){
  const realId=isSensorDupId(id)?realNameFromDupId(id):id;
  const dev=S.allDevices.find(d=>d.Internals?.NAME===realId);
  return (dev?.Attributes?.alias||realId).toLowerCase();
}
function sortIdsByRoomThenAlpha(ids){
  return [...ids].sort((a,b)=>{
    const ra=roomOrderIndexFor(a), rb=roomOrderIndexFor(b);
    if(ra!==rb) return ra-rb;
    return deviceSortLabelFor(a).localeCompare(deviceSortLabelFor(b),'de');
  });
}

// Gängige Namen, unter denen Geräte ihre Luftfeuchte als Reading führen
const HUMIDITY_READING_KEYS=['humidity','Humidity','hum','Hum','rh','RH','relHumidity','humidity_0','Humidity_0','hum_0','params_humidity_0_rh'];
function readHumidityValue(devName){
  const dev=S.allDevices.find(d=>d.Internals?.NAME===devName);
  if(!dev) return NaN;
  const live=S.deviceStates[devName]||{};
  for(const k of HUMIDITY_READING_KEYS){
    if(live[k]!==undefined) return parseFloat(live[k]);
  }
  for(const k of HUMIDITY_READING_KEYS){
    const v=dev.Readings?.[k]?.Value;
    if(v!==undefined) return parseFloat(v);
  }
  return NaN;
}
function hasHumidityReading(dev){
  const r=dev.Readings||{};
  return HUMIDITY_READING_KEYS.some(k=>r[k]!==undefined);
}

// Findet zu einem virtuellen Ventil (z.B. "ThV.Wohnzimmer") den zugehörigen
// Feuchte-Sensor und liest dessen Luftfeuchte aus.
function shellyHumidityFor(thvName){
  // 1. Manuell in den Einstellungen zugeordneter Sensor hat Vorrang
  const mapped=S.humidityMap?.[thvName];
  if(mapped){
    const v=readHumidityValue(mapped);
    if(!isNaN(v)) return v;
  }
  // 2. Fallback: Raumname aus dem ThV-Namen im Shelly-Namen suchen
  const room=thvName.replace(/^(thv|ventil)\.?/i,'').trim();
  if(!room) return NaN;
  const dev=S.allDevices.find(d=>{
    const n=d.Internals?.NAME||'';
    const type=d.Internals?.TYPE||'';
    return /shelly/i.test(type+' '+n) && new RegExp(room,'i').test(n);
  });
  if(!dev) return NaN;
  return readHumidityValue(dev.Internals?.NAME);
}

function cardThermostat(name,alias,icon,st){
  const {virtuell:isVirtual,ist:actual,soll:target,befehl:cmdPrefix,feld:tempCmd}=thermoWerte(name);
  const safeT=isNaN(target)?20:target;
  // Temperaturbalken: 10°=kalt bis 30°=warm, Farbe interpoliert blau→grün→orange→rot
  const MIN_T=10, MAX_T=30;
  const pct=isNaN(actual)?0:Math.max(0,Math.min(100,(actual-MIN_T)/(MAX_T-MIN_T)*100));
  // Zieltemperatur-Marker in %
  const targetPct=Math.max(0,Math.min(100,(safeT-MIN_T)/(MAX_T-MIN_T)*100));
  // Farbe: kalt=blau, angenehm=grün, warm=orange, heiß=rot
  const barColor=isNaN(actual)?'var(--s3)':tempColor(actual);
  const heatingOn=!isNaN(actual)&&!isNaN(target)&&actual<target-0.3;

  // Aktueller Regelmodus (MAX: "mode", CUL_HM/HM-CC: "controlMode") – gibt's bei virtuellen Geräten nicht
  const modeRaw=(st.mode||st.controlMode||'').toLowerCase();
  const isAutoMode=modeRaw==='auto';
  const isManualMode=modeRaw==='manual'||modeRaw==='manu';

  const btnRow=isVirtual
    ? `<div class="thermo-btns">
      <button onclick="setThermoPreset('${name}','night')" aria-label="Nachtabsenkung"><i class="ti ti-moon" aria-hidden="true"></i>Nachtabsenkung</button>
      ${window.openWeekProfile?`<button class="icon-only" onclick="openWeekProfile('${name}')" title="Wochenplan" aria-label="Wochenplan"><i class="ti ti-calendar-time" aria-hidden="true"></i></button>`:''}
    </div>`
    : `<div class="thermo-btns">
      <button class="${isAutoMode?'active':''}" onclick="setThermoMode('${name}','auto')" aria-label="Automatik"><i class="ti ti-refresh" aria-hidden="true"></i>Auto</button>
      <button class="${isManualMode?'active':''}" onclick="setThermoMode('${name}','manual')" aria-label="Manuell"><i class="ti ti-hand-stop" aria-hidden="true"></i>Manuell</button>
      <button class="icon-only" onclick="setThermoPreset('${name}','night')" title="Nachtabsenkung" aria-label="Nachtabsenkung"><i class="ti ti-moon" aria-hidden="true"></i></button>
      <button class="icon-only" onclick="setThermoPreset('${name}','day')" title="Tag" aria-label="Tag"><i class="ti ti-sun" aria-hidden="true"></i></button>
      ${window.openWeekProfile?`<button class="icon-only" onclick="openWeekProfile('${name}')" title="Wochenplan" aria-label="Wochenplan"><i class="ti ti-calendar-time" aria-hidden="true"></i></button>`:''}
    </div>`;

  // Luftfeuchte vom zugehörigen Shelly-Sensor (nur bei virtuellen ThV-Geräten)
  const humidity=isVirtual?shellyHumidityFor(name):NaN;

  return `<div class="dev-card">
    <div class="card-head">
      <div class="card-name">
        <i class="ti ${icon}" aria-hidden="true"></i>${alias}
        ${heatingOn?'<span class="heat-indicator"><i class="ti ti-flame" aria-hidden="true"></i></span>':''}
      </div>
      <div style="display:flex;align-items:center;gap:6px">
        <div class="card-val">${isNaN(actual)?'–':actual.toFixed(1).replace('.',',')}°</div>
      </div>
    </div>
    <div class="temp-bar-wrap">
      <div class="temp-bar-track">
        <div class="temp-bar-fill" style="width:${pct.toFixed(1)}%;background:${barColor}"></div>
        <div class="temp-bar-target" data-thermo-target="${name}" style="left:${targetPct.toFixed(1)}%" title="Ziel: ${safeT.toFixed(1)}°"></div>
      </div>
      <div class="temp-bar-labels">
        <span>${MIN_T}°</span>
        <span style="color:var(--t3);font-size:11px">Ist &nbsp;·&nbsp; Ziel <span style="color:var(--a2);font-weight:500">${safeT.toFixed(1).replace('.',',')}°</span></span>
        <span>${MAX_T}°</span>
      </div>
    </div>
    ${!isNaN(humidity)?`<div style="margin-top:.35rem;font-size:11px;color:var(--t3);display:flex;align-items:center;gap:4px">
      <i class="ti ti-droplet" aria-hidden="true"></i>Luftfeuchte ${Math.round(humidity)}%
    </div>`:''}
    <div class="slider-row" style="margin-top:.5rem">
      <label>Ziel</label>
      <input type="range" min="15" max="28" step="0.5" value="${safeT}"
        oninput="updateThermoDisplay('${name}',this.value)"
        onchange="sendCmd('${cmdPrefix} ${name} ${tempCmd} '+thermoZiel('${name}',Math.round(this.value*2)/2))">
      <span class="slider-val" id="tv-${name}">${safeT.toFixed(1).replace('.',',')}°</span>
    </div>
    ${btnRow}
    ${extraFieldsHtml(name,st)}
  </div>`;
}

// ── Thermostat: Modus & Voreinstellungen ──────────────────
// "auto" mit der Temperatur, die laut Plan jetzt gilt: "auto" allein nehmen nicht alle Ventile an
function maxPlanJetzt(name){
  if(S.planTemp?.[name]!==undefined) return S.planTemp[name];
  const d=S.allDevices.find(d=>d.Internals?.NAME===name), j=bJetzt(); return maxPlan(d,['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date().getDay()]).filter(x=>x[0]<=j).pop()?.[1];
}
function setThermoMode(name,mode){
  const dev=S.allDevices.find(d=>d.Internals?.NAME===name);
  const isMAX=/^MAX$/i.test(dev?.Internals?.TYPE||'');
  if(isMAX){
    // MAX-Geräte kennen keinen eigenen "auto"/"manual"-Befehl — der
    // Moduswechsel läuft über desiredTemperature selbst: entweder mit dem
    // Spezialwert "auto", oder mit einer konkreten Zieltemperatur (setzt
    // automatisch den manuellen Modus).
    if(mode==='manual'){
      const st=S.deviceStates[name]||{};
      let target=parseFloat(st.desiredTemperature||st['desired-temp']||'20');
      if(isNaN(target)) target=20;
      sendCmd('set '+name+' desiredTemperature '+target);
    } else {
      // Nie "auto" ohne Temperatur: Das MAX-Modul schickt dann eine 0.
      const st=S.deviceStates[name]||{}, g=[maxPlanJetzt(name),parseFloat(st.desiredTemperature)].find(x=>x>=4.5);
      if(!g){ showToast('Für dieses Ventil ist noch kein Plan bekannt',true); return; }
      sendCmd('set '+name+' desiredTemperature auto '+Number(g).toFixed(1));
    }
  } else {
    // CUL_HM/HM-CC-Thermostate: controlMode auto|manual
    sendCmd('set '+name+' controlMode '+mode);
  }
  S.deviceStates[name]={...S.deviceStates[name],mode:mode,controlMode:mode};
  render();
}
function setThermoPreset(name,which){
  const dev=S.allDevices.find(d=>d.Internals?.NAME===name);
  const st=S.deviceStates[name]||{};
  const isVirtual=st.SOLL!==undefined||st.IST!==undefined;
  if(isVirtual){
    // Nur Nachtabsenkung: SOLL wird auf den aktuellen ECO-Reading-Wert gesetzt
    if(which==='night'){
      let val=parseFloat(st.ECO);
      if(isNaN(val)) val=17;
      sendCmd('setreading '+name+' SOLL '+val);
      S.deviceStates[name]={...st,SOLL:String(val)};
      render();
    }
    return;
  }
  const tempCmd=st.desiredTemperature!==undefined?'desiredTemperature':'desired-temp';
  // Nutzt Eco-/Komfort-Temperatur-Attribute des Geräts, falls hinterlegt, sonst Fallback
  const attrVal=which==='night'?dev?.Attributes?.ecoTemp:dev?.Attributes?.comfortTemp;
  const fallback=which==='night'?17:21;
  let val=parseFloat(attrVal);
  if(isNaN(val)) val=fallback;
  sendCmd('set '+name+' '+tempCmd+' '+thermoZiel(name,val));
  S.deviceStates[name]={...st,[tempCmd]:String(val)};
  render();
}

function updateThermoDisplay(name, val){
  const v=Math.round(parseFloat(val)*2)/2;
  const el=$('tv-'+name); if(el) el.textContent=v.toFixed(1).replace('.',',')+'°';
  // Zielmarker live verschieben
  const MIN_T=10,MAX_T=30;
  const pct=Math.max(0,Math.min(100,(v-MIN_T)/(MAX_T-MIN_T)*100));
  const marker=document.querySelector('[data-thermo-target="'+name+'"]');
  if(marker) marker.style.left=pct.toFixed(1)+'%';
}


function cardShutter(name,alias,icon,st){
  const dev=S.allDevices.find(d=>d.Internals?.NAME===name);
  const somfy=isSomfy(name);
  let raw=parseInt(st.pct||st.position||st.level||'0',10);
  if(isNaN(raw)) raw=0;
  const pctLabel=somfy?(st.state||'–'):raw+'%';
  const myBtn=`<button onclick="shutterMy('${name}')">${somfy?'MY':'50%'}</button>`;
  // Manuelle Übersteuerung der Sonnenschutz-Automatik aktiv (siehe
  // shutter-control.js: markManualOverride) -- Hinweis + Möglichkeit, die
  // Automatik für dieses Rollo sofort wieder freizugeben, statt bis zum
  // automatischen nächtlichen Reset zu warten.
  const overridden=String(st.manuellUebersteuerung)==='1';
  const overrideBadge=overridden
    ?`<div class="hint" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:.4rem">
        <span><i class="ti ti-hand-stop" aria-hidden="true"></i> Automatik pausiert (manuell)</span>
        <button style="padding:.2rem .6rem;font-size:12px" onclick="resetAutomatik('${name}')">Automatik an</button>
      </div>`
    :'';
  return `<div class="dev-card">
    <div class="card-head">
      <div class="card-name"><i class="ti ${icon}"></i>${alias}</div>
      <div style="display:flex;align-items:center;gap:6px">
        <div class="card-val" id="sp-${name}">${pctLabel}</div>
      </div>
    </div>
    <div class="shutter-btns2">
      <button onclick="shutterAuf('${name}')">AUF</button>
      ${myBtn}
      <button onclick="shutterZu('${name}')">ZU</button>
    </div>
    ${overrideBadge}
    ${extraFieldsHtml(name,st)}
  </div>`;
}

function cardLight(name,alias,icon,st){
  const dev=S.allDevices.find(d=>d.Internals?.NAME===name);
  // HomeMatic-Schalter (subType "switch") melden teils trotzdem eine
  // pct-Reading (0/100), obwohl sie gar nicht dimmbar sind — das allein
  // reicht daher nicht als Dimmer-Erkennung.
  const subtype=(dev?.Attributes?.subType||dev?.Internals?.SUBTYPE||'').toLowerCase();
  const isPlainSwitchSubtype=subtype==='switch';
  const on=/^on/i.test(st.state||'');
  const bri=parseInt(st.brightness||st.pct||'100',10);
  const isDimmer=(st.brightness!==undefined||st.pct!==undefined) && !isPlainSwitchSubtype;
  return `<div class="dev-card">
    <div class="card-head">
      <div class="card-name"><i class="ti ${icon}"></i>${alias}</div>
      <div style="display:flex;align-items:center;gap:6px">
        <label class="toggle">
          <input type="checkbox" ${on?'checked':''} onchange="sendCmd('set ${name} '+(this.checked?'on':'off'))">
          <span class="toggle-slider"></span>
        </label>
      </div>
    </div>
    ${isDimmer?`<div class="slider-row">
      <label>Hell</label>
      <input type="range" min="0" max="100" step="1" value="${bri}"
        onchange="sendCmd('set ${name} pct '+this.value)">
      <span class="slider-val">${bri}%</span>
    </div>`:''}
    ${extraFieldsHtml(name,st)}
  </div>`;
}


// Formatierung für frei wählbare Zusatz-Readings auf Schalter-Karten
function fmtReadingLabel(k){
  return k.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
}
function fmtReadingValue(v){
  const s=String(v??'').trim();
  if(/^-?\d+(\.\d+)?$/.test(s)) return String(Math.round(parseFloat(s)*100)/100);
  return s||'–';
}
// Erkennt Mehrkanal-Schalter (z.B. Shelly Pro 4PM) anhand relay_N-Readings
function switchChannels(st){
  return Object.keys(st).filter(k=>/^relay_\d+$/.test(k)).map(k=>parseInt(k.split('_')[1],10)).sort((a,b)=>a-b);
}

// Gemeinsamer Zusatzinfo-Block für alle Kartentypen: fasst die im
// Konfig-Screen ausgewählten Readings, Internals und Attribute zusammen.
// excludeReadings kann Readings ausblenden, die auf der Karte ohnehin schon
// fest angezeigt werden (z.B. Temperatur bei cardSensor).
function extraFieldsHtml(name,st,excludeReadings){
  if(!S.showExtraReadings) return '';
  const cfg=(S.deviceConfig&&S.deviceConfig[name])||{};
  const dev=S.allDevices.find(d=>d.Internals?.NAME===name);
  const exclude=excludeReadings||new Set();
  const rows=[];
  (cfg.visibleReadings||[]).forEach(k=>{
    if(k in st && !exclude.has(k)) rows.push(`<span class="switch-reading"><b>${fmtReadingLabel(k)}</b> ${fmtReadingValue(st[k])}</span>`);
  });
  (cfg.visibleInternals||[]).forEach(k=>{
    if(dev?.Internals && k in dev.Internals) rows.push(`<span class="switch-reading"><b>${fmtReadingLabel(k)}</b> ${fmtReadingValue(dev.Internals[k])}</span>`);
  });
  (cfg.visibleAttributes||[]).forEach(k=>{
    if(dev?.Attributes && k in dev.Attributes) rows.push(`<span class="switch-reading"><b>${fmtReadingLabel(k)}</b> ${fmtReadingValue(dev.Attributes[k])}</span>`);
  });
  if(rows.length===0) return '';
  return `<div class="switch-readings">${rows.join('')}</div>`;
}

function cardSwitch(name,alias,icon,st){
  const cfg=(S.deviceConfig&&S.deviceConfig[name])||{};
  const locked=!!cfg.locked;
  const channels=switchChannels(st);
  const isShelly=S.allDevices.find(d=>d.Internals?.NAME===name)?.Internals?.TYPE==='Shelly';
  const readingsHtml=extraFieldsHtml(name,st);
  const configBtn=adminConfigBtn(name);
  const updateBtn=isShelly?`<span class="card-config-btn" onclick="event.stopPropagation();sendShellyUpdate('${name}')" title="Firmware-Update anstoßen"><i class="ti ti-download" aria-hidden="true"></i></span>`:'';
  const lockIcon=locked?`<i class="ti ti-lock" style="margin-left:6px;font-size:13px;color:var(--t3)" title="Schalten gesperrt" aria-hidden="true"></i>`:'';

  if(channels.length>1){
    const labels=cfg.channelLabels||{};
    const rows=channels.map(n=>{
      const on=/^on/i.test(st['relay_'+n]||'');
      return `<div class="toggle-wrap" style="padding:.35rem 0">
        <div class="card-name" style="font-size:13px;font-weight:400">${labels[n]||('Kanal '+n)}</div>
        <label class="toggle">
          <input type="checkbox" ${on?'checked':''} ${locked?'disabled':''} onchange="sendCmdRefresh('set ${name} '+(this.checked?'on':'off')+' ${n}','${name}','relay_${n}',this.checked?'on':'off')">
          <span class="toggle-slider"></span>
        </label>
      </div>`;
    }).join('');
    return `<div class="dev-card">
      <div class="card-name" style="margin-bottom:.35rem;justify-content:space-between;display:flex;align-items:center">
        <span><i class="ti ${icon}" style="font-size:18px;color:var(--a)" aria-hidden="true"></i>${alias}${lockIcon}</span>
        <span style="display:flex">${updateBtn}${configBtn}</span>
      </div>
      ${rows}
      ${readingsHtml}
    </div>`;
  }

  const on=/^on/i.test(st.state||'');
  return `<div class="dev-card">
    <div class="toggle-wrap" style="padding:.125rem 0">
      <div class="card-name"><i class="ti ${icon}" style="font-size:18px;color:var(--a)" aria-hidden="true"></i>${alias}${lockIcon}</div>
      <div style="display:flex;align-items:center;gap:10px">
        ${updateBtn}${configBtn}
        <label class="toggle">
          <input type="checkbox" ${on?'checked':''} ${locked?'disabled':''} onchange="sendCmdRefresh('set ${name} '+(this.checked?'on':'off'),'${name}','state',this.checked?'on':'off')">
          <span class="toggle-slider"></span>
        </label>
      </div>
    </div>
    ${readingsHtml}
  </div>`;
}
async function sendShellyUpdate(name){
  if(!confirm('Firmware-Update für „'+name+'" jetzt anstoßen?\n\nDas Gerät installiert ggf. verfügbare Updates und startet dabei neu.')) return;
  await sendCmd('set '+name+' update');
}

// Letzter Tastendruck: {art:'Kurz'|'Lang'|'', taste, wann}
function tasterDruck(dev,st){
  const s=String(st.state||dev?.Readings?.state?.Value||''), hm=/^(?:(\S+) )?(Short|LongRelease|Long)\b/.exec(s), zeit=dev?.Readings?.state?.Time||'';
  const taste=hm?.[1]?(S.allDevices.find(d=>d.Internals?.NAME===hm[1])?.Attributes?.alias||hm[1].replace(dev?.Internals?.NAME+'_','').replace(/^.*[._]Btn_?0?/i,'Taste ').replace(/^Btn0?/i,'Taste ')):'';
  const t=new Date(zeit.replace(' ','T')), h=new Date(), tage=isNaN(t)?0:Math.round((new Date(h).setHours(0,0,0,0)-new Date(t).setHours(0,0,0,0))/864e5);
  const wann=isNaN(t)?'':`${tage===0?'heute':tage===1?'gestern':t.toLocaleDateString('de-DE',{day:'numeric',month:'numeric',year:'numeric'})}, ${zeit.slice(11,16)} Uhr`;
  if(hm) return {art:hm[2]==='Short'?'Kurz':'Lang',taste,wann};
  // HomeMatic meldet hier auch Verwaltung wie "CMDs_done", andere Taster schlicht on/off
  return dev?.Internals?.TYPE==='CUL_HM'||/^(\?\?\?|defined|initialized)?$/i.test(s)?{art:'',taste:'',wann:''}:{art:{on:'An',off:'Aus',single_push:'Kurz',long_push:'Lang',double_push:'Doppelt',triple_push:'Dreifach'}[s]||s,taste:'',wann};
}
function cardButton(name,alias,icon,st){
  const dev=S.allDevices.find(d=>d.Internals?.NAME===name), d=tasterDruck(dev,st);
  return `<div class="dev-card">
    <div class="card-head">
      <div class="card-name"><i class="ti ${icon}" aria-hidden="true"></i>${alias}</div>
      <div style="display:flex;align-items:center;gap:6px">${d.art?`<div class="card-val" style="font-size:14px">${escapeHtml(d.art)}</div>`:''}</div>
    </div>
    <div class="hint" style="margin:.35rem 0 0">${d.art?`Zuletzt gedrückt: ${escapeHtml([d.taste,d.wann].filter(Boolean).join(', '))}`:'Noch kein Tastendruck empfangen'}</div>
    ${extraFieldsHtml(name,st)}
  </div>`;
}

function cardGeneric(name,alias,icon,st){
  return `<div class="dev-card">
    <div class="card-head">
      <div class="card-name"><i class="ti ${icon}"></i>${alias}</div>
      <div style="display:flex;align-items:center;gap:6px">
        <div class="card-val" style="font-size:13px">${st.state||'–'}</div>
      </div>
    </div>
    ${extraFieldsHtml(name,st)}
  </div>`;
}

function cardSensor(name,alias,icon,st){
  const actual=parseFloat(st.temperature||st.measured_temperature||st.measuredTemperature||st.temp||st.params_temperature_0_tC||st.tC||'NaN');
  const humidity=parseFloat(st.humidity||st.hum||st.rh||st.params_humidity_0_rh||'NaN');
  const battery=parseFloat(st.battery||st.batteryPercent||st.params_devicepower_0_battery_percent||st.battery_percent||'NaN');

  // Zusätzlich im Konfig-Screen ausgewählte Readings — Felder, die hier
  // ohnehin schon fest angezeigt werden (Temp/Feuchte/Batterie/State),
  // werden dabei ausgeblendet, damit nichts doppelt erscheint. Internals/
  // Attribute laufen unabhängig davon immer über den Helper mit.
  const alreadyShown=new Set(['temperature','measured_temperature','measuredTemperature','temp','params_temperature_0_tC','tC',
    'humidity','hum','rh','params_humidity_0_rh',
    'battery','batteryPercent','params_devicepower_0_battery_percent','battery_percent','state']);
  const readingsHtml=extraFieldsHtml(name,st,alreadyShown);

  // Kein Temperaturwert vorhanden: einfache Zustandsanzeige wie cardGeneric
  if(isNaN(actual)){
    return `<div class="dev-card">
      <div class="card-head">
        <div class="card-name"><i class="ti ${icon}" aria-hidden="true"></i>${alias}</div>
        <div style="display:flex;align-items:center;gap:6px">
          <div class="card-val" style="font-size:13px">${st.state||'–'}</div>
        </div>
      </div>
      ${readingsHtml}
    </div>`;
  }

  // Temperaturbalken analog zur Ventilkarte, aber rein anzeigend (kein Ziel-Marker)
  const MIN_T=10, MAX_T=30;
  const pct=Math.max(0,Math.min(100,(actual-MIN_T)/(MAX_T-MIN_T)*100));
  const barColor=tempColor(actual);

  return `<div class="dev-card">
    <div class="card-head">
      <div class="card-name"><i class="ti ${icon}" aria-hidden="true"></i>${alias}</div>
      <div style="display:flex;align-items:center;gap:6px">
        <div class="card-val">${actual.toFixed(1).replace('.',',')}°</div>
      </div>
    </div>
    <div class="temp-bar-wrap">
      <div class="temp-bar-track">
        <div class="temp-bar-fill" style="width:${pct.toFixed(1)}%;background:${barColor}"></div>
      </div>
      <div class="temp-bar-labels">
        <span>${MIN_T}°</span>
        <span style="color:var(--t3);font-size:11px">${isNaN(humidity)?'':`Luftfeuchte <span style="color:var(--a2);font-weight:500">${Math.round(humidity)}%</span>`}</span>
        <span>${MAX_T}°</span>
      </div>
    </div>
    ${!isNaN(battery)?`<div style="margin-top:.4rem;font-size:11px;color:var(--t3);display:flex;align-items:center;gap:4px">
      <i class="ti ti-battery-2" aria-hidden="true"></i>Batterie ${Math.round(battery)}%
    </div>`:''}
    ${readingsHtml}
  </div>`;
}

// ── Rollladen-Steuerung ──────────────────────────────────

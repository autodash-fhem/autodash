// Modul: Sonnenschutz-Debug -- erscheint als seitliches Panel (Sidebar), das
// über den aktuellen Screen gleitet, statt als eigener Screen oder als
// nach unten ausklappender Bereich. Nur im Admin-Modus erreichbar, von der
// Sonnenschutz-Karte in der Rolladensteuerung aus. Zeigt für jede Fassade
// alle Einzelbedingungen der DOIF-Logik (Sonnenstand, Außentemperatur,
// Globalstrahlung, Vergleichssensor) sowie pro Rollo den zugeordneten
// Raumfühler und die daraus resultierende Entscheidung -- repliziert
// dieselbe Logik wie die FHEM-DOIFs (Sonnenschutz.Sued/West/Ost), damit man
// ohne FHEM-Kommandozeile sieht, warum ein Rollo gerade (nicht) fährt.
// Holt sich beim Öffnen und per Refresh-Symbol frische Werte direkt von
// FHEM, da diese Geräte nicht zwingend im normalen 30s-Dashboard-Poll
// enthalten sind (nur ausgewählte Geräte werden dort gepollt).

const SONNENSCHUTZ_DEBUG_DEVICES=[
  'Sonnenschutz','n.Sonnenschutz','Tageszeit','Astro',
  'Sonnenschutz.Schwellwert','Sonnenschutz.Fenster','Sonnenschutz.MinSonnenhoehe',
  'Sonnenschutz.Ausrichtung','Sonnenschutz.TempDiff','Sonnenschutz.RadSchwelle','Sonnenschutz.RaumSchwelle',
  'Sonnenschutz.Fassade.Sued','Sonnenschutz.Fassade.West','Sonnenschutz.Fassade.Ost',
  'Sonnenschutz.Sued','Sonnenschutz.West','Sonnenschutz.Ost',
];

// Öffnet das seitliche Panel (dockt rechts an, volle Höhe) -- selbes
// Overlay-Grundmuster wie die bestehenden Bottom-Sheets im Dashboard
// (fixed inset:0 Backdrop + Klick-außerhalb-zum-Schließen), nur rechts
// angedockt statt unten.
function openSonnenschutzDebugPanel(){
  let ov=$('ss-debug-overlay');
  if(!ov){
    ov=document.createElement('div');
    ov.id='ss-debug-overlay';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:200;display:flex;align-items:stretch;justify-content:flex-end';
    ov.onclick=e=>{ if(e.target===ov) closeSonnenschutzDebugPanel(); };
    document.body.appendChild(ov);
  }
  renderSonnenschutzDebugPanel();
  refreshSonnenschutzDebug();
}
function closeSonnenschutzDebugPanel(){
  const ov=$('ss-debug-overlay');
  if(ov) ov.remove();
}
function renderSonnenschutzDebugPanel(){
  const ov=$('ss-debug-overlay');
  if(!ov) return;
  ov.innerHTML=`<div style="background:var(--s);width:min(92%,420px);height:100%;overflow-y:auto;padding:1.25rem 1.25rem 2rem;box-shadow:-4px 0 16px rgba(0,0,0,.25)">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.875rem">
      <span style="font-size:15px;font-weight:600;color:var(--t1)">Sonnenschutz-Debug</span>
      <div style="display:flex;gap:.4rem">
        <div class="icon-btn" onclick="refreshSonnenschutzDebug()" title="Aktualisieren"><i class="ti ti-refresh" aria-hidden="true"></i></div>
        <div class="icon-btn" onclick="closeSonnenschutzDebugPanel()"><i class="ti ti-x" aria-hidden="true"></i></div>
      </div>
    </div>
    ${sonnenschutzDebugPanelHtml()}
  </div>`;
}

async function refreshSonnenschutzDebug(){
  const names=new Set([...SONNENSCHUTZ_DEBUG_DEVICES,...Object.values(ssQuellen()).filter(Boolean)]);
  // zusätzlich alle aktuell zugeordneten Raumfühler mit auffrischen
  SONNENSCHUTZ_FASSADEN.forEach(f=>{
    const dev=sonnenschutzFacadeDevice(f.key);
    Object.values(parseFacadeRaumZuordnung(dev)).forEach(s=>names.add(s));
  });
  try{
    const results=await Promise.all([...names].map(n=>fhemJson(`jsonlist2 ${n}`).catch(()=>null)));
    results.forEach(data=>{
      const dev=(data?.Results||[])[0];
      if(!dev) return;
      const idx=S.allDevices.findIndex(d=>d.Internals?.NAME===dev.Internals?.NAME);
      if(idx>=0) S.allDevices[idx]=dev; else S.allDevices.push(dev);
    });
  }catch(e){ console.warn('Sonnenschutz-Debug: Refresh fehlgeschlagen',e); }
  if($('ss-debug-overlay')) renderSonnenschutzDebugPanel();
}

// Wird von shutter-control.js (markManualOverride) genutzt: liefert true,
// wenn die Sonnenschutz-Automatik dieses Rollo JETZT tatsächlich schließen
// würde, false, wenn (aktuell) nicht -- z.B. weil der Sonnenstand für diese
// Fassade heute noch nicht/nicht mehr im Fenster liegt, die Fassade aus ist,
// oder der zugeordnete Raumfühler noch unter der Schwelle liegt -- und null,
// wenn sich das nicht zuverlässig bestimmen lässt (Rollo gehört zu keiner
// Fassade, oder Sensordaten fehlen). Nutzt bewusst dieselbe Auswertung wie
// das Debug-Panel (inkl. frischer Werte per refreshSonnenschutzDebug), damit
// beide Stellen nie auseinanderlaufen.
async function sonnenschutzWillCloseNow(name){
  const facade=SONNENSCHUTZ_FASSADEN.find(f=>{
    const dev=sonnenschutzFacadeDevice(f.key);
    return parseFacadeMembers(dev).some(m=>m.name===name);
  });
  if(!facade) return null; // kein Sonnenschutz-Mitglied -- Frage nicht relevant
  await refreshSonnenschutzDebug();
  const offset=houseOrientationOffset();
  const res=ssDebugFacade(facade,offset);
  const row=res.memberRows.find(r=>r.name===name);
  if(!row) return null;
  return row.icon==='ti-arrow-down';
}

function ssDebugDevByName(name){
  return S.allDevices.find(d=>d.Internals?.NAME===name);
}
function ssDebugReading(name,reading){
  const dev=ssDebugDevByName(name);
  const v=dev?.Readings?.[reading]?.Value;
  return v===undefined?undefined:Number(v);
}
function ssDebugState(name){
  return ssDebugDevByName(name)?.Internals?.STATE;
}
function ssDebugNum(name,fallback){
  const v=Number(ssDebugState(name));
  return isNaN(v)?fallback:v;
}
function ssDebugBadge(ok,textOk,textFail){
  if(ok===null) return `<span style="color:var(--t3)"><i class="ti ti-help-circle" aria-hidden="true"></i> ${escapeHtml(textFail||'unbekannt')}</span>`;
  return ok
    ? `<span style="color:var(--a)"><i class="ti ti-check" aria-hidden="true"></i> ${escapeHtml(textOk)}</span>`
    : `<span style="color:var(--t3)"><i class="ti ti-x" aria-hidden="true"></i> ${escapeHtml(textFail)}</span>`;
}

// Repliziert exakt den Vergleich zweier Fühler aus der DOIF-Bedingung.
function ssDebugVergleich(fassadeDev,tempDiff){
  const modus=facadeVergleichModus(fassadeDev);
  if(modus==='aus') return {modus,ok:true,detail:'nicht geprüft'};
  const aussen=ssLage().temp;
  const nachbar=ssLage().zweit;
  if(aussen===undefined||nachbar===undefined) return {modus,ok:null,detail:'Sensor(en) ohne Wert'};
  const diff=modus==='vordach'?(aussen-nachbar):(nachbar-aussen);
  const ok=diff>=tempDiff;
  const label=modus==='vordach'?`${nameVon(ssAussen())} − ${nameVon(ssVergleich())}`:`${nameVon(ssVergleich())} − ${nameVon(ssAussen())}`;
  return {modus,ok,detail:`${label} = ${diff.toFixed(1)}° (Schwelle ${tempDiff}°)`};
}

function ssDebugRoomTemp(sensorName){
  const v=ssDebugReading(sensorName,'IST');
  if(v!==undefined) return v;
  for(const k of TEMP_READING_KEYS){
    const w=ssDebugReading(sensorName,k);
    if(w!==undefined) return w;
  }
  return undefined;
}
function ssDebugFacade(f,offset){
  const dev=sonnenschutzFacadeDevice(f.key);
  const grad=(((f.grad+offset)%360)+360)%360;
  const fenster=ssDebugNum('Sonnenschutz.Fenster',70);
  const minHoehe=ssDebugNum('Sonnenschutz.MinSonnenhoehe',15);
  const schwellwert=ssDebugNum('Sonnenschutz.Schwellwert',24);
  const radSchwelle=ssDebugNum('Sonnenschutz.RadSchwelle',700);
  const tempDiff=ssDebugNum('Sonnenschutz.TempDiff',3);
  const raumSchwelle=ssDebugNum('Sonnenschutz.RaumSchwelle',22);

  const sonnenschutzOn=ssDebugState('Sonnenschutz')==='on';
  const {tag:tagOn,temp:aussenTemp,alt:sunAlt,az:sunAz,rad:rad1h,ohneRad}=ssLage();
  const azMin=grad-fenster, azMax=grad+fenster;

  const cTemp=aussenTemp!==undefined?aussenTemp>schwellwert:null;
  const cAlt=sunAlt!==undefined?sunAlt>minHoehe:null;
  const cAz=sunAz!==undefined?Math.abs(((sunAz-grad)%360+540)%360-180)<fenster:null;
  const cRad=ohneRad?true:rad1h!==undefined?rad1h>=radSchwelle:null;
  const rub=ssDebugVergleich(dev,tempDiff);

  const checks=[
    {label:'Sonnenschutz-Automatik',ok:sonnenschutzOn,detail:sonnenschutzOn?'eingeschaltet':'ausgeschaltet'},
    {label:'Tageszeit',ok:tagOn,detail:ssDebugState('Tageszeit')||(tagOn?'Tag':'Nacht')},
    {label:'Außentemperatur',ok:cTemp,detail:aussenTemp!==undefined?`${aussenTemp}° (Schwelle ${schwellwert}°)`:'kein Wert'},
    {label:'Sonnenhöhe',ok:cAlt,detail:sunAlt!==undefined?`${sunAlt}° (Mindest. ${minHoehe}°)`:'kein Wert'},
    {label:'Sonnenazimut in Fassaden-Fenster',ok:cAz,detail:sunAz!==undefined?`${sunAz}° (Fenster ${azMin.toFixed(0)}–${azMax.toFixed(0)}°)`:'kein Wert'},
    {label:'Globalstrahlung',ok:cRad,detail:ohneRad?'wird nicht beachtet':rad1h!==undefined?`${Math.round(rad1h/3.6)} W/m² (Schwelle ${Math.round(radSchwelle/3.6)})`:'kein Wert'},
    {label:'Vergleichssensor ('+(rub.modus==='aus'?'aus':nameVon(rub.modus==='vordach'?ssAussen():ssVergleich())+' wärmer')+')',ok:rub.ok,detail:rub.detail},
  ];
  const allDefined=checks.every(c=>c.ok!==null);
  const facadeActive=allDefined && checks.every(c=>c.ok);

  const members=parseFacadeMembers(dev);
  const raumZuordnung=parseFacadeRaumZuordnung(dev);
  const memberRows=members.map(m=>{
    const alias=ssDebugDevByName(m.name)?.Attributes?.alias||m.name;
    if(!m.enabled){
      return {name:m.name,alias,result:'deaktiviert (Fassaden-Mitglied ausgeschaltet)',icon:'ti-player-pause',color:'var(--t3)'};
    }
    if(String(ssDebugDevByName(m.name)?.Readings?.manuellUebersteuerung?.Value)==='1'){
      return {name:m.name,alias,result:'manuell übersteuert -- Automatik pausiert bis Reset',icon:'ti-hand-stop',color:'var(--t3)'};
    }
    if(!facadeActive){
      return {name:m.name,alias,result:'offen -- Fassaden-Bedingungen nicht (alle) erfüllt',icon:'ti-arrow-up',color:'var(--t3)'};
    }
    const sensor=raumZuordnung[m.name];
    if(!sensor){
      return {name:m.name,alias,result:'schließt -- kein Raumfühler zugeordnet',icon:'ti-arrow-down',color:'var(--a)'};
    }
    const t=ssDebugRoomTemp(sensor);
    const sensorAlias=ssDebugDevByName(sensor)?.Attributes?.alias||sensor;
    if(t===undefined){
      return {name:m.name,alias,result:`schließt -- Raumfühler ${sensorAlias} ohne Wert, wird ignoriert`,icon:'ti-arrow-down',color:'var(--a)'};
    }
    const ok=t>=raumSchwelle;
    return {name:m.name,alias,
      result:ok?`schließt -- ${sensorAlias}: ${t}° ≥ ${raumSchwelle}°`:`offen -- ${sensorAlias}: ${t}° < ${raumSchwelle}° (Raum noch zu kühl)`,
      icon:ok?'ti-arrow-down':'ti-arrow-up', color:ok?'var(--a)':'var(--t3)'};
  });

  const doifState=ssDebugState('Sonnenschutz.'+f.key);

  return {f,grad,allDefined,facadeActive,checks,memberRows,doifState};
}

// Baut nur den inneren Inhalt -- wird vom seitlichen Panel eingebettet.
function sonnenschutzDebugPanelHtml(){
  const offset=houseOrientationOffset();
  const facades=SONNENSCHUTZ_FASSADEN.map(f=>ssDebugFacade(f,offset));

  const facadeBlocks=facades.map(res=>{
    const checkRows=res.checks.map(c=>`
      <div class="assign-row" style="justify-content:space-between">
        <span style="font-size:13px">${escapeHtml(c.label)}</span>
        ${ssDebugBadge(c.ok,c.detail,c.detail)}
      </div>`).join('');
    const memberRows=res.memberRows.length?res.memberRows.map(m=>`
      <div class="assign-row" style="justify-content:space-between;gap:10px">
        <span style="font-size:13px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${m.name}">${escapeHtml(m.alias)}</span>
        <span style="font-size:12px;color:${m.color};display:flex;align-items:center;gap:4px;text-align:right">${escapeHtml(m.result)}</span>
      </div>`).join(''):`<p class="hint" style="margin:.5rem 0 0">Keine Rollos zugeordnet.</p>`;
    return `
    <div style="margin-top:1rem;padding-top:.75rem;border-top:0.5px solid var(--br)">
      <div class="card-name" style="margin-bottom:.5rem;font-size:13px">
        <i class="ti ${res.facadeActive?'ti-sun-high':'ti-sun'}" style="font-size:16px;color:${res.facadeActive?'var(--a)':'var(--t3)'}" aria-hidden="true"></i>
        Fassade ${res.f.label} (${res.grad.toFixed(0)}°)
      </div>
      <div style="font-size:11px;color:var(--t3);margin-bottom:.35rem">Status in FHEM: ${escapeHtml(res.doifState||'unbekannt')}</div>
      <div style="font-size:12px;font-weight:600;color:${res.facadeActive?'var(--a)':'var(--t3)'};margin-bottom:.5rem">
        ${res.allDefined?(res.facadeActive?'Sonnenschutz aktiv für diese Fassade':'Sonnenschutz nicht aktiv'):'Nicht alle Werte verfügbar -- Ergebnis unklar'}
      </div>
      <div class="assign-list">${checkRows}</div>
      <div class="assign-list" style="margin-top:.5rem">${memberRows}</div>
    </div>`;
  }).join('');

  return `
  <div>
    <div style="font-size:11px;color:var(--t3);margin-bottom:.5rem">Repliziert dieselbe Logik wie FHEM rein zur Anzeige -- die tatsächliche Schaltung übernimmt weiterhin FHEM selbst.</div>
    ${facadeBlocks}
  </div>`;
}

[openSonnenschutzDebugPanel, closeSonnenschutzDebugPanel, renderSonnenschutzDebugPanel, refreshSonnenschutzDebug, sonnenschutzWillCloseNow, ssDebugDevByName, ssDebugReading, ssDebugState, ssDebugNum, ssDebugBadge, ssDebugVergleich, ssDebugRoomTemp, ssDebugFacade, sonnenschutzDebugPanelHtml]
  .forEach(fn => { window[fn.name] = fn; });

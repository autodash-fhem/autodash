// Funktion Zeitpläne: Editor für Heizpläne (weekprofile, MAX, HomeMatic) und Rollladenzeiten
// (WeekdayTimer), dazu Sommermodus und Fahrt bei Sonnenuntergang. Gelesen werden die Pläne im
// Grundsystem (functions/plaene.js), weil auch andere Funktionen sie brauchen.
const WP_DAY_LABEL={Mon:'Mo',Tue:'Di',Wed:'Mi',Thu:'Do',Fri:'Fr',Sat:'Sa',Sun:'So'};

// Neu zeichnen, wo gerade bearbeitet wird: Rollladen-Zeiten oder Seite eines Geräts
function wtNeu(){ if(S.screen==='shuttertimers') renderShutterTimersScreen(); else{ const y=scrollY; render(); scrollTo(0,y); } }
function wtGetDevice(name){ return S.allDevices.find(d=>d.Internals?.NAME===name); }
async function wtCommit(d,parsed){
  const newDef=serializeWeekdayTimerDef(parsed.target,parsed.lang,parsed.segs);
  d.Internals.DEF=newDef; // optimistisch sofort lokal übernehmen
  wtNeu();
  await sendCmd('modify '+d.Internals.NAME+' '+newDef);
  await sendCmd('save'); // dauerhaft in fhem.cfg sichern, nicht nur im laufenden FHEM
}
function wtToggleDay(name,segIdx,digit){
  const d=wtGetDevice(name); if(!d) return;
  const parsed=parseWeekdayTimerDef(d.Internals.DEF);
  const seg=parsed.segs[segIdx]; if(!seg) return;
  seg.weekdays=seg.weekdays.includes(digit)
    ? seg.weekdays.split('').filter(c=>c!==digit).join('')
    : WT_DAYS.map(([dg])=>dg).filter(dg=>dg===digit||seg.weekdays.includes(dg)).join('');
  wtCommit(d,parsed);
}
function wtSetTime(name,segIdx,time){
  const d=wtGetDevice(name); if(!d) return;
  const parsed=parseWeekdayTimerDef(d.Internals.DEF);
  if(!parsed.segs[segIdx]) return;
  parsed.segs[segIdx].time=time;
  wtCommit(d,parsed);
}
function wtSetAction(name,segIdx,action){
  const d=wtGetDevice(name); if(!d) return;
  const parsed=parseWeekdayTimerDef(d.Internals.DEF);
  if(!parsed.segs[segIdx]) return;
  parsed.segs[segIdx].action=action;
  wtCommit(d,parsed);
}
function wtAddSegment(name){
  const d=wtGetDevice(name); if(!d) return;
  const parsed=parseWeekdayTimerDef(d.Internals.DEF);
  const last=parsed.segs[parsed.segs.length-1]||{weekdays:'12345',time:'12:00',action:'Hoch'};
  const otherAction=last.action==='Hoch'?'Runter':'Hoch';
  parsed.segs.push({weekdays:last.weekdays||'12345', time:last.time||'12:00', action:otherAction});
  wtCommit(d,parsed);
}
function wtDeleteSegment(name,segIdx){
  const d=wtGetDevice(name); if(!d) return;
  const parsed=parseWeekdayTimerDef(d.Internals.DEF);
  if(parsed.segs.length<=1) return; // mindestens ein Zeitpunkt muss bleiben
  parsed.segs.splice(segIdx,1);
  wtCommit(d,parsed);
}
async function wtSetEnabled(name,enabled){
  const d=wtGetDevice(name); if(!d) return;
  if(!d.Attributes) d.Attributes={};
  d.Attributes.disable=enabled?'0':'1';
  wtNeu();
  await sendCmd('attr '+name+' disable '+(enabled?'0':'1'));
  await sendCmd('save');
}
async function deleteTimerDevice(name){
  if(!confirm('Zeitplan „'+name+'" wirklich löschen?')) return;
  await sendCmd('delete '+name);
  await sendCmd('save');
  S.allDevices=S.allDevices.filter(d=>d.Internals?.NAME!==name);
  wtNeu();
}
// Zeitpunkte eines Zeitplans zum Ändern
function wtZeilenHtml(d){
  const name=d.Internals.NAME, {segs}=parseWeekdayTimerDef(d.Internals.DEF);
  return segs.map((seg,i)=>{
    const dayChips=WT_DAYS.map(([digit,dl])=>{
      const on=seg.weekdays.includes(digit);
      return `<div class="chip${on?' on':''}" style="min-width:34px;text-align:center;padding:.4rem 0" onclick="wtToggleDay('${name}',${i},'${digit}')">${dl}</div>`;
    }).join('');
    return `<div style="padding:.6rem 0;${i>0?'border-top:0.5px solid var(--br)':''}">
      <div style="display:flex;gap:.5rem;align-items:center;margin-bottom:.6rem">
        <input type="time" value="${seg.time}" onchange="wtSetTime('${name}',${i},this.value)" style="background:var(--s2);border:0.5px solid var(--br2);border-radius:var(--rm);padding:.4rem .5rem;font-size:14px;color:var(--t1)">
        <select onchange="wtSetAction('${name}',${i},this.value)" style="background:var(--s2);border:0.5px solid var(--br2);border-radius:var(--rm);padding:.4rem .5rem;font-size:14px;color:var(--t1)">
          ${Object.entries(WT_ACTION_LABELS).map(([v,l])=>`<option value="${v}" ${seg.action===v?'selected':''}>${l}</option>`).join('')}
          ${WT_ACTION_LABELS[seg.action]?'':`<option value="${seg.action}" selected>${seg.action||'–'}</option>`}
        </select>
        ${segs.length>1?`<span class="card-config-btn" onclick="wtDeleteSegment('${name}',${i})" title="Zeitpunkt löschen"><i class="ti ti-trash" aria-hidden="true"></i></span>`:''}
      </div>
      <div class="chip-bar" style="margin:0">${dayChips}</div>
    </div>`;
  }).join('');
}
// ohneSchalter: für Zeitpläne, die eine Funktion selbst ein- und ausschaltet
function renderShutterTimerCard(d,ohneSchalter){
  const name=d.Internals.NAME;
  const enabled=d.Attributes?.disable!=='1';
  const {target}=parseWeekdayTimerDef(d.Internals.DEF);
  const label=name.replace(/^(RolladenTimer\d*|[A-Za-z]+Timer\.)/,'')||name;
  const segRows=wtZeilenHtml(d);
  return `<div class="dev-card">
    <div class="card-head" style="align-items:flex-start">
      <div>
        <div class="card-name" style="margin-bottom:2px">${label}</div>
        <div style="font-size:12px;color:var(--t3)">Ziel: ${target}</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        ${ohneSchalter?'':`<label class="toggle">
          <input type="checkbox" ${enabled?'checked':''} onchange="wtSetEnabled('${name}',this.checked)">
          <span class="toggle-slider"></span>
        </label>`}
        <span class="card-config-btn" onclick="deleteTimerDevice('${name}')" title="Diesen Rollo-Zeitplan löschen"><i class="ti ti-trash" aria-hidden="true"></i></span>
      </div>
    </div>
    ${segRows}
    <button class="back-btn" style="margin-top:.6rem;padding:.5rem;font-size:13px" onclick="wtAddSegment('${name}')">+ Zeitpunkt hinzufügen</button>
  </div>`;
}
// ── Sommermodus (dummy-Schalter, verhindert abendliches Runterfahren) ──
function sommermodusDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sommermodus');
}
async function toggleSommermodus(on){
  const d=sommermodusDevice(); if(!d) return;
  if(!d.Internals) d.Internals={};
  d.Internals.STATE=on?'AN':'AUS';
  render();
  await sendCmd('set Sommermodus '+(on?'AN':'AUS'));
  await sendCmd('save');
}

// ── Sonnenuntergang.Check (at-Device, setzt Tageszeit=NACHT) ──────
function sonnenuntergangCheckDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenuntergang.Check');
}
function sonnenuntergangCheckTimeText(d){
  if(!d) return null;
  return d.Internals?.TRIGGERTIME_FMT || d.Internals?.TRIGGERTIME || d.Internals?.STATE || null;
}
// Fragt gezielt das Sonnenuntergang.Check-Gerät frisch ab (Internals wie
// TRIGGERTIME werden nicht über den normalen Readings-Poll erfasst).
async function refreshSonnenuntergangCheck(){
  try{
    const data=await fhemJson('jsonlist2 Sonnenuntergang.Check');
    const dev=(data.Results||[])[0];
    if(!dev) return;
    const idx=S.allDevices.findIndex(d=>d.Internals?.NAME==='Sonnenuntergang.Check');
    if(idx>=0) S.allDevices[idx]=dev; else S.allDevices.push(dev);
    if(S.screen==='shuttertimers') renderShutterTimersScreen();
  }catch(e){ console.warn('Sonnenuntergang.Check Abfrage fehlgeschlagen:',e); }
}

function shutterTimerGroups(){
  const timers=shutterWeekdayTimers().filter(d=>!FHEM.run('rollladen.timerAusblenden',d));
  const groups={};
  for(const d of timers){
    const m=d.Internals.NAME.match(/^RolladenTimer(\d+)/);
    const g=m?('Profil '+m[1]):'Weitere';
    (groups[g]=groups[g]||[]).push(d);
  }
  return groups;
}
// Alle Geräte, die als Rollladen-Ziel für einen Zeitplan infrage kommen:
// echte Rollladen-Geräte plus Rollladen-Gruppen-Dummys (z.B. "Rollo.Gruppe.Alles").
function candidateShutterTargets(){
  const names=new Set();
  S.allDevices.forEach(d=>{
    const n=d.Internals?.NAME; if(!n) return;
    if(detectType(d).type==='shutter' || SHUTTER_NAME_RE.test(n)) names.add(n);
  });
  return [...names].sort();
}
function profileNumFromGroupName(g){
  const m=(g||'').match(/^Profil (\d+)$/);
  return m?parseInt(m[1],10):null;
}
async function createProfileTimer(profileNum,target){
  $('add-rollo-overlay')?.remove();
  const label=target.replace(/^Rollo\.?/i,'').replace(/[^A-Za-z0-9]/g,'')||target.replace(/[^A-Za-z0-9]/g,'');
  let name='RolladenTimer'+profileNum+label;
  let suffix=1;
  while(S.allDevices.some(d=>d.Internals?.NAME===name)){ name='RolladenTimer'+profileNum+label+(++suffix); }
  const def=target+' de 12345|07:00|Hoch';
  await sendCmd('define '+name+' WeekdayTimer '+def);
  await sendCmd('attr '+name+' commandTemplate set $NAME  $EVENT');
  await sendCmd('attr '+name+' disable 0');
  await sendCmd('save');
  S.allDevices.push({Internals:{NAME:name,TYPE:'WeekdayTimer',DEF:def},Attributes:{disable:'0',commandTemplate:'set $NAME  $EVENT'}});
  wtNeu();
}
function openAddRolloToProfile(profileNum){
  const groups=shutterTimerGroups();
  const key='Profil '+profileNum;
  const used=new Set((groups[key]||[]).map(d=>parseWeekdayTimerDef(d.Internals.DEF).target));
  const candidates=candidateShutterTargets().filter(n=>!used.has(n));
  let ov=$('add-rollo-overlay');
  if(!ov){
    ov=document.createElement('div');
    ov.id='add-rollo-overlay';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:200;display:flex;align-items:flex-end;justify-content:center';
    ov.onclick=e=>{if(e.target===ov)ov.remove();};
    document.body.appendChild(ov);
  }
  ov.innerHTML=`<div style="background:var(--s);border-radius:var(--rx) var(--rx) 0 0;padding:1.25rem 1.25rem 2rem;width:100%;max-width:480px;max-height:70vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.875rem">
      <span style="font-size:15px;font-weight:600;color:var(--t1)">Rollo zu Profil ${profileNum} hinzufügen</span>
      <div class="icon-btn" onclick="$('add-rollo-overlay').remove()"><i class="ti ti-x" aria-hidden="true"></i></div>
    </div>
    ${candidates.length===0?`<p class="hint">Keine weiteren Rollläden verfügbar — entweder sind alle schon in diesem Profil, oder es wurden noch keine Rollläden ausgewählt (siehe „Geräte wählen").</p>`:
    candidates.map(n=>`<div class="assign-row" style="cursor:pointer;margin-bottom:.5rem" onclick="createProfileTimer(${profileNum},'${n}')">
      <div style="font-size:14px">${n}</div>
    </div>`).join('')}
  </div>`;
}
function nextShutterProfileNumber(){
  const groups=shutterTimerGroups();
  const nums=Object.keys(groups).map(profileNumFromGroupName).filter(n=>n!==null);
  return (nums.length?Math.max(...nums):0)+1;
}
function createNewShutterProfile(){
  openAddRolloToProfile(nextShutterProfileNumber());
}
async function deleteTimerProfile(profileNum){
  const groups=shutterTimerGroups();
  const devices=groups['Profil '+profileNum]||[];
  if(devices.length===0) return;
  if(!confirm('Profil '+profileNum+' mit '+devices.length+' Zeitplan(en) wirklich komplett löschen?')) return;
  for(const d of devices) await sendCmd('delete '+d.Internals.NAME);
  await sendCmd('save');
  const names=new Set(devices.map(d=>d.Internals.NAME));
  S.allDevices=S.allDevices.filter(d=>!names.has(d.Internals?.NAME));
  renderShutterTimersScreen();
}
function renderShutterTimersScreen(){
  if(!S._sunsetCheckPending){
    S._sunsetCheckPending=true;
    refreshSonnenuntergangCheck().finally(()=>{ S._sunsetCheckPending=false; });
  }
  if(FHEM.run('rollladen.ansicht')) return; // Funktion zeigt eine eigene Ansicht
  const groups=shutterTimerGroups();
  const hidden=new Set(S.hiddenTimerProfiles||[]);
  const allGroupNames=Object.keys(groups).sort();
  const groupNames=allGroupNames.filter(g=>!hidden.has(g));
  const timerCount=groupNames.reduce((sum,g)=>sum+groups[g].length,0);
  const body=groupNames.map(g=>{
    const profileNum=profileNumFromGroupName(g);
    const headerBtns=profileNum!==null?`
      <span class="card-config-btn" onclick="openAddRolloToProfile(${profileNum})" title="Rollo hinzufügen"><i class="ti ti-plus" aria-hidden="true"></i></span>
      <span class="card-config-btn" onclick="deleteTimerProfile(${profileNum})" title="Profil komplett löschen"><i class="ti ti-trash" aria-hidden="true"></i></span>`:'';
    return `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:1.5rem">
      <p class="section-label" style="margin:0">${g}</p>
      <div style="display:flex;gap:.25rem">${headerBtns}</div>
    </div>
    ${groups[g].map(d=>renderShutterTimerCard(d)).join('')}`;
  }).join('');
  const sunsetDev=sonnenuntergangCheckDevice();
  const sunsetTime=sonnenuntergangCheckTimeText(sunsetDev);
  const sunsetBlock=sunsetDev?`
  <div style="display:flex;align-items:center;gap:8px;margin-bottom:1.25rem;padding:.65rem .9rem;background:var(--s2);border:0.5px solid var(--br);border-radius:var(--rm);font-size:12px;color:var(--t3)">
    <i class="ti ti-moon-stars" style="font-size:16px;color:var(--a)" aria-hidden="true"></i>
    Nächste Sonnenuntergang-Prüfung: <b style="color:var(--t2)">${sunsetTime||'wird geladen …'}</b>
  </div>`:'';
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Rollladen-Zeiten</h1><div class="sub">${timerCount} Zeitschaltung${timerCount===1?'':'en'} gefunden</div></div>
    <div style="display:flex;gap:.5rem">
      <div class="icon-btn" onclick="goScreen('timerprofiles')" title="Profile auswählen"><i class="ti ti-adjustments-horizontal" aria-hidden="true"></i></div>
      <div class="icon-btn" onclick="goScreen('zeitplaene')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
    </div>
  </div>
  <div class="room-editor">
    ${FHEM.run('rollladen.kopf')||''}
    ${sunsetBlock}
    ${allGroupNames.length===0?`<p class="hint">Keine WeekdayTimer für Rollläden in FHEM gefunden.</p>`
      :groupNames.length===0?`<p class="hint">Alle Profile sind ausgeblendet. Über das Regler-Symbol oben lassen sie sich wieder einblenden.</p>`
      :body}
    <button class="back-btn" style="margin-top:1.5rem" onclick="createNewShutterProfile()">+ Neues Profil</button>
    <p class="hint" style="margin-top:1rem">Der Schalter oben rechts an jedem Zeitplan aktiviert/deaktiviert ihn direkt in FHEM (Attribut „disable"). Meist soll nur eines von mehreren „Profilen" gleichzeitig aktiv sein.</p>
  </div>`;
}
function toggleTimerProfileVisible(g){
  const set=new Set(S.hiddenTimerProfiles||[]);
  if(set.has(g)) set.delete(g); else set.add(g);
  S.hiddenTimerProfiles=[...set];
  saveConfig();
  renderTimerProfilesScreen();
}
function renderTimerProfilesScreen(){
  const groups=shutterTimerGroups();
  const groupNames=Object.keys(groups).sort();
  const hidden=new Set(S.hiddenTimerProfiles||[]);
  const rows=groupNames.map(g=>{
    const on=!hidden.has(g);
    return `<div class="assign-row" style="cursor:pointer;justify-content:space-between" onclick="toggleTimerProfileVisible('${g}')">
      <div style="display:flex;align-items:center;gap:12px">
        <i class="ti ti-clock" style="font-size:20px;color:var(--a)" aria-hidden="true"></i>
        <div>
          <div style="font-size:14px;font-weight:500">${g}</div>
          <div style="font-size:12px;color:var(--t3)">${groups[g].length} Zeitschaltung${groups[g].length===1?'':'en'}</div>
        </div>
      </div>
      <i class="ti ${on?'ti-check':'ti-chevron-right'}" style="color:${on?'var(--a)':'var(--t3)'}" aria-hidden="true"></i>
    </div>`;
  }).join('');
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Zeitplan-Profile</h1><div class="sub">Welche Profile werden angezeigt</div></div>
    <div class="icon-btn" onclick="goScreen('shuttertimers')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    ${groupNames.length===0?`<p class="hint">Keine Rolladen-Zeitpläne gefunden.</p>`:`<div class="assign-list">${rows}</div>`}
  </div>`;
}

// opts: dev=weekprofile-Gerät, profile=Startprofil, back=Rücksprung-Screen
async function openWeekProfile(thvName,opts){
  if(!opts?.dev){ const N=FHEM.run('geraet.ferien',thvName,'thermostat')?.normal; if(N) opts={...opts,dev:N.wp,profile:N.profil}; }
  const wp=opts?.dev||weekprofileFor(thvName);
  if(!wp){ openWeekProfilePicker(thvName); return; }
  const dev=S.allDevices.find(d=>d.Internals?.NAME===thvName);
  const virtual=isVirtualThermo(thvName);
  S.wp={thv:thvName, alias:dev?.Attributes?.alias||thvName, dev:wp,
    isVirtual:virtual, sendTarget:virtual?weekdayTimerFor(thvName):thvName,
    loading:true, error:null, profiles:[], profileId:null, data:null, fallbackSource:null,
    prefer:opts?.profile||null, back:opts?.back||'dash'};
  goScreen('weekprofile');
  await loadWeekProfileList();
}

function openWeekProfilePicker(thvName){
  const options=allWeekprofileDevices();
  let ov=$('wp-picker-overlay');
  if(!ov){
    ov=document.createElement('div');
    ov.id='wp-picker-overlay';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:200;display:flex;align-items:flex-end;justify-content:center';
    ov.onclick=e=>{if(e.target===ov)ov.remove();};
    document.body.appendChild(ov);
  }
  const rows=options.map(n=>`<div class="assign-row" style="cursor:pointer" onclick="pickWeekProfileDevice('${thvName}','${n}')">
      <span class="dev-n">${n}</span>
      <i class="ti ti-chevron-right" style="color:var(--t3)" aria-hidden="true"></i>
    </div>`).join('')||`<div class="empty" style="padding:1rem 0 .25rem">Kein weekprofile-Gerät in FHEM gefunden.</div>`;
  ov.innerHTML=`<div style="background:var(--s);border-radius:var(--rx) var(--rx) 0 0;padding:1.25rem 1.25rem 2rem;width:100%;max-width:480px;max-height:75vh;display:flex;flex-direction:column">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.875rem;flex-shrink:0">
      <span style="font-size:15px;font-weight:600;color:var(--t1)">Wochenprofil-Gerät wählen</span>
      <div class="icon-btn" onclick="$('wp-picker-overlay').remove()"><i class="ti ti-x" aria-hidden="true"></i></div>
    </div>
    <div style="font-size:12px;color:var(--t3);margin-bottom:.75rem">Konnte keine automatische Zuordnung für „${thvName}" finden. Welches Gerät steuert den Wochenplan?</div>
    <div style="overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:6px">${rows}</div>
    <button class="go-btn" style="margin-top:1rem" onclick="createWeekProfileDevice('${thvName}')">+ Neues Wochenprofil-Gerät anlegen</button>
  </div>`;
}
async function createWeekProfileDevice(thvName){
  const room=(thvName.replace(/^(thv|ventil)\.?/i,'').trim())||thvName;
  const defaultName='Wochenprofil.'+room;
  const name=prompt('Name für das neue weekprofile-Gerät:', defaultName);
  if(!name||!name.trim()) return;
  const cleanName=name.trim();
  // Virtuelle Ventile NICHT als Quellgerät eintragen: FHEM leert sonst das
  // erste Profil im Speicher, sobald das Ventil ein Ereignis meldet.
  const quelle=isVirtualThermo(thvName)?'':' '+thvName;
  if(!confirm('Neues Gerät "'+cleanName+'" für "'+thvName+'" anlegen?')) return;
  try{
    const antwort=(await fhemPost('define '+cleanName+' weekprofile'+quelle)).trim();
    if(antwort) throw new Error(antwort);
    await fhemPost('attr '+cleanName+' room Heizung');
  }catch(e){
    alert('Anlegen fehlgeschlagen: '+e.message);
    return;
  }
  // Geräteliste neu laden, damit das neue Gerät sofort erkannt wird
  try{
    const devData=await fhemJson('jsonlist2');
    S.allDevices=(devData.Results||[]).filter(d=>!EXCLUDED_TYPES.includes(d.Internals?.TYPE||''));
  }catch{}
  if(!S.weekprofileMap) S.weekprofileMap={};
  S.weekprofileMap[thvName]=cleanName;
  saveConfig();
  const ov=$('wp-picker-overlay'); if(ov) ov.remove();
  openWeekProfile(thvName);
}
function pickWeekProfileDevice(thvName, wpName){
  if(!S.weekprofileMap) S.weekprofileMap={};
  S.weekprofileMap[thvName]=wpName;
  saveConfig();
  const ov=$('wp-picker-overlay'); if(ov) ov.remove();
  openWeekProfile(thvName);
}

// ── WeekdayTimer-Brücke für virtuelle ThV-Ventile ─────────
function openWeekdayTimerPicker(){
  const thvName=S.wp.thv;
  const options=allWeekdayTimerDevices();
  let ov=$('wdt-picker-overlay');
  if(!ov){
    ov=document.createElement('div');
    ov.id='wdt-picker-overlay';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:200;display:flex;align-items:flex-end;justify-content:center';
    ov.onclick=e=>{if(e.target===ov)ov.remove();};
    document.body.appendChild(ov);
  }
  const rows=options.map(n=>`<div class="assign-row" style="cursor:pointer" onclick="pickWeekdayTimer('${n}')">
      <span class="dev-n">${n}</span>
      <i class="ti ti-chevron-right" style="color:var(--t3)" aria-hidden="true"></i>
    </div>`).join('')||`<div class="empty" style="padding:1rem 0 .25rem">Kein WeekdayTimer-Gerät in FHEM gefunden.</div>`;
  ov.innerHTML=`<div style="background:var(--s);border-radius:var(--rx) var(--rx) 0 0;padding:1.25rem 1.25rem 2rem;width:100%;max-width:480px;max-height:75vh;display:flex;flex-direction:column">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.875rem;flex-shrink:0">
      <span style="font-size:15px;font-weight:600;color:var(--t1)">Übertragungsziel wählen</span>
      <div class="icon-btn" onclick="$('wdt-picker-overlay').remove()"><i class="ti ti-x" aria-hidden="true"></i></div>
    </div>
    <div style="font-size:12px;color:var(--t3);margin-bottom:.75rem">„${thvName}" ist ein virtuelles Ventil. Um den Wochenplan wirksam zu übertragen, braucht es einen <b>WeekdayTimer</b>, der bei jedem Schaltpunkt „setreading ${thvName} SOLL …" ausführt. Welchen soll ich verwenden?</div>
    <div style="overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:6px">${rows}</div>
    <button class="go-btn" style="margin-top:1rem" onclick="createWeekdayTimerDevice()">+ Neuen WeekdayTimer anlegen</button>
  </div>`;
}
async function pickWeekdayTimer(name){
  if(!S.weekdayTimerMap) S.weekdayTimerMap={};
  S.weekdayTimerMap[S.wp.thv]=name;
  S.wp.sendTarget=name;
  saveConfig();
  const ov=$('wdt-picker-overlay'); if(ov) ov.remove();
  // Kurze Verschnaufpause: FHEM ist nach saveConfig() (u.a. "save"-Befehl,
  // schreibt die komplette Konfiguration auf die Disk) kurz beschäftigt —
  // ohne Pause kam es hier direkt danach vereinzelt zu Netzwerkfehlern.
  await new Promise(r=>setTimeout(r,800));
  sendWeekProfile();
}
async function createWeekdayTimerDevice(){
  const thvName=S.wp.thv;
  const room=(thvName.replace(/^(thv|ventil)\.?/i,'').trim())||thvName;
  const defaultName='WDT.'+room;
  const name=prompt('Name für den neuen WeekdayTimer:', defaultName);
  if(!name||!name.trim()) return;
  const cleanName=name.trim();
  if(!confirm('WeekdayTimer "'+cleanName+'" anlegen?\n\nEr verbindet "'+S.wp.dev+'" mit "'+thvName+'" und führt bei jedem Schaltpunkt aus:\nsetreading '+thvName+' SOLL <Wert>\n\nDein bestehendes SOLL/IST-Notify bzw. DOIF bleibt unverändert und reagiert einfach weiter automatisch.')) return;
  try{
    await fhemPost('define '+cleanName+' WeekdayTimer '+thvName+' weekprofile:'+S.wp.dev+' {fhem("setreading $NAME SOLL $EVENT")}');
    await fhemPost('attr '+cleanName+' room Heizung');
    // Ohne dieses Attribut holt der Timer bei einem dummy-Zielgerät (wird nicht
    // automatisch als "Heizung" erkannt) verpasste Schaltpunkte nicht nach
    await fhemPost('attr '+cleanName+' switchInThePast 1');
  }catch(e){
    alert('Anlegen fehlgeschlagen: '+e.message);
    return;
  }
  try{
    const devData=await fhemJson('jsonlist2');
    S.allDevices=(devData.Results||[]).filter(d=>!EXCLUDED_TYPES.includes(d.Internals?.TYPE||''));
  }catch{}
  if(!S.weekdayTimerMap) S.weekdayTimerMap={};
  S.weekdayTimerMap[thvName]=cleanName;
  S.wp.sendTarget=cleanName;
  saveConfig();
  const ov=$('wdt-picker-overlay'); if(ov) ov.remove();
  // Kurze Verschnaufpause: nach define + 2× attr + jsonlist2-Refresh +
  // saveConfig() (schreibt u.a. die komplette Konfiguration auf die Disk)
  // ist FHEM kurz beschäftigt — ohne Pause kam es hier direkt danach
  // vereinzelt zu Netzwerkfehlern.
  await new Promise(r=>setTimeout(r,800));
  sendWeekProfile();
}

async function loadWeekProfileList(){
  try{
    const raw=(await fhemGet('get '+S.wp.dev+' profile_names')).trim();
    S.wp.rawProfileList=raw;
    // Antwort ist eine kommagetrennte Liste von Profilnamen, die genau so
    // (ohne Topic-Präfix) auch wieder an profile_data übergeben werden müssen
    let names=raw.split(',').map(s=>s.trim()).filter(Boolean);
    if(names.length===0) names=['default'];
    names=names.filter(n=>n===S.wp.prefer||!FHEM.run('wochenplan.profilAusblenden',n));
    S.wp.profiles=names;
    // Ohne Vorgabe den Plan zeigen, der gerade im Ventil steckt (master), nie einen Ferienplan
    S.wp.profileId=[S.wp.prefer,'master'].find(n=>names.includes(n))||names.find(n=>!FHEM.run('wochenplan.ohneSenden',n))||names[0];
    await loadProfileData();
  }catch(e){
    S.wp.loading=false;
    S.wp.error='Wochenprofil-Liste konnte nicht geladen werden ('+e.message+').\n\nTechnische Details:\n'+(e.stack||'(kein Stack verfügbar)');
    renderWeekProfile();
  }
}

async function loadProfileData(){
  S.wp.loading=true; renderWeekProfile();
  let raw='';
  const cmd='get '+S.wp.dev+' profile_data '+S.wp.profileId;
  try{
    raw=(await fhemGet(cmd)).trim();
    // FHEM liefert für ein noch nie befülltes Profil manchmal gar keinen
    // Text zurück (statt z.B. "{}") — das würde JSON.parse("") mit einem
    // Fehler abbrechen lassen, obwohl es fachlich einfach "leeres Profil"
    // bedeutet. Das wird hier gleichbehandelt.
    const parsed = raw?JSON.parse(raw):{};
    const parsedIsUsableObject = parsed && typeof parsed==='object' && !Array.isArray(parsed) && Object.keys(parsed).length>0;
    if(parsedIsUsableObject){
      S.wp.data=parsed;
      S.wp.loading=false; S.wp.error=null; S.wp.fallbackSource=null;
    }else{
      // Primäres Profil ist leer oder hat ein unerwartetes Format — bei
      // virtuellen Ventilen zusätzlich im WeekdayTimer nachsehen, bevor wir
      // das als "leeres Profil" melden.
      const fallback=await loadWeekdayTimerFallbackData();
      if(fallback){
        S.wp.data=fallback;
        S.wp.loading=false; S.wp.error=null;
        S.wp.fallbackSource=S.wp.sendTarget;
      }else if(parsed && typeof parsed==='object' && !Array.isArray(parsed)){
        // Echtes, leeres Objekt und kein Fallback gefunden: wirklich leer.
        S.wp.data={};
        S.wp.loading=false; S.wp.error=null; S.wp.fallbackSource=null;
      }else{
        // Absichtlich NICHT still zu {} machen: eine Zahl/ein String/ein
        // Array statt eines Objekts bedeutet meist, dass FHEM etwas anderes
        // liefert als erwartet — das als "leeres Profil" zu behandeln würde
        // das eigentliche Problem verstecken statt es sichtbar zu machen.
        S.wp.loading=false; S.wp.data={}; S.wp.fallbackSource=null;
        S.wp.error='FHEM hat für dieses Profil unerwartete Daten geliefert (erwartet: ein Objekt mit Wochentagen, erhalten: '
          +(Array.isArray(parsed)?'ein Array':typeof parsed)+'). Befehl: "'+cmd+'".\nRohantwort von FHEM: "'+raw.slice(0,500)+'"';
      }
    }
  }catch(e){
    S.wp.loading=false;
    const preview=raw.slice(0,300).replace(/\s+/g,' ');
    S.wp.error='Profildaten konnten nicht geladen/gelesen werden ('+e.message+'). Befehl: "'+cmd+'". Antwort von FHEM: "'+(preview||'(leer)')+'"\n\nTechnische Details:\n'+(e.stack||'(kein Stack verfügbar)');
  }
  if(!S.wp.error) wpVorbereiten();
  renderWeekProfile();
}

function wpClearStatus(){ if(S.wp){S.wp.status=null; S.wp.actionError=null;} }
const wpVerwerfenOk=()=>!S.wp?.dirty||confirm('Deine Änderungen sind noch nicht gespeichert. Verwerfen?');
function switchWpProfile(id){
  if(!wpVerwerfenOk()){ renderWeekProfile(); return; }
  wpClearStatus(); S.wp.profileId=id; loadProfileData();
}
function wpSchliessen(){
  if(!wpVerwerfenOk()) return;
  const b=S.wp?.back||'dash'; S.wp=null; goScreen(b);
}

async function createNewProfile(){
  if(!wpVerwerfenOk()) return;
  const name=prompt('Name für das neue Profil (z.B. "Winter", "Urlaub"):','');
  if(!name||!name.trim()) return;
  const cleanName=name.trim();
  if(S.wp.profiles.some(p=>(p.includes(':')?p.split(':').slice(1).join(':'):p).toLowerCase()===cleanName.toLowerCase())){
    alert('Ein Profil mit diesem Namen existiert bereits.');
    return;
  }
  // Default: ganztägig 20°C an allen Wochentagen
  const template={time:['24:00'],temp:['20.0']};
  const data={}; WP_DAYS.forEach(d=>{data[d]={time:[...template.time],temp:[...template.temp]};});
  try{
    await fhemPost('set '+S.wp.dev+' profile_data '+cleanName+' '+JSON.stringify(data));
  }catch(e){
    alert('Anlegen fehlgeschlagen: '+e.message);
    return;
  }
  await loadWeekProfileList();
  // Neu angelegtes Profil direkt auswählen, falls die Liste es unter diesem Namen führt
  const match=S.wp.profiles.find(p=>(p.includes(':')?p.split(':').slice(1).join(':'):p).toLowerCase()===cleanName.toLowerCase());
  if(match && match!==S.wp.profileId){ S.wp.profileId=match; await loadProfileData(); }
}

function wpTimeVal(t){
  const [h,m]=String(t).split(':').map(Number);
  return h*60+(m||0);
}
const wpUhr=v=>String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');
const wpGrad=t=>Number(t).toFixed(1).replace('.',',');
const WP_MAX_ZEITEN=13; // mehr Schaltzeiten pro Tag nimmt ein MAX-Ventil nicht an

// FHEM speichert je Tag time[]/temp[]: temp[i] gilt BIS time[i], der letzte
// Eintrag endet immer um 24:00. Bearbeitet werden Zeiträume mit Beginn und
// Temperatur; der Beginn von Zeitraum i ist also time[i-1].
//
// Tage mit gleichem Plan bilden eine Gruppe (wp.gruppen) und werden gemeinsam
// bearbeitet; wp.gruppe/wp.seg merken sich die Auswahl.
//
// MAX-Ventile brauchen kurz vor Tagesende eine Schaltzeit mit gleicher Temperatur
// (https://wiki.fhem.de/wiki/MAX), sonst fallen manche am Abend auf 17° zurück.
// Beim Bearbeiten bleibt sie unsichtbar, beim Speichern kommt sie wieder dazu.
function wpOhneEnde(data){
  Object.values(data||{}).forEach(d=>{ if(!Array.isArray(d?.time)||!Array.isArray(d.temp)) return;
    while(d.time.length>1&&wpTimeVal(d.time[d.time.length-2])>=1435){ d.time.splice(-2,1); d.temp.pop(); } });
  return data;
}
function wpMitEnde(data,ziel){
  const o=JSON.parse(JSON.stringify(data)); if(S.allDevices.find(d=>d.Internals?.NAME===ziel)?.Internals?.TYPE!=='MAX') return o;
  Object.values(wpOhneEnde(o)).forEach(d=>{ if(d.time.length<WP_MAX_ZEITEN){ d.time.splice(-1,0,'23:55'); d.temp.push(d.temp[d.temp.length-1]); } });
  return o;
}
function wpVorbereiten(){
  const wp=S.wp; wp.dirty=false; wp.undo=[]; wp.leer=false;
  WP_DAYS.forEach(t=>{
    const d=wp.data[t];
    if(!d||!Array.isArray(d.time)||!d.time.length||!Array.isArray(d.temp)){ wp.data[t]={time:['24:00'],temp:['20.0']}; wp.leer=wp.dirty=true; return; }
    const i=d.time.map((_,k)=>k).sort((x,y)=>wpTimeVal(d.time[x])-wpTimeVal(d.time[y]));
    d.time=i.map(k=>d.time[k]); d.temp=i.map(k=>d.temp[k]);
  });
  wpOhneEnde(wp.data);
  wpGruppieren(wp.gruppen?.[wp.gruppe]?.[0]||'Mon');
}
function wpGruppenVon(data){
  const g=[]; WP_DAYS.forEach(t=>{
    const j=canonicalJSON(data[t]), x=g.find(y=>canonicalJSON(data[y[0]])===j); x?x.push(t):g.push([t]);
  });
  return g;
}
function wpGruppieren(tag){
  const wp=S.wp, g=wpGruppenVon(wp.data);
  wp.gruppen=g; wp.gruppe=Math.max(0,g.findIndex(x=>x.includes(tag))); wp.seg=Math.min(wp.seg||0,wpTag().time.length-1);
}
// Wärmer = kräftiger
const wpStark=t=>Math.max(.12,Math.min(.8,(Number(t)-14)/11)).toFixed(2);
const wpBalken=x=>wpBuildSegments(x).map(q=>`<i style="left:${q.von/14.4}%;width:${(q.bis-q.von)/14.4}%;opacity:${wpStark(q.temp)}"></i>`).join('');
function wpTagName(g){ // aufeinanderfolgende Tage zusammenfassen: Mo–Fr, So
  const teile=[]; g.forEach(t=>{ const i=WP_DAYS.indexOf(t), l=teile[teile.length-1]; l&&l[1]===i-1?l[1]=i:teile.push([i,i]); });
  return teile.map(([x,y])=>WP_DAY_LABEL[WP_DAYS[x]]+(y>x?(y===x+1?', ':'–')+WP_DAY_LABEL[WP_DAYS[y]]:'')).join(', ');
}
const wpProfilName=p=>FHEM.run('wochenplan.name',p)||(p.split(':').pop()==='master'?'Aktueller Plan im Ventil (master)':p.includes(':')?p.split(':').slice(1).join(':'):p);
const wpTage=()=>S.wp.gruppen[S.wp.gruppe];
const wpTag=()=>S.wp.data[wpTage()[0]];
function wpBuildSegments(d){
  return d.time.map((t,i)=>({von:i?wpTimeVal(d.time[i-1]):0,bis:wpTimeVal(t),temp:d.temp[i]}));
}
// Jede Änderung läuft hier durch: Stand fürs Rückgängigmachen merken, einen
// Tag ändern und auf alle Tage der Gruppe übertragen.
function wpAendern(fn){
  const wp=S.wp, vorher=JSON.stringify({data:wp.data,gruppen:wp.gruppen,gruppe:wp.gruppe,seg:wp.seg,dirty:wp.dirty});
  fn(wpTag());
  const d=wpTag(); wpTage().slice(1).forEach(t=>{ wp.data[t]={time:[...d.time],temp:[...d.temp]}; });
  wp.undo.push(vorher); wp.dirty=true; wpClearStatus(); renderWeekProfile();
}
function wpUndo(){ const v=S.wp.undo.pop(); if(!v) return; Object.assign(S.wp,JSON.parse(v)); wpClearStatus(); renderWeekProfile(); }
function wpWaehleGruppe(i){ S.wp.gruppe=i; S.wp.seg=0; renderWeekProfile(); }
function wpWaehleZeit(i){ S.wp.seg=i; renderWeekProfile(); }
// Tag zur Gruppe holen (übernimmt deren Plan) oder für sich allein stellen
function wpTagUmschalten(t){
  const wp=S.wp, drin=wpTage().includes(t);
  if(drin&&wpTage().length===1) return;
  wpAendern(()=>{
    const erste=wpTage().find(x=>x!==t);
    const g=wp.gruppen.map(x=>x.filter(y=>y!==t)).filter(x=>x.length);
    if(drin) g.push([t]); else g.find(x=>x.includes(erste)).push(t);
    g.forEach(x=>x.sort((p,q)=>WP_DAYS.indexOf(p)-WP_DAYS.indexOf(q)));
    g.sort((p,q)=>WP_DAYS.indexOf(p[0])-WP_DAYS.indexOf(q[0]));
    if(!drin) wp.data[t]=JSON.parse(JSON.stringify(wp.data[erste]));
    wp.gruppen=g; wp.gruppe=g.findIndex(x=>x.includes(erste));
  });
}
// Erlaubter Bereich für den Beginn von Zeitraum i: zwischen den Nachbarn
function wpGrenzen(d,i){ return [(i>1?wpTimeVal(d.time[i-2]):0)+5, wpTimeVal(d.time[i])-5]; }
function wpSetzeBeginn(i,v){
  const d=wpTag(), [min,max]=wpGrenzen(d,i), neu=wpUhr(Math.max(min,Math.min(max,v)));
  if(i<1||neu===d.time[i-1]) return renderWeekProfile();
  wpAendern(x=>{ x.time[i-1]=neu; });
}
// Auf das nächste Viertelstundenraster rücken
function wpRuecke(i,richtung){
  const v=wpTimeVal(wpTag().time[i-1]);
  wpSetzeBeginn(i,richtung>0?(Math.floor(v/15)+1)*15:(Math.ceil(v/15)-1)*15);
}
function wpBeginnTeil(i,teil,val){
  const v=wpTimeVal(wpTag().time[i-1]);
  wpSetzeBeginn(i,teil==='h'?+val*60+v%60:Math.floor(v/60)*60+ +val);
}
function wpTempUm(i,diff){
  const alt=Number(wpTag().temp[i]), neu=Math.max(5,Math.min(30,Math.round((alt+diff)*2)/2));
  if(neu!==alt) wpAendern(d=>{ d.temp[i]=neu.toFixed(1); });
}
// Der vorige Zeitraum läuft einfach weiter; beim ersten rückt der nächste nach
function wpLoeschen(i){
  if(wpTag().time.length<2) return;
  wpAendern(d=>{ d.time.splice(Math.max(0,i-1),1); d.temp.splice(i,1); S.wp.seg=Math.max(0,i-1); });
}
// Teilt den ausgewählten Zeitraum, oder den längsten, wenn er zu kurz ist
function wpHinzufuegen(){
  const segs=wpBuildSegments(wpTag()); let i=S.wp.seg;
  if(segs.length>=WP_MAX_ZEITEN){ showToast(`Mehr als ${WP_MAX_ZEITEN} Zeiträume pro Tag nimmt das Ventil nicht an`,true); return; }
  if(segs[i].bis-segs[i].von<60) i=segs.reduce((a,s,k)=>s.bis-s.von>segs[a].bis-segs[a].von?k:a,0);
  const mitte=Math.round((segs[i].von+segs[i].bis)/30)*15;
  wpAendern(d=>{ d.time.splice(i,0,wpUhr(mitte)); d.temp.splice(i,0,d.temp[i]); S.wp.seg=i+1; });
}

// Grenze im Balken ziehen: währenddessen nur Breiten anpassen, erst beim
// Loslassen übernehmen. i = Zeitraum, dessen Beginn verschoben wird.
function wpZiehen(ev,i){
  ev.preventDefault();
  const bar=$('wp-balken'), griff=ev.currentTarget, box=bar.getBoundingClientRect(), d=wpTag(), segs=wpBuildSegments(d), [min,max]=wpGrenzen(d,i);
  const start=ev.clientX, von=segs[i].von; let v=von;
  griff.setPointerCapture(ev.pointerId); griff.classList.add('zieht');
  const teile=bar.querySelectorAll('.wp-teil'), info=griff.querySelector('span');
  const bewegen=e=>{
    v=Math.max(min,Math.min(max,Math.round((von+(e.clientX-start)/box.width*1440)/15)*15));
    if(Math.abs(e.clientX-start)<4) v=von;
    teile[i-1].style.width=(v-segs[i-1].von)/14.4+'%'; teile[i].style.left=v/14.4+'%'; teile[i].style.width=(segs[i].bis-v)/14.4+'%';
    griff.style.left=v/14.4+'%'; info.textContent=wpUhr(v);
  };
  const ende=e=>{
    griff.removeEventListener('pointermove',bewegen); griff.removeEventListener('pointerup',ende); griff.removeEventListener('pointercancel',ende);
    if(e.type==='pointerup'&&v!==von) wpSetzeBeginn(i,v); else renderWeekProfile();
  };
  griff.addEventListener('pointermove',bewegen); griff.addEventListener('pointerup',ende); griff.addEventListener('pointercancel',ende);
}

// ── Pläne übernehmen: Vorlagen und andere Geräte ─────────
// Vorlagen stehen in einem eigenen Reading von AutoDash_Config und nicht in der
// Konfiguration: Dort würde ein noch offenes altes AutoDash sie wieder löschen.
async function wpVorlagenLesen(){
  await ensureConfigDevice();
  const v=(await fhemJson('jsonlist2 '+CFG_DEVICE)).Results?.[0]?.Readings?.vorlagen?.Value;
  return v?JSON.parse(v):{};
}
async function wpVorlagenAendern(fn){
  const v=await wpVorlagenLesen(); fn(v); // frisch lesen, damit sich zwei Geräte nicht überschreiben
  const antwort=(await fhemPost(`setreading ${CFG_DEVICE} vorlagen ${JSON.stringify(v).replace(/;/g,';;')}`)).trim();
  if(antwort) throw new Error(antwort);
  await fhemPost('save'); return v;
}
async function wpVorlageSpeichern(){
  const name=(prompt('Name der Vorlage:','')||'').replace(/\s+/g,' ').trim().slice(0,40); if(!name) return;
  const plan=JSON.parse(JSON.stringify(S.wp.data));
  try{
    if((await wpVorlagenLesen())[name]&&!confirm(`Die Vorlage „${name}" gibt es schon. Ersetzen?`)) return;
    await wpVorlagenAendern(v=>{ v[name]=plan; }); showToast(`Vorlage „${name}" gespeichert`);
  }catch(e){ showToast('Vorlage nicht gespeichert: '+e.message,true); }
}
async function wpVorlageLoeschen(i){
  const a=S.wpWahl, name=Object.keys(a.vorlagen)[i]; if(!confirm(`Vorlage „${name}" löschen?`)) return;
  try{ a.vorlagen=await wpVorlagenAendern(v=>{ delete v[name]; }); }catch(e){ showToast('Nicht gelöscht: '+e.message,true); }
  wpAuswahlZeigen();
}
// Zu welchem Ventil gehört ein weekprofile-Gerät?
function wpVentilZu(dev){
  const g=n=>S.allDevices.find(d=>d.Internals?.NAME===n), def=(g(dev)?.Internals?.DEF||'').trim();
  const v=(def&&g(def)?def:null)||Object.keys(S.weekprofileMap||{}).find(n=>S.weekprofileMap[n]===dev&&g(n))
    ||S.allDevices.map(d=>d.Internals?.NAME||'').find(n=>/^(thv|ventil)\./i.test(n)&&weekprofileFor(n)===dev);
  return {ventil:v||null,name:(v&&g(v).Attributes?.alias)||v||dev.replace(/^Wochenprofil\./,'')};
}
const wpPlanGueltig=p=>p&&WP_DAYS.every(t=>Array.isArray(p[t]?.time)&&p[t].time.length&&p[t].temp?.length===p[t].time.length);
async function wpAuswahlOeffnen(){
  const geraete=allWeekprofileDevices().map(dev=>({dev,...wpVentilZu(dev),eigen:dev===S.wp.dev}))
    .sort((a,b)=>b.eigen-a.eigen||a.name.localeCompare(b.name,'de'));
  S.wpWahl={geraete,vorlagen:null,fehler:null,nurTage:false};
  wpAuswahlZeigen();
  const a=S.wpWahl;
  try{ a.vorlagen=await wpVorlagenLesen(); }catch(e){ a.vorlagen={}; a.fehler=e.message; }
  if(S.wpWahl===a) wpAuswahlZeigen();
}
function wpAuswahlZu(){ S.wpWahl=null; $('wp-wahl')?.remove(); }
async function wpGeraetAuf(i){
  const a=S.wpWahl, g=a.geraete[i]; g.auf=!g.auf; wpAuswahlZeigen();
  if(!g.auf||g.plaene) return;
  try{
    const namen=(await fhemGet(`get ${g.dev} profile_names`)).split(',').map(x=>x.trim()).filter(x=>x&&!FHEM.run('wochenplan.profilAusblenden',x)&&!(g.eigen&&x===S.wp?.profileId));
    const plaene=[];
    for(const n of namen){
      let p=null; try{ p=JSON.parse(await fhemGet(`get ${g.dev} profile_data ${n}`)); }catch{}
      if(!wpPlanGueltig(p)&&g.ventil&&isVirtualThermo(g.ventil)) p=await loadWeekdayTimerFallbackData(g.dev,weekdayTimerFor(g.ventil));
      if(wpPlanGueltig(p)) plaene.push({name:wpProfilName(n),plan:wpOhneEnde(p)});
    }
    g.plaene=plaene;
  }catch(e){ g.fehler=e.message; g.plaene=[]; }
  if(S.wpWahl===a) wpAuswahlZeigen();
}
function wpUebernehmen(i,k){
  const a=S.wpWahl, plan=wpOhneEnde(JSON.parse(JSON.stringify(i<0?Object.values(a.vorlagen)[k]:a.geraete[i].plaene[k].plan)));
  const name=i<0?Object.keys(a.vorlagen)[k]:a.geraete[i].name, tage=a.nurTage?[...wpTage()]:WP_DAYS;
  if(!S.wp.isVirtual&&tage.some(t=>plan[t].time.length>WP_MAX_ZEITEN)){ showToast(`Der Plan hat mehr als ${WP_MAX_ZEITEN} Zeiträume pro Tag, das nimmt das Ventil nicht an`,true); return; }
  wpAuswahlZu();
  wpAendern(()=>{
    tage.forEach(t=>{ S.wp.data[t]={time:plan[t].time.map(String),temp:plan[t].temp.map(x=>Number(x).toFixed(1))}; });
    S.wp.seg=0; wpGruppieren(tage[0]);
  });
  S.wp.status=`Plan von „${escapeHtml(name)}" übernommen, aber noch nicht gespeichert.`; renderWeekProfile();
}
function wpAuswahlZeigen(){
  const a=S.wpWahl; if(!a) return;
  let ov=$('wp-wahl');
  if(!ov){
    ov=document.createElement('div'); ov.id='wp-wahl'; ov.className='wp-wahl';
    ov.onclick=e=>{ if(e.target===ov) wpAuswahlZu(); };
    document.body.appendChild(ov);
  }
  const oben=ov.querySelector('.wp-wahl-liste')?.scrollTop||0, tage=wpTage();
  const plan=(titel,p,klick,weg)=>`<div class="wp-kopf wp-plan"><button class="wp-planwahl" onclick="${klick}"><b>${escapeHtml(titel)}</b>${wpGruppenVon(p).map(g=>`<span class="wp-planzeile"><em>${wpTagName(g)}</em><span class="wp-mini">${wpBalken(p[g[0]])}</span></span>`).join('')}</button>${weg||''}</div>`;
  const vl=a.vorlagen&&Object.entries(a.vorlagen);
  ov.innerHTML=`<div class="wp-wahl-blatt" role="dialog" aria-modal="true" aria-label="Plan übernehmen">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.75rem"><span style="font-size:16px;font-weight:600">Plan übernehmen</span><button class="back-btn" style="width:auto;margin:0;padding:0 14px;height:40px" onclick="wpAuswahlZu()">Abbrechen</button></div>
    ${tage.length<7?`<div class="wp-tage" style="margin-bottom:.75rem"><button class="${a.nurTage?'':'an'}" aria-pressed="${!a.nurTage}" onclick="S.wpWahl.nurTage=false;wpAuswahlZeigen()">Ganze Woche</button><button class="${a.nurTage?'an':''}" aria-pressed="${a.nurTage}" onclick="S.wpWahl.nurTage=true;wpAuswahlZeigen()">Nur ${wpTagName(tage)}</button></div>`:''}
    <div class="wp-wahl-liste">
      <div class="field-label">Vorlagen</div>
      ${a.fehler?`<div class="info-box err">Vorlagen nicht lesbar: ${escapeHtml(a.fehler)}</div>`:!vl?'<p class="hint">Lade …</p>':vl.length?vl.map(([n,p],k)=>plan(n,p,`wpUebernehmen(-1,${k})`,`<button class="wp-weg" aria-label="Vorlage ${escapeHtml(n)} löschen" onclick="wpVorlageLoeschen(${k})"><i class="ti ti-trash" aria-hidden="true"></i></button>`)).join(''):'<p class="hint">Noch keine. Mit „Als Vorlage speichern“ legst du den gerade angezeigten Plan hier ab.</p>'}
      <div class="field-label" style="margin-top:1rem">Geräte</div>
      ${a.geraete.map((g,i)=>`<button class="wp-geraet" aria-expanded="${!!g.auf}" onclick="wpGeraetAuf(${i})"><span>${escapeHtml(g.name)}${g.eigen?' (dieses Gerät)':''}</span><span aria-hidden="true">${g.auf?'−':'+'}</span></button>${!g.auf?'':!g.plaene?'<p class="hint">Lade …</p>':g.fehler?`<div class="info-box err">${escapeHtml(g.fehler)}</div>`:g.plaene.length?g.plaene.map((p,k)=>plan(p.name,p.plan,`wpUebernehmen(${i},${k})`)).join(''):`<p class="hint">${g.eigen?'Keine weiteren Pläne.':'Kein Plan gespeichert.'}</p>`}`).join('')}
    </div></div>`;
  ov.querySelector('.wp-wahl-liste').scrollTop=oben;
}

// Serialisiert Werte mit sortierten Objekt-Schlüsseln (rekursiv), damit ein
// reiner Reihenfolge-Unterschied bei Objekt-Feldern (z.B. {time,temp} vs.
// {temp,time} — inhaltlich identisch) beim Vergleich nicht als Abweichung
// erkannt wird. JSON.stringify allein ist schlüssel-reihenfolge-sensitiv.
function canonicalJSON(value){
  if(Array.isArray(value)) return '['+value.map(canonicalJSON).join(',')+']';
  if(value && typeof value==='object'){
    const keys=Object.keys(value).sort();
    return '{'+keys.map(k=>JSON.stringify(k)+':'+canonicalJSON(value[k])).join(',')+'}';
  }
  return JSON.stringify(value);
}

// Vergleicht zwei Wochenplan-Objekte inhaltlich, unabhängig von der
// Reihenfolge der Wochentag-Schlüssel (FHEM liefert sie ggf. in anderer
// Reihenfolge zurück als sie gesendet wurden — das wäre kein inhaltlicher
// Unterschied und soll keinen falschen Alarm auslösen).
function normalizeWpData(data){
  const out={};
  WP_DAYS.forEach(d=>{ if(data && data[d]!==undefined) out[d]=data[d]; });
  return canonicalJSON(out);
}

// Baut eine kompakte, für Menschen lesbare Diff-Liste zwischen dem gerade
// gesendeten und dem von FHEM zurückgelesenen Stand, statt nur "weicht ab"
// zu sagen — zeigt genau, welcher Tag welchen Wert wie verändert bekam.
function diffWpData(sent, received){
  const diffs=[];
  WP_DAYS.forEach(d=>{
    const a=canonicalJSON(sent?.[d]??null);
    const b=canonicalJSON(received?.[d]??null);
    if(a!==b) diffs.push(`${WP_DAY_LABEL[d]||d}: gesendet ${JSON.stringify(sent?.[d]??null)} → zurückgelesen ${JSON.stringify(received?.[d]??null)}`);
  });
  return diffs;
}

// "master" ist der Plan im Ventil selbst: FHEM schickt ihn schon beim Speichern
// dorthin. Danach nicht noch einmal übertragen und nicht sofort zurücklesen --
// bis das Ventil per Funk bestätigt, liefert FHEM noch den alten Stand.
// Ein MAX-Ventil folgt einem neuen Plan erst ab der nächsten Schaltzeit. Deshalb geht die
// Temperatur, die jetzt gelten soll, gleich mit.
async function wpAnwenden(n){
  const d=S.allDevices.find(x=>x.Internals?.NAME===n); if(d?.Internals?.TYPE!=='MAX') return;
  const m=((await fhemJson('jsonlist2 '+n+' mode').catch(()=>({}))).Results?.[0]?.Readings?.mode?.Value||'');
  if(m!=='auto') return;
  const p=S.wp.data[['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date().getDay()]], j=bJetzt()*60, i=p.time.findIndex(t=>wpTimeVal(t)>j);
  await fhemPost('set '+n+' desiredTemperature auto '+Number(p.temp[i<0?p.temp.length-1:i]).toFixed(1));
}
function wpIstMaster(){
  const wp=S.wp, d=S.allDevices.find(x=>x.Internals?.NAME===wp.dev);
  return !wp.isVirtual && wp.profileId.split(':').pop()==='master' && (d?.Internals?.DEF||'').trim()===wp.thv;
}
async function saveWeekProfile(){
  const btn=$('wp-save-btn');
  if(btn){btn.disabled=true; btn.textContent='Speichere…';}
  const sentData=JSON.parse(JSON.stringify(S.wp.data)); // Schnappschuss vor dem Neuladen
  const savedNormalized=normalizeWpData(sentData);
  try{
    await withRetry(()=>fhemPost('set '+S.wp.dev+' profile_data '+S.wp.profileId+' '+JSON.stringify(wpMitEnde(sentData,S.wp.thv))));
    S.wp.actionError=null;
    if(wpIstMaster()){
      await wpAnwenden(S.wp.thv);
      S.wp.dirty=false; S.wp.leer=false; S.wp.undo=[];
      S.wp.status='Ans Ventil geschickt. Bis es den neuen Plan bestätigt, können ein paar Minuten vergehen.';
      renderWeekProfile(); return true;
    }
    // Nicht blind "Gespeichert" anzeigen: frisch von FHEM nachladen und
    // prüfen, ob der eben gespeicherte Stand auch tatsächlich wieder
    // zurückkommt. Falls FHEM den "set profile_data"-Befehl aus irgendeinem
    // Grund nicht übernimmt, sehen wir das jetzt direkt (Fallback-Banner
    // bliebe dann bestehen, statt fälschlich "Gespeichert" zu behaupten).
    await loadProfileData();
    if(S.wp.fallbackSource){
      S.wp.status=null;
      S.wp.actionError='FHEM hat den gespeicherten Stand nicht übernommen: "set '+S.wp.dev+' profile_data '+S.wp.profileId+' ..." lief ohne Fehler, aber beim Nachladen liefert "'+S.wp.dev+'" weiterhin keine eigenen Daten. Möglicherweise unterstützt diese weekprofile-Version/Konfiguration "set profile_data" nicht wie erwartet.';
    }else if(normalizeWpData(S.wp.data)!==savedNormalized){
      const diffs=diffWpData(sentData, S.wp.data);
      console.warn('Wochenplan-Diff nach dem Speichern:', diffs);
      S.wp.status='Gespeichert, aber '+diffs.length+' von 7 Tagen weichen vom gesendeten Stand ab:\n'+diffs.join('\n')+'\n\n(Auch in der Browser-Konsole protokolliert.)';
    }else{
      S.wp.status=(await FHEM.run('wochenplan.gespeichert',S.wp.profileId))||'Gespeichert. Damit der Plan gilt, noch ans Ventil übertragen.';
    }
  }catch(e){
    S.wp.status=null;
    S.wp.actionError='Speichern fehlgeschlagen ('+e.message+'). Bitte erneut versuchen.';
  }
  renderWeekProfile();
  return !S.wp.actionError;
}

async function sendWeekProfile(){
  if(S.wp.dirty && !await saveWeekProfile()) return; // sonst ginge der alte Stand ans Ventil
  if(S.wp.isVirtual && !S.wp.sendTarget){ openWeekdayTimerPicker(); return; }
  const btn=$('wp-send-btn');
  if(btn){btn.disabled=true; btn.textContent='Übertrage…';}
  try{
    // FHEM leert bei virtuellen Ventilen das erste Profil im Speicher, sobald das
    // Ventil ein Ereignis meldet. Ein leeres Profil an einen WeekdayTimer zu
    // senden lässt FHEM abstürzen -- deshalb vorher prüfen und neu speichern.
    if(S.wp.isVirtual){
      const da=(await fhemGet('get '+S.wp.dev+' profile_data '+S.wp.profileId)).trim();
      if(!da.startsWith('{')||da==='{}'){
        if(!WP_DAYS.every(d=>S.wp.data?.[d]?.time?.length)) throw new Error('Das Profil ist leer, bitte erst ausfüllen und speichern');
        await fhemPost('set '+S.wp.dev+' profile_data '+S.wp.profileId+' '+JSON.stringify(S.wp.data));
      }
    }
    // Ältere Profile haben die Schaltzeit am Tagesende noch nicht
    else if(S.allDevices.find(d=>d.Internals?.NAME===S.wp.sendTarget)?.Internals?.TYPE==='MAX'&&S.wp.profileId.split(':').pop()!=='master') await fhemPost('set '+S.wp.dev+' profile_data '+S.wp.profileId+' '+JSON.stringify(wpMitEnde(S.wp.data,S.wp.sendTarget)));
    await withRetry(()=>fhemGet('set '+S.wp.dev+' send_to_device '+S.wp.profileId+' '+S.wp.sendTarget));
    await wpAnwenden(S.wp.sendTarget);
    S.wp.actionError=null;
    S.wp.status='An „'+S.wp.sendTarget+'" übertragen.';
  }catch(e){
    S.wp.status=null;
    S.wp.actionError='Übertragen fehlgeschlagen ('+e.message+'). Vermutlich ein kurzzeitiger Netzwerkfehler — bitte erneut versuchen.'+(S.wp.isVirtual?'':' Prüfe notfalls direkt am Gerät, ob der Plan trotzdem angekommen ist.');
  }
  if(btn){btn.disabled=false; btn.textContent='Ans Ventil übertragen';}
  renderWeekProfile();
}

function renderWeekProfile(){
  const wp=S.wp;
  if(!wp){ goScreen('dash'); return; }
  const header=`<div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:18px">Wochenplan</h1><div class="sub">${wp.alias}</div></div>
    <div class="icon-btn" onclick="wpSchliessen()"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>`;

  if(wp.loading){
    app.innerHTML=header+`<div class="empty"><div class="spinner"></div>Lade Wochenplan…</div>`;
    return;
  }
  if(wp.error){
    app.innerHTML=header+`<div class="room-editor">
      <div class="info-box err" style="white-space:pre-wrap;word-break:break-word"><i class="ti ti-alert-triangle" aria-hidden="true"></i>${wp.error}</div>
      <button class="back-btn" onclick="loadWeekProfileList()">Erneut versuchen</button>
    </div>`;
    return;
  }

  const profileSelect=`<div class="wp-profile-row" style="display:flex;gap:8px;align-items:center">
    ${wp.profiles.length>1?`<select class="wp-select" style="flex:1" onchange="switchWpProfile(this.value)">
      ${wp.profiles.map(p=>`<option value="${p}" ${p===wp.profileId?'selected':''}>${escapeHtml(wpProfilName(p))}</option>`).join('')}
    </select>`:`<div class="wp-select" style="flex:1;display:flex;align-items:center;color:var(--t2)">${wp.profileId}</div>`}
    <button class="icon-btn" style="width:auto;padding:0 12px;gap:5px" onclick="createNewProfile()" title="Neues Profil anlegen"><i class="ti ti-plus" aria-hidden="true"></i></button>
  </div>`;

  // Daten kommen nicht vom weekprofile-Gerät selbst, sondern wurden als
  // Fallback aus dem verknüpften WeekdayTimer gelesen (das weekprofile-Gerät
  // war leer/nicht synchron). Deutlich machen, woher die Werte stammen, und
  // dass "Speichern" sie ins weekprofile-Gerät zurückschreibt und die beiden
  // damit wieder synchron macht.
  const fallbackBanner=wp.fallbackSource?`<div class="info-box warn" style="margin-bottom:.75rem">
    <i class="ti ti-info-circle" aria-hidden="true"></i>Das Wochenprofil-Gerät „${wp.dev}" selbst hatte keine gespeicherten Daten. Angezeigt wird der aktuell tatsächlich aktive Plan aus „${wp.fallbackSource}". Mit „Speichern" werden diese Werte ins Wochenprofil-Gerät übernommen — danach sind beide wieder synchron.
  </div>`:'';

  const d=wpTag(), segs=wpBuildSegments(d), n=segs.length, tage=wpTage();
  const woche=wp.gruppen.map((g,i)=>`<button class="wp-gruppe${i===wp.gruppe?' an':''}" aria-pressed="${i===wp.gruppe}" onclick="wpWaehleGruppe(${i})"><b>${wpTagName(g)}</b><span class="wp-mini">${wpBalken(wp.data[g[0]])}</span></button>`).join('');
  const eng=segs[wp.seg].bis-segs[wp.seg].von<180&&wp.seg>0&&wp.seg<n-1; // Uhrzeiten nach außen rücken
  const griff=i=>`<div class="wp-griff${eng?(i===wp.seg?' links':' rechts'):''}" style="left:${segs[i].von/14.4}%" onpointerdown="wpZiehen(event,${i})"><span>${wpUhr(segs[i].von)}</span></div>`;
  const opt=(l,akt)=>l.map(v=>`<option value="${v}" ${v===akt?'selected':''}>${String(v).padStart(2,'0')}</option>`).join('');
  const zeilen=segs.map((q,i)=>{
    const an=i===wp.seg; let mehr='';
    if(an){
      const [min,max]=wpGrenzen(d,i), h=Math.floor(q.von/60), m=q.von%60;
      const std=Array.from({length:24},(_,x)=>x).filter(x=>x*60+55>=min&&x*60<=max);
      const min5=[...new Set([...Array.from({length:12},(_,x)=>x*5).filter(x=>h*60+x>=min&&h*60+x<=max),m])].sort((x,y)=>x-y);
      mehr=`<div class="wp-regler">${i?`<div><label>Beginn</label><button aria-label="Früher" onclick="wpRuecke(${i},-1)">−</button><span class="wp-wert"><select aria-label="Stunde" onchange="wpBeginnTeil(${i},'h',this.value)">${opt(std,h)}</select>:<select aria-label="Minute" onchange="wpBeginnTeil(${i},'m',this.value)">${opt(min5,m)}</select></span><button aria-label="Später" onclick="wpRuecke(${i},1)">+</button></div>`:''}
        <div><label>Temperatur</label><button aria-label="Kälter" onclick="wpTempUm(${i},-.5)">−</button><span class="wp-wert">${wpGrad(q.temp)} °C</span><button aria-label="Wärmer" onclick="wpTempUm(${i},.5)">+</button></div></div>`;
    }
    return `<div class="wp-zeile${an?' an':''}"><div class="wp-kopf"><button class="wp-zeit" aria-expanded="${an}" onclick="wpWaehleZeit(${i})"><i style="opacity:${wpStark(q.temp)}"></i><span>${wpUhr(q.von)} – ${wpUhr(q.bis)}</span><b>${wpGrad(q.temp)} °C</b></button>
      ${n>1?`<button class="wp-weg" aria-label="${wpUhr(q.von)} bis ${wpUhr(q.bis)} löschen" onclick="wpLoeschen(${i})"><i class="ti ti-trash" aria-hidden="true"></i></button>`:''}</div>${mehr}</div>`;
  }).join('');
  const master=wpIstMaster(), ohneSenden=master||FHEM.run('wochenplan.ohneSenden',wp.profileId);

  app.innerHTML=header+`
  <div class="room-editor">
    ${profileSelect}
    ${fallbackBanner}
    ${wp.leer?`<div class="info-box warn">Dieser Plan ist noch nicht vollständig. Fehlende Tage stehen auf 20 °C, bis du sie änderst und speicherst.</div>`:''}
    <div class="wp-fuss" style="border:0;padding:0;margin-bottom:1rem"><button onclick="wpAuswahlOeffnen()">Plan übernehmen</button><button onclick="wpVorlageSpeichern()">Als Vorlage speichern</button></div>
    <div class="field-label">Woche</div>
    <div class="wp-woche">${woche}</div>
    <div class="field-label">Dieser Plan gilt für</div>
    <div class="wp-tage">${WP_DAYS.map(t=>`<button class="${tage.includes(t)?'an':''}" aria-pressed="${tage.includes(t)}" onclick="wpTagUmschalten('${t}')">${WP_DAY_LABEL[t]}</button>`).join('')}</div>
    <div class="wp-karte">
      <div class="wp-balken" id="wp-balken">${segs.map((q,i)=>`<div class="wp-teil${i===wp.seg?' an':''}" style="left:${q.von/14.4}%;width:${(q.bis-q.von)/14.4}%" onclick="wpWaehleZeit(${i})"><i style="opacity:${wpStark(q.temp)}"></i>${q.bis-q.von>=150?`<span>${wpGrad(q.temp).replace(',0','')}°</span>`:''}</div>`).join('')}${wp.seg>0?griff(wp.seg):''}${wp.seg<n-1?griff(wp.seg+1):''}</div>
      <div class="wp-skala"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
      ${zeilen}
      <div class="wp-fuss"><button onclick="wpHinzufuegen()">+ Zeitraum</button><button ${wp.undo.length?'':'disabled'} onclick="wpUndo()">Rückgängig</button></div>
    </div>
    ${wp.status?`<div class="info-box ok" style="margin-bottom:.75rem;white-space:pre-wrap;word-break:break-word"><i class="ti ti-check" aria-hidden="true"></i>${wp.status}</div>`:''}
    ${wp.actionError?`<div class="info-box err" style="margin-bottom:.75rem"><i class="ti ti-alert-triangle" aria-hidden="true"></i>${wp.actionError}</div>`:''}
    ${wp.isVirtual&&!ohneSenden?`<div style="font-size:12px;color:var(--t3);margin-bottom:.5rem">Übertragungsziel: ${wp.sendTarget?`<b>${wp.sendTarget}</b>`:'<span style="color:var(--a2)">noch nicht verknüpft</span>'} · <span style="text-decoration:underline;cursor:pointer" onclick="openWeekdayTimerPicker()">ändern</span></div>`:''}
    <div style="display:flex;gap:8px;margin-bottom:.5rem">
      <button class="${ohneSenden?'go-btn':'back-btn'}" style="margin:0;flex:1" id="wp-save-btn" ${wp.dirty?'':'disabled'} onclick="saveWeekProfile()">${master?'Speichern und übertragen':'Speichern'}</button>
      ${ohneSenden?'':`<button class="go-btn" style="margin:0;flex:1.4" id="wp-send-btn" onclick="sendWeekProfile()">${wp.dirty?'Speichern und übertragen':'Ans Ventil übertragen'}</button>`}
    </div>
    <button class="back-btn" onclick="wpSchliessen()">Fertig</button>
  </div>`;
}

FHEM.registerScreen({ id: 'weekprofile', bereich:'geraete', render: renderWeekProfile });
FHEM.registerScreen({
  id: 'shuttertimers', bereich:'automatik',
  render: renderShutterTimersScreen,
});
FHEM.registerScreen({ id: 'timerprofiles', bereich:'automatik', render: renderTimerProfilesScreen });
Object.assign(window,{WP_DAY_LABEL,wtGetDevice,wtCommit,wtToggleDay,wtSetTime,wtSetAction,wtAddSegment,wtDeleteSegment,wtSetEnabled,deleteTimerDevice,wtZeilenHtml,renderShutterTimerCard,sommermodusDevice,toggleSommermodus,sonnenuntergangCheckDevice,sonnenuntergangCheckTimeText,refreshSonnenuntergangCheck,shutterTimerGroups,candidateShutterTargets,profileNumFromGroupName,createProfileTimer,openAddRolloToProfile,nextShutterProfileNumber,createNewShutterProfile,deleteTimerProfile,renderShutterTimersScreen,toggleTimerProfileVisible,renderTimerProfilesScreen,openWeekProfile,openWeekProfilePicker,createWeekProfileDevice,pickWeekProfileDevice,openWeekdayTimerPicker,pickWeekdayTimer,createWeekdayTimerDevice,loadWeekProfileList,loadProfileData,wpClearStatus,switchWpProfile,wpSchliessen,createNewProfile,wpTimeVal,wpBuildSegments,wpUndo,wpWaehleGruppe,wpWaehleZeit,wpTagUmschalten,wpRuecke,wpBeginnTeil,wpTempUm,wpLoeschen,wpHinzufuegen,wpZiehen,wpVorlageSpeichern,wpVorlageLoeschen,wpAuswahlOeffnen,wpAuswahlZu,wpGeraetAuf,wpUebernehmen,wpAuswahlZeigen,saveWeekProfile,sendWeekProfile,renderWeekProfile});

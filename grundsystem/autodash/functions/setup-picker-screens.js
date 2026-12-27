function renderSetup(){
  const stored=localStorage.getItem('fhem_url')||'';
  const curOrigin=window.location.protocol.startsWith('http')?window.location.origin:'';
  const mismatch=stored&&curOrigin&&!stored.startsWith(curOrigin);
  const erst=!S.selectedIds.size&&typeof enKopf==='function';
  app.innerHTML=`${erst?enKopf('AutoDash einrichten','Zuerst die Adresse des FHEM-Servers angeben.'):''}<div class="setup${erst?' en-setup':''}">
    ${erst?'':'<div class="setup-logo"><i class="ti ti-home-2"></i></div><h1>FHEM verbinden</h1><p>Unter dieser Adresse liest AutoDash deine Geräte.</p>'}
    ${mismatch?`<div class="info-box warn"><i class="ti ti-alert-triangle"></i>
      Gespeicherte Adresse <strong>${stored}</strong> passt nicht zur aktuellen Origin <strong>${curOrigin}</strong> — das kann CORS-Fehler verursachen.</div>`:''}
    <div class="field-label">FHEM-Adresse</div>
    <div class="url-row">
      <input id="url-input" type="url" placeholder="http://192.168.1.10:8083/fhem" value="${S.fhemUrl}">
      <button class="btn-primary" onclick="connect()">Verbinden</button>
    </div>
    <p class="hint">Aktuell geöffnet über: <code>${curOrigin||'file://'}</code></p>
    <div id="setup-msg"></div>
    ${S.selectedIds.size>0?`<button class="back-btn" style="margin-top:1rem" onclick="goScreen('admin')">Zurück</button>`:''}
  </div>`;
  $('url-input').addEventListener('keydown',e=>{if(e.key==='Enter')connect();});
}

async function connect(){
  const url=$('url-input').value.trim().replace(/\/+$/,'');
  if(!url) return;
  S.fhemUrl=url; csrfToken=null;
  localStorage.setItem('fhem_url',url);
  // URL auch in FHEM speichern (für neue Browser ohne localStorage)
  try{ await ensureConfigDevice(); await fhemGet(`setreading ${CFG_DEVICE} fhemUrl ${url}`); }catch{}
  S.screen='loading'; render();
  try{
    const data=await fhemJson('jsonlist2');
    S.allDevices=(data.Results||[]).filter(d=>!EXCLUDED_TYPES.includes(d.Internals?.TYPE||''));
    S.filtered=S.allDevices;
    // Auf diesem FHEM kann längst alles eingerichtet sein
    await loadConfig(); dedupeRooms();
    if(S.selectedIds.size) goHome(); else enOeffnen();
  }catch(e){
    S.screen='setup'; render();
    const tok=csrfToken?`Token: ${csrfToken.slice(0,20)}…`:'Kein CSRF-Token gefunden';
    $('setup-msg').innerHTML=`<div class="info-box err"><i class="ti ti-alert-circle"></i> ${e.message}<br><small>${tok}</small></div>`;
  }
}

// ── Loading ──────────────────────────────────────────────
function renderLoading(){
  app.innerHTML=`<div class="setup" style="text-align:center;padding-top:4rem">
    <div class="spinner"></div>
    <p style="color:var(--t2);font-size:14px">Lade…</p>
  </div>`;
}

// ── Picker ───────────────────────────────────────────────
// Frisches FHEM mit höchstens drei Geräten: Der Geräte-Assistent übernimmt
const PICK_SYSTEM=['notify','at','HTTPSRV','allowed','DOIF','CUL','SIGNALduino','dummy'];
const pickLeer=()=>!S.pickAlle && S.selectedIds.size===0 && screenRegistry.geraete
  && S.allDevices.filter(d=>!PICK_SYSTEM.includes(d.Internals?.TYPE)).length<=3;
function renderPick(){
  if(pickLeer()){ goScreen('geraete'); return; }
  const filters=[{key:'all',label:'Alle'},...deviceTypes.map(t=>({key:t.type,label:t.label}))];
  const fbar=filters.map(f=>`<span class="ftag${S.activeFilter===f.key?' on':''}" onclick="setFilter('${f.key}')">${f.label}</span>`).join('');
  const rows=S.filtered.map(d=>{
    const n=d.Internals?.NAME||'?';
    const t=detectType(d);
    const sel=S.selectedIds.has(n);
    const fhemRoom=d.Attributes?.room||'';
    const roomBadge=fhemRoom?`<span class="dev-room-badge">${fhemRoom.split(',')[0]}</span>`:'';
    return `<div class="dev-row${sel?' selected':''}" onclick="toggleDev('${n}')">
      <div class="dev-icon"><i class="ti ${t.icon}"></i></div>
      <div class="dev-info">
        <div class="dev-name">${n}</div>
        <div class="dev-type">${t.label} · ${d.Internals?.TYPE||''}</div>
        ${roomBadge}
      </div>
      <div class="dev-check">${sel?'<i class="ti ti-check"></i>':''}</div>
    </div>`;
  }).join('')||`<div class="empty"><i class="ti ti-mood-empty" style="font-size:32px;display:block;margin-bottom:.5rem"></i>Keine Geräte gefunden</div>`;
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Geräte wählen</h1><div class="sub">${S.allDevices.length} Geräte gefunden</div></div>
    <div class="icon-btn" onclick="settingsBack('setup')"><i class="ti ti-arrow-left"></i></div>
  </div>
  <div class="picker">
    <div class="filter-bar">${fbar}</div>
    <div class="picker-header"><h2>Geräteliste</h2><span class="sel-count" id="sel-count">${S.selectedIds.size} ausgewählt</span></div>
    <div class="device-list">${rows}</div>
    <button class="go-btn" onclick="goToRooms()" ${S.selectedIds.size===0?'disabled':''}>Weiter: Räume einrichten →</button>
    <button class="back-btn" onclick="settingsBack('setup')">Einstellungen</button>
  </div>`;
}
function setFilter(key){
  S.activeFilter=key;
  S.filtered=key==='all'?S.allDevices:S.allDevices.filter(d=>detectType(d).type===key);
  renderPick();
}
function toggleDev(name){
  S.selectedIds.has(name)?S.selectedIds.delete(name):S.selectedIds.add(name);
  saveSelected();
  renderPick();
}

// ── Raum-Editor ──────────────────────────────────────────

// Führt Räume mit identischem Namen (z.B. durch Mehrfach-Anlegen entstanden)
// zusammen: Geräte werden vereint, der Raum bleibt sichtbar, sobald
// mindestens eine der Kopien sichtbar war. Gibt die Anzahl der
// zusammengeführten Duplikate zurück.
function dedupeRooms(){
  const byName=new Map();
  const merged=[];
  let mergedCount=0;
  for(const r of S.rooms){
    const key=(r.name||'').trim().toLowerCase();
    if(byName.has(key)){
      const target=byName.get(key);
      target.deviceIds=[...new Set([...target.deviceIds,...r.deviceIds])];
      target.hideFromHome=!!target.hideFromHome && !!r.hideFromHome;
      mergedCount++;
    }else{
      byName.set(key,r);
      merged.push(r);
    }
  }
  if(mergedCount>0){ S.rooms=merged; saveRooms(); }
  return mergedCount;
}

// ── Feuchte-Sensor-Zuordnung für virtuelle Heizungsventile ──

// ── Dashboard ────────────────────────────────────────────

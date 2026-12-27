const CFG_DEVICE = 'AutoDash_Config';

async function ensureConfigDevice() {
  // Erst prüfen ob Device schon existiert
  try {
    const data = await fhemJson(`jsonlist2 ${CFG_DEVICE}`);
    if((data.Results||[]).length > 0) return; // schon vorhanden
  } catch{}
  // Neu anlegen via POST
  await fhemPost(`define ${CFG_DEVICE} dummy`);
  await fhemPost(`attr ${CFG_DEVICE} room System`);
  await fhemPost(`attr ${CFG_DEVICE} comment AutoDash Konfigurationsspeicher`);
}

function currentConfig(){ return { selectedIds:[...S.selectedIds], rooms:S.rooms, humidityMap:S.humidityMap||{}, weekprofileMap:S.weekprofileMap||{}, weekdayTimerMap:S.weekdayTimerMap||{}, sensorDuplicates:[...(S.sensorDuplicates||[])], accent:S.accent||'karamell', accentCustom:S.accentCustom||'', bgTheme:S.bgTheme||'warm', themeMode:S.themeMode||'system', density:S.density||'comfortable', showAlleTab:S.showAlleTab!==false, homeDeviceClasses:S.homeDeviceClasses||[], aussenSensor:S.aussenSensor||'', hausName:S.hausName||'', ortName:S.ortName||'', deviceConfig:S.deviceConfig||{}, hiddenTimerProfiles:S.hiddenTimerProfiles||[], homePinnedDevices:S.homePinnedDevices||[], adminPinnedDevices:S.adminPinnedDevices||[], deviceCategories:S.deviceCategories||[], deviceCategoryOverride:S.deviceCategoryOverride||{}, sensorTabOverride:S.sensorTabOverride||{}, heatingTabOverride:S.heatingTabOverride||{}, sensorTabOrder:S.sensorTabOrder||[], heatingTabOrder:S.heatingTabOrder||[], settingsLayout:S.settingsLayout||null, adminLayout:S.adminLayout||null, adminLayoutVersion:S.adminLayoutVersion||0, version:2 }; }

// ── Abgleich zwischen mehreren Geräten (Tablet, Handy, …) ─────────────
// _cfgBasis ist der zuletzt mit FHEM abgeglichene Stand. Beim Speichern wird
// der Stand aus FHEM frisch geholt und nur überschrieben, was HIER seitdem
// geändert wurde. Ändern zwei Geräte genau dasselbe, gewinnt das letzte.
// Startwert ist der leere Zustand dieses Browsers: So überschreibt ein neues
// Gerät, das die Konfiguration nicht laden konnte, nicht die vorhandene.
let _cfgBasis=JSON.parse(JSON.stringify(currentConfig()));
const _gleich=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function mergeConfigValue(basis,lokal,fern){
  if(_gleich(lokal,basis)) return fern;
  if(_gleich(fern,basis)||fern===undefined) return lokal;
  const istObj=x=>x&&typeof x==='object'&&!Array.isArray(x);
  if(istObj(lokal)&&istObj(fern)){
    const b=istObj(basis)?basis:{}, out={};
    for(const k of new Set([...Object.keys(lokal),...Object.keys(fern)])){
      const v=mergeConfigValue(b[k],lokal[k],fern[k]);
      // hier gelöscht (oder dort gelöscht und hier unverändert) -> bleibt weg
      if(v!==undefined && !(lokal[k]===undefined && b[k]!==undefined)) out[k]=v;
    }
    return out;
  }
  if(Array.isArray(lokal)&&Array.isArray(fern)){
    const b=Array.isArray(basis)?basis:[], alle=[...lokal,...fern,...b];
    if(alle.every(x=>typeof x==='string')){
      const L=new Set(lokal),F=new Set(fern),B=new Set(b);
      return [...lokal.filter(x=>F.has(x)||!B.has(x)),...fern.filter(x=>!L.has(x)&&!B.has(x))];
    }
    if(alle.every(x=>istObj(x)&&x.id!==undefined&&x.children===undefined&&x.type===undefined)){
      const by=l=>new Map(l.map(x=>[x.id,x])), L=by(lokal),F=by(fern),B=by(b);
      const out=lokal.filter(x=>F.has(x.id)||!B.has(x.id)||!_gleich(x,B.get(x.id))).map(x=>F.has(x.id)?mergeConfigValue(B.get(x.id),x,F.get(x.id)):x);
      return [...out,...fern.filter(x=>!L.has(x.id)&&!B.has(x.id))];
    }
  }
  return lokal;
}
async function readRemoteConfig(){
  const data=await fhemJson(`jsonlist2 ${CFG_DEVICE}`);
  const raw=(data.Results||[])[0]?.Readings?.config?.Value;
  return raw?JSON.parse(raw.replace(/;;/g,';').replace(/\r?\n/g,'')):null;
}

// Speichervorgänge laufen nacheinander, damit sich schnelle Änderungen
// hintereinander nicht gegenseitig überholen.
let _saveQueue=Promise.resolve();
function saveConfig(){
  localStorage.setItem('fhem_cfg', JSON.stringify(currentConfig()));
  _saveQueue=_saveQueue.then(saveConfigNow);
  return _saveQueue;
}
async function saveConfigNow() {
  try {
    await ensureConfigDevice();
    const fern=await readRemoteConfig();
    let cfg=JSON.parse(JSON.stringify(currentConfig()));
    if(fern && !_gleich(fern,_cfgBasis)){
      const neu=mergeConfigValue(_cfgBasis,cfg,fern);
      if(!_gleich(neu,cfg)){ applyConfig(neu); cfg=JSON.parse(JSON.stringify(currentConfig())); }
    }
    const json=JSON.stringify(cfg);
    localStorage.setItem('fhem_cfg', json);
    // POST verwenden: kein URL-Längenlimit, JSON sicher übertragbar
    await fhemPost(`setreading ${CFG_DEVICE} config ${json.replace(/;/g,';;')}`);
    _cfgBasis=cfg;
    await fhemPost('save');
  } catch(e) {
    console.warn('FHEM-Speicherung fehlgeschlagen:', e);
    showToast('Einstellung nicht in FHEM gespeichert: '+e.message,true);
  }
}

async function fhemPost(cmd) {
  const r = await fhemRequest(()=>{
    const body = new URLSearchParams({ cmd, XHR:'1' });
    if(csrfToken) body.set('fwcsrf', csrfToken);
    return fetch(S.fhemUrl, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
  });
  return r.text();
}

async function loadConfig() {
  // Schneller Start aus localStorage
  const local = localStorage.getItem('fhem_cfg');
  if (local) {
    try { applyConfig(JSON.parse(local)); } catch{}
  }
  // Autoritativ aus FHEM laden
  try {
    const cfg = await readRemoteConfig();
    if (cfg) {
      applyConfig(cfg);
      // Basis = Stand, wie ihn diese Version selbst schreiben würde
      _cfgBasis = JSON.parse(JSON.stringify(currentConfig()));
      localStorage.setItem('fhem_cfg', JSON.stringify(cfg));
      return true;
    }
  } catch(e) { console.warn('FHEM-Konfig laden fehlgeschlagen:', e); }
  return !!local;
}

function applyConfig(cfg) {
  if (!cfg) return;
  if (Array.isArray(cfg.selectedIds)) S.selectedIds = new Set(cfg.selectedIds);
  if (Array.isArray(cfg.rooms))       S.rooms = cfg.rooms;
  if (cfg.humidityMap && typeof cfg.humidityMap==='object') S.humidityMap = cfg.humidityMap;
  if (cfg.weekprofileMap && typeof cfg.weekprofileMap==='object') S.weekprofileMap = cfg.weekprofileMap;
  if (cfg.weekdayTimerMap && typeof cfg.weekdayTimerMap==='object') S.weekdayTimerMap = cfg.weekdayTimerMap;
  if (Array.isArray(cfg.sensorDuplicates)) S.sensorDuplicates = new Set(cfg.sensorDuplicates);
  if (typeof cfg.accent==='string'){ S.accent=cfg.accent; S.accentCustom=cfg.accentCustom||S.accentCustom; applyAccent(cfg.accent,S.accentCustom); localStorage.setItem('fhem_accent',cfg.accent); if(S.accentCustom) localStorage.setItem('fhem_accent_custom',S.accentCustom); }
  if (typeof cfg.bgTheme==='string'){ S.bgTheme=cfg.bgTheme; applyBg(cfg.bgTheme); localStorage.setItem('fhem_bg',cfg.bgTheme); }
  if (typeof cfg.themeMode==='string'){ S.themeMode=cfg.themeMode; applyMode(cfg.themeMode); localStorage.setItem('fhem_theme_mode',cfg.themeMode); }
  if (typeof cfg.density==='string'){ S.density=cfg.density; applyDensity(cfg.density); localStorage.setItem('fhem_density',cfg.density); }
  if (typeof cfg.showAlleTab==='boolean') S.showAlleTab=cfg.showAlleTab;
  if (Array.isArray(cfg.homeDeviceClasses)) S.homeDeviceClasses=cfg.homeDeviceClasses;
  if (typeof cfg.aussenSensor==='string') S.aussenSensor=cfg.aussenSensor;
  if (typeof cfg.hausName==='string') S.hausName=cfg.hausName;
  if (typeof cfg.ortName==='string') S.ortName=cfg.ortName;
  if (cfg.deviceConfig && typeof cfg.deviceConfig==='object') S.deviceConfig=cfg.deviceConfig;
  if (Array.isArray(cfg.hiddenTimerProfiles)) S.hiddenTimerProfiles=cfg.hiddenTimerProfiles;
  if (Array.isArray(cfg.homePinnedDevices)) S.homePinnedDevices=cfg.homePinnedDevices;
  if (Array.isArray(cfg.adminPinnedDevices)) S.adminPinnedDevices=cfg.adminPinnedDevices;
  if (Array.isArray(cfg.deviceCategories)) S.deviceCategories=cfg.deviceCategories;
  if (cfg.deviceCategoryOverride && typeof cfg.deviceCategoryOverride==='object') S.deviceCategoryOverride=cfg.deviceCategoryOverride;
  if (cfg.sensorTabOverride && typeof cfg.sensorTabOverride==='object') S.sensorTabOverride=cfg.sensorTabOverride;
  if (cfg.heatingTabOverride && typeof cfg.heatingTabOverride==='object') S.heatingTabOverride=cfg.heatingTabOverride;
  if (Array.isArray(cfg.sensorTabOrder)) S.sensorTabOrder=cfg.sensorTabOrder;
  if (Array.isArray(cfg.heatingTabOrder)) S.heatingTabOrder=cfg.heatingTabOrder;
  if (Array.isArray(cfg.settingsLayout)) S.settingsLayout=cfg.settingsLayout;
  if (Array.isArray(cfg.adminLayout)) S.adminLayout=cfg.adminLayout;
  if (typeof cfg.adminLayoutVersion==='number') S.adminLayoutVersion=cfg.adminLayoutVersion;
}

function saveRooms()    { saveConfig(); }
function saveSelected() { saveConfig(); }

// ── FHEM API ─────────────────────────────────────────────

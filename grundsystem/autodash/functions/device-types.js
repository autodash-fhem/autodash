function isSensorLikeType(type){
  if(type==='sensor') return true;
  const def=deviceTypes.find(t=>t.type===type);
  return def?.category==='sensor';
}
function isThermostatLikeType(type){
  if(type==='thermostat') return true;
  const def=deviceTypes.find(t=>t.type===type);
  return def?.category==='thermostat';
}
// resolve() fragt zuerst das aktive Iconpack; kennt es den Schlüssel nicht
// (z.B. ein neuer, per Modul hinzugefügter Gerätetyp), greift der vom
// Gerätetyp-Modul selbst mitgelieferte "icon"-Fallback, zuletzt ein
// generisches Icon. So funktionieren neue Gerätetypen sofort, auch ohne
// dass das Iconpack sie kennt.
const Icons = { resolve(key,fallback){
  const pack = iconPacks[S.iconPack] || iconPacks.tabler;
  return (pack && pack.resolve(key)) || fallback || 'ti-device-unknown';
}};
FHEM.Icons = Icons;
// Eingebautes Iconpack: die bisherigen ti-*-Klassen 1:1 als "Standardpack".
// Neue Iconpacks können denselben Schlüssel (Gerätetyp-Namen) auf andere
// Icon-Quellen (andere Fonts, SVGs) ummünzen, ohne dass Geräteklassen- oder
// Screen-Module etwas davon merken.
FHEM.registerIconPack({
  id:'tabler',
  resolve(key){
    const map={thermostat:'ti-temperature',shutter:'ti-layout-sidebar',switch:'ti-toggle-left',
      light:'ti-bulb',sensor:'ti-chart-line',presence:'ti-walk',generic:'ti-device-unknown'};
    return map[key];
  }
});

// Namen-Muster für dummy-Gruppen-Devices (Sonderfälle, die mehrere
// Typen betreffen und daher bewusst im Kern bleiben, nicht in einem
// einzelnen Geräteklassen-Modul – siehe MIGRATION.md)
const SHUTTER_NAME_RE = /rollo|jalousie|shutter|blind|rolladen|rollladen/i;
const THERMO_NAME_RE  = /thermostat|heizung|heiz|ventil|valve|heizkörper|^thv\./i;

// HomeMatic: Was ein Gerät ist, steht im Attribut subType, bei mehreren Kanälen nur am
// Hauptgerät. Der Modultyp ist immer derselbe (CUL_HM).
const HM_TYPEN={pushButton:'button',remote:'button',swi:'button',singleButton:'button',blindActuator:'shutter',blindActuatorSol:'shutter',switch:'switch',powerMeter:'switch',dimmer:'light',rgb:'light',thermostat:'thermostat',
  THSensor:'sensor',threeStateSensor:'sensor',motionDetector:'sensor',smokeDetector:'sensor',powerSensor:'sensor',senBright:'sensor',sensRain:'sensor',sensor:'sensor',tipTronic:'sensor'};
function hmTyp(d){
  if(d.Internals?.TYPE!=='CUL_HM') return '';
  const g=S.allDevices.find(x=>x.Internals?.NAME===d.Internals.device), st=g?.Attributes?.subType||d.Attributes?.subType;
  return st?HM_TYPEN[st]||'':/^HM-(PB|RC|SwI)-/i.test(d.Attributes?.model||'')?'button':'';
}
function detectNaturalType(d){
  // Von Hand gewählt (Geräte-Assistent), geht vor jeder Erkennung
  const eigen=d.Attributes?.autodashTyp && deviceTypes.find(t=>t.type===d.Attributes.autodashTyp);
  if(eigen) return eigen;
  const hm=hmTyp(d), hmDef=hm&&deviceTypes.find(t=>t.type===hm);
  // Taster vor der Suche im Namen: "Rollo.Taster" ist kein Rollladen
  if(hm==='button'&&hmDef) return hmDef;
  const type = d.Internals?.TYPE || '';
  const name = d.Internals?.NAME || '';
  const subtype = d.Internals?.SUBTYPE || '';
  const model = d.Internals?.MODEL || '';
  // MAX-Geräte: HeatingThermostat, WallMountedThermostat → Thermostat
  if(type==='MAX'){
    if(/ShutterContact|WindowSensor/i.test(subtype)) return deviceTypes.find(t=>t.type==='sensor')||FALLBACK_TYPE;
    return deviceTypes.find(t=>t.type==='thermostat')||FALLBACK_TYPE;
  }
  // Shelly-Modul (FHEM-Modultyp "Shelly"): wird sowohl für normale
  // Relais-Schalter als auch für Rollladen-Antriebe im "Roller"-Modus
  // verwendet — der Modultyp allein unterscheidet das nicht. Rollladen-
  // Shellys haben eine eventMap mit Rollladen-Begriffen (Hoch/Runter/my/
  // open/closed), normale Schalter nicht.
  if(type==='Shelly'){
    const eventMap = d.Attributes?.eventMap || '';
    if(/hoch|runter|\bmy\b|open|closed/i.test(eventMap)) return deviceTypes.find(t=>t.type==='shutter')||FALLBACK_TYPE;
    return deviceTypes.find(t=>t.type==='switch')||FALLBACK_TYPE;
  }
  // Dummy-Devices und MQTT2: Typ allein reicht nicht, Name entscheidet
  if(/^(dummy|MQTT2_DEVICE)$/.test(type)){
    if(SHUTTER_NAME_RE.test(name)) return deviceTypes.find(t=>t.type==='shutter')||FALLBACK_TYPE;
    if(THERMO_NAME_RE.test(name))  return deviceTypes.find(t=>t.type==='thermostat')||FALLBACK_TYPE;
  }
  // 1. Durchgang: nur anhand des echten FHEM-Modultyps/Modells/Subtyps
  // erkennen — OHNE Gerätename. Verhindert, dass z.B. ein Shelly-Schalter
  // nur wegen "Heizung" im Namen (z.B. weil er eine Heizungspumpe
  // schaltet) fälschlich als Thermostat/Heizungsventil erkannt wird.
  const hayNoName = type + ' ' + model + ' ' + subtype;
  for(const t of deviceTypes) if(t.matchFn(hayNoName)) return t;
  // 2. Durchgang: Fallback inkl. Gerätename, nur falls TYPE/MODEL/SUBTYPE
  // allein zu keinem Treffer geführt haben.
  const hay = hayNoName + ' ' + name;
  for(const t of deviceTypes) if(t.matchFn(hay)) return t;
  if(hmDef) return hmDef;
  if(type==='MQTT2_DEVICE' && !d.Attributes?.autodashBlu && d.Internals?.DEF && Object.keys(d.Readings||{}).some(k=>/bthomesensor_\d+_value/.test(k))) return deviceTypes.find(t=>t.type==='gateway')||FALLBACK_TYPE;
  // 3. Durchgang: WLAN-Geräte heißen oft nur nach ihrer Kennung (shellyhtg3_…).
  // Dann zählt, was sie messen.
  if(/^(MQTT2_DEVICE|MQTT_DEVICE|Shelly)$/.test(type) && (hasTemperatureReading(d)||hasHumidityReading(d))) return deviceTypes.find(t=>t.type==='sensor')||FALLBACK_TYPE;
  return FALLBACK_TYPE;
}
const FALLBACK_TYPE = {type:'generic',icon:'ti-device-unknown',label:'Gerät'};

// Manuelle, benutzerdefinierte Kategorien (S.deviceCategories) können die
// automatische Erkennung für Gruppierung/Beschriftung überschreiben — die
// eigentliche Kartendarstellung (renderCard) bleibt aber die des natürlich
// erkannten Typs (ein Rubicson-Sensor in der Kategorie "Außensensoren"
// zeigt weiterhin eine Sensor-Karte, keine leere/generische Karte).
function detectType(d){
  const name=d.Internals?.NAME||'';
  const natural=detectNaturalType(d);
  const catId=S.deviceCategoryOverride?.[name];
  if(catId){
    const cat=(S.deviceCategories||[]).find(c=>c.id===catId);
    if(cat){
      return {...natural, type:'cat:'+cat.id, label:cat.name, icon:cat.icon||natural.icon, order:cat.order??50, renderCard:natural.renderCard};
    }
  }
  return natural;
}

function typeIcon(t){
  if(t && t.startsWith('cat:')){
    const cat=(S.deviceCategories||[]).find(c=>'cat:'+c.id===t);
    return cat?.icon || 'ti-tag';
  }
  return Icons.resolve(t,deviceTypes.find(x=>x.type===t)?.icon);
}
const EXCLUDED_TYPES=['FHEMWEB','Global','autocreate','FileLog','eventTypes','configDB','GEOFANCY','telnet','RESIDENTS','MQTT2_SERVER','MQTT_BRIDGE','JsonList2','RPI_GPIO','Modbus'];

// ── State ────────────────────────────────────────────────

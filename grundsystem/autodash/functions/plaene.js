// Heiz- und Rollladenpläne lesen. Den Editor dazu bringt die Funktion "Zeitpläne" mit;
// gelesen werden die Pläne auch von anderen Funktionen, deshalb liegt das hier.

const WP_DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

// Findet zu einem Thermostat/Ventil das zugehörige weekprofile-Gerät
function weekprofileFor(thvName){
  const mapped=S.weekprofileMap?.[thvName];
  if(mapped && S.allDevices.some(d=>d.Internals?.NAME===mapped)) return mapped;
  const room=thvName.replace(/^(thv|ventil)\.?/i,'').trim();
  if(room){
    const exact=S.allDevices.find(d=>d.Internals?.TYPE==='weekprofile' && d.Internals?.NAME==='Wochenprofil.'+room);
    if(exact) return exact.Internals.NAME;
    const fuzzy=S.allDevices.find(d=>d.Internals?.TYPE==='weekprofile' && new RegExp(room,'i').test(d.Internals?.NAME||''));
    if(fuzzy) return fuzzy.Internals.NAME;
  }
  return null;
}
function allWeekprofileDevices(){
  return S.allDevices.filter(d=>d.Internals?.TYPE==='weekprofile').map(d=>d.Internals.NAME);
}

// Virtuelle Ventile (dummy mit SOLL/IST) brauchen einen WeekdayTimer als Brücke
// zwischen weekprofile und "setreading ... SOLL", da weekprofile solche Geräte
// nicht nativ unterstützt (nur MAX/HomeMatic)
function isVirtualThermo(thvName){
  const st=S.deviceStates?.[thvName]||{};
  if(st.SOLL!==undefined||st.IST!==undefined) return true;
  const dev=S.allDevices.find(d=>d.Internals?.NAME===thvName);
  const r=dev?.Readings||{};
  return r.SOLL!==undefined||r.IST!==undefined;
}
function weekdayTimerFor(thvName){
  const mapped=S.weekdayTimerMap?.[thvName];
  if(mapped && S.allDevices.some(d=>d.Internals?.NAME===mapped)) return mapped;
  const room=thvName.replace(/^(thv|ventil)\.?/i,'').trim();
  if(room){
    const heatingWdt=S.allDevices.filter(d=>d.Internals?.TYPE==='WeekdayTimer' && (d.Attributes?.room==='Heizung' || /^wdt\./i.test(d.Internals?.NAME||'')));
    const exact=heatingWdt.find(d=>d.Internals?.NAME==='WDT.'+room);
    if(exact) return exact.Internals.NAME;
    const fuzzy=heatingWdt.find(d=>new RegExp(room,'i').test(d.Internals?.NAME||''));
    if(fuzzy) return fuzzy.Internals.NAME;
  }
  return null;
}
function allWeekdayTimerDevices(){
  // Nur Heizungs-WeekdayTimer zeigen, keine Rolladen-/Lichtsteuerungs-Timer,
  // die ebenfalls vom Typ WeekdayTimer sind. Unsere selbst angelegten Geräte
  // haben immer attr room=Heizung bzw. den Namen "WDT.<Raum>".
  return S.allDevices.filter(d=>{
    if(d.Internals?.TYPE!=='WeekdayTimer') return false;
    const room=d.Attributes?.room||'';
    const name=d.Internals?.NAME||'';
    return room==='Heizung' || /^wdt\./i.test(name);
  }).map(d=>d.Internals.NAME);
}

// ── Rolladen-Zeitpläne (WeekdayTimer für Rollläden) ───────
// Erkennt WeekdayTimer-Geräte, deren Zielgerät ein Rollladen ist (oder ein
// Rollladen-Gruppen-Dummy ohne eigene Karte), unabhängig vom Gerätenamen.
function shutterWeekdayTimers(){
  return S.allDevices.filter(d=>{
    if(d.Internals?.TYPE!=='WeekdayTimer') return false;
    const def=d.Internals?.DEF||'';
    const target=(def.trim().split(/\s+/)[0]||'');
    if(!target) return false;
    const targetDev=S.allDevices.find(x=>x.Internals?.NAME===target);
    if(targetDev) return detectType(targetDev).type==='shutter';
    return SHUTTER_NAME_RE.test(target);
  });
}
// DEF-Format: "<Zielgerät> <Sprache> <Wochentage>|<Zeit>|<Aktion> [weitere Segmente...]"
function parseWeekdayTimerDef(def){
  const parts=(def||'').trim().split(/\s+/);
  const target=parts[0]||'';
  const lang=parts[1]||'de';
  const segs=parts.slice(2).map(s=>{
    const bits=s.split('|');
    return {weekdays:bits[0]||'', time:bits[1]||'', action:bits.slice(2).join('|')||''};
  });
  if(segs.length===0) segs.push({weekdays:'',time:'',action:''});
  return {target,lang,segs};
}
function serializeWeekdayTimerDef(target,lang,segs){
  return target+' '+lang+' '+segs.map(s=>`${s.weekdays}|${s.time}|${s.action}`).join(' ');
}
const WT_DAYS=[['1','Mo'],['2','Di'],['3','Mi'],['4','Do'],['5','Fr'],['6','Sa'],['0','So']];
const WT_ACTION_LABELS={Hoch:'Auf',Runter:'Zu',my:'Stopp'};
function astroDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Astro');
}

// Fallback für virtuelle Ventile: Das weekprofile-Begleitgerät kann "leer"
// sein (z.B. weil es neu angelegt wurde, nachdem die Werte schon einmal an
// den WeekdayTimer übertragen wurden), obwohl der WeekdayTimer selbst noch
// den zuletzt aktiven, echten Zeitplan intern vorhält (Internal
// "weekprofiles" → PROFILE_JSON, nur per "list", nicht per jsonlist2
// sichtbar). Dieser Fallback liest genau das aus.
async function loadWeekdayTimerFallbackData(dev=S.wp.dev,timer=S.wp.isVirtual&&S.wp.sendTarget){
  if(!timer) return null;
  try{
    // jsonlist2 liefert das "weekprofiles"-Internal des WeekdayTimer nicht
    // mit (von FHEM aus der JSON-Serialisierung ausgeschlossen), obwohl der
    // klassische "list"-Befehl es zeigt. Daher hier Klartext-Parsing statt
    // jsonlist2. Der Block wird gezielt auf den Namen unseres weekprofile-
    // Geräts (S.wp.dev) eingegrenzt, falls der WeekdayTimer mit mehreren
    // weekprofile-Geräten verknüpft ist.
    const raw=await fhemGet('list '+timer);
    const devEsc=dev.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const blockRe=new RegExp(devEsc+'\\s*:\\s*\\n(?:.*\\n){0,8}?\\s*PROFILE_JSON\\s+(\\{[^\\n]*\\})');
    let m=raw.match(blockRe);
    if(!m){
      // Fallback des Fallbacks: falls die Eingrenzung auf den Gerätenamen
      // nicht greift (z.B. andere Einrückung/Reihenfolge als erwartet),
      // irgendein PROFILE_JSON im Dokument nehmen statt komplett aufzugeben.
      m=raw.match(/PROFILE_JSON\s+(\{[^\n]*\})/);
    }
    if(!m) return null;
    const parsed=JSON.parse(m[1]);
    return (parsed && typeof parsed==='object' && !Array.isArray(parsed) && Object.keys(parsed).length>0) ? parsed : null;
  }catch{
    return null;
  }
}
// Zeitplan direkt auf der Seite eines Geräts, mit Umschalter Normal | Ferien.
// Den Ferienteil liefert die Funktion Ferienplaner über FHEM.on('geraet.ferien',
// (name,typ)=>({gilt, bis, pausiert:[Zeitpläne], html})).
const GP={an:'',dev:'',plan:{},holt:{}};
const gpTag=()=>String(new Date().getDay());
// Heizplan: MAX-Ventile melden ihn selbst, sonst steht er im Wochenprofil
function gpPlanHolen(key,dev,profil,timer){
  if(GP.holt[key]||GP.plan[key]) return; GP.holt[key]=true;
  (async()=>{ let p=null; try{ const t=profil&&(await fhemGet(`get ${dev} profile_data ${profil}`)).trim(); if(t) p=JSON.parse(t); }catch{} if(!(p&&p.Mon)&&timer) p=await loadWeekdayTimerFallbackData(dev,timer); GP.plan[key]=p&&p.Mon?p:{leer:true}; delete GP.holt[key]; if(S.screen==='verwaltung'&&GV.v==='geraet') renderVerwaltung(); })();
}
function gpHeizBild(p){
  const tag=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][+gpTag()], d=p?.[tag]; if(!d) return '';
  // FHEM speichert zu jeder Temperatur das Ende, gezeichnet wird der Beginn
  return bStufen(d.time.map((t,i)=>[i?bStd(d.time[i-1]):0,parseFloat(d.temp[i])]).filter(x=>x[0]<23.9));
}
// Wochenplan, wie ihn ein MAX-Ventil selbst meldet
function maxPlan(d,tag){
  const nr=['Sat','Sun','Mon','Tue','Wed','Thu','Fri'].indexOf(tag), r=d.Readings||{}, z=r[`weekprofile-${nr}-${tag}-time`]?.Value, g=r[`weekprofile-${nr}-${tag}-temp`]?.Value;
  if(!z||!g) return [];
  const T=g.split('/').map(parseFloat); return z.split('/').map((x,i)=>[bStd(x.trim()),T[i]]).filter(x=>x[0]!==null&&!isNaN(x[1])&&(x[0]<23.9||!x[0])); // ohne die technische Schaltzeit 23:55
}

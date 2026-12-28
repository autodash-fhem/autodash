// Screen-Modul: Geräte-Assistent. Findet neue FHEM-Geräte, führt durch das
// Einrichten (Typ, Name, Raum) und hilft, wenn etwas nicht klappt.
//
// Bekannte Geräte stehen im Reading "bekannteGeraete" von AutoDash_Config, nicht
// in der Konfiguration: Dort würde ein noch offenes altes AutoDash sie löschen.
// Der von Hand gewählte Typ steht am Gerät selbst, im Attribut autodashTyp.
const GA={v:'start',neu:[],bekannt:null,suche:'',spaeter:'',
  // Weitere Seiten (geraete-funk.js): Funktion -> [Titel, Untertitel, HTML, Zurück-Befehl]
  seiten:{},geholt:new Set()};
const GA_HILF=/^(notify|at|DOIF|dummy|weekprofile|WeekdayTimer|structure|sequence|watchdog|readingsGroup|readingsProxy|SVG|FileLog|DbLog|HTTPSRV|allowed|CUL|CUL_MAX|TCM|ZWDongle|SIGNALduino|HUEBridge|HMCCU|HMUARTLGW|HMLAN|VCCU|DWD_OpenData|Astro|holiday|weblink|cmdalias|logProxy|monitoring|MQTT2_CLIENT|FHEMAPP|Dashboard|MSGMail|HTTPMOD|FRITZBOX|FBAHAHTTP|FBAHA|XmlList|DOIFtools|RandomTimer|THRESHOLD|PID20|Heating_Control|average|statistics)$/;
const GA_ECHT=/^(MQTT2_DEVICE|Shelly|CUL_HM|MAX|EnOcean|ZWave|HUEDevice|tradfri|IT|SOMFY|CUL_TCM97001|SD_WS\d*|SD_UT|SD_RSL|LaCrosse|HMCCUDEV|HMCCUCHN|FBDECT|DUOFERN|CUL_WS|CUL_EM|Hideki|OREGON|ESPEasy|XiaomiFlowerSens|FS20|FHT)$/;
const GA_TYPEN=[['switch','Schalter'],['light','Licht'],['shutter','Rollladen'],['thermostat','Heizung'],['sensor','Sensor'],['button','Taster']];
const E=escapeHtml;
const gaDev=n=>S.allDevices.find(d=>d.Internals?.NAME===n);
const gaPerl=c=>fhemPost(c.replace(/;/g,';;')).then(t=>t.trim());
async function gaOk(cmd){ const a=(await fhemPost(cmd.replace(/;/g,';;'))).trim(); if(a&&!/^Wrote configuration/.test(a)) throw new Error(a.replace(/<[^>]+>/g,' ').slice(0,300)); }
// Ohne eigenen Namen sagt bei Funkgeräten das Modell mehr als die Adresse
const GA_MAX={HeatingThermostat:'MAX!-Thermostat',HeatingThermostatPlus:'MAX!-Thermostat',WallMountedThermostat:'MAX!-Wandthermostat',ShutterContact:'MAX!-Fensterkontakt',PushButton:'MAX!-Taster'};
const gaTitel=d=>d.Attributes?.alias||(d.Internals.TYPE==='CUL_HM'&&/^(HM|CUL_HM)_[0-9A-F]{6}$/i.test(d.Internals.NAME)&&!/^unknown/i.test(d.Attributes?.model||'unknown')?d.Attributes.model:'')||(d.Internals.TYPE==='MAX'?GA_MAX[(d.Internals.DEF||'').split(' ')[0]]:'')||(d.Internals.TYPE==='SOMFY'?'Somfy-Rollladen':'')||(d.Internals.TYPE==='IT'&&/^(IT_|Steckdose_)/.test(d.Internals.NAME)?'Funksteckdose':'')||d.Internals.NAME.replace(/^MQTT2_/,'').replace(/_/g,' ');
function gaRelevant(d){
  const t=d.Internals?.TYPE||'', m=d.Attributes?.model||'';
  if(GA_HILF.test(t)||EXCLUDED_TYPES.includes(t)||d.Attributes?.ignore==='1') return false;
  if(/^(VIRTUAL|ACTIONDETECTOR|CCU-FHEM)$/.test(m)||/bridge/i.test(m)) return false;
  if(detectNaturalType(d).type==='gateway') return false;
  if(t==='CUL_HM') return gaHmPasst(d);
  return GA_ECHT.test(t)||detectNaturalType(d).type!=='generic';
}
// HomeMatic-Geräte mit mehreren Kanälen sind in FHEM mehrere Einträge. Bedient werden
// bei Aktoren und Thermostaten die Kanäle, bei Tastern und Sensoren das Gerät selbst.
function gaHmPasst(d){
  const kanal=(d.Internals.DEF||'').trim().length===8, g=kanal?gaDev(d.Internals.device)||d:d, st=g.Attributes?.subType||'';
  const mehrere=Object.keys(g.Internals).some(k=>/^channel_/.test(k)), aktor=/^(switch|blindActuator|dimmer|thermostat|powerMeter)$/.test(st);
  if(!kanal) return !(mehrere&&aktor);
  return st==='thermostat'?/_(Clima|Climate|ClimRT_tr|ThermostatControl)$/.test(d.Internals.NAME):aktor&&!/_V_/.test(d.Internals.NAME);
}
function gaVorschlag(d){
  if(d.Internals?.TYPE!=='CUL_HM') return '';
  const st=(gaDev(d.Internals.device)||d).Attributes?.subType||d.Attributes?.subType; return st?HM_TYPEN[st]||'sensor':'';
}

// ── Neue Geräte finden ───────────────────────────────────
async function gaBekanntLesen(){
  const c=(await fhemJson('jsonlist2 '+CFG_DEVICE)).Results?.[0], v=c?.Readings?.bekannteGeraete?.Value;
  return v===undefined?null:new Set(v.split(' ').filter(Boolean));
}
async function gaMerken(namen){
  await ensureConfigDevice();
  const b=await gaBekanntLesen()||new Set(); namen.forEach(n=>b.add(n)); GA.bekannt=b;
  await gaOk(`setreading ${CFG_DEVICE} bekannteGeraete ${[...b].join(' ')||'-'}`); await fhemPost('save');
}
let gaLaeuft=false;
// Holt nur Namen und Typen; Einzelheiten nur für Geräte, die noch niemand kennt
async function gaPruefen(){
  if(gaLaeuft||!S.fhemUrl) return false; gaLaeuft=true;
  try{
    const alle=(await gaPerl('{join(" ",map{$_.":".$defs{$_}{TYPE}} grep{!$defs{$_}{TEMPORARY}} sort keys %defs)}')).split(' ').map(x=>x.split(':'));
    if(!alle.some(x=>x[1]==='Global')) return false;
    const echt=alle.filter(([,t])=>!GA_HILF.test(t)&&!EXCLUDED_TYPES.includes(t)).map(x=>x[0]);
    if(!GA.bekannt){
      GA.bekannt=await gaBekanntLesen();
      if(!GA.bekannt){
        // Erster Lauf in einem eingerichteten Dashboard: alles Vorhandene gilt als bekannt
        if(S.selectedIds.size) await gaMerken(echt); else GA.bekannt=new Set();
      }
    }
    const da=new Set(alle.map(x=>x[0]));
    const fremd=echt.filter(n=>!GA.bekannt.has(n)&&!S.selectedIds.has(n));
    // Uninteressante Fremde nicht jede Minute neu holen, nur solange der Assistent offen ist
    const holen=S.screen==='geraete'?fremd:fremd.filter(n=>!GA.geholt.has(n));
    if(holen.length) await gaNachladen(holen); fremd.forEach(n=>GA.geholt.add(n));
    const neu=fremd.filter(n=>{ const d=gaDev(n); return d&&gaRelevant(d); });
    const anders=neu.join()!==GA.neu.join(); GA.neu=neu.filter(n=>da.has(n));
    return anders;
  }catch(e){ console.warn('Geräte-Suche:',e); return false; }
  finally{ gaLaeuft=false; }
}
async function gaNachladen(namen){
  const r=(await fhemJson('jsonlist2 '+namen.join(','))).Results||[];
  const n=new Set(r.map(d=>d.Internals?.NAME));
  S.allDevices=[...S.allDevices.filter(d=>!n.has(d.Internals?.NAME)),...r];
  r.forEach(d=>{ const x={}; Object.entries(d.Readings||{}).forEach(([k,v])=>{ x[k]=v.Value; }); if(d.Internals?.STATE) x.state=d.Internals.STATE; S.deviceStates[d.Internals.NAME]=x; });
}
setInterval(async()=>{
  const hier=S.screen==='geraete'&&(GA.v==='start');
  GA.takt=(GA.takt||0)+1;
  if(document.hidden||!(hier||(S.screen==='dash'&&GA.takt%15===1))) return;
  if(!await gaPruefen()) return;
  if(S.screen==='dash') renderDash();
  else if(S.screen==='geraete'&&GA.v==='start'&&document.activeElement?.id!=='ga-suche') renderGeraete();
},4000);

// Hinweis auf der Startseite
FHEM.on('start.hinweis',()=>{
  const n=GA.neu; if(!n.length||GA.spaeter===n.join()) return;
  const t=n.map(x=>gaDev(x)).filter(Boolean).map(gaTitel);
  return `<div class="ga-hinweis"><div><b>${n.length===1?'Neues Gerät gefunden':n.length+' neue Geräte gefunden'}</b><span>${E(t.length>2?t.slice(0,2).join(', ')+` und ${t.length-2} ${t.length===3?'weiteres':'weitere'}`:t.join(' und '))} ${n.length===1?'hat':'haben'} sich gemeldet.</span></div>
    <div class="ga-reihe"><button class="ga-hell" onclick="${AL.offen.length?'alOffen()':n.length===1?`gaOeffnen('${n[0]}')`:"gaZeige('start')"}">Einrichten</button><button class="ga-leer" onclick="gaSpaeter()">Später</button></div></div>`;
});
function gaSpaeter(){ GA.spaeter=GA.neu.join(); renderDash(); }

// ── Vorlagen für WLAN-Geräte ─────────────────────────────
// Kennung aus Client-Name und Themen -> passende FHEM-Vorlage(n)
const GA_MODELLE=[
  [/shellyplus2pm|shellypro2pm|shelly2pmg/,'Shelly Plus 2PM',[['Rollladen','shellyPlus_2pm_roller_invert_0','shutter'],['Zwei Schalter','shellyPlus_2pm_split','switch']]],
  [/shellypro4pm/,'Shelly Pro 4PM',[['Schalter','shellypro4pm','switch']]],
  [/shellyplusi4/,'Shelly Plus i4',[['Taster','shellyPlus_i4','button']]],
  [/shellyplus1pm|shellyplusplug/,'Shelly Plus 1PM',[['Schalter','shellyPlus_1pm','switch']]],
  [/shellyplus1|shellypro1|shelly1(pm)?(mini)?g\d|shelly1pmmini|shellyplugsg/,'Shelly 1',[['Schalter','shellyPlus_1','switch']]],
  [/shellyswitch25/,'Shelly 2.5',[['Rollladen','shelly25_roller_invert_0','shutter'],['Zwei Schalter','shelly25_split','switch']]],
  [/shellyswitch/,'Shelly 2',[['Rollladen','shelly2_roller','shutter'],['Zwei Schalter','shelly2_split','switch']]],
  [/shelly4pro/,'Shelly 4 Pro',[['Vier Schalter','shelly4pro_split','switch']]],
  [/shellyplug/,'Shelly Plug',[['Schalter','shellyplug','switch']]],
  [/shelly1(pm|l)/,'Shelly 1PM',[['Schalter','shelly1_w_energy_measuring','switch']]],
  [/shelly1/,'Shelly 1',[['Schalter','shelly1','switch']]],
  [/shellybulbduo/,'Shelly Duo',[['Licht','shellyduo','light']]],
  [/shellybulb/,'Shelly Bulb',[['Licht','shellybulb','light']]],
  [/shellydimmer/,'Shelly Dimmer',[['Licht','shellydimmer','light']]],
  // Ab Gen 2 liest FHEM alle Werte ohne Vorlage, es fehlt nur der Typ
  [/shellyplusht|shellyhtg\d/,'Shelly H&T',[['Sensor','','sensor']]],
  [/shellyht[-_]/,'Shelly H&T',[['Sensor','shellyht','sensor']]],
  [/shellyflood/,'Shelly Flood',[['Sensor','shellyflood','sensor']]],
  [/shellygas/,'Shelly Gas',[['Sensor','shellygas','sensor']]],
  [/shellydw/,'Shelly Door/Window',[['Sensor','shellydw','sensor']]],
  [/shellymotion/,'Shelly Motion',[['Sensor','shellymotion','sensor']]],
  [/shellytrv/,'Shelly TRV',[['Heizung','shelly_TRV','thermostat']]],
  [/shellyem3/,'Shelly 3EM',[['Stromzähler','shelly3em','sensor']]]
];
function gaModell(d){
  if(d.Internals?.TYPE!=='MQTT2_DEVICE'||d.Attributes?.autodashBlu) return null;
  const rl=d.Attributes?.readingList||'', id=(d.Internals.DEF||d.Internals.CID||'')+' '+d.Internals.NAME+' '+rl, r=d.Readings||{};
  if(/\b(tele|stat|cmnd)\//.test(rl)){
    const k=Object.keys(r).filter(x=>/^POWER\d+$/i.test(x)).length;
    return {titel:'Tasmota-Gerät',wahl:Object.keys(r).some(x=>/^Shutter1/i.test(x))?[['Rollladen','tasmota_2ch_shutter_invert_1','shutter']]:k===2?[['Zwei Schalter','tasmota_2channel_split','switch']]:k===4?[['Vier Schalter','tasmota_4channel_split','switch']]:[['Schalter','tasmota_basic','switch']]};
  }
  const m=GA_MODELLE.find(x=>x[0].test(id.toLowerCase())); if(!m) return null;
  // Neuere Shellys: Das Thema, unter dem sie senden, braucht die Vorlage als Angabe
  const thema=/^shellyPlus|^shellypro/.test(m[2][0][1])?(/(?:^|[:\n])([\w-]+)\/(?:online|status|events)/.exec(rl)||[])[1]:'';
  return {titel:m[1],wahl:m[2],thema};
}
async function gaVorlage(name,vorlage,thema){
  // Die Shelly-Vorlagen lesen den Gerätenamen aus der ersten Zeile mit "shellies/".
  // Steht dort die allgemeine Anmeldung, finden sie ihn nicht; die Vorlage trägt sie selbst wieder ein.
  const rl=gaDev(name)?.Attributes?.readingList||'', ohne=rl.split('\n').filter(z=>!/shellies\/announce:/.test(z)).join('\n');
  if(/shellies\//.test(ohne)&&ohne!==rl) await gaOk(`attr ${name} readingList ${ohne}`);
  await gaOk(`set ${name} attrTemplate ${vorlage}${thema&&/^shellyPlus_(1$|2pm)/.test(vorlage)?' DEV_TPC='+thema:''}`);
  await gaNachladen([name]);
}

// ── Einrichten ───────────────────────────────────────────
async function gaOeffnen(name){
  GA.v='einrichten'; GA.dev=name; GA.fehler=''; GA.typWahl=false; GA.laden=true; GA.wahl=null; GA.vorlagen=null; GA.raum=''; GA.name='';
  if(S.screen!=='geraete') goScreen('geraete'); else renderGeraete();
  try{ await gaNachladen([name]); }catch(e){ GA.fehler=e.message; }
  const d=gaDev(name); if(!d){ GA.laden=false; GA.fehler=GA.fehler||'Das Gerät gibt es in FHEM nicht mehr.'; renderGeraete(); return; }
  GA.modell=gaModell(d); GA.name=d.Attributes?.alias||''; GA.raum=S.rooms.find(r=>r.deviceIds.includes(name))?.id||'';
  const v=gaVorschlag(d); if(v&&!d.Attributes?.autodashTyp) try{ await gaTypSetzen(v); }catch(e){ GA.fehler=e.message; }
  GA.unbekannt=detectNaturalType(gaDev(name)).type==='generic';
  const fertig=d.Attributes?.setList||d.Attributes?.attrTemplateVersion||d.Readings?.attrTemplateVersion;
  if(GA.modell&&!fertig) await gaWaehlen(0); else{ GA.laden=false; renderGeraete(); }
}
async function gaWaehlen(i){
  const w=GA.modell.wahl[i]; GA.wahl=i; GA.laden=true; GA.fehler=''; renderGeraete();
  try{ if(w[1]) await gaVorlage(GA.dev,w[1],GA.modell.thema); await gaTypSetzen(w[2]); }
  catch(e){ GA.fehler='FHEM konnte die Vorlage nicht anwenden: '+e.message; }
  GA.laden=false; renderGeraete();
}
async function gaTypSetzen(t){
  const d=gaDev(GA.dev); if(!d||detectNaturalType(d).type===t) return;
  await gaPerl('{addToAttrList("autodashTyp")}');
  await gaOk(`attr ${GA.dev} autodashTyp ${t}`); await gaNachladen([GA.dev]);
}
async function gaTyp(t){ try{ await gaTypSetzen(t); GA.fehler=''; }catch(e){ GA.fehler=e.message; } renderGeraete(); }
async function gaRichtung(){
  const w=GA.modell.wahl[GA.wahl], neu=/invert_0$/.test(w[1])?w[1].replace(/0$/,'1'):w[1].replace(/1$/,'0');
  GA.modell={...GA.modell,wahl:GA.modell.wahl.map((x,i)=>i===GA.wahl?[x[0],neu,x[2]]:x)}; await gaWaehlen(GA.wahl); showToast('Richtung getauscht, bitte noch einmal testen');
}
async function gaTest(cmd){ try{ await gaOk(`set ${GA.dev} ${cmd}`); }catch(e){ showToast(e.message,true); } }
function gaRaum(id){
  if(id==='+'){
    const n=(prompt('Name des Raums:','')||'').trim(); if(!n) return;
    const da=S.rooms.find(r=>r.name.trim().toLowerCase()===n.toLowerCase());
    if(!da){ id='r'+Date.now(); S.rooms.push({id,name:n,deviceIds:[]}); saveRooms(); }else id=da.id;
  }
  GA.raum=GA.raum===id?'':id; renderGeraete();
}
async function gaSpeichern(){
  const n=GA.dev, name=GA.name.replace(/\s+/g,' ').trim(); GA.laden=true; renderGeraete();
  try{
    if(name) await gaOk(`attr ${n} alias ${name}`);
    await gaNachladen([n]);
    S.selectedIds.add(n);
    S.rooms.forEach(r=>{ r.deviceIds=r.deviceIds.filter(x=>x!==n); if(r.id===GA.raum) r.deviceIds.push(n); });
    saveSelected();
    // Bei HomeMatic gehören alle Kanäle desselben Geräts dazu
    const def=(gaDev(n)?.Internals?.TYPE==='CUL_HM'&&gaDev(n).Internals.DEF||'').slice(0,6);
    await gaMerken([n,...(def?S.allDevices.filter(x=>x.Internals?.TYPE==='CUL_HM'&&(x.Internals.DEF||'').startsWith(def)&&!gaRelevant(x)).map(x=>x.Internals.NAME):[])]); GA.neu=GA.neu.filter(x=>x!==n);
    GA.angebote=[]; GA.v='fertig'; GA.laden=false; renderGeraete();
    await gaPruefen(); GA.angebote=(await gaAngebote()).filter(a=>a.passt&&!a.da&&a.geraete.includes(detectNaturalType(gaDev(n)).type)&&!gaAbgelehnt().includes(a.id));
    if(S.screen==='geraete'&&GA.v==='fertig') renderGeraete();
  }catch(e){ GA.laden=false; GA.fehler='Nicht gespeichert: '+e.message; renderGeraete(); }
}
async function gaIgnorieren(){
  try{ await gaMerken([GA.dev]); GA.neu=GA.neu.filter(x=>x!==GA.dev); gaZeige('start'); }catch(e){ showToast(e.message,true); }
}

// ── Funktionen passend zu den Geräten ────────────────────
// Verfügbare Module: aus dem Katalog im Internet, ersatzweise beigelegt (functions/quelle.js)
const gaAbgelehnt=()=>{ try{ return JSON.parse(localStorage.getItem('autodash_abgelehnt')||'[]'); }catch{ return []; } };
async function gaAngebote(neu){
  try{
    const k=await quKatalog(neu), l=k?k.module:await quBeilage(), nr=Math.max(FHEM.grundsystem,+(quNeuesGrundsystem(k)?.version.slice(1)||0)); // ein neues Grundsystem kommt im selben Schritt mit
    const da=await readFunktionen(), typen=new Set(S.allDevices.filter(d=>S.selectedIds.has(d.Internals?.NAME)).map(d=>detectNaturalType(d).type));
    return l.map(a=>{ const f=da.find(x=>x.id===a.id); return {...a,da:!!f,neuer:!!f&&Number(a.version)>Number(f.version),passt:!a.geraete.length||a.geraete.some(t=>typen.has(t)),zuNeu:Number(a.braucht)>nr,mitGrund:Number(a.braucht)>FHEM.grundsystem}; });
  }catch(e){ console.warn('Angebote:',e); return []; }
}
async function gaInstallieren(id){
  goScreen('updates'); await upHolen([id]); scrollTo(0,0);
}
function gaAblehnen(id){ try{ localStorage.setItem('autodash_abgelehnt',JSON.stringify([...gaAbgelehnt(),id])); }catch{} GA.angebote=GA.angebote.filter(a=>a.id!==id); renderGeraete(); }

// ── WLAN-Empfang ─────────────────────────────────────────
async function gaWlanLesen(){
  const r=(await fhemJson('jsonlist2 TYPE=(MQTT2_SERVER|allowed)')).Results||[], n=d=>d.Internals?.NAME;
  const srv=r.find(d=>d.Internals?.TYPE==='MQTT2_SERVER'&&!/TEMPORARY/.test(JSON.stringify(Object.keys(d.Internals)))&&d.Internals.DEF);
  if(!srv) return {an:false};
  const zugang=r.find(d=>d.Internals?.TYPE==='allowed'&&d.Attributes?.basicAuth&&(d.Attributes.validFor||'').split(',').includes(n(srv)));
  const pw=await gaPerl('{(getKeyValue("autodash_mqtt"))[1]//""}');
  const ip=/^\d+(\.\d+){3}$/.test(new URL(S.fhemUrl,location.href).hostname)?new URL(S.fhemUrl,location.href).hostname
    :await gaPerl('{my $s=IO::Socket::INET->new(Proto=>"udp",PeerAddr=>"192.0.2.1",PeerPort=>9); $s?$s->sockhost:""}');
  return {an:true,name:n(srv),port:srv.Internals.DEF.split(' ')[0].replace(/^IPV6:/,''),global:/\bglobal\b/.test(srv.Internals.DEF),ip,geschuetzt:!!zugang,pw:zugang?pw:'',
    verbunden:r.filter(d=>d.Internals?.TYPE==='MQTT2_SERVER'&&d.Internals.cid).map(d=>d.Internals.cid)};
}
async function gaWlan(){
  GA.v='wlan'; if(!AL.an) AL.vorbei=false; GA.wlan=null; GA.fehler=''; renderGeraete();
  try{ GA.wlan=await gaWlanLesen(); }catch(e){ GA.fehler=e.message; }
  if(GA.v==='wlan') renderGeraete();
}
async function gaWlanEin(){
  const z='abcdefghjkmnpqrstuvwxyz23456789', pw=[...crypto.getRandomValues(new Uint8Array(12))].map(x=>z[x%z.length]).join('');
  GA.laden=true; renderGeraete();
  try{
    // Erst der Passwortschutz, dann der offene Port
    await gaOk('defmod allowed_WLAN allowed'); await gaOk('attr allowed_WLAN validFor WLAN_Geraete');
    await gaOk(`set allowed_WLAN basicAuth geraete ${pw}`); await gaPerl(`{setKeyValue("autodash_mqtt","${pw}")}`);
    await gaOk('define WLAN_Geraete MQTT2_SERVER 1883 global'); await gaOk('attr WLAN_Geraete autocreate simple'); await fhemPost('save');
    GA.fehler='';
  }catch(e){ GA.fehler='Der Empfang ließ sich nicht einschalten: '+e.message; }
  GA.laden=false; const f=GA.fehler; await gaWlan(); GA.fehler=f; renderGeraete();
}
async function gaFehlersuche(){
  GA.v='fehler'; GA.wlan=null; renderGeraete();
  try{ GA.wlan=await gaWlanLesen(); await gaPruefen(); }catch(e){ GA.fehler=e.message; }
  if(GA.v==='fehler') renderGeraete();
}

// ── Suche nach Hersteller ────────────────────────────────
// weg: wlan = über den WLAN-Empfang, sonst nur Erklärung und Wiki
const GA_SYSTEME=[
  {s:'shelly blu bluetooth bthome',t:'Shelly BLU (Bluetooth)',x:'Braucht einen anderen Shelly als Empfänger, zum Beispiel ein Pro- oder Gen3-Gerät.',weg:'blu'},
  {s:'shelly',t:'Shelly ohne MQTT',x:'AutoDash sucht ihn im WLAN. Am Shelly musst du nichts einstellen.',weg:'ip'},
  {s:'shelly mqtt',t:'Shelly über MQTT',x:'Meldet jede Änderung sofort. Nötig für Batteriegeräte und Shellys mit mehreren Ausgängen.',weg:'wlan'},
  {s:'tasmota nous sonoff delock athom gosund blitzwolf',t:'WLAN-Gerät mit Tasmota',x:'Klappt, wenn auf dem Gerät Tasmota läuft. Das ist eine freie Software, mit der es ohne Hersteller-Cloud auskommt. Manche Geräte werden so verkauft, zum Beispiel von Nous.',weg:'wlan'},
  {s:'tuya smart life smartlife',t:'Tuya, Smart Life',x:'Läuft normalerweise über die Cloud des Herstellers. AutoDash kann es nicht direkt einbinden.',wiki:'Tuya'},
  {s:'zigbee ikea tradfri aqara osram ledvance innr',t:'Zigbee-Gerät',x:'Braucht einen Zigbee-Stick und das Programm Zigbee2MQTT. Dieses Programm verbindest du mit denselben Zugangsdaten wie ein WLAN-Gerät.',weg:'wlan',wiki:'Zigbee2MQTT'},
  {s:'philips hue',t:'Philips Hue',x:'Läuft über die Hue Bridge. Sie wird in FHEM als HUEBridge angelegt.',wiki:'Hue'},
  {s:'fritz fritzbox avm dect',t:'FRITZ!-Geräte',x:'Laufen über die FRITZ!Box. FHEM fragt sie über das Heimnetz ab.',wiki:'FRITZ!DECT'},
  {s:'homematic ip hmip ccu raspberrymatic',t:'HomeMatic IP',x:'Braucht eine Zentrale, zum Beispiel eine CCU oder RaspberryMatic.',wiki:'HMCCU'},
  {s:'homematic hm-',t:'HomeMatic (Funk)',x:'Braucht einen Funkstick für 868 MHz.',weg:'hm',wiki:'HomeMatic'},
  {s:'max eq-3 eq3 cube',t:'MAX!-Heizkörperthermostat',x:'Braucht einen Funkstick für 868 MHz.',weg:'max',wiki:'MAX'},
  {s:'enocean eltako',t:'EnOcean',x:'Braucht einen EnOcean-Stick.',weg:'eno',wiki:'EnOcean'},
  {s:'z-wave zwave fibaro',t:'Z-Wave',x:'Braucht einen Z-Wave-Stick.',weg:'zw',wiki:'Z-Wave'},
  {s:'somfy rts',t:'Somfy RTS',x:'Braucht einen Funkstick für 433 MHz. Die Motoren melden nichts zurück.',weg:'somfy',wiki:'Somfy'},
  {s:'intertechno brennenstuhl steckdose funksteckdose',t:'Intertechno und ähnliche Funksteckdosen',x:'Brauchen einen Funkstick für 433 MHz und melden nichts zurück.',weg:'it',wiki:'Intertechno'}
];
const gaWiki=q=>'https://wiki.fhem.de/w/index.php?search='+encodeURIComponent(q);
function gaTreffer(q){
  const w=q.toLowerCase().split(/\s+/).filter(x=>x.length>1); if(!w.length) return null;
  return GA_SYSTEME.map(x=>({x,p:w.filter(y=>(x.s+' '+x.t.toLowerCase()).split(/[\s,!()]+/).some(z=>z&&(z.startsWith(y)||(z.length>2&&y.startsWith(z))))).length})).filter(o=>o.p).sort((a,b)=>b.p-a.p).map(o=>o.x).slice(0,3);
}
function gaSuche(v){ GA.suche=v; const z=$('ga-treffer'); if(z) z.innerHTML=gaTrefferHtml(); const r=$('ga-arten'); if(r) r.hidden=!!gaTreffer(v); }
function gaTrefferHtml(){
  const t=gaTreffer(GA.suche); if(!t) return '';
  const wiki=q=>`<a class="back-btn ga-link" href="${E(gaWiki(q))}" target="_blank" rel="noopener">Im FHEM-Wiki nachsehen</a>`;
  return t.map(x=>`<div class="dev-card"><h2 class="ga-h2">${E(x.t)}</h2><p class="ga-text">${E(x.x)}</p>${x.weg==='wlan'?'<button class="go-btn" onclick="gaWlan()">So verbinden</button>':x.weg==='ip'?'<button class="go-btn" onclick="ipZeige()">Shelly suchen</button>':x.weg?`<button class="go-btn" onclick="${x.weg==='blu'?"blZeige('')":x.weg==='somfy'||x.weg==='it'?`sdZeige('${x.weg}')`:`gaFunk('${x.weg}')`}">${x.weg==='blu'?'Sensoren suchen':x.weg==='somfy'||x.weg==='it'?'Anlegen':'Anlernen'}</button>`:''}${x.wiki?wiki(x.wiki):''}</div>`).join('')
    ||`<div class="dev-card"><h2 class="ga-h2">Das kennt AutoDash nicht</h2><p class="ga-text">Vielleicht unterstützt FHEM es trotzdem. Sieh im Wiki nach oder frag im Forum.</p>${wiki(GA.suche)}<button class="back-btn" onclick="gaHilfe()">Hilfe holen</button></div>`;
}

// ── Beispielgeräte ───────────────────────────────────────
const GA_BEISPIELE=[
  ['Beispiel.Licht','Stehlampe','light',['attr # setList on off','set # on']],
  ['Beispiel.Steckdose','Kaffeemaschine','switch',['attr # setList on off','set # off']],
  ['Beispiel.Rollladen','Rollladen','shutter',['attr # setList Hoch Runter my','set # Hoch']],
  ['Beispiel.Heizung','Heizkörper','thermostat',['setreading # IST 20.4','setreading # SOLL 21']],
  ['Beispiel.Sensor','Temperatur','sensor',['setreading # temperature 20.4','setreading # humidity 48']]
];
const gaBeispieleDa=()=>S.allDevices.some(d=>/^Beispiel\./.test(d.Internals?.NAME||''));
async function gaBeispiele(an){
  GA.laden=true; renderGeraete();
  try{
    if(an){
      await gaPerl('{addToAttrList("autodashTyp")}');
      for(const [n,a,t,c] of GA_BEISPIELE) for(const x of [`defmod ${n} dummy`,`attr ${n} alias ${a}`,`attr ${n} autodashTyp ${t}`,...c.map(y=>y.replace('#',n))]) await gaOk(x);
      const namen=GA_BEISPIELE.map(x=>x[0]); await gaNachladen(namen); namen.forEach(n=>S.selectedIds.add(n));
      S.rooms=S.rooms.filter(r=>r.id!=='beispiele'); S.rooms.push({id:'beispiele',name:'Beispiele',deviceIds:namen});
    }else{
      const weg=S.allDevices.map(d=>d.Internals?.NAME).filter(n=>/^Beispiel\./.test(n));
      for(const n of weg) await gaOk('delete '+n);
      S.allDevices=S.allDevices.filter(d=>!weg.includes(d.Internals?.NAME)); weg.forEach(n=>S.selectedIds.delete(n)); S.rooms=S.rooms.filter(r=>r.id!=='beispiele');
    }
    await saveConfig(); GA.laden=false; if(an) goHome(); else renderGeraete(); return;
  }catch(e){ showToast(e.message,true); }
  GA.laden=false; renderGeraete();
}

// ── Hilfe holen ──────────────────────────────────────────
// Entfernt alles, was nicht in ein öffentliches Forum gehört
function gaMaske(t){
  return String(t)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g,'[Mail]')
    .replace(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi,'[Kennung]')
    .replace(/\b[0-9a-f]{12}\b/gi,'[Kennung]').replace(/([a-z]_|-)[0-9a-f]{12}(?![0-9a-f])/gi,'$1[Kennung]')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g,'[IP]').replace(/\b(?:[0-9a-f]{1,4}:){3,}[0-9a-f:]+\b/gi,'[IP]')
    .replace(/(https?:\/\/)[^\s/@]+@/gi,'$1');
}
const GA_GEHEIM=/pass|pwd|token|secret|key|auth|ssid|user|login|mac|(^|_)ip($|_)|bssid|latitude|longitude|(^|_)(lat|lon|lng)($|_)|location|address|serial|phone|mail|hostname/i;
function gaHilfeText(){
  const d=GA.hilfe.dev&&gaDev(GA.hilfe.dev), z=['Gerät: '+(GA.hilfe.geraet||'–'),'Problem: '+(GA.hilfe.problem||'–'),`FHEM ${GA.hilfe.fhem||'?'}, AutoDash v${FHEM.grundsystem}`];
  const paar=(k,v)=>`${k}: ${GA_GEHEIM.test(k)?'[entfernt]':gaMaske(String(v).replace(/\s+/g,' ').slice(0,300))}`;
  if(d){
    z.push('Typ: '+d.Internals.TYPE+(d.Attributes?.model?', '+d.Attributes.model:''),'','Werte:',...Object.entries(d.Readings||{}).slice(0,40).map(([k,v])=>paar(k,v.Value)));
    const a=['readingList','setList','devicetopic'].filter(k=>d.Attributes?.[k]); if(a.length) z.push('','Einstellungen:',...a.map(k=>paar(k,d.Attributes[k])));
  }
  return z.map((x,i)=>i<2?gaMaske(x):x).join('\n');
}
async function gaHilfe(dev){
  GA.hilfe={dev:dev||'',geraet:dev?(gaModell(gaDev(dev))?.titel||''):GA.suche,problem:'',zurueck:GA.v}; GA.v='hilfe'; renderGeraete();
  try{ GA.hilfe.fhem=await gaPerl('{$featurelevel}'); const t=$('ga-text'); if(t) t.textContent=gaHilfeText(); }catch{}
}
function gaHilfeFeld(k,v){ GA.hilfe[k]=v; $('ga-text').textContent=gaHilfeText(); }
async function gaKopieren(){
  const t=gaHilfeText(); let ok=false;
  try{ await navigator.clipboard.writeText(t); ok=true; }catch{ // ohne HTTPS gibt es die Zwischenablage nur auf dem alten Weg
    const x=document.createElement('textarea'); x.value=t; x.style.cssText='position:fixed;opacity:0'; document.body.appendChild(x); x.select(); try{ ok=document.execCommand('copy'); }catch{} x.remove();
  }
  showToast(ok?'Text kopiert':'Kopieren ging nicht, bitte den Text markieren',!ok);
}

// ── Oberfläche ───────────────────────────────────────────
function gaZeige(v){ GA.v=v; GA.fehler=''; if(S.screen!=='geraete') goScreen('geraete'); else renderGeraete(); scrollTo(0,0); }
const gaChips=(l,an,fn)=>`<div class="ga-chips">${l.map(([id,t])=>`<button class="${id===an?'an':''}" aria-pressed="${id===an}" onclick="${fn}('${E(id)}')">${E(t)}</button>`).join('')}</div>`;
const gaSchritt=(n,t)=>`<li><i>${n}</i><div>${t}</div></li>`;
const gaWert=(k,v)=>`<div class="ga-wert"><span>${E(k)}</span><b>${E(v)}</b></div>`;
const gaZeile=(t,s,fn)=>`<button class="ga-zeile" onclick="${fn}"><span><b>${E(t)}</b><small>${E(s)}</small></span><i class="ti ti-chevron-right" aria-hidden="true"></i></button>`;
// Aus der Einrichtung geöffnet, geht es dort weiter
function gaRaus(){ const z=S.zurueckZu; S.zurueckZu=''; z?goScreen(z):goHome(); scrollTo(0,0); }
function renderGeraete(){
  if(S.screen!=='geraete') return;
  if(GA.v==='start'&&!GA.bekannt) gaPruefen().then(a=>{ if(a&&GA.v==='start') renderGeraete(); });
  const leer=!S.selectedIds.size, V={start:gaStart,wlan:gaWlanHtml,einrichten:gaEinrichtenHtml,fertig:gaFertigHtml,fehler:gaFehlerHtml,hilfe:gaHilfeHtml,...GA.seiten};
  const [h,sub,inhalt,eigen]=V[GA.v]();
  const zur=eigen||GA.v==='start'?eigen||(leer&&!S.zurueckZu?'':'gaRaus()'):GA.v==='fehler'?'gaWlan()':GA.v==='hilfe'&&GA.hilfe.zurueck==='einrichten'?`gaOeffnen('${GA.hilfe.dev}')`:GA.v==='hilfe'&&GA.hilfe.zurueck==='fehler'?'gaFehlersuche()':"gaZeige('start')";
  app.innerHTML=`<div class="dash-header" style="padding-bottom:.5rem"><div><h1 style="font-size:20px">${E(h)}</h1>${sub?`<div class="sub">${E(sub)}</div>`:''}</div>${zur&&GA.v!=='fertig'?`<button class="icon-btn" aria-label="Zurück" onclick="${zur}"><i class="ti ti-arrow-left" aria-hidden="true"></i></button>`:''}</div>
  <div class="room-editor ga">${inhalt}${GA.fehler?`<div class="info-box err" role="alert">${E(GA.fehler)}</div>`:''}</div>`;
}
function gaStart(){
  const neu=GA.neu.filter(n=>!alGehoertZu(n)).map(gaDev).filter(Boolean), leer=!S.selectedIds.size;
  return [leer?'Willkommen':'Gerät hinzufügen',leer?'AutoDash ist bereit, jetzt fehlen nur noch Geräte':'',`
    ${alHinweis()}${neu.length?`<div class="field-label">Neu gefunden</div><div class="dev-card ga-liste">${neu.map(d=>gaZeile(gaModell(d)?.titel||gaTitel(d),d.Internals.NAME,`gaOeffnen('${d.Internals.NAME}')`)).join('')}</div>`:''}
    <label class="field-label" for="ga-suche">Welches Gerät hast du?</label>
    <input id="ga-suche" class="ga-feld" type="search" placeholder="Hersteller oder Modell" value="${E(GA.suche)}" oninput="gaSuche(this.value)" autocomplete="off">
    <div id="ga-treffer">${gaTrefferHtml()}</div>
    <div id="ga-arten" ${gaTreffer(GA.suche)?'hidden':''}><div class="field-label">Oder nach Art auswählen</div>
      <div class="dev-card ga-liste">${gaZeile('Shelly ohne MQTT','Direkt über seine Adresse, AutoDash sucht ihn','ipZeige()')}${gaZeile('WLAN über MQTT','Shelly, Tasmota und andere','gaWlan()')}${gaZeile('Bluetooth über einen Shelly','Shelly BLU, BTHome',"blZeige('')")}${gaFunkZeilen()}${gaZeile('Über eine Bridge','Hue, FRITZ!Box, HomeMatic IP',"gaBridge()")}</div>
      <div class="dev-card ga-liste">${gaBeispieleDa()?gaZeile('Beispielgeräte löschen','Entfernt auch den Raum „Beispiele“','gaBeispiele(false)'):gaZeile('Erst mal umsehen','Beispielgeräte anlegen, jederzeit löschbar','gaBeispiele(true)')}</div></div>
    ${GA.laden?'<p class="ga-text">Einen Moment …</p>':''}
    <button class="back-btn" onclick="gaHilfe()">Mein Gerät ist nicht dabei</button>
    ${leer?`<button class="back-btn" onclick="S.pickAlle=true;goScreen('pick')">Aus allen FHEM-Einträgen wählen</button><button class="back-btn" onclick="goScreen('settings')">Einstellungen</button>`:''}`];
}
// Funk bietet der Assistent nach den Sticks an, die am FHEM-Server wirklich stecken
let gaFunkLiest=false;
function gaFunkZeilen(){
  const l=window.FK?.lage;
  if((!l||Date.now()-(l.zeit||0)>60000)&&!gaFunkLiest){ gaFunkLiest=true; fkLesen().then(x=>{ FK.lage=x; gaFunkLiest=false; }).catch(e=>{ console.warn('Funksticks:',e); setTimeout(()=>{ gaFunkLiest=false; },15000); }).finally(()=>{ if(GA.v==='start'&&document.activeElement?.id!=='ga-suche') renderGeraete(); }); }
  if(!l) return gaZeile('Funk','AutoDash sieht nach, welche Sticks stecken …','gaFunk()');
  const b=fkBereit(l); return gaZeile('Funk',b.length?b.map(k=>FK_SYS[k].t).join(', '):l.usb.length?'Ein neuer Stick wartet auf die Einrichtung':'Kein Funkstick angeschlossen','gaFunk()')+(l.sender.length?gaZeile('Fernbedienung nachbilden','Somfy, Intertechno',"gaZeige('sender')"):'');
}
function gaBridge(){ GA.suche='Hue FRITZ HMIP'; renderGeraete(); }
function gaWlanHtml(){
  const w=GA.wlan;
  if(!w||GA.laden) return ['Gerät verbinden','','<p class="ga-text">Einen Moment …</p>'];
  if(!w.an) return ['Gerät verbinden','',`<div class="dev-card"><h2 class="ga-h2">Empfang einschalten</h2><p class="ga-text">AutoDash richtet in FHEM einen Empfang für WLAN-Geräte ein und schützt ihn mit einem eigenen Passwort. Das ist nur einmal nötig.</p><button class="go-btn" onclick="gaWlanEin()">Einschalten</button></div>`];
  const zug=w.geschuetzt?(w.pw?gaWert('Benutzer','geraete')+gaWert('Passwort',w.pw):gaWert('Benutzer','dein eigener')+gaWert('Passwort','dein eigenes')):gaWert('Benutzer','leer lassen')+gaWert('Passwort','leer lassen');
  return ['Gerät verbinden','',`
    <div class="field-label">Welches Gerät?</div>${gaChips([['neu','Shelly Plus, Pro, Gen3'],['alt','Älterer Shelly'],['tas','Tasmota']],GA.art||'neu','gaArt')}
    <div class="dev-card"><ol class="ga-schritte">${(GA.art||'neu')==='neu'?gaSchritt(1,'Öffne die Webseite des Shelly oder seine Einstellungen in der App.')+gaSchritt(2,'Geh zu <b>Settings</b>, dann <b>MQTT</b>, und schalte es ein. Verschlüsselung (SSL) bleibt aus.')+gaSchritt(3,'Schalte auch <b>Generic status update over MQTT</b> ein.')+gaSchritt(4,'Trag diese Werte ein, speichere und starte den Shelly neu:')
      :GA.art==='alt'?gaSchritt(1,'Öffne die Webseite des Shelly.')+gaSchritt(2,'Geh zu <b>Internet &amp; Security</b>, dann <b>Advanced – Developer Settings</b>.')+gaSchritt(3,'Schalte <b>MQTT</b> ein. Die Shelly-Cloud geht dabei aus.')+gaSchritt(4,'Trag diese Werte ein und speichere:')
      :gaSchritt(1,'Öffne die Webseite des Geräts.')+gaSchritt(2,'Geh zu <b>Configuration</b>, dann <b>Configure MQTT</b>.')+gaSchritt(3,'Trag diese Werte ein und speichere. <b>Topic</b> bleibt, wie es ist:')}</ol>
      <div class="ga-werte">${GA.art==='tas'?gaWert('Host',w.ip)+gaWert('Port',w.port):gaWert('Server',w.ip+':'+w.port)}${zug}</div></div>
    ${w.global?'':'<div class="info-box warn">Dein Empfang nimmt nur Geräte auf diesem Server an. In FHEM fehlt dafür die Angabe „global“.</div>'}
    ${AL.an||AL.neu.length?'':'<p class="ga-text">Tippe erst hier und speichere dann am Gerät. AutoDash nimmt 10 Minuten lang neue Geräte an.</p>'}${alBereich(600,'wlan','Auf mein Gerät warten','Warte auf dein Gerät …','Es erscheint hier von selbst.')}
    <button class="back-btn" onclick="gaFehlersuche()">Es erscheint nicht</button>`];
}
function gaArt(a){ GA.art=a; renderGeraete(); }
function gaEinrichtenHtml(){
  const n=GA.dev, d=gaDev(n), m=GA.modell;
  if(!d) return ['Gerät einrichten','',''];
  if(GA.laden) return [m?.titel||gaTitel(d),'','<p class="ga-text">Einen Moment, FHEM richtet das Gerät ein …</p>'];
  const typ=detectNaturalType(d).type, unbekannt=!m&&(typ==='generic'||GA.typWahl||GA.unbekannt), sets=d.PossibleSets||'', kann=x=>new RegExp('(^|\\s)'+x+'(:|\\s|$)').test(sets);
  const werte=Object.entries(S.deviceStates[n]||{}).filter(([k,v])=>k!=='state'&&k!=='attrTemplateVersion'&&k!=='associatedWith'&&k!=='IODev'&&!GA_GEHEIM.test(k)&&String(v).length<40).slice(0,6);
  const test=typ==='shutter'&&kann('(open|pct|Hoch)')?`<div class="field-label">Probier es aus</div><div class="ga-drei"><button onclick="gaTest('${kann('open')?'open':kann('Hoch')?'Hoch':'pct 100'}')">Auf</button><button onclick="gaTest('stop')" ${kann('stop')?'':'disabled'}>Stopp</button><button onclick="gaTest('${kann('close')?'close':kann('Runter')?'Runter':'pct 0'}')">Zu</button></div>${m&&/invert_[01]$/.test(m.wahl[GA.wahl??0][1])?'<button class="ga-text-knopf" onclick="gaRichtung()">Fährt falsch herum? Richtung tauschen</button>':''}`
    :typ==='generic'?'':`<div class="field-label">Probier es aus</div>${renderDevCard(d,typ)}`;
  return [m?.titel||(unbekannt?'Das kennt AutoDash noch nicht':gaTitel(d)),m?'Gefunden und verbunden':n,`
    ${m&&m.wahl.length>1?`<div class="field-label">Was ist angeschlossen?</div>${gaChips(m.wahl.map((x,i)=>[String(i),x[0]]),String(GA.wahl??''),'gaWaehlen')}`:''}
    ${unbekannt?`${werte.length?`<div class="field-label">Es sendet diese Werte</div><div class="dev-card">${werte.map(([k,v])=>gaWert(k,v)).join('')}</div>`:''}<div class="field-label">Was ist es?</div>${gaChips(GA_TYPEN,typ,'gaTyp')}`:''}
    ${d.Internals.protCmdPend?'<div class="info-box warn"><span>FHEM hat noch Einstellungen für dieses Gerät. Drück dort noch einmal kurz die Anlerntaste.</span></div>':''}
    ${test}
    ${GA.vorlagen?gaVorlagenHtml():''}
    <label class="field-label" for="ga-name">Name</label><input id="ga-name" class="ga-feld" type="text" maxlength="60" value="${E(GA.name)}" placeholder="${E(typ==='shutter'?'Rollladen Bad':typ==='sensor'?'Temperatur Garten':typ==='button'?'Taster Flur':'Lampe Flur')}" oninput="GA.name=this.value">
    <div class="field-label">Raum</div>${gaChips([...S.rooms.map(r=>[r.id,r.name]),['+','+ Neuer Raum']],GA.raum,'gaRaum')}
    <button class="go-btn" onclick="gaSpeichern()">Speichern</button>
    ${m||typ!=='generic'&&!GA.typWahl&&!unbekannt?'<button class="back-btn" onclick="gaAnders()">Das ist etwas anderes</button>':''}
    ${d.Internals.TYPE==='MQTT2_DEVICE'&&!GA.vorlagen&&unbekannt?'<button class="back-btn" onclick="gaVorlagen()">FHEM-Vorlage suchen</button>':''}
    <button class="back-btn" onclick="gaHilfe('${n}')">Hilfe holen</button><button class="back-btn" onclick="gaIgnorieren()">Nicht anzeigen</button>`];
}
function gaAnders(){ GA.modell=null; GA.typWahl=true; renderGeraete(); }
function gaVorlagen(){
  GA.vorlagen=(/(?:^|\s)attrTemplate:(\S+)/.exec(gaDev(GA.dev)?.PossibleSets||'')||['',''])[1].split(',').filter(x=>x&&x!=='?'&&!/^(General_Info|speechcontrol|MQTT2_CLIENT)/.test(x)); GA.vq=''; renderGeraete(); $('ga-vq')?.focus();
}
function gaVorlagenHtml(){
  return `<label class="field-label" for="ga-vq">FHEM-Vorlagen (${GA.vorlagen.length})</label><input id="ga-vq" class="ga-feld" type="search" placeholder="Modell oder Hersteller" autocomplete="off" oninput="GA.vq=this.value;$('ga-vl').innerHTML=gaVorlagenListe()"><div id="ga-vl">${gaVorlagenListe()}</div>`;
}
function gaVorlagenListe(){
  const q=(GA.vq||'').toLowerCase().trim(); if(q.length<2) return '<p class="ga-text">Gib mindestens zwei Buchstaben ein.</p>';
  const l=GA.vorlagen.filter(x=>q.split(/\s+/).every(y=>x.toLowerCase().includes(y)));
  return l.length?`<div class="dev-card ga-liste">${l.slice(0,12).map(x=>gaZeile(x.replace(/_/g,' '),'Auf dieses Gerät anwenden',`gaVorlageNehmen('${E(x)}')`)).join('')}</div>${l.length>12?`<p class="ga-text">${l.length-12} weitere. Gib mehr Buchstaben ein.</p>`:''}`:'<p class="ga-text">Keine Vorlage mit diesem Namen.</p>';
}
async function gaVorlageNehmen(x){
  GA.laden=true; renderGeraete();
  try{ await gaVorlage(GA.dev,x); GA.fehler=''; GA.vorlagen=null; showToast('Vorlage angewendet'); }catch(e){ GA.fehler='Diese Vorlage passt nicht: '+e.message; }
  GA.laden=false; renderGeraete();
}
function gaFertigHtml(){
  const d=gaDev(GA.dev), r=S.rooms.find(x=>x.id===GA.raum), neu=GA.neu.map(gaDev).filter(Boolean);
  return [gaTitel(d)+' ist eingerichtet','',`<p class="ga-text">${r?`Du findest das Gerät auf der Startseite unter „${E(r.name)}“.`:'Du findest das Gerät auf der Startseite unter „Alle“.'}</p>
    ${(GA.angebote||[]).map(a=>`<div class="dev-card"><div class="ga-klein">Passt zu diesem Gerät</div><h2 class="ga-h2">${E(a.titel)}</h2><p class="ga-text">${E(a.text)}</p><button class="go-btn" onclick="gaInstallieren('${E(a.id)}')">Installieren</button><button class="back-btn" onclick="gaAblehnen('${E(a.id)}')">Nein danke</button></div>`).join('')}
    ${neu.length?`<div class="field-label">Noch neu</div><div class="dev-card ga-liste">${neu.map(x=>gaZeile(gaModell(x)?.titel||gaTitel(x),gaTitel(x),`gaOeffnen('${x.Internals.NAME}')`)).join('')}</div>`:''}
    <button class="go-btn" onclick="gaRaus()">${S.zurueckZu?'Weiter einrichten':'Zur Startseite'}</button><button class="back-btn" onclick="GA.suche='';gaZeige('start')">Weiteres Gerät hinzufügen</button>`];
}
function gaFehlerHtml(){
  const w=GA.wlan; if(!w) return ['Gerät erscheint nicht','','<p class="ga-text">AutoDash sieht nach …</p>'];
  const p=(ok,t,s)=>`<div class="ga-pruef"><i class="ti ${ok?'ti-check':'ti-x'}" style="color:${ok?'#3A7D44':'#B0451C'}" aria-hidden="true"></i><span><b>${t}</b><small>${s}</small></span><em>${ok?'In Ordnung':'Fehlt'}</em></div>`;
  const v=w.verbunden||[];
  return ['Gerät erscheint nicht','AutoDash hat nachgesehen',`<div class="dev-card ga-liste">${p(w.an,'Empfang eingeschaltet',w.an?'FHEM wartet auf Geräte':'Geh zurück und schalte ihn ein')}${w.an?p(v.length>0,v.length?`${v.length} ${v.length===1?'Gerät':'Geräte'} verbunden`:'Kein Gerät verbunden',v.length?E(v.slice(0,6).join(', ')):'Bei FHEM ist gerade nichts angemeldet'):''}</div>
    ${GA.neu.length?`<div class="info-box ok">Inzwischen ist etwas da.</div><button class="go-btn" onclick="gaZeige('start')">Neue Geräte ansehen</button>`:''}
    ${w.an?`<div class="field-label">Das liegt meist an einem dieser Punkte</div><div class="dev-card"><ol class="ga-schritte">${gaSchritt(1,`<b>Server</b> genau so eingetragen?<div class="ga-code">${E(w.ip+':'+w.port)}</div>`)}${gaSchritt(2,'<b>Benutzer</b> und <b>Passwort</b> genau übernommen, ohne Leerzeichen am Ende?')}${gaSchritt(3,'Ist das Gerät im <b>selben Netz</b> und nicht im Gast-WLAN?')}${gaSchritt(4,'Gerät nach dem Speichern <b>neu gestartet</b>?')}${v.length?gaSchritt(5,'Steht dein Gerät oben in der Liste, sendet aber nichts? Dann fehlt bei neueren Shellys <b>Generic status update over MQTT</b>.'):''}</ol></div>`:''}
    <button class="go-btn" onclick="gaFehlersuche()">Noch einmal prüfen</button><button class="back-btn" onclick="gaHilfe()">Hilfe holen</button>`];
}
function gaHilfeHtml(){
  const h=GA.hilfe;
  return ['Hilfe holen','AutoDash ergänzt die technischen Angaben',`
    <label class="field-label" for="ga-hg">Welches Gerät?</label><input id="ga-hg" class="ga-feld" type="text" value="${E(h.geraet)}" oninput="gaHilfeFeld('geraet',this.value)">
    <label class="field-label" for="ga-hp">Was klappt nicht?</label><textarea id="ga-hp" class="ga-feld" rows="3" oninput="gaHilfeFeld('problem',this.value)">${E(h.problem)}</textarea>
    <div class="field-label">Dieser Text wird kopiert</div><pre id="ga-text" class="ga-pre">${E(gaHilfeText())}</pre>
    <p class="ga-text">Passwörter, Adressen, WLAN-Name und Standort nimmt AutoDash heraus. Lies den Text trotzdem kurz durch, bevor du ihn veröffentlichst.</p>
    <button class="go-btn" onclick="gaKopieren()">Text kopieren</button><a class="back-btn ga-link" href="https://forum.fhem.de/" target="_blank" rel="noopener">FHEM-Forum öffnen</a>`];
}

FHEM.registerScreen({id:'geraete',render:renderGeraete});
const gaModellVon=d=>gaModell(d)?.titel||'';
Object.assign(window,{GA,GA_ECHT,GA_NICHT:GA_HILF,gaModellVon});
[gaOk,gaPerl,gaMerken,gaTitel,gaNachladen,gaDev,gaChips,gaZeile,gaSchritt,renderGeraete,gaRelevant,gaPruefen,gaSpaeter,gaOeffnen,gaWaehlen,gaTyp,gaRichtung,gaTest,gaRaum,gaSpeichern,gaIgnorieren,gaAngebote,gaAbgelehnt,gaInstallieren,gaAblehnen,gaWlan,gaWlanEin,gaArt,gaFehlersuche,gaSuche,gaBridge,gaBeispiele,gaHilfe,gaHilfeFeld,gaHilfeText,gaKopieren,gaZeige,gaAnders,gaVorlagen,gaVorlagenListe,gaVorlageNehmen,gaMaske,gaRaus].forEach(f=>{ window[f.name]=f; });

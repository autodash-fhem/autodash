// Funktion: WLAN-Geräte verbinden. Diese Datei: Empfang über MQTT (Shelly, Tasmota, Zigbee2MQTT).
// shelly-ip.js bindet Shellys direkt über ihre Adresse ein, bluetooth.js Sensoren über einen Shelly.
const E=escapeHtml;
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
function gaFehlerHtml(){
  const w=GA.wlan; if(!w) return ['Gerät erscheint nicht','','<p class="ga-text">AutoDash sieht nach …</p>','gaWlan()'];
  const p=(ok,t,s)=>`<div class="ga-pruef"><i class="ti ${ok?'ti-check':'ti-x'}" style="color:${ok?'#3A7D44':'#B0451C'}" aria-hidden="true"></i><span><b>${t}</b><small>${s}</small></span><em>${ok?'In Ordnung':'Fehlt'}</em></div>`;
  const v=w.verbunden||[];
  return ['Gerät erscheint nicht','AutoDash hat nachgesehen',`<div class="dev-card ga-liste">${p(w.an,'Empfang eingeschaltet',w.an?'FHEM wartet auf Geräte':'Geh zurück und schalte ihn ein')}${w.an?p(v.length>0,v.length?`${v.length} ${v.length===1?'Gerät':'Geräte'} verbunden`:'Kein Gerät verbunden',v.length?E(v.slice(0,6).join(', ')):'Bei FHEM ist gerade nichts angemeldet'):''}</div>
    ${GA.neu.length?`<div class="info-box ok">Inzwischen ist etwas da.</div><button class="go-btn" onclick="gaZeige('start')">Neue Geräte ansehen</button>`:''}
    ${w.an?`<div class="field-label">Das liegt meist an einem dieser Punkte</div><div class="dev-card"><ol class="ga-schritte">${gaSchritt(1,`<b>Server</b> genau so eingetragen?<div class="ga-code">${E(w.ip+':'+w.port)}</div>`)}${gaSchritt(2,'<b>Benutzer</b> und <b>Passwort</b> genau übernommen, ohne Leerzeichen am Ende?')}${gaSchritt(3,'Ist das Gerät im <b>selben Netz</b> und nicht im Gast-WLAN?')}${gaSchritt(4,'Gerät nach dem Speichern <b>neu gestartet</b>?')}${v.length?gaSchritt(5,'Steht dein Gerät oben in der Liste, sendet aber nichts? Dann fehlt bei neueren Shellys <b>Generic status update over MQTT</b>.'):''}</ol></div>`:''}
    <button class="go-btn" onclick="gaFehlersuche()">Noch einmal prüfen</button><button class="back-btn" onclick="gaHilfe()">Hilfe holen</button>`,'gaWlan()'];
}

GA.seiten.wlan=gaWlanHtml; GA.seiten.fehler=gaFehlerHtml;
const WL_KNOPF={knopf:'So verbinden',js:'gaWlan()'};
GA.wege.wlan={reihe:10,
  zeilen:()=>gaZeile('Shelly ohne MQTT','Direkt über seine Adresse, AutoDash sucht ihn','ipZeige()')+gaZeile('WLAN über MQTT','Shelly, Tasmota und andere','gaWlan()')+gaZeile('Bluetooth über einen Shelly','Shelly BLU, BTHome',"blZeige('')"),
  such:[
    {s:'shelly blu bluetooth bthome',t:'Shelly BLU (Bluetooth)',x:'Braucht einen anderen Shelly als Empfänger, zum Beispiel ein Pro- oder Gen3-Gerät.',knopf:'Sensoren suchen',js:"blZeige('')"},
    {s:'shelly',t:'Shelly ohne MQTT',x:'AutoDash sucht ihn im WLAN. Am Shelly musst du nichts einstellen.',knopf:'Shelly suchen',js:'ipZeige()'},
    {s:'shelly mqtt',t:'Shelly über MQTT',x:'Meldet jede Änderung sofort. Nötig für Batteriegeräte und Shellys mit mehreren Ausgängen.',...WL_KNOPF},
    {s:'tasmota nous sonoff delock athom gosund blitzwolf',t:'WLAN-Gerät mit Tasmota',x:'Klappt, wenn auf dem Gerät Tasmota läuft. Das ist eine freie Software, mit der es ohne Hersteller-Cloud auskommt. Manche Geräte werden so verkauft, zum Beispiel von Nous.',...WL_KNOPF},
    {s:'zigbee ikea tradfri aqara osram ledvance innr',t:'Zigbee-Gerät',x:'Braucht einen Zigbee-Stick und das Programm Zigbee2MQTT. Dieses Programm verbindest du mit denselben Zugangsdaten wie ein WLAN-Gerät.',wiki:'Zigbee2MQTT',...WL_KNOPF}
  ]};
FHEM.registerFunktion('wlan',{}); // verbundene Geräte und der Empfang bleiben beim Entfernen in FHEM
Object.assign(window,{gaWlan,gaWlanEin,gaFehlersuche,gaArt});

// ── Sonnenschutz ─────────────────────────────────────────
const ssWert=(n,r)=>{ const d=S.allDevices.find(d=>d.Internals?.NAME===n); return parseFloat(S.deviceStates[n]?.[r]??d?.Readings?.[r]?.Value); };
const ssSoll=d=>parseFloat(d?.Internals?.STATE);
// Haus von oben mit dem heutigen Sonnenstand
function sonnenHaus(info){
  const off=houseOrientationOffset(), p=(az,r)=>{ const a=az*Math.PI/180; return [130+r*Math.sin(a),118-r*Math.cos(a)].map(x=>x.toFixed(1)).join(' '); }, da=info&&info.alt>0;
  const seite=(k,d)=>`<path class="${info?.fassaden.includes(k)?'an':''}" d="${d}"></path>`;
  return `<svg class="b-kompass" role="img" aria-label="Haus von oben, ${da?`Sonne bei ${Math.round(info.az)} Grad`:'die Sonne ist untergegangen'}" viewBox="0 0 260 236"><circle class="rund" cx="130" cy="118" r="98"></circle>${da?`<path class="strahl" d="M${p(info.az,82)}L${p(info.az,46)}"></path>`:''}<g transform="rotate(${off} 130 118)"><rect x="88" y="76" width="84" height="84" rx="6"></rect><path class="first" d="M88 118h84"></path>${seite('Süd','M94 160h72')}${seite('Ost','M172 82v72')}${seite('West','M88 82v72')}</g>${da?`<circle class="sonne" cx="${p(info.az,98).split(' ')[0]}" cy="${p(info.az,98).split(' ')[1]}" r="15"></circle>`:''}<text x="130" y="14">N</text><text x="248" y="123">O</text><text x="130" y="234">S</text><text x="12" y="123">W</text></svg>`;
}
function renderSonnenschutz(){
  const seite=FHEM.run('sonnenschutz.seite'); if(seite){ app.innerHTML=seite; return; }
  if(!sonnenschutzDevice()){ app.innerHTML=bKopf('Sonnenschutz','',{zurueck:"goScreen('automatik')"})+`<div class="b-seite"><div class="b-karte"><b>Rollläden gegen die Hitze</b><p class="ga-text" style="margin:6px 0 14px">Dafür gibt es die Funktion „Sonnenschutz“. Sie liegt AutoDash schon bei.</p><button class="btn-primary" style="width:100%" onclick="goScreen('updates')">Funktion holen</button></div></div>`; return; }
  const M=ssLage(), num=x=>x===undefined?NaN:x;
  const d=sonnenschutzDevice(), an=/^on$/i.test(d?.Internals?.STATE||''), info=aktiveSonnenschutzFassaden();
  const F=SONNENSCHUTZ_FASSADEN.map(f=>({...f,m:parseFacadeMembers(sonnenschutzFacadeDevice(f.key))})).filter(f=>sonnenschutzFacadeDevice(f.key));
  const wert=(ist,soll,f,t,ein='',runden=1)=>isNaN(ist)||isNaN(soll)?'':`<span>${bRing(runden?String(Math.round(ist*10)/10).replace('.',',')+ein:Math.round(ist)+ein,ist/Math.max(soll,.1),f,72,8,15)}<small>${t}<br>ab ${String(soll).replace('.',',')+ein}</small></span>`;
  const w=[wert(num(M.temp),ssSoll(sonnenschutzSchwellwertDevice()),'heiz','draußen','°'),wert(info?.alt,ssSoll(sonnenschutzMinSonnenhoeheDevice()),'licht','Sonnenhöhe','°',0),M.ohneRad?'':wert(num(M.rad)/3.6,Math.round(ssSoll(sonnenschutzRadSchwelleDevice())/36)*10,'rollo','W/m² Sonne','',0)].filter(Boolean);
  const stand=!an?'Ausgeschaltet':!info?'':info.alt<=0?'Die Sonne ist untergegangen':info.fassaden.length?'Sonne auf '+info.fassaden.join(' und '):'Gerade nicht nötig';
  app.innerHTML=bKopf('Sonnenschutz',stand,{zurueck:"goScreen('automatik')",rechts:bSchalter(an,'Sonnenschutz','toggleSonnenschutz(this.checked)')})+`<div class="b-seite">${FHEM.run('sonnenschutz.band')||''}
    <div class="b-karte">${sonnenHaus(info)}</div>
    ${F.length?`<div class="b-raster drei">${F.map(f=>{ const P=f.m.map(m=>rolloPct(m.name)).filter(p=>p!==null); return `<button class="b-art" onclick="goScreen('sonnenschutzfassaden')">${bFenster(P.length?P.reduce((a,b)=>a+b,0)/P.length:null,40,46)}<b>${f.label}</b><small>${viele(f.m.filter(m=>m.enabled).length,'Rollladen','Rollläden')}</small></button>`; }).join('')}</div>`:''}
    ${w.length?bUeber('Schließt, wenn')+`<div class="b-karte b-werte">${w.join('')}</div>`:''}
    <div class="b-raster">${bKachel('ti-adjustments','rollo','Bedingungen','Temperatur, Sonne, Raum',"goScreen('sonnenschutzbedingungen')")}${bKachel('ti-window','heiz','Rollläden','Seiten zuordnen',"goScreen('sonnenschutzfassaden')")}${bKachel('ti-compass','sensor','Ausrichtung','So steht dein Haus',"goScreen('sonnenschutzausrichtung')")}${S.adminMode?bKachel('ti-bug','grau','Prüfen','Warum fährt er oder nicht?','openSonnenschutzDebugPanel()'):''}</div></div>`;
}
FHEM.registerScreen({id:'sonnenschutz',render:renderSonnenschutz,menu:{where:'automatik',reihe:30,geraete:['shutter'],icon:'ti-sun',farbe:'licht',label:'Sonnenschutz',sub:'Schließt bei Hitze',
  stand:()=>{ const d=sonnenschutzDevice(); return !d?'Nicht eingerichtet':/^on$/i.test(d.Internals?.STATE||'')?'An':'Aus'; }}});
// ── Sonnenschutz (Temperatur + Sonnenstand) ───────────────────────
function sonnenschutzDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz');
}
function sonnenschutzSchwellwertDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz.Schwellwert');
}
function sonnenschutzFensterDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz.Fenster');
}
function sonnenschutzMinSonnenhoeheDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz.MinSonnenhoehe');
}
function sonnenschutzAusrichtungDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz.Ausrichtung');
}
function sonnenschutzTempDiffDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz.TempDiff');
}
function sonnenschutzRadSchwelleDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz.RadSchwelle');
}
function sonnenschutzRaumSchwelleDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz.RaumSchwelle');
}
function dwdStationIdDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz.DWD_StationID');
}
function dwdNeuermittelnDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz.DWD_Neuermitteln');
}
async function toggleSonnenschutz(on){
  const d=sonnenschutzDevice(); if(!d) return;
  if(!d.Internals) d.Internals={};
  d.Internals.STATE=on?'on':'off';
  render();
  await sendCmd('set Sonnenschutz '+(on?'on':'off'));
  await sendCmd('save');
  FHEM.run('sonnenschutz.geaendert');
}
function updateSonnenschutzSchwellwertDisplay(val){
  const el=$('sonnenschutz-schwellwert-val');
  if(el) el.textContent=Number(val).toFixed(1).replace('.',',')+'°';
}
async function setSonnenschutzSchwellwert(val){
  const v=Math.round(Number(val)*2)/2;
  const d=sonnenschutzSchwellwertDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=String(v); }
  await sendCmd('set Sonnenschutz.Schwellwert '+v);
  await sendCmd('save');
}
function updateSonnenschutzFensterDisplay(val){
  const el=$('sonnenschutz-fenster-val');
  if(el) el.textContent=Math.round(Number(val))+'°';
}
async function setSonnenschutzFenster(val){
  const v=Math.round(Number(val));
  const d=sonnenschutzFensterDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=String(v); }
  await sendCmd('set Sonnenschutz.Fenster '+v);
  await sendCmd('save');
}
function updateSonnenschutzMinSonnenhoeheDisplay(val){
  const el=$('sonnenschutz-minhoehe-val');
  if(el) el.textContent=Math.round(Number(val))+'°';
}
async function setSonnenschutzMinSonnenhoehe(val){
  const v=Math.round(Number(val));
  const d=sonnenschutzMinSonnenhoeheDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=String(v); }
  await sendCmd('set Sonnenschutz.MinSonnenhoehe '+v);
  await sendCmd('save');
}
function houseOrientationOffset(){
  const d=sonnenschutzAusrichtungDevice();
  const v=Number(d?.Internals?.STATE);
  return isNaN(v)?0:v;
}
function updateSonnenschutzAusrichtungDisplay(val){
  const v=Math.round(Number(val));
  const el=$('sonnenschutz-ausrichtung-val');
  if(el) el.textContent=(v>0?'+':'')+v+'°';
  const dial=$('house-dial-rotate');
  if(dial) dial.setAttribute('transform','rotate('+v+' 100 100)');
  const slider=$('sonnenschutz-ausrichtung-slider');
  if(slider) slider.value=v;
}
async function setSonnenschutzAusrichtung(val){
  const v=Math.round(Number(val));
  const d=sonnenschutzAusrichtungDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=String(v); }
  updateSonnenschutzAusrichtungDisplay(v);
  await sendCmd('set Sonnenschutz.Ausrichtung '+v);
  await sendCmd('save');
}
function updateSonnenschutzTempDiffDisplay(val){
  const v=Math.round(Number(val)*2)/2;
  const el=$('sonnenschutz-tempdiff-val');
  if(el) el.textContent=v.toFixed(1).replace('.',',')+'°';
}
async function setSonnenschutzTempDiff(val){
  const v=Math.round(Number(val)*2)/2;
  const d=sonnenschutzTempDiffDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=String(v); }
  updateSonnenschutzTempDiffDisplay(v);
  await sendCmd('set Sonnenschutz.TempDiff '+v);
  await sendCmd('save');
}
function updateSonnenschutzRadSchwelleDisplay(val){
  const el=$('sonnenschutz-radschwelle-val');
  if(el) el.textContent=Math.round(Number(val))+' W/m²';
}
async function setSonnenschutzRadSchwelle(val){
  const v=Math.round(Number(val));
  const d=sonnenschutzRadSchwelleDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=String(v); }
  await sendCmd('set Sonnenschutz.RadSchwelle '+v);
  await sendCmd('save');
}
function updateSonnenschutzRaumSchwelleDisplay(val){
  const v=Math.round(Number(val)*2)/2;
  const el=$('sonnenschutz-raumschwelle-val');
  if(el) el.textContent=v.toFixed(1).replace('.',',')+'°';
}
async function setSonnenschutzRaumSchwelle(val){
  const v=Math.round(Number(val)*2)/2;
  const d=sonnenschutzRaumSchwelleDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=String(v); }
  await sendCmd('set Sonnenschutz.RaumSchwelle '+v);
  await sendCmd('save');
}
async function setDwdStationId(val){
  const v=(val||'').trim();
  const d=dwdStationIdDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=v; }
  await sendCmd('set Sonnenschutz.DWD_StationID '+v);
  await sendCmd('save');
}
async function triggerDwdNeuermitteln(){
  const d=dwdNeuermittelnDevice(); if(!d) return;
  await sendCmd('set Sonnenschutz.DWD_Neuermitteln go');
}
// Aktueller, tatsächlich gemessener Unterschied zwischen dem sonnigen und
// dem beschatteten Referenzsensor — rein informativ, damit man beim
// Einstellen der Schwelle sieht, wo man gerade steht.
function sonnenschutzAktuelleTempDiff(){
  const sonnig=parseFloat(S.deviceStates?.[ssAussen()]?.temperature);
  const schatten=parseFloat(S.deviceStates?.[ssVergleich()]?.temperature);
  if(isNaN(sonnig)||isNaN(schatten)) return null;
  return sonnig-schatten;
}
// Ermittelt anhand von Astro (SunAz/SunAlt) + Fenster-Einstellung, welche
// Fassade(n) gerade "in der Sonne" stehen -- rein informativ fürs Dashboard,
// die eigentliche Schaltlogik läuft serverseitig über die DOIFs.
function aktiveSonnenschutzFassaden(){
  const fensterDev=sonnenschutzFensterDevice();
  const minHoeheDev=sonnenschutzMinSonnenhoeheDevice();
  const {az,alt}=ssLage();
  const fenster=zahlOder(fensterDev,70);
  const minHoehe=zahlOder(minHoeheDev,15);
  if(az===undefined||alt===undefined) return null;
  if(alt<minHoehe) return {az,alt,fassaden:[]};
  const offset=houseOrientationOffset();
  const FASSADEN=[{name:'Süd',grad:180+offset},{name:'West',grad:270+offset},{name:'Ost',grad:90+offset}];
  const fassaden=FASSADEN.filter(f=>Math.abs(((az-f.grad)%360+540)%360-180)<fenster).map(f=>f.name);
  return {az,alt,fassaden};
}

// ── Sonnenschutz: Rollo-Zuordnung je Fassade (im Dashboard editierbar) ────
// Jede Fassade ist ein FHEM-Dummy "Sonnenschutz.Fassade.<Key>" mit einem
// Attribut "mitglieder" — einer Komma-Liste von Rollo-Namen. Ein "!" vor dem
// Namen bedeutet: Mitglied, aber vorübergehend deaktiviert (nimmt nicht an
// der Automatik teil, taucht aber weiter in der Liste auf).
const SONNENSCHUTZ_FASSADEN=[
  {key:'Sued', label:'Süd', grad:180},
  {key:'West', label:'West', grad:270},
  {key:'Ost',  label:'Ost',  grad:90},
];
function sonnenschutzFacadeDeviceName(key){
  return 'Sonnenschutz.Fassade.'+key;
}
function sonnenschutzFacadeDevice(key){
  return S.allDevices.find(d=>d.Internals?.NAME===sonnenschutzFacadeDeviceName(key));
}
function parseFacadeMembers(dev){
  const raw=dev?.Attributes?.mitglieder||'';
  return raw.split(',').map(s=>s.trim()).filter(Boolean).map(s=>{
    const enabled=!s.startsWith('!');
    return {name:enabled?s:s.slice(1), enabled};
  });
}
function serializeFacadeMembers(list){
  return list.map(m=>m.enabled?m.name:'!'+m.name).join(',');
}
async function saveFacadeMembers(key,list){
  const devName=sonnenschutzFacadeDeviceName(key);
  const value=serializeFacadeMembers(list);
  await sendCmd('attr '+devName+' mitglieder '+value);
  await sendCmd('save');
  const dev=S.allDevices.find(d=>d.Internals?.NAME===devName);
  if(dev){ if(!dev.Attributes) dev.Attributes={}; dev.Attributes.mitglieder=value; }
}
async function toggleFacadeMember(key,name){
  const list=parseFacadeMembers(sonnenschutzFacadeDevice(key));
  const m=list.find(x=>x.name===name);
  if(m) m.enabled=!m.enabled;
  await saveFacadeMembers(key,list);
  renderSonnenschutzFassadenScreen();
}
async function removeFacadeMember(key,name){
  const list=parseFacadeMembers(sonnenschutzFacadeDevice(key)).filter(x=>x.name!==name);
  await saveFacadeMembers(key,list);
  renderSonnenschutzFassadenScreen();
}
async function addFacadeMember(key,name){
  if(!name) return;
  const list=parseFacadeMembers(sonnenschutzFacadeDevice(key));
  if(!list.some(x=>x.name===name)) list.push({name,enabled:true});
  await saveFacadeMembers(key,list);
  renderSonnenschutzFassadenScreen();
}
// ── Sonnenschutz: Vergleichssensor-Modus + Raumfühler-Gate je Fassade ─────
// Attributname und Werte (vordach = erster, rubicson = zweiter Fühler) sind durch vorhandene
// FHEM-Automatiken vorgegeben und bleiben deshalb, wie sie sind.
function facadeVergleichModus(dev){
  const n=dev?.Attributes?.fuehlerVergleich; return n&&ssLage().neu?({erster:'vordach',zweiter:'rubicson'})[n]||'aus':ssLage().neu?'aus':dev?.Attributes?.rubicsonModus||'aus';
}
async function setFacadeVergleichModus(key,modus){
  const devName=sonnenschutzFacadeDeviceName(key);
  const neu=ssLage().neu, wert=neu?({vordach:'erster',rubicson:'zweiter'})[modus]||'aus':modus;
  await sendCmd('attr '+devName+(neu?' fuehlerVergleich ':' rubicsonModus ')+wert);
  await sendCmd('save');
  const dev=S.allDevices.find(d=>d.Internals?.NAME===devName);
  if(dev){ if(!dev.Attributes) dev.Attributes={}; dev.Attributes[neu?'fuehlerVergleich':'rubicsonModus']=wert; }
  renderSonnenschutzFassadenScreen();
}
function parseFacadeRaumZuordnung(dev){
  const raw=dev?.Attributes?.raumZuordnung||'';
  const map={};
  raw.split(',').forEach(pair=>{
    const [rollo,sensor]=pair.split('=');
    if(rollo && sensor) map[rollo.trim()]=sensor.trim();
  });
  return map;
}
async function saveFacadeRaumZuordnung(key,map){
  const devName=sonnenschutzFacadeDeviceName(key);
  const value=Object.entries(map).filter(([,s])=>s).map(([r,s])=>r+'='+s).join(',');
  await sendCmd('attr '+devName+' raumZuordnung '+value);
  await sendCmd('save');
  const dev=S.allDevices.find(d=>d.Internals?.NAME===devName);
  if(dev){ if(!dev.Attributes) dev.Attributes={}; dev.Attributes.raumZuordnung=value; }
}
async function setFacadeRaumSensor(key,rolloName,sensorId){
  const map=parseFacadeRaumZuordnung(sonnenschutzFacadeDevice(key));
  if(sensorId) map[rolloName]=sensorId; else delete map[rolloName];
  await saveFacadeRaumZuordnung(key,map);
}
// Kandidaten für das Raumfühler-Gate: virtuelle Heizungsventile (ThV.* mit
// SOLL/IST) und echte Heizkörperventile mit eigener Temperaturmessung --
// dieselbe Erkennung wie in sensormap.js.
function raumfuehlerCandidates(){
  return [...S.selectedIds].filter(id=>{
    const dev=S.allDevices.find(d=>d.Internals?.NAME===id);
    if(!dev) return false;
    const r=dev.Readings||{};
    if(r.SOLL!==undefined||r.IST!==undefined) return true;
    return hasTemperatureReading(dev) && id!==ssAussen() && id!==ssVergleich();
  }).sort();
}
function renderSonnenschutzFassadenScreen(){
  const offset=houseOrientationOffset();
  const allShutters=S.allDevices
    .filter(d=>detectType(d).type==='shutter' && d.Internals?.NAME)
    .map(d=>d.Internals.NAME)
    .sort();
  const raumKandidaten=raumfuehlerCandidates();
  const sections=SONNENSCHUTZ_FASSADEN.map(f=>{
    const dev=sonnenschutzFacadeDevice(f.key);
    const members=parseFacadeMembers(dev);
    const assigned=new Set(members.map(m=>m.name));
    const raumZuordnung=parseFacadeRaumZuordnung(dev);
    const rows=members.length>0?members.map(m=>{
      const alias=S.allDevices.find(d=>d.Internals?.NAME===m.name)?.Attributes?.alias||m.name;
      const currentSensor=raumZuordnung[m.name]||'';
      const sensorOptions=raumKandidaten.map(id=>{
        const sdev=S.allDevices.find(d=>d.Internals?.NAME===id);
        const salias=sdev?.Attributes?.alias||id;
        return `<option value="${id}" ${currentSensor===id?'selected':''}>${escapeHtml(salias)}</option>`;
      }).join('');
      return `<div class="assign-row" style="flex-direction:column;align-items:stretch;gap:6px">
        <div style="display:flex;justify-content:space-between;gap:10px">
          <div style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;min-width:0" onclick="toggleFacadeMember('${f.key}','${m.name}')">
            <i class="ti ${m.enabled?'ti-check':'ti-chevron-right'}" style="color:${m.enabled?'var(--a)':'var(--t3)'};flex-shrink:0" aria-hidden="true"></i>
            <span style="font-size:14px;${m.enabled?'':'color:var(--t3)'};overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(alias)}</span>
          </div>
          <i class="ti ti-x" style="color:var(--t3);cursor:pointer;flex-shrink:0;padding:4px" onclick="removeFacadeMember('${f.key}','${m.name}')" title="Entfernen"></i>
        </div>
        <select onchange="setFacadeRaumSensor('${f.key}','${m.name}',this.value)" style="font-size:12px;margin-left:26px">
          <option value="" ${currentSensor===''?'selected':''}>– kein Raumfühler (nur Sonnenstand/Außentemp.) –</option>
          ${sensorOptions}
        </select>
      </div>`;
    }).join(''):`<p class="hint" style="margin:.5rem 0 0">Noch keine Rollos zugeordnet.</p>`;
    const options=allShutters.filter(n=>!assigned.has(n)).map(n=>{
      const alias=S.allDevices.find(d=>d.Internals?.NAME===n)?.Attributes?.alias||n;
      return `<option value="${n}">${escapeHtml(alias)}</option>`;
    }).join('');
    const vergleichModus=facadeVergleichModus(dev);
    const nA=escapeHtml(nameVon(ssAussen())), nV=escapeHtml(nameVon(ssVergleich()));
    const vergleichBlock=!ssVergleich()?'':`
    <p class="section-label" style="padding:0 0 .35rem;margin-top:1.25rem">Vergleich mit einem zweiten Fühler</p>
    <div class="sub" style="padding:0 0 .5rem;font-size:12px">Welcher der beiden Sensoren muss wärmer sein, damit für diese Fassade Sonne erkannt wird?</div>
    <div class="url-row">
      <select onchange="setFacadeVergleichModus('${f.key}',this.value)" style="flex:1">
        <option value="vordach" ${vergleichModus==='vordach'?'selected':''}>${nA} wärmer</option>
        <option value="rubicson" ${vergleichModus==='rubicson'?'selected':''}>${nV} wärmer</option>
        <option value="aus" ${vergleichModus==='aus'?'selected':''}>Nicht prüfen</option>
      </select>
    </div>`;
    return `
    <p class="section-label" style="padding:0 0 .5rem;margin-top:1.5rem">${f.label} (${(((f.grad+offset)%360)+360)%360}°)</p>
    <div class="sub" style="padding:0 0 .5rem;font-size:12px">Raumfühler je Rollo optional -- gesetzt, reagiert genau dieses Rollo nur, wenn sein eigener Raum warm genug ist; andere Rollos derselben Fassade bleiben davon unberührt.</div>
    <div class="assign-list">${rows}</div>
    ${options?`<div class="url-row" style="margin-top:.5rem">
      <select id="fassade-add-${f.key}">
        <option value="">Rollo hinzufügen …</option>
        ${options}
      </select>
      <button class="btn-primary" onclick="addFacadeMember('${f.key}',$('fassade-add-${f.key}').value)">Hinzufügen</button>
    </div>`:''}
    ${vergleichBlock}`;
  }).join('');
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Sonnenschutz-Fassaden</h1><div class="sub">Rollos je Himmelsrichtung zuordnen</div></div>
    <div class="icon-btn" onclick="goScreen('sonnenschutz')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="hint">Häkchen = nimmt an der Automatik teil. Antippen zum Ein-/Ausschalten, ✕ zum Entfernen.</p>
    ${sections}
    <button class="btn-primary" style="width:100%;margin-top:1.25rem" onclick="saveSonnenschutzSettings()"><i class="ti ti-device-floppy" aria-hidden="true"></i> Speichern</button>
  </div>`;
}

// ── Haus-Ausrichtung: drehbare Grafik zur Feinjustierung ──
// Zeigt ein einfaches Haus-Symbol von oben mit den drei Fassaden Süd/West/Ost
// sowie fest stehenden Himmelsrichtungs-Markierungen (Nord/Ost/Süd/West).
// Ziehen dreht das Haus-Symbol samt Fassaden-Markierungen; die Abweichung
// wird live an "Sonnenschutz.Ausrichtung" in FHEM übertragen (siehe
// setSonnenschutzAusrichtung()), auf dem dieselbe Zahl auch von den
// Sonnenschutz-DOIFs gelesen wird.
function polarPoint(azDeg,r){
  const rad=azDeg*Math.PI/180;
  return {x:100+r*Math.sin(rad), y:100-r*Math.cos(rad)};
}
function houseDialHtml(offset){
  const compass=[{l:'N',az:0},{l:'O',az:90},{l:'S',az:180},{l:'W',az:270}].map(c=>{
    const p=polarPoint(c.az,92);
    return `<text x="${p.x}" y="${p.y}" text-anchor="middle" dominant-baseline="middle" font-size="13" font-weight="600" fill="var(--t3)">${c.l}</text>`;
  }).join('');
  const facades=SONNENSCHUTZ_FASSADEN.map(f=>{
    const p=polarPoint(f.grad,58);
    return `<text x="${p.x}" y="${p.y}" text-anchor="middle" dominant-baseline="middle" font-size="11" font-weight="600" fill="var(--a)">${f.label}</text>`;
  }).join('');
  return `
  <div class="room-editor" style="padding:0 0 1.25rem">
    <p class="section-label" style="padding:0 0 .5rem">Haus-Ausrichtung kalibrieren</p>
    <p class="hint" style="margin-bottom:.75rem">Am Haus-Symbol ziehen, bis Süd/West/Ost zur tatsächlichen Ausrichtung eures Hauses passen. Wirkt sich auf die Sonnenschutz-Automatik in FHEM aus (Gerät "Sonnenschutz.Ausrichtung").</p>
    <div style="display:flex;justify-content:center">
      <svg id="house-dial-svg" viewBox="0 0 200 200" width="220" height="220" style="touch-action:none;cursor:grab"
        onpointerdown="houseDialPointerDown(event)" onpointermove="houseDialPointerMove(event)"
        onpointerup="houseDialPointerUp(event)" onpointercancel="houseDialPointerUp(event)">
        <circle cx="100" cy="100" r="92" fill="none" stroke="var(--br2)" stroke-width="1"></circle>
        ${compass}
        <g id="house-dial-rotate" transform="rotate(${offset} 100 100)">
          <rect x="65" y="65" width="70" height="70" rx="4" fill="var(--s2)" stroke="var(--a)" stroke-width="2"></rect>
          <polygon points="65,65 135,65 100,42" fill="var(--a)"></polygon>
          ${facades}
        </g>
      </svg>
    </div>
    <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-top:.5rem">
      <button class="icon-btn" onclick="setSonnenschutzAusrichtung(${offset-1})" title="-1°"><i class="ti ti-minus"></i></button>
      <span id="sonnenschutz-ausrichtung-val" style="font-size:16px;font-weight:600;min-width:52px;text-align:center">${offset>0?'+':''}${offset}°</span>
      <button class="icon-btn" onclick="setSonnenschutzAusrichtung(${offset+1})" title="+1°"><i class="ti ti-plus"></i></button>
    </div>
    <input id="sonnenschutz-ausrichtung-slider" type="range" min="-45" max="45" step="1" value="${offset}"
      style="width:100%;margin-top:.5rem"
      oninput="updateSonnenschutzAusrichtungDisplay(this.value)"
      onchange="setSonnenschutzAusrichtung(this.value)">
  </div>`;
}
let _houseDialDragging=false;
function houseDialPointerDown(e){
  _houseDialDragging=true;
  e.currentTarget.setPointerCapture?.(e.pointerId);
  e.currentTarget.style.cursor='grabbing';
}
function houseDialPointerMove(e){
  if(!_houseDialDragging) return;
  const svg=$('house-dial-svg');
  if(!svg) return;
  const rect=svg.getBoundingClientRect();
  const cx=rect.left+rect.width/2, cy=rect.top+rect.height/2;
  const angle=Math.atan2(e.clientX-cx, -(e.clientY-cy))*180/Math.PI;
  const deg=Math.max(-45,Math.min(45,Math.round(angle)));
  updateSonnenschutzAusrichtungDisplay(deg);
}
async function houseDialPointerUp(e){
  if(!_houseDialDragging) return;
  _houseDialDragging=false;
  const svg=$('house-dial-svg');
  if(svg) svg.style.cursor='grab';
  const el=$('sonnenschutz-ausrichtung-val');
  const deg=el?parseInt(el.textContent,10):0;
  if(!isNaN(deg)) await setSonnenschutzAusrichtung(deg);
}
// Alle Einzel-Setter speichern zwar schon automatisch bei jeder Änderung
// (sendCmd('save') ist Teil jedes set*()), dieser Button ist eine sichtbare,
// bewusste Bestätigung -- ruft "save" nochmal explizit auf (harmlos, da
// idempotent) und zeigt eine Rückmeldung.
async function saveSonnenschutzSettings(){
  await sendCmd('save');
  showToast('Gespeichert');
}
const zahlOder=(d,std)=>{ const v=parseFloat(d?.Internals?.STATE); return isNaN(v)?std:v; };
function renderSonnenschutzBedingungenScreen(){
  const schwellwertDev=sonnenschutzSchwellwertDevice();
  const schwellwert=zahlOder(schwellwertDev,24);
  const fensterDev=sonnenschutzFensterDevice();
  const fenster=zahlOder(fensterDev,70);
  const minHoeheDev=sonnenschutzMinSonnenhoeheDevice();
  const minHoehe=zahlOder(minHoeheDev,15);
  const tempDiffDev=sonnenschutzTempDiffDevice();
  const tempDiff=zahlOder(tempDiffDev,3);
  const radSchwelleDev=sonnenschutzRadSchwelleDevice();
  const radSchwelle=zahlOder(radSchwelleDev,700);
  const raumSchwelleDev=sonnenschutzRaumSchwelleDevice();
  const raumSchwelle=zahlOder(raumSchwelleDev,22);
  const stationIdDev=dwdStationIdDevice();
  const neuermittelnDev=dwdNeuermittelnDevice();
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Sonnenschutz-Bedingungen</h1><div class="sub">Temperatur, Sonnenstand, Strahlung</div></div>
    <div class="icon-btn" onclick="goScreen('sonnenschutz')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
  <div class="dev-card" style="margin-bottom:1.25rem">
    ${schwellwertDev?sonnenschutzSlider('sonnenschutz-schwellwert-val','Auslösetemperatur',schwellwert,schwellwert.toFixed(1).replace('.',',')+'°',18,35,0.5,'setSonnenschutzSchwellwert(this.value)','updateSonnenschutzSchwellwertDisplay(this.value)'):''}
    ${fensterDev?sonnenschutzSlider('sonnenschutz-fenster-val','Toleranzfenster Sonnenazimut',Math.round(fenster),Math.round(fenster)+'°',5,120,5,'setSonnenschutzFenster(this.value)','updateSonnenschutzFensterDisplay(this.value)'):''}
    ${minHoeheDev?sonnenschutzSlider('sonnenschutz-minhoehe-val','Mindest-Sonnenhöhe',Math.round(minHoehe),Math.round(minHoehe)+'°',0,40,1,'setSonnenschutzMinSonnenhoehe(this.value)','updateSonnenschutzMinSonnenhoeheDisplay(this.value)'):''}
    ${tempDiffDev&&ssVergleich()?sonnenschutzSlider('sonnenschutz-tempdiff-val','Mindest-Temperaturunterschied (Sonne/Schatten)',tempDiff,tempDiff.toFixed(1).replace('.',',')+'°',0,15,0.5,'setSonnenschutzTempDiff(this.value)','updateSonnenschutzTempDiffDisplay(this.value)'):''}
    ${tempDiffDev&&sonnenschutzAktuelleTempDiff()!==null?`<div style="font-size:11px;color:var(--t3);margin-top:.35rem">Aktuell gemessen: ${sonnenschutzAktuelleTempDiff().toFixed(1).replace('.',',')}° Unterschied</div>`:''}
    ${radSchwelleDev&&!ssLage().ohneRad?sonnenschutzSlider('sonnenschutz-radschwelle-val','Mindest-Sonnenstrahlung',Math.round(radSchwelle/36)*10,Math.round(radSchwelle/36)*10+' W/m²',0,970,10,'setSonnenschutzRadSchwelle(this.value*3.6)','updateSonnenschutzRadSchwelleDisplay(this.value)'):''}
    ${raumSchwelleDev?sonnenschutzSlider('sonnenschutz-raumschwelle-val','Mindest-Raumtemperatur für Sonnenschutz',raumSchwelle,raumSchwelle.toFixed(1).replace('.',',')+'°',15,28,0.5,'setSonnenschutzRaumSchwelle(this.value)','updateSonnenschutzRaumSchwelleDisplay(this.value)'):''}
    ${raumSchwelleDev?`<div style="font-size:11px;color:var(--t3);margin-top:.35rem">Gilt pro Rollo, sofern diesem im Fassaden-Screen ein Raumfühler zugeordnet ist -- solange dessen Raum darunter liegt, bleibt genau dieses Rollo offen (gewollte passive Erwärmung an kühlen, sonnigen Tagen), unabhängig von den anderen Rollos derselben Fassade.</div>`:''}
    ${stationIdDev?`<div style="margin-top:1rem">
      <div style="font-size:12.5px;color:var(--t2);margin-bottom:4px">DWD-Station für Wettervorhersage</div>
      <div class="url-row">
        <input type="text" placeholder="DWD Stations-ID" value="${escapeHtml(stationIdDev?.Internals?.STATE||'')}" onchange="setDwdStationId(this.value)">
        ${neuermittelnDev?`<span class="icon-btn" onclick="triggerDwdNeuermitteln()" title="Vorschlag neu ermitteln"><i class="ti ti-refresh" aria-hidden="true"></i></span>`:''}
      </div>
      <div style="font-size:11px;color:var(--t3);margin-top:.35rem">${escapeHtml(stationIdDev?.Readings?.vorschlagInfo?.Value||'Über das Aktualisieren-Symbol lässt sich anhand eurer FHEM-Standortkoordinaten (global latitude/longitude) ein Vorschlag ins Feld eintragen -- ihr könnt die ID aber jederzeit auch direkt selbst eintragen/korrigieren.')}</div>
    </div>`:''}
  </div>
  ${FHEM.run('sonnenschutz.bedingungen')||''}
  <button class="btn-primary" style="width:100%" onclick="saveSonnenschutzSettings()"><i class="ti ti-device-floppy" aria-hidden="true"></i> Speichern</button>
  </div>`;
}
function renderSonnenschutzAusrichtungScreen(){
  const offset=houseOrientationOffset();
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Ausrichtung des Hauses</h1><div class="sub">Für Sonnenstand-Berechnung je Fassade</div></div>
    <div class="icon-btn" onclick="goScreen('sonnenschutz')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="hint">Haus-Symbol ziehen, bis die Fassaden mit der echten Ausrichtung übereinstimmen. Wirkt sich auf alle Sonnenschutz-Fassaden aus.</p>
    ${houseDialHtml(offset)}
    <button class="btn-primary" style="width:100%;margin-top:1.25rem" onclick="saveSonnenschutzSettings()"><i class="ti ti-device-floppy" aria-hidden="true"></i> Speichern</button>
  </div>`;
}
FHEM.registerScreen({ bereich:'automatik', id: 'sonnenschutzfassaden', render: renderSonnenschutzFassadenScreen });
FHEM.registerScreen({ bereich:'automatik', id: 'sonnenschutzbedingungen', render: renderSonnenschutzBedingungenScreen });
FHEM.registerScreen({ bereich:'automatik', id: 'sonnenschutzausrichtung', render: renderSonnenschutzAusrichtungScreen });
Object.assign(window,{sonnenschutzDevice,sonnenschutzSchwellwertDevice,sonnenschutzFensterDevice,sonnenschutzMinSonnenhoeheDevice,sonnenschutzAusrichtungDevice,sonnenschutzTempDiffDevice,sonnenschutzRadSchwelleDevice,sonnenschutzRaumSchwelleDevice,dwdStationIdDevice,dwdNeuermittelnDevice,toggleSonnenschutz,updateSonnenschutzSchwellwertDisplay,setSonnenschutzSchwellwert,updateSonnenschutzFensterDisplay,setSonnenschutzFenster,updateSonnenschutzMinSonnenhoeheDisplay,setSonnenschutzMinSonnenhoehe,houseOrientationOffset,updateSonnenschutzAusrichtungDisplay,setSonnenschutzAusrichtung,updateSonnenschutzTempDiffDisplay,setSonnenschutzTempDiff,updateSonnenschutzRadSchwelleDisplay,setSonnenschutzRadSchwelle,updateSonnenschutzRaumSchwelleDisplay,setSonnenschutzRaumSchwelle,setDwdStationId,triggerDwdNeuermitteln,sonnenschutzAktuelleTempDiff,aktiveSonnenschutzFassaden,SONNENSCHUTZ_FASSADEN,sonnenschutzFacadeDeviceName,sonnenschutzFacadeDevice,parseFacadeMembers,serializeFacadeMembers,saveFacadeMembers,toggleFacadeMember,removeFacadeMember,addFacadeMember,facadeVergleichModus,setFacadeVergleichModus,parseFacadeRaumZuordnung,saveFacadeRaumZuordnung,setFacadeRaumSensor,raumfuehlerCandidates,renderSonnenschutzFassadenScreen,polarPoint,houseDialHtml,houseDialPointerDown,houseDialPointerMove,houseDialPointerUp,saveSonnenschutzSettings,renderSonnenschutzBedingungenScreen,renderSonnenschutzAusrichtungScreen,renderSonnenschutz});
// ── Beiträge zu den Seiten des Grundsystems ──────────────
FHEM.on('geraet.knopf',(n,typ)=>typ==='shutter'&&sonnenschutzDevice()?bMini('ti-sun','licht','Sonnen&shy;schutz',"goScreen('sonnenschutz')"):'');
FHEM.on('aussen',()=>ssAussen()||undefined);
FHEM.on('rollo.vonHand',n=>sonnenschutzWillCloseNow(n));
FHEM.on('raum.gehoert',id=>S.allDevices.filter(d=>/^Sonnenschutz\.Fassade\./.test(d.Internals?.NAME||'')).map(d=>parseFacadeRaumZuordnung(d)?.[id]).filter(Boolean));
FHEM.on('fest',n=>/^Sonnenschutz(\.|$)/.test(n)||Object.values(ssQuellen()).includes(n));
FHEM.on('attribute',()=>({mitglieder:['Sonnenschutz','Sonnenschutz fährt dieses Gerät'],raumZuordnung:['Sonnenschutz','Sonnenschutz, Raumtemperatur']}));

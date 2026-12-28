const STATIC_MODULE_DIRS = [
  'modules/devicetypes/',
  'modules/screens/',
  'modules/themes/',
  'modules/iconpacks/',
];

async function discoverStaticModuleFiles(dir){
  try{
    // Relativer Pfad (kein führendes "/"): das Dashboard liegt bei vielen
    // FHEM-Installationen nicht auf der Domain-Wurzel, sondern in einem
    // Unterpfad (z.B. /fhem/tablet/autodash/) — absolute Pfade würden dort
    // ins Leere zeigen.
    const res = await fetch(`${dir}manifest.json`);
    if(!res.ok) return [];
    const list = await res.json();
    return Array.isArray(list) ? list.filter(f=>typeof f==='string' && f.endsWith('.js')) : [];
  }catch{
    return []; // manifest.json fehlt/ungültig – kein Boot-Fehler, nur keine Module
  }
}

// Namen aller mitgelieferten Module. Gleichnamige Kopien im FHEM-Speicher stammen
// aus der Zeit vor dem Updater und würden jede Aktualisierung überdecken.
const MITGELIEFERT = new Set();
const modulUeberholt = m => MITGELIEFERT.has(m.filename||m.id+'.js') && !m.eigene;

async function loadStaticModules(){
  for(const dir of STATIC_MODULE_DIRS){
    const files = await discoverStaticModuleFiles(dir);
    for(const file of files){
      MITGELIEFERT.add(file);
      try{
        // import() löst relative Pfade relativ zur URL DIESER Datei auf
        // (functions/module-loader.js), nicht relativ zur Seite -- deshalb
        // hier explizit über document.baseURI zu einer absoluten URL
        // auflösen, damit "modules/..." wieder relativ zur Dashboard-Wurzel
        // gilt, egal aus welcher Unterdatei loadStaticModules() aufgerufen wird.
        const url = new URL(`${dir}${file}?v=${encodeURIComponent(BUILD_VERSION)}`, document.baseURI).href;
        await import(url);
      }catch(e){
        console.warn(`Statisches Modul ${dir}${file} konnte nicht geladen werden:`,e);
      }
    }
  }
}

// ── Funktionen: erweiterungen/<id>/*.js, Liste in erweiterungen/manifest.json
// [{id,titel,version,stand,dateien:[…],an,braucht}] -- verwaltet vom Updater.
// Vorerst eingestellt: wird nicht mehr geladen, updates.js räumt sie weg (upRuhende).
// Zum Wiederbeleben hier und in funktionen/<id>/paket.json ("ruht") austragen.
const FUNKTIONEN_RUHEN=['auto'];
async function readFunktionen(){
  const r=await fetch('erweiterungen/manifest.json?t='+Date.now(),{cache:'no-store'});
  if(r.status===404) return [];
  if(!r.ok) throw new Error('Liste der Funktionen nicht lesbar (HTTP '+r.status+')');
  const l=await r.json(); return Array.isArray(l)?l:[];
}
async function loadFunktion(f){
  if(f.braucht>FHEM.grundsystem) throw new Error('Braucht Grundsystem v'+f.braucht);
  for(const d of f.dateien.filter(x=>x.endsWith('.js')))
    await import(new URL(`erweiterungen/${f.id}/${d}?v=${encodeURIComponent(f.version+'-'+(f.stand||''))}`,document.baseURI).href);
}
// Was eine andere Funktion braucht, kommt nach ihr
function funktionenReihe(l){ const o=[], nimm=(f,weg=[])=>{ if(o.includes(f)||weg.includes(f.id)) return; (f.brauchtModule||[]).forEach(id=>{ const x=l.find(y=>y.id===id); if(x) nimm(x,[...weg,f.id]); }); o.push(f); }; l.forEach(f=>nimm(f)); return o; }
// Jede Funktion lädt für sich: eine kaputte hält die anderen nicht auf
async function loadFunktionen(){
  S.funktionsFehler={};
  let liste=[]; try{ liste=await readFunktionen(); }catch(e){ console.warn(e); }
  S.funktionsListe=liste; // Vergleichsstand für neue-version.js
  for(const f of funktionenReihe(liste)) if(f.an!==false&&!FUNKTIONEN_RUHEN.includes(f.id)){
    try{ await loadFunktion(f); }catch(e){ S.funktionsFehler[f.id]=e.message; console.warn('Funktion '+f.id+' nicht geladen:',e); }
  }
}

const MOD_DEVICE = 'Dashboard_Modules';

async function ensureModuleDevice(){
  try{
    const data = await fhemJson(`jsonlist2 ${MOD_DEVICE}`);
    if((data.Results||[]).length>0) return;
  }catch{}
  await fhemPost(`define ${MOD_DEVICE} dummy`);
  await fhemPost(`attr ${MOD_DEVICE} room System`);
  await fhemPost(`attr ${MOD_DEVICE} comment AutoDash Modul-Speicher (dynamisch, per UI verwaltet)`);
}
// Gleiche Maskierung wie saveConfig(): FHEM trennt mehrere Befehle an ";",
// daher muss jedes ";" im Quelltext/JSON als ";;" escaped werden.
function moduleFhemEscape(s){ return String(s).replace(/;/g,';;'); }
// FHEM löst ";;" beim Speichern selbst auf -- hier nichts mehr ersetzen, sonst
// würde echtes ";;" im Quelltext (z.B. "for(;;)") zerstört.
function moduleFhemUnescape(s){ return String(s); }

async function getModuleManifest(){
  try{
    const data = await fhemJson(`jsonlist2 ${MOD_DEVICE}`);
    const raw = data.Results?.[0]?.Readings?.manifest?.Value;
    return raw ? JSON.parse(moduleFhemUnescape(raw)) : [];
  }catch{
    return [];
  }
}
async function saveModuleManifest(manifest){
  await ensureModuleDevice();
  await fhemPost(`setreading ${MOD_DEVICE} manifest ${moduleFhemEscape(JSON.stringify(manifest))}`);
}

async function loadDynamicModules(){
  let data;
  try{ data = await fhemJson(`jsonlist2 ${MOD_DEVICE}`); }catch{ S.moduleManifest=[]; return; }
  const readings = data.Results?.[0]?.Readings || {};
  const raw = readings.manifest?.Value;
  const manifest = raw ? JSON.parse(moduleFhemUnescape(raw)) : [];
  S.moduleManifest = manifest;
  for(const m of manifest){
    if(!m.enabled || modulUeberholt(m)) continue;
    const reading = readings['mod_'+m.id];
    if(!reading){ console.warn(`Modul "${m.id}" steht im Manifest, Reading fehlt aber`); continue; }
    try{
      const src = moduleFhemUnescape(reading.Value);
      const blobUrl = URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
      await import(blobUrl);
    }catch(e){
      console.warn(`Dynamisches Modul "${m.id}" konnte nicht geladen werden:`,e);
    }
  }
}

// Hexadezimal, weil "setreading" Klammerausdrücke wie {(…)} oder [a:b] im Quelltext auswertet
async function modulQuelltext(id,src){
  const hex=[...new TextEncoder().encode(src)].map(b=>b.toString(16).padStart(2,'0')).join('');
  await fhemPost(`{my $x=pack("H*","${hex}");;$x=Encode::decode("UTF-8",$x) if($main::unicodeEncoding);;readingsSingleUpdate($defs{"${MOD_DEVICE}"},"mod_${id}",$x,1);;""}`);
}
async function installModule(file){
  const src = await file.text();
  const id = file.name.replace(/\.js$/i,'').replace(/[^a-zA-Z0-9_-]/g,'_');
  await ensureModuleDevice();
  await modulQuelltext(id,src);
  const manifest = await getModuleManifest();
  const i = manifest.findIndex(m=>m.id===id);
  const entry = {id, filename:file.name, enabled:true, installedAt:Date.now(), ...(MITGELIEFERT.has(file.name)&&{eigene:true})};
  if(i>=0) manifest[i]=entry; else manifest.push(entry);
  await saveModuleManifest(manifest);
  S.moduleManifest = manifest;
  showToast(`Modul "${file.name}" installiert – zum Aktivieren neu laden`);
  renderModulesScreen();
}
async function toggleModule(id){
  const manifest = await getModuleManifest();
  const m = manifest.find(m=>m.id===id);
  if(!m) return;
  m.enabled = !m.enabled;
  await saveModuleManifest(manifest);
  S.moduleManifest = manifest;
  showToast(`Modul "${id}" ${m.enabled?'aktiviert':'deaktiviert'} – wirkt nach Neuladen`);
  renderModulesScreen();
}
// Eigene Kopie statt der mitgelieferten Fassung verwenden und zurück
async function modulEigene(id){
  const manifest = await getModuleManifest();
  const m = manifest.find(m=>m.id===id);
  if(!m) return;
  if(m.eigene) delete m.eigene;
  else{
    if(!confirm('Die gespeicherte Kopie überdeckt dann die mitgelieferte Fassung. Updates wirken in diesem Teil nicht mehr. Trotzdem verwenden?')) return;
    m.eigene = true; m.enabled = true;
  }
  await saveModuleManifest(manifest);
  S.moduleManifest = manifest;
  showToast('Wirkt nach dem Neuladen der Seite');
  renderModulesScreen();
}
async function deleteModule(id){
  if(!confirm(`Modul "${id}" wirklich löschen?`)) return;
  const manifest = (await getModuleManifest()).filter(m=>m.id!==id);
  await saveModuleManifest(manifest);
  try{ await fhemPost(`deletereading ${MOD_DEVICE} mod_${id}`); }catch{}
  S.moduleManifest = manifest;
  showToast(`Modul "${id}" gelöscht`);
  renderModulesScreen();
}

function renderModulesScreen(){
  const dynamic = S.moduleManifest||[];
  const staticList = deviceTypes.map(t=>({kind:'Gerätetyp',label:t.label||t.type}))
    .concat(Object.keys(screenRegistry).map(id=>({kind:'Screen',label:id})))
    .concat(themeRegistry.accent.map(t=>({kind:'Theme (Akzent)',label:t.label||t.id})))
    .concat(themeRegistry.bg.map(t=>({kind:'Theme (Hintergrund)',label:t.label||t.id})))
    .concat(Object.keys(iconPacks).map(id=>({kind:'Iconpack',label:id})));

  const dynRows = dynamic.map(m=>{
    const alt=modulUeberholt(m), da=MITGELIEFERT.has(m.filename||m.id+'.js');
    const text=alt?'alte Kopie, wird nicht mehr benutzt':m.eigene?'eigene Kopie, überdeckt Updates':'dynamisch · FHEM-Reading';
    return `
    <div class="room-edit-row">
      <div class="room-edit-name">${escapeHtml(m.filename||m.id)}<div class="dev-type">${text}</div>
        ${da?`<button class="back-btn" style="margin-top:.4rem" onclick="modulEigene('${m.id}')">${m.eigene?'Mitgelieferte Fassung verwenden':'Kopie trotzdem verwenden'}</button>`:''}</div>
      <div class="room-edit-btns">
        ${alt?'':`<div class="room-edit-btn${m.enabled?' active':''}" onclick="toggleModule('${m.id}')" title="${m.enabled?'Deaktivieren':'Aktivieren'}"><i class="ti ${m.enabled?'ti-toggle-right':'ti-toggle-left'}"></i></div>`}
        <div class="room-edit-btn danger" onclick="deleteModule('${m.id}')" title="Löschen"><i class="ti ti-trash"></i></div>
      </div>
    </div>`;}).join('') || `<div class="empty" style="padding:1rem 0">Noch keine dynamischen Module installiert.</div>`;

  const staticRows = staticList.map(m=>`
    <div class="room-edit-row" style="cursor:default">
      <div class="room-edit-name">${m.label}<div class="dev-type">${m.kind} · statisch</div></div>
    </div>`).join('');

  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Module</h1><div class="sub">Erweiterungen aktivieren, hinzufügen, entfernen</div></div>
    <div class="icon-btn" onclick="goScreen('admin')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="section-label" style="padding:0 0 .5rem">Dynamische Module (über FHEM verwaltet)</p>
    <div class="room-list-edit">${dynRows}</div>
    <div class="add-room-row">
      <label class="btn-primary" style="cursor:pointer;text-align:center;flex:1">
        <i class="ti ti-upload" style="margin-right:6px"></i>Modul-Datei hochladen
        <input type="file" accept=".js" style="display:none" onchange="if(this.files[0]) installModule(this.files[0])">
      </label>
    </div>
    <p class="hint">Aktivieren/Deaktivieren/Löschen wirkt nach dem nächsten Neuladen der Seite.${dynamic.some(modulUeberholt)?' Alte Kopien von mitgelieferten Modulen kannst du löschen.':''}</p>

    <p class="section-label" style="padding:0 0 .5rem;margin-top:1.5rem">Eingebaute &amp; statische Module</p>
    <div class="room-list-edit">${staticRows}</div>
    <p class="hint">Statische Module liegen als Dateien in modules/&lt;kategorie&gt;/ auf dem Webserver – zum Hinzufügen/Entfernen dort kopieren, kein UI nötig.</p>
  </div>`;
}


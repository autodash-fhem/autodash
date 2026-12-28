async function readState(name){
  try{
    const data=await fhemJson(`jsonlist2 ${name}`);
    const dev=(data.Results||[])[0];
    if(!dev) return {};
    // Zeitstempel braucht z. B. die Taster-Karte
    const alt=S.allDevices.find(d=>d.Internals?.NAME===name); if(alt) alt.Readings=dev.Readings||{};
    const readings={};
    Object.entries(dev.Readings||{}).forEach(([k,v])=>{readings[k]=v.Value;});
    if(dev.Internals?.STATE) readings.state=dev.Internals.STATE;
    return readings;
  }catch{return {};}
}
async function pollAll(){
  for(const id of S.selectedIds){
    S.deviceStates[id]=await readState(id);
  }
  // Zusätzlich: manuell zugeordnete Feuchte-Sensoren mitpollen, auch wenn sie
  // selbst nicht als eigene Karte im Dashboard ausgewählt sind
  const mappedSensors=new Set(Object.values(S.humidityMap||{}));
  for(const id of mappedSensors){
    if(!S.selectedIds.has(id)) S.deviceStates[id]=await readState(id);
  }
  // Außenfühler und Sonnenzeiten stehen auf der Startseite, auch ohne Auswahl als Gerät
  for(const id of ['Astro',S.aussenSensor||FHEM.run('aussen')])
    if(id&&!S.selectedIds.has(id)&&!mappedSensors.has(id)&&S.allDevices.some(d=>d.Internals?.NAME===id)) S.deviceStates[id]=await readState(id);
  if(S.screen==='dash') renderDash();
}

// Der "Aktualisieren"-Knopf im Dashboard-Header: anders als pollAll() (nur
// Messwerte bestehender Geräte) holt das zusätzlich die komplette
// Geräteliste neu — neue/geänderte FHEM-Geräte tauchen also auf, ohne dass
// die Seite komplett neu geladen (F5) werden muss. Läuft sichtbar (Icon
// dreht sich, kurzer Toast am Ende), damit klar ist, dass tatsächlich etwas
// passiert.
let _softReloadRunning=false;
async function softReload(){
  if(_softReloadRunning) return; // Doppelklick abfangen
  _softReloadRunning=true;
  const btn=document.getElementById('refresh-btn');
  if(btn) btn.classList.add('spinning');
  try{
    // Wichtig: nicht nur die rohe FHEM-Geräteliste, sondern auch die
    // App-eigene Konfiguration (Geräteauswahl, Sensoren/Heizung-Overrides,
    // eigene Kategorien, Räume, …) neu von FHEM laden — sonst bleiben z.B.
    // Änderungen sichtbar, die eigentlich schon längst gespeichert wurden,
    // bis man F5 drückt. Das war die eigentliche Lücke zu einem echten Reload.
    const [devData]=await Promise.all([
      fhemJson('jsonlist2'),
      loadConfig(),
    ]);
    S.allDevices=(devData.Results||[]).filter(d=>!EXCLUDED_TYPES.includes(d.Internals?.TYPE||''));
    await pollAll();
    render();
    showToast('Aktualisiert');
  }catch(e){
    showToast('Aktualisieren fehlgeschlagen: '+e.message, true);
  }finally{
    _softReloadRunning=false;
    if(btn) btn.classList.remove('spinning');
  }
}

// ── Setup ────────────────────────────────────────────────

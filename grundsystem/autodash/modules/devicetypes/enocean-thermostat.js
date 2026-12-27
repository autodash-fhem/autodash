// EnOcean-Raumfühler an der Wand, mit oder ohne Drehknopf (EEP A5-10-xx und Verwandte).
// Sie senden nur, nehmen also keine Befehle an. FHEM zeigt den letzten Wert für immer an;
// deshalb steht auf der Karte, wann der Fühler zuletzt gefunkt hat.
// Erkannt am FHEM-Modul und am Gerätenamen ("Wandthermostat.1").
(()=>{
  const ALT=24; // Stunden ohne Funk, danach gilt der Wert als überholt
  const zahl=(v,von,bis)=>{ const x=parseFloat(v); return x>=von&&x<=bis?x:NaN; };
  // Wunschtemperatur: vom Nutzer zugeordnet, vom Modul umgerechnet oder ein eigenes
  // userReading, das den Rohwert "setpoint" umrechnet. Sonst bleibt nur die Stellung des Knopfs.
  function wunsch(dev,st){
    const eigen=[...(dev.Attributes?.userReadings||'').matchAll(/([\w.-]+)(?::\S+)?\s*(?:[a-z]+\s*)?\{([^{}]*)\}/g)].filter(m=>/["']setpoint["']/.test(m[2])).map(m=>m[1]);
    for(const r of [S.deviceConfig?.[dev.Internals.NAME]?.targetReading,'setpointTemp','setpointScaled',...eigen]) if(r){ const x=zahl(st[r],4,40); if(!isNaN(x)) return {grad:x}; }
    const x=zahl(st.setpoint,0,255); return isNaN(x)?{}:{knopf:Math.round(x/2.55)};
  }
  FHEM.registerDeviceType({
    type:'enocean_thermostat', label:'Wandthermostat', icon:'ti-temperature',
    order:5, // vor dem allgemeinen Thermostat, dessen Muster den Namen auch trifft
    match:hay=>/EnOcean/i.test(hay)&&/thermostat|raumsensor|raumfühler/i.test(hay),
    renderCard(dev,{name,alias,icon,st}){
      const cfg=S.deviceConfig?.[name], feld=[cfg?.actualReading,'temperature','Temperatur'].find(r=>r&&!isNaN(parseFloat(st[r]))), ist=feld?parseFloat(st[feld]):NaN;
      const w=wunsch(dev,st), zeit=dev.Readings?.[feld]?.Time||'', her=alterText(zeit), alt=!!zeit&&(Date.now()-Date.parse(zeit.replace(' ','T')))/36e5>ALT;
      const grad=x=>x.toFixed(1).replace('.',',')+'°', ort=x=>Math.max(0,Math.min(100,(x-10)*5)).toFixed(1)+'%';
      return `<div class="dev-card${alt?' wt-alt':''}">
        <div class="card-head"><div class="card-name"><i class="ti ${icon}" aria-hidden="true"></i>${alias}</div><div class="card-val">${isNaN(ist)?'–':grad(ist)}</div></div>
        <div class="temp-bar-wrap" aria-hidden="true"><div class="temp-bar-track"><div class="temp-bar-fill" style="width:${isNaN(ist)?0:ort(ist)};${alt?'':`background:${tempColor(ist)}`}"></div>${w.grad?`<div class="temp-bar-target" style="left:${ort(w.grad)}"></div>`:''}</div></div>
        <dl class="wt-werte">${w.grad?`<div><dt>Wunsch am Drehknopf</dt><dd>${grad(w.grad)}</dd></div>`:w.knopf!==undefined?`<div><dt>Drehknopf</dt><dd>${w.knopf} %</dd></div>`:''}<div><dt>Zuletzt gemeldet</dt><dd>${her||'noch nie'}</dd></div></dl>
        ${alt?`<p class="wt-hinweis">${bIcon('ti-alert-triangle')}<span>Kein aktueller Wert. Oft hilft mehr Licht oder eine neue Batterie.</span></p>`:''}
      </div>`;
    }
  });
})();

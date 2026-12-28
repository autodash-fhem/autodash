// Bedienung oben auf der Seite eines Geräts. Zeitpläne und alles Weitere bringen Funktionen mit.
// Hinweis, wenn eine Funktion die Heizung gerade steuert
function gpAbgesenkt(n,typ){
  const a=typ==='thermostat'&&FHEM.run('heizung.abgesenkt',n), v=!a&&typ==='thermostat'&&FHEM.run('heizung.vorheizen',n);
  if(v&&!FHEM.alle('geraet.karte',n,typ,geraetZu(n)).length) return `<button class="b-breit gp-absenk" onclick="${v.js}">${bFleck('ti-flame','heiz')}<span><b>Heizt vor</b><small>${escapeHtml(v.text)}</small></span>${bIcon('ti-chevron-right')}</button>`;
  return a?`<button class="b-breit gp-absenk" onclick="${a.js}">${bFleck('ti-temperature-minus','heiz')}<span><b>Gerade abgesenkt</b><small>${escapeHtml(a.text)}</small></span>${bIcon('ti-chevron-right')}</button>`:'';
}

// Großes Bedienfeld oben auf der Seite
function gpBedienung(n,typ,d){
  const zu=S.deviceConfig?.[n]?.locked;
  if(typ==='shutter'){ const p=rolloPct(n), so=isSomfy(n), pause=String(S.deviceStates[n]?.manuellUebersteuerung)==='1';
    return `<div class="b-karte"><fieldset class="gp-rollo" ${zu?'disabled':''}>${bFenster(p,132,152)}<div><strong>${p===null?'–':Math.round(p)+' %'}</strong>${bRund('ti-arrow-up','Auf',`rolloFahr('${n}','auf')`,true)}${bRund(so?'My':'50','Zwischenstellung',`rolloFahr('${n}','my')`)}${bRund('ti-arrow-down','Zu',`rolloFahr('${n}','zu')`,true)}</div></fieldset>
      ${pause?`<div class="b-zwei gp-pause"><small>Automatik pausiert, weil du von Hand gefahren bist</small><button class="gv-knopf" onclick="resetAutomatik('${n}');renderVerwaltung()">Wieder an</button></div>`:''}${extraFieldsHtml(n,S.deviceStates[n]||{})}${FHEM.alle('geraet.karte',n,typ,d).join('')}</div>`; }
  if(typ==='thermostat'){ const w=thermoWerte(n), st=S.deviceStates[n]||{}, m=String(st.mode||st.controlMode||'').toLowerCase();
    return `<div class="b-karte"><fieldset class="gp-heiz" ${zu?'disabled':''}>${bRund('ti-minus','Kälter',`thermoUm('${n}',-.5)`)}${bRing((isNaN(w.soll)?'–':bGrad(w.soll))+'<small>Ziel</small>',(w.soll-10)/20,'heiz',150,14,34)}${bRund('ti-plus','Wärmer',`thermoUm('${n}',.5)`,true)}</fieldset>
      <p class="gp-jetzt">${isNaN(w.ist)?'':(a=>`<span class="${a?.alt?'ak-warn':''}">${bIcon(a?.alt?'ti-alert-triangle':'ti-temperature')}${a?.alt?`${bGrad(w.ist)}, zuletzt ${a.text}`:`jetzt ${bGrad(w.ist)}`}</span>`)(messAlter(n))}${isNaN(w.feuchte)?'':`<span>${bIcon('ti-droplet')}${Math.round(w.feuchte)} %</span>`}${w.heizt?`<span>${bIcon('ti-flame')}heizt</span>`:''}</p>
      <fieldset class="gp-modus" ${zu?'disabled':''}>${w.virtuell?'':`<button aria-pressed="${m==='auto'}" onclick="setThermoMode('${n}','auto')">Nach Plan</button><button aria-pressed="${/^manu/.test(m)}" onclick="setThermoMode('${n}','manual')">Von Hand</button>`}<button onclick="setThermoPreset('${n}','night')">Absenken</button></fieldset>${extraFieldsHtml(n,st)}${FHEM.alle('geraet.karte',n,typ,d).join('')}</div>`; }
  const mehr=FHEM.alle('geraet.karte',n,typ,d).join(''); return `<div class="gv-karte">${renderDevCard(d,typ)}</div>${mehr?`<div class="b-karte">${mehr}</div>`:''}`;
}
Object.assign(window,{gpBedienung,gpAbgesenkt});

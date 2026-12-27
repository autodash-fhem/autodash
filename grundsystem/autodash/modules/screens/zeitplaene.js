// Screen-Modul: Einstieg zu allen Zeitplänen und die Seite Sonnenschutz.
function renderZeitplaene(){
  const L=dashListen(), t=shutterWeekdayTimers(), an=t.filter(d=>d.Attributes?.disable!=='1').length;
  const tag=String(new Date().getDay()), sp=t.filter(d=>d.Attributes?.disable!=='1').map(d=>parseWeekdayTimerDef(d.Internals.DEF).segs.filter(s=>s.weekdays.includes(tag)&&s.action==='Hoch').map(s=>bStd(s.time))[0]).filter(x=>x!=null);
  const heiz=L.heizung.filter(id=>!isSensorDupId(id));
  app.innerHTML=bKopf('Zeitpläne','Rollläden und Heizung',{zurueck:"goScreen('automatik')"})+`<div class="b-seite">${FHEM.run('start.band')||''}
    ${t.length||L.rollo.length?bUeber('Rollläden')+`<button class="b-breit" onclick="goScreen('shuttertimers')">${bFenster(60,40,48)}<span><b>Alle Rollladen-Zeiten</b><small>${viele(an,'Zeitplan ist','Zeitpläne sind')} an${sp.length?', heute ab '+bUhr(Math.min(...sp)):''}</small></span>${bIcon('ti-chevron-right')}</button>`:''}
    ${heiz.length?bUeber('Heizung')+`<div class="b-karte b-liste">${sortIdsByRoomThenAlpha(heiz).map(id=>{ const w=thermoWerte(id); return `<div class="b-zeile"><button class="b-haupt" onclick="gvOeffnen('${id}')">${bRing(isNaN(w.ist)?'–':w.ist.toFixed(1).replace('.',','),(w.ist-10)/20,'heiz',48,6,13)}<span><b>${escapeHtml(nameVon(id))}</b><small>${escapeHtml(S.rooms.find(r=>r.deviceIds.includes(id))?.name||'Ohne Raum')}</small></span></button>${bIcon('ti-chevron-right','leise')}</div>`; }).join('')}</div>`:''}</div>`;
}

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
FHEM.registerScreen({id:'zeitplaene',render:renderZeitplaene,menu:{where:'automatik',reihe:10,geraete:['shutter','thermostat'],icon:'ti-calendar-time',farbe:'rollo',label:'Zeitpläne',sub:'Rollläden und Heizung'}});
FHEM.registerScreen({id:'sonnenschutz',render:renderSonnenschutz,menu:{where:'automatik',reihe:30,geraete:['shutter'],icon:'ti-sun',farbe:'licht',label:'Sonnenschutz',sub:'Schließt bei Hitze',
  stand:()=>{ const d=sonnenschutzDevice(); return !d?'Nicht eingerichtet':/^on$/i.test(d.Internals?.STATE||'')?'An':'Aus'; }}});
[renderZeitplaene,renderSonnenschutz].forEach(f=>{ window[f.name]=f; });

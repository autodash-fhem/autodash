// Funktion Zeitpläne: Übersicht unter Automatik und Beiträge zu den Seiten des Grundsystems.
function renderZeitplaene(){
  const L=dashListen(), t=shutterWeekdayTimers(), an=t.filter(d=>d.Attributes?.disable!=='1').length;
  const tag=String(new Date().getDay()), sp=t.filter(d=>d.Attributes?.disable!=='1').map(d=>parseWeekdayTimerDef(d.Internals.DEF).segs.filter(s=>s.weekdays.includes(tag)&&s.action==='Hoch').map(s=>bStd(s.time))[0]).filter(x=>x!=null);
  const heiz=L.heizung.filter(id=>!isSensorDupId(id));
  app.innerHTML=bKopf('Zeitpläne','Rollläden und Heizung',{zurueck:"goScreen('automatik')"})+`<div class="b-seite">${FHEM.run('start.band')||''}
    ${t.length||L.rollo.length?bUeber('Rollläden')+`<button class="b-breit" onclick="goScreen('shuttertimers')">${bFenster(60,40,48)}<span><b>Alle Rollladen-Zeiten</b><small>${viele(an,'Zeitplan ist','Zeitpläne sind')} an${sp.length?', heute ab '+bUhr(Math.min(...sp)):''}</small></span>${bIcon('ti-chevron-right')}</button>`:''}
    ${heiz.length?bUeber('Heizung')+`<div class="b-karte b-liste">${sortIdsByRoomThenAlpha(heiz).map(id=>{ const w=thermoWerte(id); return `<div class="b-zeile"><button class="b-haupt" onclick="gvOeffnen('${id}')">${bRing(isNaN(w.ist)?'–':w.ist.toFixed(1).replace('.',','),(w.ist-10)/20,'heiz',48,6,13)}<span><b>${escapeHtml(nameVon(id))}</b><small>${escapeHtml(S.rooms.find(r=>r.deviceIds.includes(id))?.name||'Ohne Raum')}</small></span></button>${bIcon('ti-chevron-right','leise')}</div>`; }).join('')}</div>`:''}</div>`;
}
FHEM.registerScreen({id:'zeitplaene',render:renderZeitplaene,menu:{where:'automatik',reihe:10,geraete:['shutter','thermostat'],icon:'ti-calendar-time',farbe:'rollo',label:'Zeitpläne',sub:'Rollläden und Heizung'}});
Object.assign(window,{renderZeitplaene});
// Was heute von selbst passiert, als [Stunde, Symbol, Farbe, Text]
function zpHeute(){
  const tag=String(new Date().getDay()), auf={}, zu={}, plus=(o,t)=>{ if(t!==null) o[t]=(o[t]||0)+1; }, out=[];
  shutterWeekdayTimers().filter(d=>d.Attributes?.disable!=='1').forEach(d=>parseWeekdayTimerDef(d.Internals.DEF).segs.filter(s=>s.weekdays.includes(tag)).forEach(s=>plus(s.action==='Hoch'?auf:s.action==='Runter'?zu:{},bStd(s.time))));
  const oft=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,1).map(x=>+x[0]);
  oft(auf).forEach(t=>out.push([t,'ti-arrow-up','rollo','Rollläden auf']));
  oft(zu).forEach(t=>out.push([t,'ti-arrow-down','rollo','Rollläden zu']));
  const sommer=/^an$/i.test(sommermodusDevice()?.Internals?.STATE||''), sm=/(\d{2}:\d{2}):\d{2}/.exec(sonnenuntergangCheckTimeText(sonnenuntergangCheckDevice())||'');
  if(sm&&!sommer&&!Object.keys(zu).length) out.push([bStd(sm[1]),'ti-arrow-down','rollo','Rollläden zu']);
  const kurz=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][+tag], warm={}, kalt={};
  S.allDevices.filter(d=>d.Internals?.TYPE==='MAX').forEach(d=>{ const l=maxPlan(d,kurz); let a=null,k=null; l.forEach(([t,g],i)=>{ if(i&&g>l[i-1][1]&&a===null) a=t; if(i&&g<l[i-1][1]) k=t; }); plus(warm,a); plus(kalt,k); });
  oft(warm).forEach(t=>out.push([t,'ti-temperature','heiz','Heizung wärmer']));
  oft(kalt).forEach(t=>out.push([t,'ti-moon','heiz','Heizung kühler']));
  return out;
}
FHEM.on('heute',zpHeute);
// Kachel unter Automatik: Im Sommer bleiben die Rollläden abends offen
let zpSunset=0;
FHEM.on('automatik.kacheln',()=>{
  if(Date.now()-zpSunset>60000){ zpSunset=Date.now(); refreshSonnenuntergangCheck(); }
  const s=sommermodusDevice(), an=/^an$/i.test(s?.Internals?.STATE||''); return s?bKachel('ti-sunset-2','heiz','Sommermodus',an?'An, abends bleibt offen':'Aus, abends geht zu',`toggleSommermodus(${!an})`,an?'An':''):'';
});
FHEM.on('geraet.seite',(n,typ)=>gpKarte(n,typ));
FHEM.on('fest',()=>/^(Sommermodus|Tageszeit|Sonnen(auf|unter)gang\.Check|Rolladen\.Zeitsteuerung.*|RolladenTimer.*)$/);
FHEM.on('regel.zeigen',n=>/^(Sonnen(auf|unter)gang\.Check|Rolladen\.Zeitsteuerung)/.test(n)); // gehören zu den Plänen, sind aber als Regel änderbar
FHEM.registerFunktion('zeitplaene',{}); // Pläne und Zeitgeber gehören dir und bleiben beim Entfernen in FHEM

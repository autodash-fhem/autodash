// Funktion Zeitpläne: der Plan auf der Seite eines Geräts.
const gpMarke=(t,f)=>`<em class="b-marke fest f-${f}">${t}</em>`;
// Zeiten eines WeekdayTimer für heute als Balken
function gpBalken(timer,f){
  const l=timer.flatMap(d=>parseWeekdayTimerDef(d.Internals.DEF).segs).filter(s=>s.weekdays.includes(gpTag())), z=a=>l.filter(s=>s.action===a).map(s=>bStd(s.time)).filter(x=>x!==null).sort((a,b)=>a-b);
  const auf=z('Hoch'), zu=z('Runter'); if(!auf.length&&!zu.length) return '<p class="ga-text">Heute fährt er nicht.</p>';
  const sp=auf.map(a=>[a,zu.find(x=>x>a)??null]); if(!sp.length) return bTag([[0,zu[0]]],f);
  return bTag(sp.slice(0,1),f);
}
function gpZeiten(d,f,ohneSchalter){
  const n=d.Internals.NAME, an=d.Attributes?.disable!=='1';
  return `<div class="gp-timer${an||ohneSchalter?'':' aus'}">${ohneSchalter?'':`<div class="b-zwei"><small>${escapeHtml(n.replace(/^RolladenTimer(\d+).*$/,'Profil $1'))}</small>${bSchalter(an,n+' an',`wtSetEnabled('${n}',this.checked)`)}</div>`}${wtZeilenHtml(d)}
    <div class="b-zwei"><button class="b-text" onclick="wtAddSegment('${n}')">+ Zeitpunkt</button><button class="b-text rot" onclick="deleteTimerDevice('${n}')">Zeitplan löschen</button></div></div>`;
}
// Fährt n mit, wenn die Gruppe t fährt? Eine Regel hört auf t und schaltet n, auch über
// eine weitere Gruppe: "Alles" schaltet "Erdgeschoss", das schaltet die Küche.
function gpFaehrtMit(t,n,tiefe=0,war=new Set()){
  if(!GV.bestand||war.has(t)||tiefe>3) return false; war.add(t);
  const R=GV.bestand.filter(x=>x.t==='structure'?x.n===t:x.t==='notify'?rlHat(x.def.split(/\s/)[0],t):x.t==='DOIF'&&rlHat(x.def,t)), ziel=x=>x.t==='notify'?x.def.replace(/^\S+/,''):x.def;
  if(R.some(x=>rlHat(ziel(x),n))) return true;
  const Z=candidateShutterTargets().filter(h=>h!==t&&R.some(x=>rlHat(ziel(x),h)));
  return Z.some(h=>gpFaehrtMit(h,n,tiefe+1,war));
}
function gpGruppen(n){
  if(!GV.bestand) return [];
  const ziele=new Map(); shutterWeekdayTimers().filter(d=>!FHEM.run('rollladen.timerAusblenden',d)).forEach(d=>{ const t=parseWeekdayTimerDef(d.Internals.DEF).target; if(t!==n) ziele.set(t,[...(ziele.get(t)||[]),d]); });
  return [...ziele].filter(([t])=>gpFaehrtMit(t,n));
}
function gpRolloNormal(n,F){
  const eigene=shutterWeekdayTimers().filter(d=>!FHEM.run('rollladen.timerAusblenden',d)&&parseWeekdayTimerDef(d.Internals.DEF).target===n), pausiert=new Set(F?.pausiert||[]), an=d=>d.Attributes?.disable!=='1'||pausiert.has(d.Internals.NAME);
  const G=gpGruppen(n).map(([t,l])=>[t,l.filter(an)]).filter(([,l])=>l.length), gilt=[...eigene.filter(an),...G.flatMap(([,l])=>l)];
  GP.leer=!gilt.length;
  return `${gilt.length?gpBalken(gilt,'rollo'):`<p class="ga-text">${eigene.length?'Sein Zeitplan ist ausgeschaltet.':'Dieser Rollladen hat noch keinen Zeitplan.'}</p>`}
    ${G.map(([t,l])=>`<button class="b-breit flach" onclick="gvOeffnen('${t}')">${bFleck('ti-stack-2','regel')}<span><b>Fährt mit: ${escapeHtml(nameVon(t))}</b><small>${l.map(d=>parseWeekdayTimerDef(d.Internals.DEF).segs.map(s=>`${rlTage(s.weekdays)} ${s.time} ${WT_ACTION_LABELS[s.action]||s.action}`).join(', ')).join(', ')}</small></span>${bIcon('ti-chevron-right')}</button>`).join('')}
    ${eigene.sort((a,b)=>an(b)-an(a)).map(d=>gpZeiten(d,'rollo')).join('')}
    ${eigene.length?'':`<button class="back-btn" onclick="gpAnlegen('${n}')">Eigenen Zeitplan anlegen</button>`}`;
}
// Neuer Zeitplan kommt in das Profil, das gerade gilt
function gpAnlegen(n){
  const an={}; shutterWeekdayTimers().filter(d=>d.Attributes?.disable!=='1').forEach(d=>{ const m=/^RolladenTimer(\d+)/.exec(d.Internals.NAME); if(m) an[m[1]]=(an[m[1]]||0)+1; });
  createProfileTimer(+(Object.entries(an).sort((a,b)=>b[1]-a[1])[0]?.[0]||1),n);
}
// Wie viele Nachrichten warten auf den Funk? MAX darf nur 1 % der Zeit senden.
const GQ={n:0,zeit:0};
function gpWarteschlange(){
  if(Date.now()-GQ.zeit>15000){ GQ.zeit=Date.now(); fhemJson('jsonlist2 TYPE=CUL_MAX sq').then(r=>{ const n=(r.Results||[]).reduce((a,x)=>a+(+x.Internals?.sq||0),0); if(n!==GQ.n){ GQ.n=n; if(S.screen==='verwaltung'&&GV.v==='geraet') renderVerwaltung(); } }).catch(()=>{}); }
  return GQ.n;
}
// Hält sich ein MAX-Ventil an den Plan p (weekprofile-Format, ohne p: der Plan im Ventil)?
// Das Ventil meldet seinen eigenen Plan erst, wenn die Übertragung angekommen ist.
function gpAbweichung(n,p,neuSenden){
  if(FHEM.run('heizung.abgesenkt',n)||FHEM.run('heizung.vorheizen',n)) return '';
  const d=gvDev(n); if(d?.Internals?.TYPE!=='MAX') return '';
  const tag=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date().getDay()], j=bJetzt(), jetzt=l=>l.filter(x=>x[0]<=j).pop()?.[1], ventil=jetzt(maxPlan(d,tag));
  const plan=p?jetzt((p[tag]?.time||[]).map((t,i)=>[i?bStd(p[tag].time[i-1]):0,parseFloat(p[tag].temp[i])])):ventil, w=thermoWerte(n), st=S.deviceStates[n]||{};
  if(plan===undefined||isNaN(plan)) return '';
  (S.planTemp??={})[n]=plan;
  const sq=gpWarteschlange(), warten=sq?` Noch ${sq===1?'eine Nachricht wartet':sq+' Nachrichten warten'} auf den Funk${sq>5?', das kann bis zu '+(sq*122>5400?(sq*122/3600).toFixed(1).replace('.',',')+' Stunden':Math.ceil(sq*2.04)+' Minuten')+' dauern':''}. Nicht noch einmal übertragen, es geht von selbst weiter.`:'';
  const box=(t,k)=>`<div class="info-box warn gp-abw"><span>${t}</span>${k}</div>`;
  if(p&&ventil!==undefined&&Math.abs(ventil-plan)>.2) return box(`Das Ventil hat diesen Plan noch nicht bestätigt. Laut Plan gelten jetzt ${bGrad(plan)}, im Ventil stehen ${bGrad(ventil)}.${warten}`,sq?'':`<button class="gv-knopf" onclick="${neuSenden}">Noch einmal übertragen</button>`);
  if(isNaN(w.soll)||Math.abs(w.soll-plan)<=.2||FHEM.run('heizung.komfort',n)) return '';
  const hand=/^man/.test(String(st.mode||'').toLowerCase());
  return box(`Laut Plan gelten jetzt ${bGrad(plan)}, das Ventil steht auf ${bGrad(w.soll)}${hand?', weil es von Hand gestellt ist':''}.${warten}`,`<button class="gv-knopf" onclick="setThermoMode('${n}','auto');showToast('Wird ans Ventil geschickt')">Plan jetzt anwenden</button>`);
}
function gpHeizung(n){
  const d=gvDev(n); let bild='';
  const N=FHEM.run('geraet.ferien',n,'thermostat')?.normal;
  if(N){
    const k='s:'+n; gpPlanHolen(k,N.wp,N.profil); const p=GP.plan[k];
    return `${!p?'<p class="ga-text">Wird geladen …</p>':p.leer?'<p class="ga-text">Der normale Plan ist nicht lesbar.</p>':gpHeizBild(p)}<button class="back-btn" onclick="GP.plan={};openWeekProfile('${n}',{dev:'${N.wp}',profile:'${N.profil}',back:'verwaltung'})">Zeiten und Temperaturen ändern</button>`;
  }
  if(d?.Internals?.TYPE==='MAX'){ const l=maxPlan(d,['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][+gpTag()]); if(l.length) bild=bStufen(l); if(l.length&&!FHEM.run('geraet.ferien',n,'thermostat')?.gilt) bild+=gpAbweichung(n); }
  else{ const wp=weekprofileFor(n), t=isVirtualThermo(n)?weekdayTimerFor(n):null; if(wp){ const k='n:'+n; gpPlanHolen(k,wp,t?'':'master',t); const p=GP.plan[k]; bild=!p?'<p class="ga-text">Wird geladen …</p>':p.leer?'':gpHeizBild(p); } }
  GP.leer=!bild;
  return `${bild||'<p class="ga-text">Noch kein Heizplan vorhanden.</p>'}<button class="back-btn" onclick="GP.plan={};openWeekProfile('${n}',{back:'verwaltung'})">Zeiten und Temperaturen ändern</button>`;
}
function gpKarte(n,typ){
  if(typ!=='shutter'&&typ!=='thermostat') return '';
  const F=FHEM.run('geraet.ferien',n,typ), V=F?.verreist; if(GP.dev!==n){ GP.dev=n; GP.an=V?.gilt?'verreist':F?.gilt?'ferien':'normal'; } if(!F||GP.an==='verreist'&&!V) GP.an='normal';
  GP.leer=false; const an=GP.an, inhalt=an==='verreist'?V.html:an==='ferien'?F.html:typ==='shutter'?gpRolloNormal(n,F):gpHeizung(n);
  const marke=!F?'':an==='verreist'?gpMarke(V.gilt?'gilt gerade':V.wann,V.gilt?'ferien':'grau'):an==='ferien'?gpMarke(F.gilt?'gilt gerade':F.wann||'gilt in den Ferien',F.gilt?'ferien':'grau')
    :F.gilt||V?.gilt&&typ==='thermostat'?gpMarke(F.bis?'pausiert bis '+F.bis:'pausiert','ferien'):V?.gilt?gpMarke('gilt mit Versatz','ferien'):GP.leer?'':gpMarke('gilt gerade','rollo');
  return `<div class="b-karte gp"><div class="b-zwei"><b>${typ==='shutter'?'Zeitplan':'Heizplan'}</b>${marke}</div>
    ${F?bSeg([['normal','Normal','ti-home',"gpWechsel('normal')"],['ferien','Ferien','ti-beach',"gpWechsel('ferien')"],...(V?[['verreist','Verreist','ti-plane',"gpWechsel('verreist')"]]:[])],an,an==='normal'?'rollo':'ferien'):''}
    ${inhalt}</div>`;
}
function gpWechsel(a){ GP.an=a; const y=scrollY; renderVerwaltung(); scrollTo(0,y); }
Object.assign(window,{gpBalken,gpZeiten,gpFaehrtMit,gpGruppen,gpAnlegen,gpAbweichung,gpKarte,gpWechsel});

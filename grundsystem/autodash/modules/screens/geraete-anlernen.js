// Geräte-Assistent, Teil Anlernfenster: Neue Geräte legt FHEM nur an, solange "autocreate" läuft.
// AutoDash schaltet es gezielt für kurze Zeit ein und danach wieder aus. Was sich in der Zeit
// meldet, steht zur Auswahl; nur Ausgewähltes bleibt, den Rest entfernt AutoDash wieder aus FHEM.
// Ein Zeitgeber in FHEM beendet das Fenster auch, wenn die App vorher geschlossen wird.
// Readings an AutoDash_Config: anlernen = "<Ende> <autocreate-Name>", anlernFunde = noch nicht entschieden.
const AL={an:false,bis:0,art:'',vorher:new Set(),neu:[],wahl:new Set(),offen:[],vorbei:false,ueberspringt:'',stand:''};
const E=escapeHtml, AL_UHR='autodash_anlernen';
const AL_ART={MQTT2_DEVICE:'WLAN',CUL_HM:'HomeMatic',MAX:'MAX!',EnOcean:'EnOcean',ZWave:'Z-Wave',IT:'Intertechno'};
const alConf=async()=>(await fhemJson('jsonlist2 '+CFG_DEVICE)).Results?.[0]?.Readings||{};
const alSetzen=(k,v)=>gaOk(`setreading ${CFG_DEVICE} ${k} ${v||'-'}`);
const alNamen=async()=>(await gaPerl('{join(" ",map{$_.":".$defs{$_}{TYPE}} grep{!$defs{$_}{TEMPORARY}&&$defs{$_}{TYPE}} sort keys %defs)}')).split(' ').map(x=>x.split(':'));
// Eine empfangene Somfy-Fernbedienung darf FHEM nie nachahmen: Es würde mit ihrer Kennung senden,
// ihr Zähler liefe davon, und der Rollladen hörte nicht mehr auf die echte Fernbedienung.
const alNurZeigen=n=>gaDev(n)?.Internals.TYPE==='SOMFY';
const alGibt=l=>l.filter(n=>gaDev(n));

async function alStart(sek,art){
  await ensureConfigDevice();
  const ac=((await fhemJson('jsonlist2 TYPE=autocreate')).Results||[])[0], aus=ac?.Attributes?.disable==='1';
  let name=ac?.Internals?.NAME; const befristet=/^\d+ /.test((await alConf()).anlernen?.Value||'');
  AL.vorher=new Set((await alNamen()).map(x=>x[0]).filter(n=>!AL.neu.includes(n)));
  AL.ueberspringt=ac?.Attributes?.ignoreTypes||''; AL.vorbei=false; AL.art=art;
  if(!name||aus||befristet){ // sonst hat es jemand dauerhaft eingeschaltet, dann bleibt es so
    if(!name){ name='autocreate'; await gaOk('define autocreate autocreate'); await gaOk('attr autocreate filelog ./log/%NAME-%Y.log'); }
    const hms=new Date((sek+20)*1000).toISOString().slice(11,19);
    if(await gvDa(AL_UHR)) await gaOk('delete '+AL_UHR);
    // Erst der Zeitgeber, dann einschalten: So bleibt es nie versehentlich an
    await gvTu('CommandDefine',`-temporary ${AL_UHR} at +${hms} attr ${name} disable 1; setreading ${CFG_DEVICE} anlernen -; save`);
    await alSetzen('anlernen',`${Math.floor(Date.now()/1000)+sek+20} ${name}`); await gaOk(`attr ${name} disable 0`);
  }
  AL.an=true; AL.bis=Date.now()+sek*1000;
}
async function alZu(){
  if(!AL.an) return; AL.an=false; AL.bis=0; AL.vorbei=true;
  try{ await alSuchen(); await alAusschalten(); }catch(e){ console.warn('Anlernfenster:',e); } // spätestens der Zeitgeber schließt es
}
async function alAusschalten(){
  const m=/^\d+ (\S+)/.exec((await alConf()).anlernen?.Value||''); if(!m) return;
  await gaOk(`attr ${m[1]} disable 1`); await alSetzen('anlernen',''); if(await gvDa(AL_UHR)) await gaOk('delete '+AL_UHR); await fhemPost('save');
}
// Nach einem FHEM-Neustart mitten im Fenster fehlt der Zeitgeber: abgelaufene Fenster schließen
async function alAufraeumen(){
  const c=await alConf(), m=/^(\d+) /.exec(c.anlernen?.Value||''); if(m&&+m[1]*1000<Date.now()-15000) await alAusschalten();
  AL.offen=(c.anlernFunde?.Value||'').split(' ').filter(x=>x&&x!=='-');
}
async function alSuchen(){
  const alle=await alNamen(), da=new Set(alle.map(x=>x[0])), neu=alle.filter(([n,t])=>!AL.vorher.has(n)&&!GA_NICHT.test(t)&&!EXCLUDED_TYPES.includes(t)).map(x=>x[0]);
  if(neu.length) await gaNachladen(neu);
  // Nur was über Funk oder WLAN hereinkam. Kanäle von HomeMatic zählen zu ihrem Gerät
  const l=neu.filter(n=>{ const d=gaDev(n), t=d?.Internals.TYPE; return d&&(t==='MQTT2_DEVICE'||d.Internals.IODev||GA_ECHT.test(t))&&!(t==='CUL_HM'&&(d.Internals.DEF||'').trim().length===8)&&!/^(VIRTUAL|ACTIONDETECTOR|CCU-FHEM)$/.test(d.Attributes?.model||''); });
  AL.neu=[...AL.neu.filter(n=>da.has(n)),...l.filter(n=>!AL.neu.includes(n))]; [...AL.wahl].forEach(n=>{ if(!AL.neu.includes(n)) AL.wahl.delete(n); });
  if(AL.neu.join()!==AL.offen.join()){ AL.offen=[...AL.neu]; await alSetzen('anlernFunde',AL.neu.join(' ')); }
  const stand=JSON.stringify(AL.neu.map(alInfo)), anders=stand!==AL.stand; AL.stand=stand; return anders;
}
function alInfo(n){
  const d=gaDev(n); if(!d) return ['','']; const r=Object.entries(d.Readings||{}), zeit=r.map(x=>x[1].Time||'').filter(x=>/^\d{4}-/.test(x)).sort().pop()||'';
  const w=r.filter(([k,v])=>/^(temperature|humidity|measured-temp|desired-temp|contact|motion|battery|buttons|level|pct|state)$/i.test(k)&&String(v.Value).length<22&&!/^(\?\?\?|defined|initialized|Initialized)$/.test(v.Value)).slice(0,2).map(([k,v])=>`${({temperature:'Temperatur','measured-temp':'Temperatur',humidity:'Feuchte',battery:'Batterie',state:'Zustand'})[k]||k} ${v.Value}`);
  if(alNurZeigen(n)) return ['Somfy-Fernbedienung',n,'Lässt sich nicht übernehmen, weil sonst die Fernbedienung selbst aussteigen kann'];
  const titel=gaModellVon(d)||gaTitel(d);
  return [titel,[AL_ART[d.Internals.TYPE]||d.Internals.TYPE,titel===n?'':n].filter(Boolean).join(', '),[...w,zeit?'zuletzt '+zeit.slice(11,19)+' Uhr':''].filter(Boolean).join(', ')];
}
const AL_SEITEN=['funk','wlan','it','auswahl'];
const alHier=()=>S.screen==='geraete'&&AL_SEITEN.includes(GA.v);
const alMalen=()=>{ if(alHier()&&!GA.laden){ const y=scrollY; renderGeraete(); scrollTo(0,y); } };
let alLaeuft=false, alErst=false;
setInterval(async()=>{
  if(alLaeuft||!S.fhemUrl) return; alLaeuft=true;
  try{
    if(!alErst){ alErst=true; await alAufraeumen(); }
    if(AL.an){
      if(!alHier()||Date.now()>AL.bis){ await alZu(); await gaPruefen(); alMalen(); }
      else if(!document.hidden&&(AL.takt=(AL.takt||0)+1)%3===0){ const vor=AL.neu.length; if(await alSuchen()){ alMalen(); if(!vor&&AL.neu.length) $('al-liste')?.scrollIntoView({behavior:'smooth',block:'center'}); } }
      const z=$('al-zeit'); if(z) z.textContent=alRest();
    }
  }catch(e){ console.warn('Anlernfenster:',e); }
  alLaeuft=false;
},1000);
const alRest=()=>{ const s=Math.max(0,Math.ceil((AL.bis-Date.now())/1000)); return s>=60?`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')} Minuten`:`${s} Sekunden`; };

function alWahl(i,an){ const n=AL.neu[i]; an&&!alNurZeigen(n)?AL.wahl.add(n):AL.wahl.delete(n); alMalen(); }
// Behalten, was ausgewählt ist; alles andere aus diesem Fenster wieder löschen
async function alNehmen(keins){
  const ja=keins?[]:AL.neu.filter(n=>AL.wahl.has(n)); if(!keins&&!ja.length) return;
  GA.laden=true; GA.fehler=''; renderGeraete(); const fehler=[];
  try{
    if(window.FK?.bis) await fkEnde(); await alZu();
    for(const n of AL.neu.filter(x=>!ja.includes(x))) try{ await alLoeschen(n); }catch(e){ fehler.push(n+': '+e.message); }
    await alSetzen('anlernFunde',''); await fhemPost('save'); AL.neu=[]; AL.wahl.clear(); AL.offen=[]; AL.vorbei=false; AL.stand='';
    const da=new Set((await alNamen()).map(x=>x[0])); S.allDevices=S.allDevices.filter(d=>da.has(d.Internals?.NAME)); await gaPruefen();
  }catch(e){ fehler.push(e.message); }
  GA.laden=false;
  if(ja.length){ // HomeMatic: Bedient wird oft ein Kanal, nicht das Gerät selbst
    const n=ja[0], def=gaDev(n)?.Internals.TYPE==='CUL_HM'?gaDev(n).Internals.DEF:'', ziel=GA.neu.includes(n)||!def?n:GA.neu.find(x=>(gaDev(x)?.Internals.DEF||'').startsWith(def))||n;
    await gaOeffnen(ziel);
  }else gaZeige('start');
  if(fehler.length){ GA.fehler='Nicht entfernt: '+fehler.join(' '); renderGeraete(); }
}
async function alSomfy(){ await alNehmen(true); if(!GA.fehler) window.sdZeige?sdZeige('somfy'):gaInstallieren('funk'); }
async function alLoeschen(n){
  const log='FileLog_'+n;
  for(const x of (await gaPerl(`{join(" ",grep{$_=~/^SVG_\\Q${n}\\E(_\\d+)?$/}keys %defs)}`)).split(' ').filter(Boolean)) await gvTu('CommandDelete',x);
  if(await gvDa(log)){ const datei=await gaPerl(`{$defs{"${log}"}{currentlogfile}//""}`); await gvTu('CommandDelete',log); if(datei.includes(n)) await gaPerl(`{unlink(pack("H*","${gvHex(datei)}"));""}`); }
  const typ=gaDev(n)?.Internals.TYPE; if(await gvDa(n)) await gvTu('CommandDelete',n);
  // Manche Module (Intertechno) behalten eine leere Hülle der Adresse und melden das Gerät dann nie wieder
  if(/^\w+$/.test(typ||'')) await gaPerl(`{my $p=$modules{"${typ}"}{defptr};if(ref($p) eq "HASH"){foreach my $c (keys %{$p}){delete $p->{$c} if(ref($p->{$c}) eq "HASH"&&!%{$p->{$c}})}}""}`);
}
function alListe(){
  if(!AL.neu.length) return '';
  const k=AL.neu.filter(n=>AL.wahl.has(n)).length, w=AL.neu.length-k, nurSomfy=AL.neu.every(alNurZeigen);
  return `<div class="field-label" id="al-liste">${AL.neu.length===1?'Gemeldet hat sich':'Gemeldet haben sich '+AL.neu.length+' Geräte'}</div><div class="dev-card b-liste">${AL.neu.map((n,i)=>{ const [t,a,z]=alInfo(n); return `<label class="b-zeile"><span class="b-haupt"><span><b>${E(t)}</b><small style="display:block;color:var(--t2)">${E(a)}</small>${z?`<small style="display:block;color:var(--t2)">${E(z)}</small>`:''}</span></span>${alNurZeigen(n)?'':`<input type="checkbox" ${AL.wahl.has(n)?'checked':''} onchange="alWahl(${i},this.checked)" aria-label="${E(t)} übernehmen">`}</label>`; }).join('')}</div>
    ${nurSomfy?'<p class="ga-text">Um einen Somfy-Rollladen zu steuern, bekommt AutoDash eine eigene Fernbedienung.</p><button class="go-btn" onclick="alSomfy()">Somfy-Rollladen einrichten</button>':`<p class="ga-text">Wähle aus, was dir gehört. ${AL.an?'Unsicher? Betätige dein Gerät noch einmal, dann ändert sich seine Uhrzeit. ':''}Alles andere entfernt AutoDash wieder aus FHEM.</p>
    <button class="go-btn" ${k?'':'disabled'} onclick="alNehmen()">${k?`${k===1?'Eins':k} übernehmen${w?`, ${w===1?'eins':w} entfernen`:''}`:'Erst auswählen'}</button>`}<button class="back-btn" onclick="alNehmen(true)">${nurSomfy?'Nur entfernen':AL.neu.length===1?'Gehört mir nicht, entfernen':'Keins davon, alle entfernen'}</button>`;
}
const alNichts=()=>AL.vorbei&&!AL.neu.length?`<div class="info-box warn"><span>Es hat sich kein neues Gerät gemeldet.${AL.ueberspringt?` FHEM überspringt nach deiner Einstellung „${E(AL.ueberspringt)}“.`:''}</span></div>`:'';
// Wartebereich für WLAN und Fernbedienung; Funk hat seinen eigenen Countdown
function alBereich(sek,art,knopf,titel,text){
  if(AL.an) return `<div class="ga-warte"><i class="ti ti-wifi" aria-hidden="true"></i><span><b>${titel}</b><small>${text} Noch <span id="al-zeit">${alRest()}</span>.</small></span></div>${alListe()}<button class="back-btn" onclick="alStopp()">Nicht mehr warten</button>`;
  return AL.neu.length?alListe():`${AL.art===art?alNichts():''}<button class="go-btn" onclick="alLos(${sek},'${art}')">${AL.vorbei&&AL.art===art?'Noch einmal warten':knopf}</button>`;
}
async function alLos(sek,art){ GA.laden=true; GA.fehler=''; renderGeraete(); try{ await alStart(sek,art); }catch(e){ GA.fehler='Das Warten ließ sich nicht starten: '+e.message; } GA.laden=false; renderGeraete(); }
async function alStopp(){ await alZu(); if(!AL.neu.length) AL.vorbei=false; renderGeraete(); }
// Später weitermachen: Funde, über die noch nicht entschieden wurde
async function alOffen(){ GA.laden=true; gaZeige('auswahl'); try{ await gaNachladen(AL.offen); }catch(e){ GA.fehler=e.message; } AL.neu=alGibt(AL.offen); GA.laden=false; if(AL.neu.length) renderGeraete(); else{ AL.offen=[]; gaZeige('start'); } }
GA.seiten.auswahl=()=>['Was gehört dir?','Beim letzten Anlernen gemeldet',GA.laden?'<p class="ga-text">Einen Moment …</p>':alListe()];
// Gehört ein neuer Eintrag zu einem noch nicht entschiedenen Fund? Bei HomeMatic auch als Kanal
const alGehoertZu=n=>AL.offen.some(o=>o===n||gaDev(n)?.Internals.TYPE==='CUL_HM'&&gaDev(n).Internals.device===o);
const alHinweis=()=>AL.offen.length&&!AL.an?`<div class="dev-card ga-liste">${gaZeile(AL.offen.length===1?'Ein Gerät wartet auf deine Auswahl':AL.offen.length+' Geräte warten auf deine Auswahl','Beim letzten Anlernen gemeldet','alOffen()')}</div>`:'';
Object.assign(window,{AL,alStart,alZu,alWahl,alNehmen,alListe,alBereich,alLos,alStopp,alOffen,alNichts,alHinweis,alGehoertZu,alSomfy});

// Funktion: Auto. Zeigt Standort, Ladestand und Zustand eines MG mit iSMART.
// Ein Programm auf dem Server holt die Werte bei iSMART ab. FHEM lädt und startet es selbst
// (server/selbst.py, Ordner autodash-auto neben fhem.pl, n.AutoStand hält es am Laufen). Wer FHEM
// das Passwort nicht anvertrauen will, nimmt stattdessen den Serverbefehl (server/start.sh). Es
// sendet sie per MQTT unter autodash/auto/… . Das Gerät "AutoStand" nimmt sie an. Es gibt nur den letzten
// Standort, keinen Verlauf. Klima, Laden und geplante Fahrten stehen in steuern.js,
// Ladebuch, Verbrauch und Kosten in buch.js, der Routenplaner in abrp.js.
const E=escapeHtml, AT='AutoStand', AT_VERSION='4', AT_KARTE='fhem_auto_karte', AT_NAH=0.25;
const AU_={d:null,pfad:'',port:1883,server:null,laedt:false,tut:false,meldung:'',karte:false,gefragt:0,setup:false,geladen:false,ordner:'',st:null,befehl:false,nutzer:''};
try{ AU_.karte=localStorage.getItem(AT_KARTE)==='1'; }catch(e){}
const atR=k=>AU_.d?.Readings?.[k]?.Value??'', atZahl=k=>{ const v=parseFloat(atR(k)); return isNaN(v)?null:v; }, atJa=k=>/^(true|1)$/i.test(atR(k)), atDa=()=>!!AU_.d;
const atHat=()=>atDa()&&(atZahl('ladestand')!==null||atZahl('breite')!==null);

const AT_LISTE=[['drivetrain/soc','ladestand'],['drivetrain/range','reichweite'],['drivetrain/mileage','kilometer'],['drivetrain/charging','laedt'],['drivetrain/chargerConnected','stecker'],['drivetrain/remainingChargingTime','restzeit'],['drivetrain/running','faehrt'],['drivetrain/auxiliaryBatteryVoltage','batterie12'],['climate/interiorTemperature','kabine'],['doors/locked','verriegelt'],
  ['doors/driver','tuer_vl'],['doors/passenger','tuer_vr'],['doors/rearLeft','tuer_hl'],['doors/rearRight','tuer_hr'],['doors/boot','kofferraum'],['doors/bonnet','haube'],['windows/driver','fenster_vl'],['windows/passenger','fenster_vr'],['windows/rearLeft','fenster_hl'],['windows/rearRight','fenster_hr'],['windows/sunRoof','dach'],
  ['location/latitude','breite'],['location/longitude','laenge'],['refresh/lastVehicleState','stand'],['info/model','modell'],['climate/remoteClimateState','klima'],['climate/exteriorTemperature','aussen'],['climate/rearWindowDefrosterHeating','heckscheibe'],['drivetrain/batteryHeating','batterieheizung'],['drivetrain/chargingSchedule','ladeplan'],['drivetrain/socTarget','ladegrenze'],['drivetrain/power','leistung'],['obc/current','netzstrom'],['drivetrain/chargingStopReason','ladeende'],['drivetrain/batteryHeatingStopReason','heizende'],['drivetrain/totalBatteryCapacity','kapazitaet'],['drivetrain/mileageOfTheDay','tag_km'],['drivetrain/powerUsageOfDay','tag_kwh'],['drivetrain/mileageSinceLastCharge','seit_km'],['drivetrain/powerUsageSinceLastCharge','seit_kwh'],['tyres/frontLeftPressure','reifen_vl'],['tyres/frontRightPressure','reifen_vr'],['tyres/rearLeftPressure','reifen_hl'],['tyres/rearRightPressure','reifen_hr'],['abrp','abrp'],['kann','kann'],['antwort','antwort'],['available','erreichbar'],['_internal/lwt','dienst'],['anmeldung','anmeldung']];
const AT_OFFEN={tuer_vl:'Fahrertür',tuer_vr:'Beifahrertür',tuer_hl:'Tür hinten links',tuer_hr:'Tür hinten rechts',kofferraum:'Kofferraum',haube:'Motorhaube',fenster_vl:'Fenster Fahrer',fenster_vr:'Fenster Beifahrer',fenster_hl:'Fenster hinten links',fenster_hr:'Fenster hinten rechts',dach:'Schiebedach'};
// Entfernung in km von zuhause; ohne eigenen Punkt gilt der Standort aus FHEM
const AT_PERL=String.raw`entfernung:(breite|laenge).* { my ($b,$l)=(ReadingsNum($name,"breite",0),ReadingsNum($name,"laenge",0));; my ($x,$y)=split(",",AttrVal($name,"zuhause","")||AttrVal("global","latitude","").",".AttrVal("global","longitude",""));; if(!$b||!$x||!$y){""}else{ my $r=3.14159265/180;; my $h=sin(($b-$x)*$r/2)**2+cos($b*$r)*cos($x*$r)*sin(($l-$y)*$r/2)**2;; sprintf("%.2f",12742*atan2(sqrt($h),sqrt(1-$h)));; } }`;

async function atLaden(){
  if(AU_.laedt) return; AU_.laedt=true;
  const vorher=atHat(); try{ AU_.d=(await fhemJson('jsonlist2 '+AT)).Results?.[0]||null; }catch(e){}
  if(!vorher&&atHat()) AU_.setup=false; // gerade zum ersten Mal da
  AU_.laedt=false; AU_.geladen=true; atUmstellen();
}
async function atServer(){
  const l=(await fhemJson('jsonlist2 TYPE=MQTT2_SERVER')).Results||[], d=l[0]; AU_.server=d?.Name||''; AU_.port=+(/(\d{2,5})/.exec(d?.Internals?.DEF||'')?.[1]||1883);
  if(!AU_.pfad){ const o=await upOrdner(); if(o.fehlt) throw new Error('Der Ordner von AutoDash wurde auf dem Server nicht gefunden.'); AU_.pfad=o.pfad; }
}
async function atLauf(f){ if(AU_.tut) return; AU_.tut=true; AU_.meldung=''; atMalen(); try{ await f(); }catch(e){ AU_.meldung=e.message; } AU_.tut=false; await atLaden(); atMalen(); }
async function atGeraet(){
  await atServer(); const neu=!await gvDa(AT);
  if(!AU_.server){ AU_.server='AutoMQTT'; await gaOk('define AutoMQTT MQTT2_SERVER 1883'); await gaOk('attr AutoMQTT room System'); }
  await gvTu('CommandDefMod',`${AT} MQTT2_DEVICE autodash_auto`);
  await gaOk(`attr ${AT} userattr zuhause autoVersion fahrten strompreis autoMelden`); if(neu){ await gaOk(`attr ${AT} alias Auto`); await gaOk(`attr ${AT} room System`); } await gaOk(`attr ${AT} autocreate 0`); await gaOk(`attr ${AT} IODev ${AU_.server}`);
  await gvTu('CommandAttr',`${AT} readingList ${AT_LISTE.map(([t,r])=>`autodash/auto/${t}:.* ${r}`).join('\n')}`);
  await gvTu('CommandAttr',`${AT} setList ${['aktualisieren:noArg autodash/auto/aktualisieren 1','klima:textField autodash/auto/klima','enteisen:noArg autodash/auto/enteisen 1','batterie:an,aus autodash/auto/batterie','laden:an,aus autodash/auto/laden','ladeplan:textField autodash/auto/ladeplan','ladegrenze:40,50,60,70,80,90,100 autodash/auto/ladegrenze','abrp:noArg autodash/auto/abrp 1'].join('\n')}`);
  await gvTu('CommandAttr',`${AT} userReadings ${AT_PERL}`);
  await gaOk(`attr ${AT} event-on-change-reading .*`); await buAnlegen(); await gaOk(`attr ${AT} autoVersion ${AT_VERSION}`); await fhemPost('save');
}
// Nach einem Update des Moduls einmal nachziehen: Gerät ergänzen, Programm mit neuer Fassung starten
async function atUmstellen(){
  if(AU_.tut||AU_.stellt||!atDa()||AU_.d.Attributes?.autoVersion===AT_VERSION) return; AU_.stellt=true;
  try{
    await atGeraet(); await atStatus(); AU_.umgestellt=true;
    if(await gvDa('n.'+AT)){ await gaPerl(`{require Cwd;${AT_ORDNER}if(-d $o){${atRuf('stoppen')}}""}`); await gaOk(`set n.${AT} execNow`); }
  }catch(e){ console.warn('Auto:',e); }
  AU_.stellt=false; await atLaden(); atMalen();
}
// ── Einrichten ohne Serverbefehl ─────────────────────────
const atHex=t=>[...new TextEncoder().encode(t)].map(b=>b.toString(16).padStart(2,'0')).join('');
const AT_ORDNER='my $o=Cwd::abs_path(AttrVal("global","modpath","."))."/autodash-auto";';
const atRuf=(was,mehr='')=>`system("python3",pack("H*","${atHex(AU_.pfad+'/erweiterungen/auto/server/selbst.py')}"),"${was}",$o${mehr});`;
async function atStatus(){ const t=await gaPerl(`{require Cwd;${AT_ORDNER}my $x="";if(open(my $d,"<","$o/status")){local $/;$x=<$d>;close($d);}$x.(-e "$o/konto"?"|1":"|0")}`), i=t.lastIndexOf('|'); let st=null; try{ st=JSON.parse(t.slice(0,i)); }catch(e){} AU_.st=st; AU_.selbst=t.slice(i+1)==='1'; return st; }
function atVerbinden(){
  const u=($('at-u')?.value||'').trim(), p=$('at-p')?.value||'', land=($('at-l')?.value||'49').replace(/\D/g,'')||'49'; AU_.nutzer=u;
  if(!u||!p){ AU_.meldung='Trag beides ein, Konto und Passwort.'; atMalen(); return; }
  const mail=u.includes('@'), konto=JSON.stringify({nutzer:mail?u:u.replace(/[^\d]/g,''),passwort:p,land:mail?'':land});
  return atLauf(async()=>{
    AU_.lauf='pruefen'; atMalen(); await atGeraet(); const seit=Date.now();
    const a=await gaPerl(`{require Cwd;${AT_ORDNER}my $f="";if(!-d $o&&!mkdir($o,0700)){$f="FHEM darf den Ordner $o nicht anlegen: $!";}else{chmod(0700,$o);unlink("$o/status","$o/konto.neu");my $m=umask(0077);if(open(my $d,">","$o/konto.neu")){print $d pack("H*","${atHex(konto)}");close($d);${atRuf('einrichten',`,"${AU_.port}"`)}}else{$f="FHEM kann im Ordner $o nicht schreiben: $!";}umask($m);}$f}`); if(a) throw new Error(a);
    for(;;){ // lädt einige Megabyte, auf einem Raspberry Pi dauert das
      await new Promise(r=>setTimeout(r,2000)); const st=await atStatus().catch(()=>null), s=st?.schritt;
      if(s==='fehler') throw new Error(st.text); if(s==='fertig') break;
      if(!s&&Date.now()-seit>2e4) throw new Error('Das Programm ist auf dem Server nicht gestartet. Ist dort Python installiert?'); if(Date.now()-seit>18e5) throw new Error('Das hat zu lange gedauert. Versuch es noch einmal.');
      if(s&&s!==AU_.lauf){ AU_.lauf=s; atMalen(); }
    }
    await gvTu('CommandDefMod',`n.${AT} at +*00:05:00 {require Cwd;${AT_ORDNER}${atRuf('starten')}undef}`); await gaOk(`attr n.${AT} room System`); await fhemPost('save');
    AU_.nutzer=''; AU_.setup=false; AU_.wartet=Date.now(); showToast('Angemeldet, das Auto wird geladen');
  }).finally(()=>{ AU_.lauf=''; atMalen(); });
}
async function atWegraeumen(){
  for(const x of ['n.'+AT,'n.AutoFahrt']) if(await gvDa(x)) await gaOk('delete '+x); await buWeg(); if(!AU_.pfad) await atServer();
  await gaPerl(`{require Cwd;${AT_ORDNER}if(-d $o){${atRuf('stoppen')}require File::Path;File::Path::remove_tree($o);}""}`);
}
function atTrennen(){
  if(!confirm('Die Verbindung zum Auto trennen? Zugangsdaten, Standort und Ladebuch werden gelöscht, auch das ABRP-Token.')) return;
  return atLauf(async()=>{ await atWegraeumen(); if(await gvDa(AT)) await gaOk('delete '+AT); if(await gvDa('AutoMQTT')) await gaOk('delete AutoMQTT'); await fhemPost('save'); AU_.setup=AU_.selbst=false; AU_.st=null; AU_.wartet=0; showToast('Verbindung getrennt'); });
}
function atWeg(an){ AU_.befehl=an; AU_.meldung=''; if(an&&!atDa()) return atLauf(atGeraet); if(an) return atLauf(atServer); atMalen(); }
function atAktualisieren(){ return atLauf(async()=>{ if(Date.now()-AU_.gefragt<6e5){ AU_.meldung='Das Auto wurde gerade erst gefragt. Alle zehn Minuten geht es wieder, damit seine 12-Volt-Batterie geschont wird.'; return; } await gaOk(`set ${AT} aktualisieren`); AU_.gefragt=Date.now(); showToast('Das Auto wird gefragt'); }); }
function atZuhause(){
  const b=atZahl('breite'), l=atZahl('laenge'); if(b===null||l===null||!confirm('Steht das Auto gerade bei dir zu Hause? Dann merkt sich AutoDash diesen Platz.')) return;
  return atLauf(async()=>{ await gaOk(`attr ${AT} zuhause ${b},${l}`); await gaOk(`setreading ${AT} entfernung 0.00`); await fhemPost('save'); });
}
function atKarte(an){ AU_.karte=an; try{ localStorage.setItem(AT_KARTE,an?'1':'0'); }catch(e){} atMalen(); }
function atSetup(an){ AU_.setup=an; AU_.befehl=false; AU_.meldung=''; if(an) return atLauf(async()=>{ await atServer(); await atStatus(); }); atMalen(); }
async function atKopieren(b){
  const t=atBefehl(); try{ await navigator.clipboard.writeText(t); }catch(e){ const x=document.createElement('textarea'); x.value=t; document.body.appendChild(x); x.select(); document.execCommand('copy'); x.remove(); } b.textContent='Kopiert';
}
function atBefehl(z){ const p=/^[\w\-.\/]+$/.test(AU_.pfad)?AU_.pfad:"'"+AU_.pfad.replace(/'/g,"'\\''")+"'"; return `sudo bash ${p}/erweiterungen/auto/server/start.sh ${z||AU_.port}`; }

const atKm=k=>k<1?Math.round(k*1000/50)*50+' m':k.toLocaleString('de-DE',{maximumFractionDigits:k<10?1:0})+' km';
function atWo(){
  const e=atZahl('entfernung'); if(atZahl('breite')===null) return ['Standort unbekannt','ti-map-pin-off'];
  if(e!==null&&e<AT_NAH&&!atJa('faehrt')) return ['Zu Hause','ti-home']; if(atJa('faehrt')) return ['Unterwegs'+(e===null?'':', '+atKm(e)+' entfernt'),'ti-car']; return [e===null?'Geparkt':atKm(e)+' entfernt','ti-map-pin'];
}
function atStand(){
  const t=Date.parse(atR('stand')); if(isNaN(t)) return ''; const m=(Date.now()-t)/6e4, d=new Date(t), u=d.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})+' Uhr';
  return m<2?'gerade eben':m<60?`vor ${Math.round(m)} Minuten`:d.toDateString()===new Date().toDateString()?'heute, '+u:d.toLocaleDateString('de-DE',{weekday:'short',day:'numeric',month:'numeric'})+', '+u;
}
const atDauer=s=>{ const m=Math.round(s/60); return m<60?m+' Min.':Math.floor(m/60)+' Std. '+(m%60?m%60+' Min.':''); };
const atAusfall=()=>!atDa()||!atR('dienst')?'':atR('dienst')!=='online'?'Der Dienst auf dem Server läuft gerade nicht. Du siehst den letzten Stand.':atR('anmeldung')==='fehler'?'iSMART lehnt die Anmeldung ab. Prüfe die Zugangsdaten.':atR('erreichbar')==='offline'?'Das Auto ist gerade nicht erreichbar. Du siehst den letzten Stand.':'';

const atOhneWerte=()=>!atHat()&&atR('dienst')==='online'&&atR('anmeldung')==='ok'&&!(AU_.wartet&&Date.now()-AU_.wartet<6e5);

function atSetupHtml(){
  if(!S.adminMode) return `<div class="b-karte"><b>Noch nicht eingerichtet</b><p class="ga-text" style="margin:6px 0 0">Ein Admin kann das Auto hier verbinden.</p></div>`;
  if(AU_.lauf){ const L=[['pruefen','Server prüfen'],['laden','Programm laden, das dauert ein paar Minuten'],['anmelden','Bei iSMART anmelden']], n=L.findIndex(x=>x[0]===AU_.lauf); return `<div class="b-karte" role="status"><b>Wird eingerichtet</b><ol class="at-lauf">${L.map(([k,t],i)=>`<li class="${i<n?'fertig':i===n?'jetzt':''}">${bIcon(i<n?'ti-check':i===n?'ti-loader-2':'ti-circle')}${t}</li>`).join('')}</ol><p class="ga-text" style="margin:12px 0 0">Lass AutoDash so lange offen.</p></div>`; }
  if(!AU_.befehl) return `<div class="b-karte at-form"><b>${atHat()?'Zugangsdaten ändern':'MG verbinden'}</b>
    <p class="ga-text" style="margin:0">Melde dich mit deinem iSMART-Konto an. Am besten nimmst du ein zweites, für das du das Auto in der iSMART-App freigegeben hast, sonst stören sich App und AutoDash.</p>
    <p class="ga-text" style="margin:0">Meldest du dich in iSMART nur mit einem Code an, vergib dort zuerst über „Passwort vergessen“ ein Passwort. Die vierstellige PIN reicht nicht.</p>
    <label class="at-feld">E-Mail oder Handynummer<input id="at-u" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" value="${E(AU_.nutzer)}" oninput="$('at-land').hidden=!this.value||this.value.includes('@')||!/^[\\d+ ]+$/.test(this.value)"></label>
    <label class="at-feld" id="at-land" hidden>Ländervorwahl<input id="at-l" type="text" inputmode="numeric" value="49"></label>
    <label class="at-feld">Passwort<input id="at-p" type="password" autocomplete="off" onkeydown="if(event.key==='Enter') atVerbinden()"></label>
    <div class="info-box warn" style="margin:0"><div>FHEM hat dieses Passwort danach gespeichert. Ist FHEM selbst ohne Passwort, kommt jedes Gerät in deinem Heimnetz daran und könnte mit dem Konto womöglich auch das Auto aufschließen. Klima und Laden kann im Heimnetz ohnehin jeder bedienen, Aufschließen bietet AutoDash nicht an.</div></div>
    <button class="btn-primary" style="width:100%" ${AU_.tut?'disabled':''} onclick="atVerbinden()">Verbinden</button>
    <p class="ga-text" style="margin:0">Den Standort sieht jeder, der AutoDash öffnen kann. <button class="at-link" onclick="atWeg(true)">Lieber per Serverbefehl einrichten</button></p>
    ${atDa()&&(AU_.selbst||!atHat())?`<button class="back-btn" style="margin:0" onclick="atTrennen()">Verbindung trennen und Daten löschen</button>`:''}</div>`;
  return `<div class="b-karte"><b>${atHat()?'Zugangsdaten ändern':'Noch zwei Schritte'}</b><ol class="ga-schritte" style="margin-top:14px">
    ${['Gib das Auto in der iSMART-App für ein zweites Konto frei. Nutzt AutoDash dein eigenes, stören sich App und AutoDash gegenseitig.','Melde dich auf dem Server an, auf dem FHEM läuft, zum Beispiel mit SSH, und führ diesen Befehl aus. Er fragt nach den Zugangsdaten für iSMART.'].map((t,i)=>`<li><i>${i+1}</i><div>${t}</div></li>`).join('')}</ol>
    ${AU_.pfad?`<pre class="ga-pre at-pre">${E(atBefehl())}</pre><button class="btn-primary" style="width:100%" onclick="atKopieren(this)">Befehl kopieren</button>`:'<p class="ga-text">Wird geladen …</p>'}
    <p class="ga-text" style="margin:14px 0 0">Das Passwort bleibt auf dem Server und ist dort nur für den Administrator lesbar. ${atHat()?`Zum Entfernen:</p><pre class="ga-pre at-pre">${E(atBefehl('entfernen'))}</pre><p>`:'Danach erscheint das Auto hier von selbst.'}</p><p class="ga-text" style="margin:8px 0 0"><button class="at-link" onclick="atWeg(false)">Doch ohne Serverbefehl</button></p></div>`;
}
function atKartenHtml(){
  const b=atZahl('breite'), l=atZahl('laenge'); if(b===null||l===null) return '';
  const q=b+','+l, bb=[l-.006,b-.0035,l+.006,b+.0035].map(x=>x.toFixed(5)).join(',');
  return `${bUeber('Standort')}<div class="b-karte at-ort">${AU_.karte?`<iframe title="Landkarte mit dem Standort des Autos" src="https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bb)}&amp;layer=mapnik&amp;marker=${encodeURIComponent(q)}"></iframe>`:''}
    <div class="b-zwei"><span><b>Landkarte zeigen</b><small>Von OpenStreetMap. Der Standort geht dann dorthin.</small></span>${bSchalter(AU_.karte,'Landkarte zeigen','atKarte(this.checked)')}</div>
    <a class="back-btn at-route" href="https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer">${bIcon('ti-route')} Route in Google Maps</a>
    ${S.adminMode&&(atZahl('entfernung')===null||atZahl('entfernung')<3)&&!atJa('faehrt')?'<p class="ga-text" style="margin:12px 0 0"><button class="at-link" onclick="atZuhause()">Das Auto steht gerade zu Hause</button></p>':''}</div>`;
}
function renderAuto(){
  if(window.ST?.fahrt){ app.innerHTML=stFahrtHtml(); return; } if(window.BU?.offen){ if(!['bu-p1','bu-p2'].includes(document.activeElement?.id)) app.innerHTML=buHtml(); return; }
  if(!AU_.geladen) atLaden().then(()=>S.screen==='auto'&&renderAuto());
  const da=atHat(), soc=atZahl('ladestand'), rw=atZahl('reichweite'), km=atZahl('kilometer'), rest=atZahl('restzeit'), v12=atZahl('batterie12'), kab=atZahl('kabine'), offen=Object.keys(AT_OFFEN).filter(atJa), [wo]=atWo(), aus=atAusfall();
  const kachel=(i,t,w,s)=>`<div class="b-karte at-wert">${bIcon(i)}<small>${t}</small><b>${E(w)}</b>${s?`<small>${E(s)}</small>`:''}</div>`;
  app.innerHTML=bKopf('Auto',E(da?atR('modell')||'MG':''),{zurueck:'goHome()',rechts:da?`<button class="icon-btn" onclick="atAktualisieren()" ${AU_.tut?'disabled':''} aria-label="Auto jetzt fragen">${bIcon('ti-refresh')}</button>`:''})+`<div class="b-seite">
    ${!AU_.geladen?'<p class="ga-text">Wird geladen …</p>':da?`<div class="at-kopf">${bRing(soc===null?'–':Math.round(soc)+' %',(soc||0)/100,atJa('laedt')?'regel':soc!==null&&soc<20?'heiz':'sensor',104,9,23)}<div><b>${E(wo)}</b><p>${atJa('laedt')?'Lädt'+(rest?', noch '+atDauer(rest):''):atJa('stecker')?'Angesteckt, lädt nicht':rw!==null&&rw>0?atGanz(rw)+' km Reichweite':''}</p>${atStand()?`<small>Stand: ${atStand()}</small>`:''}</div></div>`:''}
    ${da?window.buZeilen?.()||'':''}${AU_.meldung?`<div class="info-box" role="status">${E(AU_.meldung)}</div>`:''}${aus?`<div class="info-box warn">${da?aus:aus.replace(' Du siehst den letzten Stand.','')}</div>`:''}${atOhneWerte()?'<div class="info-box">Die Anmeldung bei iSMART stimmt, es kamen aber noch keine Werte vom Auto. Prüf in der iSMART-App, ob dieses Konto das Auto sieht.</div>':''}
    ${da?(window.stHtml?.()||'')+atKartenHtml()+bUeber('Zustand')+`<div class="b-raster">${atR('verriegelt')===''?'':kachel(atJa('verriegelt')?'ti-lock':'ti-lock-open','Türen',atJa('verriegelt')?'Abgeschlossen':'Nicht abgeschlossen')}${kachel(offen.length?'ti-door':'ti-check','Offen',offen.length?AT_OFFEN[offen[0]]:'Alles zu',offen.length>1?`und ${offen.length-1} weitere`:'')}
      ${rw!==null&&rw>0?kachel('ti-road','Reichweite',atGanz(rw)+' km'):''}${km!==null&&km>0?kachel('ti-dashboard','Kilometerstand',atGanz(km)+' km'):''}${kab!==null?kachel('ti-temperature','Innenraum',bGrad(kab)):''}${v12?kachel('ti-battery','12-Volt-Batterie',v12.toFixed(1).replace('.',',')+' V',window.bu12?.()||''):''}</div>${window.buReifenHtml?.()||''}${window.abHtml?.()||''}`:''}
    ${!da&&AU_.wartet&&!AU_.lauf&&Date.now()-AU_.wartet<6e5?'<div class="b-karte" role="status"><b>Angemeldet</b><p class="ga-text" style="margin:6px 0 0">Die ersten Werte kommen gleich, meist in ein bis zwei Minuten.</p></div>':AU_.geladen&&(!da||AU_.setup||AU_.lauf)?atSetupHtml():''}
    ${da&&S.adminMode?`<p class="ga-text"><button class="at-link" onclick="atSetup(${!AU_.setup})">${AU_.setup?'Zugangsdaten ausblenden':'Zugangsdaten ändern'}</button></p>`:''}
    ${da?'<p class="ga-text">Beim Fahren kommt alle 30 Sekunden ein neuer Stand, beim Parken etwa einmal am Tag. Vom Standort wird nur der letzte gespeichert.</p>':''}</div>`;
}
const atGanz=x=>Math.round(x).toLocaleString('de-DE');
function atStart(){
  if(!AU_.geladen){ atLaden().then(()=>{ if(atHat()&&S.screen==='dash') atMalen(); }); return; } if(!atHat()) return;
  const [wo,i]=atWo(), soc=atZahl('ladestand'), rw=atZahl('reichweite');
  return `<button class="b-breit at-start" onclick="goScreen('auto');scrollTo(0,0)">${bFleck('ti-car','sensor')}<span><b>${E(wo)}</b><small>${[soc===null?'':(atJa('laedt')?'Lädt, ':'')+Math.round(soc)+' %',rw?atGanz(rw)+' km':'',atR('verriegelt')!==''&&!atJa('verriegelt')&&!atJa('faehrt')?'nicht abgeschlossen':'',window.buWarnungen?.()[0]?.[0]||''].filter(Boolean).join(' · ')}</small></span>${bIcon('ti-chevron-right')}</button>`;
}
FHEM.on('start.karte',atStart);
// Karte des Geräts in Räumen und unter Geräte
const atWarte=()=>atAusfall().split('. ')[0].replace(/\.$/,'')||(atOhneWerte()?'Angemeldet, noch keine Werte vom Auto':'Noch nicht verbunden');
const atKarteInnen=()=>!AU_.geladen?'<p class="ga-text" style="margin:0">Wird geladen …</p>':atStart()||`<button class="b-breit at-start" onclick="goScreen('auto');scrollTo(0,0)">${bFleck('ti-car','grau')}<span><b>Auto</b><small>${E(atWarte())}</small></span>${bIcon('ti-chevron-right')}</button>`;
FHEM.registerDeviceType({type:'auto',label:'Auto',icon:'ti-car',order:5,match:h=>/ AutoStand$/.test(h),
  renderCard(){ if(!AU_.geladen) atLaden().then(atMalen); return `<div data-at-karte>${atKarteInnen()}</div>`; }});
function atMalen(){
  document.querySelectorAll('[data-at-karte]').forEach(x=>{ x.innerHTML=atKarteInnen(); });
  if(S.screen==='auto') renderAuto();
  else if(S.screen==='dash'&&S.activeTab==='__home__'){ const k=app.querySelector('.at-start:not([data-at-karte] *)'), h=atStart()||''; if(k) k.outerHTML=h; else if(h) renderDash(); }
}
setInterval(async()=>{
  if(document.hidden||AU_.tut||window.ST?.fahrt||window.ST?.sendet||S.screen==='auto'&&/^(time|date|select-one)$/.test(document.activeElement?.type)||S.screen==='auto'&&['at-u','at-p','at-l','ab-t'].includes(document.activeElement?.id)||AU_.geladen&&!atDa()||!(S.screen==='auto'||S.screen==='dash'&&S.activeTab==='__home__'||document.querySelector('[data-at-karte]'))) return;
  const a=JSON.stringify(AU_.d?.Readings||0); await atLaden(); if(a!==JSON.stringify(AU_.d?.Readings||0)) atMalen();
},15000);
const atStil=document.createElement('style'); atStil.textContent=`[data-at-karte]{margin-bottom:14px}[data-at-karte] .at-start b{font-size:16px;font-weight:500}[data-at-karte] .at-start small{font-size:14px;color:var(--t2)}.at-kopf{display:flex;align-items:center;gap:20px;padding:6px 4px 10px}.at-kopf>div{flex:1;min-width:0}.at-kopf>div>b{display:block;font-size:24px;font-weight:500;letter-spacing:-.4px;line-height:1.2}.at-kopf p{margin:6px 0 0;font-size:16px}.at-kopf small{display:block;margin-top:4px;color:var(--t2);font-size:14px}
.at-ort iframe{display:block;width:100%;height:280px;border:0;border-radius:18px;margin-bottom:16px;background:var(--leise)}.at-route{display:flex!important;align-items:center;justify-content:center;gap:8px;margin:16px 0 0!important;width:100%;box-sizing:border-box;text-decoration:none}.at-link{border:0;background:none;padding:6px 0;font:inherit;color:var(--prim);text-decoration:underline;cursor:pointer}
.at-feld{display:block;font-size:14px;color:var(--t2)}.at-feld[hidden]{display:none}.at-form{display:flex;flex-direction:column;gap:14px}.at-feld input{margin-top:6px;height:50px;padding:0 16px;border:1px solid var(--rand);border-radius:16px;background:var(--leise);color:var(--t1);font:400 16px var(--font);box-sizing:border-box;width:100%}.at-lauf{list-style:none;margin:14px 0 0;padding:0;display:flex;flex-direction:column;gap:12px}.at-lauf li{display:flex;gap:12px;align-items:center;color:var(--t2)}.at-lauf li i{font-size:22px;flex:none}.at-lauf .jetzt{color:var(--t1);font-weight:500}.at-lauf .fertig i{color:var(--prim)}.at-lauf .jetzt i{animation:at-dreh 1.2s linear infinite}@keyframes at-dreh{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.at-lauf .jetzt i{animation:none}}.at-wert{display:flex;flex-direction:column;gap:3px;align-items:flex-start}.at-wert>i{font-size:24px;margin-bottom:6px}.at-wert b{font-size:18px;font-weight:500;overflow-wrap:anywhere}.at-wert small{color:var(--t2);font-size:14px}.at-pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;margin:4px 0 12px}`;
document.head.appendChild(atStil);
FHEM.registerScreen({id:'auto',render:()=>{ if(!['at-u','at-p','at-l','ab-t'].includes(document.activeElement?.id)) renderAuto(); },menu:{where:'settings',icon:'ti-car',farbe:'sensor',label:'Auto',sub:'Standort, Klima und Laden deines MG'}});
[renderAuto,atVerbinden,atTrennen,atWeg,atAktualisieren,atZuhause,atKarte,atSetup,atKopieren].forEach(f=>{ window[f.name]=f; }); Object.assign(window,{AU_,AT_VERSION,AT_ORDNER,atHex,atR,atZahl,atJa,atMalen,atLaden});
FHEM.registerFunktion('auto',{
  async ausschalten(){ if(await gvDa('n.'+AT)){ await atServer(); await gaOk(`attr n.${AT} disable 1`); for(const x of ['n.AutoFahrt','n.AutoBuch']) if(await gvDa(x)) await gaOk(`attr ${x} disable 1`); await gaPerl(`{require Cwd;${AT_ORDNER}if(-d $o){${atRuf('stoppen')}}""}`); await fhemPost('save'); } },
  async einschalten(){ if(await gvDa('n.'+AT)){ await gaOk(`deleteattr n.${AT} disable`); for(const x of ['n.AutoFahrt','n.AutoBuch']) if(await gvDa(x)) await gaOk(`deleteattr ${x} disable`); await fhemPost('save'); } },
  async entfernen(){ await atWegraeumen(); if(await gvDa(AT)) await gaOk('delete '+AT); if(await gvDa('AutoMQTT')) await gaOk('delete AutoMQTT'); await fhemPost('save'); AU_.d=null; }
});
FHEM.on('fest',()=>/^(n\.)?AutoStand$|^n\.Auto(Fahrt|Buch)$|^AutoMQTT$/); // Namen, die sich nicht ändern lassen

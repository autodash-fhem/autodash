// Funktion: Wetter. Eigene Messwerte von draußen, Wetterbericht und ein Hintergrund, der das
// Wetter spiegelt. Die Quelle gilt fürs ganze Haus (Attribut quelle am Gerät "Wetterbericht"):
//   openmeteo, dwd   holt jeder Browser selbst bei Open-Meteo, höchstens alle 20 Minuten
//   wettercom        METEONOMIQS, die Schnittstelle von wetter.com. Der kostenlose Tarif erlaubt
//                    100 Abrufe im Monat, deshalb holt FHEM den Bericht um 5, 11 und 17 Uhr für alle
//                    (n.Wetterbericht) und legt ihn in ./log/autodash-wetter.json ab. Der Schlüssel
//                    liegt in FHEMs Schlüsselspeicher, nicht in der fhem.cfg.
// Nach draußen gehen nur die auf etwa einen Kilometer gerundeten Koordinaten.
const E=escapeHtml, WT_SPEICHER='fhem_wetter2', WT_WAHL='fhem_wetter_wahl', WTB='Wetterbericht', WTB_VERSION='1';
const wtLies=(k,s)=>{ try{ return JSON.parse(localStorage.getItem(k))||s; }catch{ return s; } }, wtMerke=(k,v)=>{ try{ localStorage.setItem(k,JSON.stringify(v)); }catch{} };
const WT={bericht:wtLies(WT_SPEICHER,null),wahl:{spiegeln:true,stark:false,...wtLies(WT_WAHL,{})},ort:undefined,fehler:'',laedt:false,naechster:0,probe:null,auf:'',quelle:undefined,stand:null,tippt:false,meldung:''};

// ── Quellen ──────────────────────────────────────────────
const WT_QUELLEN={openmeteo:['Open-Meteo','Mischt die besten Wettermodelle, ohne Anmeldung'],dwd:['Deutscher Wetterdienst','Modell ICON, abgerufen über Open-Meteo'],wettercom:['wetter.com','Braucht einen kostenlosen Schlüssel, neu um 5, 11 und 17 Uhr']};
const WTB_TAKT=String.raw`{
my $n="Wetterbericht";my $h=$defs{$n};
if($h&&AttrVal($n,"quelle","") eq "wettercom"){
my ($e,$key)=getKeyValue("autodash_wettercom");my $t=int(time());my @l=localtime($t);
my $slot=(grep{$l[2]>=$_} (17,11,5))[0];my $ab=defined($slot)?POSIX::mktime(0,0,$slot,$l[3],$l[4],$l[5],0,0,-1):POSIX::mktime(0,0,17,$l[3]-1,$l[4],$l[5],0,0,-1);
my $mon=POSIX::strftime("%Y-%m",@l);my ($m,$z)=split(/ /,ReadingsVal($n,"anfragen",""));$z=0 if(!defined($m)||$m ne $mon);$z||=0;
my $lat=AttrVal("global","latitude","");my $lon=AttrVal("global","longitude","");
my $art=ReadingsVal($n,"fehler","");my $versuch=ReadingsVal($n,"versuch",0);my $jetzt=($h->{helper}{jetzt}||0);delete $h->{helper}{jetzt};
my $soll=$jetzt||(ReadingsVal($n,"stand",0)<$ab&&$art!~/^schluessel/&&$t-$versuch>=($art=~/^menge/?43000:$art ne ""?7000:1500));
if($key&&$lat ne ""&&$lon ne ""&&$soll){
if($z>=98){readingsSingleUpdate($h,"fehler","menge",1) if($art ne "menge");}
else{
readingsBeginUpdate($h);readingsBulkUpdate($h,"anfragen","$mon ".($z+1));readingsBulkUpdate($h,"versuch",$t);readingsEndUpdate($h,0);
HttpUtils_NonblockingGet({url=>AttrVal($n,"adresse","https://forecast.meteonomiqs.com")."/v4_0/forecast/".sprintf("%.2f/%.2f/",$lat,$lon),timeout=>30,hideurl=>1,header=>"x-api-key: $key\r\nAccept: application/json\r\nAccept-Language: de-DE",
callback=>sub{my($p,$err,$d)=@_;my $c=$p->{code}||0;my $f="";
if($err){$f="netz";}elsif($c==401||$c==403){$f="schluessel";}elsif($c==429){$f="menge";}elsif($c!=200||$d!~/"hourly"/){$f="antwort $c";}
elsif(open(my $o,">","./log/autodash-wetter.neu")){binmode($o);print $o $d;close($o);rename("./log/autodash-wetter.neu","./log/autodash-wetter.json");}
else{$f="datei";}
my $h=$defs{Wetterbericht};return if(!$h);readingsBeginUpdate($h);readingsBulkUpdate($h,"fehler",$f);readingsBulkUpdate($h,"stand",int(time())) if($f eq "");readingsEndUpdate($h,1);}});
}}}}`;
const WTB_FEHLER={schluessel:'wetter.com hat den Schlüssel abgelehnt',menge:'Die 100 Abrufe für diesen Monat sind aufgebraucht',netz:'wetter.com ist nicht erreichbar',datei:'FHEM kann den Bericht nicht speichern'};
const wtbFehler=f=>!f?'':WTB_FEHLER[f.split(' ')[0]]||'wetter.com hat nicht wie erwartet geantwortet ('+f+')';
// Nur echte Seiten von wetter.com, ohne Anhängsel hinter dem Fragezeichen; auch aus geteiltem Text
const wtOrtLink=t=>/https:\/\/(?:www\.|at\.|ch\.)?wetter\.com\/[\w\-.\/]+/.exec(t||'')?.[0]||'';
async function wtQuelle(){
  const d=(await fhemJson('jsonlist2 '+WTB).catch(()=>({}))).Results?.[0], R=d?.Readings||{}, q=d?.Attributes?.quelle; WT.quelle=WT_QUELLEN[q]?q:'openmeteo';
  WT.stand=d?{stand:+R.stand?.Value||0,fehler:R.fehler?.Value||'',anfragen:R.anfragen?.Value||'',version:+d.Attributes?.wetterberichtVersion||0,schluessel:R.schluessel?.Value==='1',seite:wtOrtLink(d.Attributes?.ortsseite)}:null;
}
// Antwort von wetter.com in die Form von Open-Meteo bringen, dann rechnet alles Weitere gleich
const WTB_CODE={'-1':3,4:45,5:53,6:63,7:73,8:81,9:95,10:2,20:2,21:2,30:3,40:45,49:48,60:61,70:71,83:85,84:86,96:97};
function wtAusWetterCom(j){
  const tz=j.location?.timezone||'Europe/Berlin', f=new Intl.DateTimeFormat('sv-SE',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}), ort=x=>f.format(new Date(x)).replace(' ','T'), jetzt=new Date(), H=j.hourly?.items||j.hourly||[], T=j.summary?.items||j.summary||[];
  if(!H.length||!T.length) throw new Error('unvollständige Antwort'); const code=w=>{ const c=w?.state??-1; return WTB_CODE[c]??c; }, za=x=>typeof x==='number'?x:x==null||x===''||isNaN(x)?null:+x, temp=x=>za(typeof x.temperature==='object'?x.temperature?.avg:x.temperature);
  const h=H.map(x=>({t:ort(x.from).slice(0,13)+':00',g:temp(x),p:za(x.prec?.probability),mm:za(x.prec?.sum)||0,c:code(x.weather),tag:x.isNight?0:1,w:za(x.wind?.avg),b:za(x.wind?.gusts?.value),r:za(x.wind?.degree),f:za(x.relativeHumidity),d:za(x.pressure),k:za(x.windchill),wo:za(x.clouds?.eights)})).filter(x=>x.g!==null).sort((a,b)=>a.t<b.t?-1:1);
  const n=ort(jetzt).slice(0,13)+':00', i=Math.max(0,h.findIndex(x=>x.t===n)), c=h[i], sp=k=>h.map(x=>x[k]), schnee=p=>{ const a=za(p?.freshSnowRangeMin), b=za(p?.freshSnowRangeMax); return a===null&&b===null?0:((a??b)+(b??a))/2; };
  return {utc_offset_seconds:Math.round((Date.parse(ort(jetzt)+'Z')-Math.floor(jetzt/60000)*60000)/1000),
    current:{temperature_2m:c.g,relative_humidity_2m:c.f,apparent_temperature:c.k??c.g,is_day:c.tag,precipitation:c.mm,interval:3600,weather_code:c.c,cloud_cover:c.wo===null?null:c.wo/8*100,pressure_msl:c.d,wind_speed_10m:c.w||0,wind_direction_10m:c.r||0,wind_gusts_10m:c.b??c.w??0},
    hourly:{time:sp('t'),temperature_2m:sp('g'),precipitation_probability:sp('p'),precipitation:sp('mm'),weather_code:sp('c'),is_day:sp('tag'),wind_speed_10m:sp('w'),wind_gusts_10m:sp('b'),wind_direction_10m:sp('r')},
    daily:{time:T.map(x=>x.date.slice(0,10)),weather_code:T.map(x=>code(x.weather)),temperature_2m_max:T.map(x=>za(x.temperature?.max)),temperature_2m_min:T.map(x=>za(x.temperature?.min)),precipitation_sum:T.map(x=>za(x.prec?.sum)||0),precipitation_probability_max:T.map(x=>za(x.prec?.probability)),snowfall_sum:T.map(x=>schnee(x.prec)),wind_gusts_10m_max:T.map(x=>za(x.wind?.gusts?.value)),uv_index_max:T.map(()=>null),sunrise:T.map(x=>x.astronomy?.sunrise?ort(x.astronomy.sunrise):''),sunset:T.map(x=>x.astronomy?.sunset?ort(x.astronomy.sunset):'')}};
}
async function wtVonOpenMeteo(dwd){
  const q=new URLSearchParams({latitude:WT.ort.lat,longitude:WT.ort.lon,timezone:'auto',forecast_days:'7',...(dwd?{models:'icon_seamless'}:{}),
    current:'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly:'temperature_2m,precipitation_probability,precipitation,weather_code,is_day,wind_speed_10m,wind_gusts_10m,wind_direction_10m',
    daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,snowfall_sum,wind_gusts_10m_max,sunrise,sunset,uv_index_max'});
  const r=await fetch('https://api.open-meteo.com/v1/forecast?'+q,{credentials:'omit',referrerPolicy:'no-referrer'}); if(!r.ok) throw new Error('HTTP '+r.status);
  const d=await r.json(); if(!d.current||!d.hourly||!d.daily) throw new Error('unvollständige Antwort'); return d;
}

// ── Bericht holen ────────────────────────────────────────
async function wtHolen(sofort){
  if(WT.laedt||!sofort&&Date.now()<WT.naechster) return; WT.laedt=true;
  try{
    const [a]=await Promise.all([fhemJson('jsonlist2 global').then(x=>x.Results?.[0]?.Attributes||{}),wtQuelle()]), lat=parseFloat(a.latitude), lon=parseFloat(a.longitude);
    WT.ort=isNaN(lat)||isNaN(lon)?null:{lat:lat.toFixed(2),lon:lon.toFixed(2)}; WT.fehler='';
    if(WT.ort){
      let b=WT.bericht; const passt=q=>b&&b.quelle===q&&b.lat===WT.ort.lat&&b.lon===WT.ort.lon; let fertig=false;
      if(WT.quelle==='wettercom'&&WT.stand?.stand&&Date.now()/1000-WT.stand.stand<172800){
        // Nur neu laden, wenn FHEM einen neueren Bericht hat; "jetzt" wandert mit der Stunde weiter
        try{ if(!passt('wettercom')||b.stand!==WT.stand.stand||b.stunde!==new Date().getHours()){ const t=await gaPerl('{my $x="";if(open(my $d,"<","./log/autodash-wetter.json")){local $/;$x=<$d>;close($d);}$x}'); WT.bericht={...WT.ort,quelle:'wettercom',stand:WT.stand.stand,stunde:new Date().getHours(),zeit:WT.stand.stand*1000,d:wtAusWetterCom(JSON.parse(t))}; wtMerke(WT_SPEICHER,WT.bericht); } fertig=true; }
        catch(e){ WT.fehler='Bericht von wetter.com nicht lesbar: '+e.message; }
      }
      const q=WT.quelle==='dwd'?'dwd':'openmeteo'; // solange wetter.com nichts liefert, springt Open-Meteo ein
      if(!fertig&&(!passt(q)||sofort||Date.now()-b.zeit>12e5)) try{ const d=await wtVonOpenMeteo(q==='dwd'); WT.bericht={...WT.ort,quelle:q,zeit:Date.now(),d}; wtMerke(WT_SPEICHER,WT.bericht); }catch(e){ if(passt('wettercom')) WT.bericht=null; throw e; }
    }
    WT.naechster=Date.now()+3e5;
  }catch(e){ WT.fehler=e.message; WT.naechster=Date.now()+3e5; }
  WT.laedt=false; wtMalen();
}
// Zu alte Berichte gelten nicht mehr als aktuelles Wetter: sechs Stunden, bei wetter.com zwei Tage
const wtDa=()=>WT.bericht&&Date.now()-WT.bericht.zeit<(WT.bericht.quelle==='wettercom'?1728e5:216e5)&&(!WT.ort||WT.bericht.lat===WT.ort.lat&&WT.bericht.lon===WT.ort.lon)?WT.bericht.d:null;

// ── Quelle wählen ────────────────────────────────────────
async function wtTun(f){ if(WT.tut) return; WT.tut=true; WT.meldung=''; renderWetter(); try{ await f(); }catch(e){ WT.meldung=e.message; } WT.tut=false; WT.naechster=0; await wtHolen(true); renderWetter(); }
async function wtbAnlegen(){
  if(!await gvDa(WTB)){ await gaOk(`define ${WTB} dummy`); await gaOk(`attr ${WTB} alias Wetterbericht`); await gaOk(`attr ${WTB} room System`); }
  await gaOk(`attr ${WTB} userattr quelle adresse ortsseite wetterberichtVersion`); await gvTu('CommandDefMod',`n.${WTB} at +*00:15:00 ${WTB_TAKT.replace(/\n/g,'')}`);
  await gaOk(`attr n.${WTB} room System`); await gaOk(`attr ${WTB} wetterberichtVersion ${WTB_VERSION}`);
}
function wtQuelleWaehlen(q){
  if(q==='wettercom'&&!WT.stand?.schluessel){ WT.tippt=true; renderWetter(); document.getElementById('wt-key')?.focus(); return; }
  WT.tippt=false; return wtTun(async()=>{ await wtbAnlegen(); await gaOk(`attr ${WTB} quelle ${q}`); await fhemPost('save'); });
}
function wtSchluessel(){
  const k=(document.getElementById('wt-key')?.value||'').trim(); if(!/^[\w.~+\/=-]{8,200}$/.test(k)){ WT.meldung='Das sieht nicht nach einem Schlüssel aus. Kopier ihn ohne Leerzeichen.'; renderWetter(); return; }
  return wtTun(async()=>{
    await wtQuelle(); const alt=WT.quelle; await wtbAnlegen();
    const e=await gaPerl(`{my $k="${k}";my ($x,$a)=getKeyValue("autodash_wettercom");readingsSingleUpdate($defs{${WTB}},"anfragen","",0) if(!defined($a)||$a ne $k);setKeyValue("autodash_wettercom",$k)//""}`); if(e) throw new Error(e);
    await gaOk(`attr ${WTB} quelle wettercom`); await gaPerl(`{my $h=$defs{${WTB}};readingsSingleUpdate($h,"fehler","",0);readingsSingleUpdate($h,"schluessel","1",0);readingsSingleUpdate($h,"stand",0,0);$h->{helper}{jetzt}=1;""}`); await gaOk(`set n.${WTB} execNow`);
    for(let i=0;i<20;i++){ await new Promise(r=>setTimeout(r,1500)); await wtQuelle(); if(WT.stand?.stand||WT.stand?.fehler) break; }
    if(!WT.stand?.stand){ const f=WT.stand?.fehler; if(/^schluessel/.test(f)){ await gaPerl(`{setKeyValue("autodash_wettercom",undef);readingsSingleUpdate($defs{${WTB}},"schluessel","0",0);""}`); await gaOk(`attr ${WTB} quelle ${alt==='wettercom'?'openmeteo':alt}`); } await fhemPost('save'); throw new Error(wtbFehler(f)||'wetter.com hat noch nicht geantwortet. AutoDash versucht es weiter.'); }
    WT.tippt=false; await fhemPost('save'); showToast('wetter.com ist jetzt die Quelle');
  });
}
const wtSchluesselWeg=()=>confirm('Den Schlüssel für wetter.com löschen? Der Bericht kommt dann wieder von Open-Meteo.')&&wtTun(async()=>{ await gaOk(`attr ${WTB} quelle openmeteo`); await gaPerl(`{setKeyValue("autodash_wettercom",undef);my $h=$defs{${WTB}};readingsSingleUpdate($h,"schluessel","0",0);readingsSingleUpdate($h,"stand",0,0);unlink("./log/autodash-wetter.json");""}`); await fhemPost('save'); });
function wtSeiteMerken(){
  const roh=(document.getElementById('wt-ort')?.value||'').trim(), u=wtOrtLink(roh);
  if(roh&&!u){ WT.ortFehler='Das ist kein Link zu einer Ortsseite auf wetter.com.'; WT.ortText=roh; renderWetter(); return; }
  WT.ortFehler=WT.ortText=''; WT.ortAuf=false;
  return wtTun(async()=>{ if(!u&&!WT.stand?.seite) return; await wtbAnlegen(); await gaOk(u?`attr ${WTB} ortsseite ${u}`:`deleteattr ${WTB} ortsseite`); await fhemPost('save'); });
}
function wtSeiteAuf(an){ WT.ortAuf=an; WT.ortFehler=WT.ortText=''; renderWetter(); if(an) document.getElementById('wt-ort')?.focus(); }
function wtSeiteHtml(){
  const u=WT.stand?.seite;
  return `<a class="b-karte wt-extern" href="${E(u||'https://www.wetter.com/')}" target="_blank" rel="noopener noreferrer">${bIcon('ti-world')}<span><b>Auf wetter.com ansehen</b><small>${u?'Öffnet die Seite für deinen Ort':'Öffnet die Startseite'}</small></span>${bIcon('ti-external-link')}</a>
    ${!S.adminMode?'':WT.ortAuf?`<div class="b-karte wt-key"><b>Deine Ortsseite</b><ol><li>Auf <a href="https://www.wetter.com/" target="_blank" rel="noopener">wetter.com</a> deinen Ort suchen und öffnen.</li><li>Die Adresse der Seite kopieren und hier einfügen.</li></ol><input id="wt-ort" type="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://www.wetter.com/…" aria-label="Link zur Ortsseite" value="${E(WT.ortText||u||'')}" onkeydown="if(event.key==='Enter') wtSeiteMerken()">${WT.ortFehler?`<div class="info-box warn" role="alert" style="margin:0">${WT.ortFehler}</div>`:''}<button class="btn-primary" style="width:100%" ${WT.tut?'disabled':''} onclick="wtSeiteMerken()">Speichern</button><button class="back-btn" style="margin:0" onclick="wtSeiteAuf(false)">Abbrechen</button></div>`
      :`<p class="ga-text"><button class="wt-link" onclick="wtSeiteAuf(true)">${u?'Ort ändern':'Deinen Ort festlegen'}</button></p>`}`;
}
function wtQuelleHtml(){
  const q=WT.quelle||'openmeteo', s=WT.stand, [mon,n]=(s?.anfragen||'').split(' '), heuteMon=new Date().getFullYear()+'-'+String(new Date().getMonth()+1).padStart(2,'0'), wc=q==='wettercom', f=wc?wtbFehler(s?.fehler)||WT.fehler:'';
  if(!S.adminMode) return '';
  return `${bUeber('Quelle')}<div class="b-karte b-liste">${Object.entries(WT_QUELLEN).map(([k,[t,x]])=>`<label class="b-zeile"><span class="b-haupt"><span><b>${t}</b><small>${x}</small></span></span><input type="radio" name="wt-quelle" ${(WT.tippt?'wettercom':q)===k?'checked':''} ${WT.tut?'disabled':''} onchange="wtQuelleWaehlen('${k}')" aria-label="${t}"></label>`).join('')}</div>
    ${WT.tut?'<div class="info-box">Wird eingerichtet …</div>':WT.meldung||f?`<div class="info-box warn" role="alert">${E(WT.meldung||f)}${f&&!WT.meldung?'. Solange gilt der letzte Bericht oder Open-Meteo.':''}</div>`:''}
    ${WT.tippt?`<div class="b-karte wt-key"><b>Schlüssel für wetter.com</b><ol><li>Auf <a href="https://www.meteonomiqs.com/de/wetter-api/" target="_blank" rel="noopener">meteonomiqs.com</a> beim kostenlosen Tarif „Light Air“ einen API-Schlüssel anfordern. Das ist die Schnittstelle von wetter.com.</li><li>Den Schlüssel hier einfügen.</li></ol><input id="wt-key" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="API-Schlüssel" aria-label="API-Schlüssel" onkeydown="if(event.key==='Enter') wtSchluessel()"><button class="btn-primary" style="width:100%" ${WT.tut?'disabled':''} onclick="wtSchluessel()">Prüfen und verwenden</button><button class="back-btn" style="margin:0" onclick="WT.tippt=false;WT.meldung='';renderWetter()">Abbrechen</button></div>`
      :wc?`<p class="ga-text">${s?.stand?`Zuletzt geholt: ${new Date(s.stand*1000).toLocaleString('de-DE',{weekday:'short',hour:'2-digit',minute:'2-digit'})} Uhr. `:''}In diesem Monat ${mon===heuteMon?n:0} von 100 Abrufen. <button class="wt-link" onclick="WT.tippt=true;renderWetter()">Schlüssel ändern</button> <button class="wt-link" onclick="wtSchluesselWeg()">Schlüssel löschen</button></p>`:'<p class="ga-text">Gilt für alle Geräte im Haus.</p>'}`;
}
function wtMalen(){
  wtSzene();
  if(S.screen==='wetter'&&!app.querySelector('select:focus,#wt-key,#wt-ort')) renderWetter();
  else if(S.screen==='dash'&&S.activeTab==='__home__'){ const k=app.querySelector('.wt-karte,.b-wetter'), h=wetterHtml(dashListen()); if(k&&h&&k.outerHTML!==h) k.outerHTML=h; }
}

// ── Wetterlage ───────────────────────────────────────────
// Code: [Text, Symbol, Bild im Hintergrund, Stärke 0,5 bis 3, Besonderheit]
// Symbol: Himmel (h = mit Sonne oder Mond), dahinter r/s/n/g für Regen, Schnee, Niesel, Gewitter und die Stärke
const WT_CODES={0:['Klar','klar','klar',1],1:['Überwiegend klar','klar','heiter',1],2:['Teils bewölkt','h','teils',2],3:['Bedeckt','','bedeckt',2],45:['Nebel','nebel','nebel',2],48:['Reifnebel','nebel','nebel',3],
  51:['Leichter Nieselregen','n1','regen',.5,'niesel'],53:['Nieselregen','n2','regen',1,'niesel'],55:['Dichter Nieselregen','n3','regen',1.6,'niesel'],56:['Leichter gefrierender Niesel','n1','regen',.5,'niesel'],57:['Gefrierender Niesel','n3','regen',1.4,'niesel'],
  61:['Leichter Regen','r1','regen',1],63:['Regen','r2','regen',2],65:['Starker Regen','r3','regen',3],66:['Leichter gefrierender Regen','r1','regen',1],67:['Gefrierender Regen','r3','regen',2.4],
  68:['Leichter Schneeregen','x1','schnee',1,'mix'],69:['Schneeregen','x3','schnee',2,'mix'],
  71:['Leichter Schneefall','s1','schnee',1],73:['Schneefall','s2','schnee',2],75:['Starker Schneefall','s3','schnee',3],77:['Schneegriesel','s1','schnee',1,'griesel'],
  80:['Leichte Schauer','hr1','regen',1,'schauer'],81:['Regenschauer','hr2','regen',2,'schauer'],82:['Heftige Schauer','hr3','regen',3,'schauer'],85:['Schneeschauer','hs2','schnee',1.6,'schauer'],86:['Starke Schneeschauer','hs3','schnee',2.8,'schauer'],
  95:['Gewitter','g2','gewitter',2],96:['Gewitter mit Hagel','g3','gewitter',2.6],97:['Schweres Gewitter','g3','gewitter',3],99:['Schweres Gewitter mit Hagel','g3','gewitter',3]};
const wtCode=c=>['',...(WT_CODES[c]||['Unbekannt','','bedeckt',1])];
function wtSymbol(c,tag=1){
  const s=wtCode(c)[2]; if(s==='klar') return bIcon(tag?'ti-sun':'ti-moon'); if(s==='nebel') return bIcon('ti-mist'); if(!s) return bIcon('ti-cloud');
  const h=s[0]==='h', [art,n]=h?[s[1]||'',+s[2]||0]:[s[0],+s[1]], y=art?-3.4:0, X={1:[10.5],2:[8.2,13],3:[6.4,10.6,14.8]}[n]||[];
  const strich={r:x=>`<path d="M${x+.7} 18.6l-1.3 3"></path>`,n:x=>`<path d="M${x} 19.2v.01M${x-1.4} 21.9v.01"></path>`,s:(x,i)=>`<path d="M${x} ${19.4+i%2*1.8}v.01" stroke-width="2.7"></path>`,g:()=>''}[art]; const zeichne=(x,i)=>art==='x'?(n===1||i%2?`<path d="M${x+1.5} 20v.01" stroke-width="2.7"></path>`:'')+(n===1||!(i%2)?`<path d="M${x-.8} 18.6l-1.3 3"></path>`:''):strich(x,i);
  return `<svg class="wt-teils" viewBox="0 0 24 24" aria-hidden="true">${h?tag?`<path transform="translate(0 ${y/2})" d="M15 3v1.5M20.7 5.3l-1.1 1.1M23 11h-1.5M9.3 5.3l1.1 1.1M19.6 15.2a4.5 4.5 0 1 0-8.4-6"></path>`:`<path transform="translate(0 ${y/2})" d="M13.2 5.2a6 6 0 1 0 7.6 9.2 5.2 5.2 0 0 1-7.6-9.2"></path>`:''}<path transform="translate(0 ${y})" d="${h?'M6.7 20h7.6a3.4 3.4 0 0 0 .5-6.8A5 5 0 0 0 5.2 13.6 3.3 3.3 0 0 0 6.7 20':'M6.7 19.5h10.3a4 4 0 0 0 .5-8A6 6 0 0 0 6 11.7a3.9 3.9 0 0 0 .7 7.8'}"></path>${art==='g'?`<path d="M12.5 13.8l-2.6 4h3.6l-2.3 4"></path>${n>2?'<path d="M6.8 19l-1 2.3M17.3 19l-1 2.3"></path>':''}`:X.map((x,i)=>zeichne(x+(h?0:1.3),i)).join('')}</svg>`;
}
const wtRund=x=>x===null||x===undefined||isNaN(x)?'–':`${Math.round(x)===0?0:Math.round(x)}°`, wtZahl=(x,n=0)=>Number(x).toFixed(n).replace('.',',');
const wtWind=g=>['N','NO','O','SO','S','SW','W','NW'][Math.round(g/45)%8];
// Zeiten kommen als Ortszeit des Hauses. Der Vergleich als Text ist deshalb unabhängig davon,
// in welcher Zeitzone das Handy gerade steht.
function wtJetzt(d){ const t=new Date(Date.now()+d.utc_offset_seconds*1000).toISOString(); return {stunde:t.slice(0,13)+':00',tag:t.slice(0,10)}; }
function wtStunden(d,n){ const i=Math.max(0,d.hourly.time.indexOf(wtJetzt(d).stunde)), h=d.hourly; return h.time.slice(i,i+n).map((t,k)=>({t:t.slice(11,13),neu:t.slice(11,13)==='00',grad:h.temperature_2m[i+k],p:h.precipitation_probability[i+k],mm:h.precipitation[i+k],c:h.weather_code[i+k],tag:h.is_day[i+k]})); }
function wtTage(d){ const j=wtJetzt(d).tag, D=d.daily; return D.time.map((t,i)=>({t,c:D.weather_code[i],hoch:D.temperature_2m_max[i],tief:D.temperature_2m_min[i],mm:D.precipitation_sum[i],p:D.precipitation_probability_max[i],cm:D.snowfall_sum[i],boe:D.wind_gusts_10m_max[i],uv:D.uv_index_max[i]})).filter(x=>x.t>=j); }
// Aktuelle Lage: aus dem Block "current", nach einer Stunde aus der passenden Stunde des Berichts
function wtLage(d){ const h=wtStunden(d,1)[0], alt=Date.now()-WT.bericht.zeit>36e5; return alt&&h?{c:h.c,tag:h.tag,grad:h.grad}:{c:d.current.weather_code,tag:d.current.is_day,grad:d.current.temperature_2m}; }

// ── Karte auf der Startseite ─────────────────────────────
FHEM.on('start.wetter',L=>{
  const d=wtDa(); if(!d) return; // ohne Bericht bleibt die bisherige Karte
  const mess=aussenTemperatur(L), l=wtLage(d), h=wtStunden(d,7).slice(1);
  return `<button class="b-karte wt-karte" onclick="goScreen('wetter');scrollTo(0,0)" aria-label="Wetter öffnen"><span class="wt-oben"><span><b>${isNaN(mess)?wtRund(l.grad):bGrad(mess)}</b><small>${E(wtCode(l.c)[1])}</small></span>${sonnenBogenHtml()||`<span class="wt-gross">${wtSymbol(l.c,l.tag)}</span>`}</span><span class="wt-reihe">${h.map(x=>`<span><small>${x.t}</small>${wtSymbol(x.c,x.tag)}<b>${wtRund(x.grad)}</b></span>`).join('')}</span></button>`;
});

// ── Messwerte von draußen ────────────────────────────────
const WT_WERTE=[[/^(humidity|rh|luftfeuchte|params_humidity_0_rh)$/i,'Luftfeuchte','ti-droplet','%',0],[/^(dewpoint|taupunkt)$/i,'Taupunkt','ti-droplet-half-2','°C',1],[/^(pressure|luftdruck)$/i,'Luftdruck','ti-gauge','hPa',0],[/^(windspeed|wind_?speed|wind)$/i,'Wind','ti-wind','km/h',0],[/^(rain|rain_?rate|regen)$/i,'Regen','ti-umbrella','mm',1],[/^(luminosity|brightness|illuminance|lux|helligkeit)$/i,'Helligkeit','ti-sun','lx',0],[/^(uv|uv_?index)$/i,'UV-Index','ti-uv-index','',0]];
function wtGemessen(L){
  if(S.aussenSensor==='-') return [];
  const haupt=S.aussenSensor||aussenAutomatisch(L), out=[], w=n=>({...Object.fromEntries(Object.entries(geraetZu(n)?.Readings||{}).map(([k,r])=>[k,r.Value])),...(S.deviceStates[n]||{})});
  const alle=[haupt,...S.allDevices.map(d=>d.Internals.NAME).filter(n=>n!==haupt&&/(au(ß|ss)en|outdoor|vordach|garten|balkon|terrasse)/i.test(n+' '+nameVon(n))&&!isNaN(fuehlerWert(n)))].filter(Boolean), doppelt=new Set();
  alle.slice(0,4).forEach((n,i)=>{
    const t=fuehlerWert(n), v=w(n), z=Object.values(geraetZu(n)?.Readings||{}).map(r=>r.Time||'').sort().pop();
    if(!isNaN(t)&&!(i&&doppelt.has(t.toFixed(1)+v.humidity))) out.push({t:'Temperatur',s:nameVon(n),w:wtZahl(t,1)+' °C',i:'ti-temperature',z}); doppelt.add(t.toFixed(1)+v.humidity);
    if(!i) for(const [re,name,icon,e,st] of WT_WERTE){ const k=Object.keys(v).find(k=>re.test(k)&&!isNaN(parseFloat(v[k]))); if(k) out.push({t:name,s:nameVon(n),w:wtZahl(parseFloat(v[k]),st)+(e?' '+e:''),i:icon,z}); }
  });
  const rad=parseFloat(geraetZu(window.ssStrahlung?.()||'')?.Readings?.Rad1h_aktuell?.Value); if(!isNaN(rad)) out.push({t:'Sonnenstrahlung',s:'DWD, diese Stunde',w:wtZahl(rad/3.6)+' W/m²',i:'ti-sun-high'});
  return out;
}

// ── Seite ────────────────────────────────────────────────
function wtVerlauf(d){
  const H=wtStunden(d,24), B=54, T=H.map(x=>x.grad), lo=Math.min(...T), hi=Math.max(...T), Y=g=>46-(g-lo)/Math.max(3,hi-lo)*34, X=i=>i*B+B/2, mm=Math.max(1,...H.map(x=>x.mm||0));
  const linie=H.map((x,i)=>`${i?'L':'M'}${X(i)} ${Y(x.grad).toFixed(1)}`).join('');
  return `<div class="wt-lauf" tabindex="0" role="group" aria-label="Verlauf der nächsten 24 Stunden"><div style="width:${H.length*B}px"><div class="wt-sp">${H.map((x,i)=>`<span><small>${i?x.neu?'0 Uhr':x.t:'Jetzt'}</small>${wtSymbol(x.c,x.tag)}<b>${wtRund(x.grad)}</b></span>`).join('')}</div>
    <svg width="${H.length*B}" height="58" aria-hidden="true"><path class="fl" d="${linie}V58H${B/2}Z"></path><path class="li" d="${linie}"></path></svg>
    <div class="wt-sp wt-regen">${H.map(x=>`<span><i style="height:${x.mm?Math.max(3,x.mm/mm*26).toFixed(0):0}px"></i><small>${x.p>=10?x.p+' %':''}</small></span>`).join('')}</div></div></div>`;
}
// Alle Stunden eines Tages, heute ab jetzt
function wtTagStunden(d,tag){ const h=d.hourly, j=wtJetzt(d).stunde; return h.time.map((t,i)=>({t,std:t.slice(11,13),c:h.weather_code[i],tag:h.is_day[i],grad:h.temperature_2m[i],p:h.precipitation_probability[i],mm:h.precipitation[i],w:h.wind_speed_10m?.[i],b:h.wind_gusts_10m?.[i],r:h.wind_direction_10m?.[i]})).filter(x=>x.t.slice(0,10)===tag&&x.t>=j); }
function wtTagHtml(d,x,i){
  const H=wtTagStunden(d,x.t), D=d.daily, k=D.time.indexOf(x.t), uhr=t=>/T(\d\d:\d\d)/.exec(t||'')?.[1], auf=uhr(D.sunrise?.[k]), unter=uhr(D.sunset?.[k]);
  const kurz=[x.mm>=.1?wtZahl(x.mm,1)+' mm Niederschlag':'Kein Niederschlag',x.cm>=.5?wtZahl(x.cm)+' cm Schnee':'',x.boe?`Böen bis ${wtZahl(x.boe)} km/h`:'',auf&&unter?`Sonne ${auf} bis ${unter}`:'',x.uv?`UV-Index ${wtZahl(x.uv)}`:''].filter(Boolean).join(', ');
  return `<section class="wt-tag" id="wt-tag" aria-label="Stunden"><p>${E(wtCode(x.c)[1])}. ${kurz}.</p>${H.length?`<table><thead><tr><th>Uhr</th><th colspan="2">Wetter</th><th>Regen</th><th>Wind</th></tr></thead><tbody>${H.map(h=>`<tr class="${h.tag?'':'nacht'}"><td>${+h.std}</td><td>${wtSymbol(h.c,h.tag)}<b>${wtRund(h.grad)}</b></td><td>${E(wtCode(h.c)[1])}</td><td class="nass">${h.p>=5||h.mm>=.1?`${h.p==null?'':Math.round(h.p)+' %'}${h.mm>=.1?`<small>${wtZahl(h.mm,1)} mm</small>`:''}`:'–'}</td><td>${h.w==null?'–':`${wtZahl(h.w)} ${h.r==null?'':wtWind(h.r)}${h.b>h.w+15?`<small>Böen ${wtZahl(h.b)}</small>`:''}`}</td></tr>`).join('')}</tbody></table><p>Wind in km/h.</p>`:'<p>Für diesen Tag gibt es noch keine Stundenwerte.</p>'}</section>`;
}
function wtAufklappen(t){ WT.auf=WT.auf===t?'':t; const y=scrollY; renderWetter(); scrollTo(0,y); app.querySelector(`[data-tag="${t}"]`)?.focus({preventScroll:true}); }
function wtWoche(d){
  const T=wtTage(d), lo=Math.min(...T.map(x=>x.tief)), hi=Math.max(...T.map(x=>x.hoch)), p=g=>(g-lo)/Math.max(1,hi-lo)*100;
  return `<div class="b-karte wt-woche">${T.map((x,i)=>{ const [y,m,t]=x.t.split('-').map(Number), n=i?new Date(y,m-1,t).toLocaleDateString('de-DE',{weekday:'short'}).replace('.',''):'Heute', offen=WT.auf===x.t;
    return `<button data-tag="${x.t}" aria-expanded="${offen}" onclick="wtAufklappen('${x.t}')"><b>${n}<em>${x.t.slice(8)}.${x.t.slice(5,7)}.</em></b>${wtSymbol(x.c)}<small>${x.cm>=.5?wtZahl(x.cm)+' cm':x.p>=10?Math.round(x.p)+' %':''}</small><span>${wtRund(x.tief)}</span><u><i style="left:${p(x.tief).toFixed(0)}%;right:${(100-p(x.hoch)).toFixed(0)}%"></i></u><span>${wtRund(x.hoch)}</span>${bIcon('ti-chevron-down')}</button>${offen?wtTagHtml(d,x,i):''}`; }).join('')}</div>`;
}
function renderWetter(){
  const L=dashListen(), d=wtDa(), l=d&&wtLage(d), mess=aussenTemperatur(L), G=wtGemessen(L), heute=d&&wtTage(d)[0], c=d?.current, y=app.querySelector('.wt-lauf')?.scrollLeft||0;
  const kachel=(i,t,w,s)=>`<div class="b-karte wt-wert">${bIcon(i)}<small>${E(t)}</small><b>${E(w)}</b>${s?`<small>${E(s)}</small>`:''}</div>`;
  app.innerHTML=bKopf('Wetter',E(S.ortName||''),{zurueck:'goHome()',rechts:`<button class="icon-btn" onclick="wtHolen(true)" aria-label="Aktualisieren">${bIcon('ti-refresh')}</button>`})+`<div class="b-seite wt-seite">
    ${d?`<div class="wt-kopf"><div><b>${isNaN(mess)?wtRund(l.grad):bGrad(mess)}</b><p>${E(wtCode(l.c)[1])}</p><small>${isNaN(mess)?'Laut Bericht':'Gemessen'}${heute?`, heute ${wtRund(heute.tief)} bis ${wtRund(heute.hoch)}`:''}</small></div><span class="wt-gross">${wtSymbol(l.c,l.tag)}</span></div>`
      :WT.ort===null?`<div class="b-karte"><b>Standort fehlt</b><p class="ga-text" style="margin:6px 0 14px">Für den Wetterbericht braucht AutoDash deinen Ort.</p><button class="btn-primary" onclick="S.zurueckZu='';enGeh('zuhause')">Standort eintragen</button></div>`
      :`<div class="info-box${WT.fehler?' warn':''}">${WT.fehler?`Der Wetterbericht ist gerade nicht erreichbar (${E(WT.fehler)}). AutoDash versucht es alle fünf Minuten erneut.`:'Wetterbericht wird geladen …'}</div>`}
    ${G.length?bUeber('Gemessen bei dir')+`<div class="b-raster${G.length===1?' eins':''}">${G.map(x=>kachel(x.i,x.t,x.w,x.s)).join('')}</div>`:''}
    ${d?`${bUeber('Nächste 24 Stunden')}<div class="b-karte wt-eng">${wtVerlauf(d)}</div>${bUeber(wtTage(d).length===7?'Sieben Tage':'Nächste '+wtTage(d).length+' Tage')}${wtWoche(d)}${wtSeiteHtml()}
      ${bUeber('Laut Bericht')}<div class="b-raster">${kachel('ti-temperature-sun','Gefühlt',wtRund(c.apparent_temperature))}${kachel('ti-wind','Wind aus '+wtWind(c.wind_direction_10m),wtZahl(c.wind_speed_10m)+' km/h','Böen '+wtZahl(c.wind_gusts_10m)+' km/h')}${kachel('ti-umbrella','Niederschlag heute',wtZahl(heute?.mm||0,1)+' mm',heute?.cm>=.1?wtZahl(heute.cm,1)+' cm Schnee':'')}${kachel('ti-gauge','Luftdruck',wtZahl(c.pressure_msl)+' hPa')}${kachel('ti-cloud','Bewölkung',c.cloud_cover==null?'–':wtZahl(c.cloud_cover)+' %')}${heute?.uv==null?'':kachel('ti-uv-index','UV-Index heute',wtZahl(heute.uv))}</div>`:''}
    ${wtQuelleHtml()}
    ${bUeber('Wetter im Hintergrund')}<div class="b-karte"><div class="b-zwei"><span><b>Wetter spiegeln</b><small>Startseite und Wetterseite zeigen, was draußen los ist</small></span>${bSchalter(WT.wahl.spiegeln,'Wetter spiegeln',"wtWaehlen('spiegeln',this.checked)")}</div>
      ${WT.wahl.spiegeln?`<div style="margin-top:16px">${bSeg([['0','Hinter den Karten','',"wtWaehlen('stark',false)"],['1','Auch davor','',"wtWaehlen('stark',true)"]],WT.wahl.stark?'1':'0')}</div>${wtRuhig.matches?'<p class="ga-text" style="margin-top:12px">Dieses Gerät reduziert Animationen. Deshalb ändert sich nur die Färbung.</p>':''}
      <p class="ga-text" style="margin:16px 0 8px">Ausprobieren, 10 Sekunden lang:</p><div class="wt-proben">${Object.entries(WT_PROBEN).map(([a,[t]])=>`<button class="chip${WT.probe?.art===a?' on':''}" onclick="wtProbe('${a}')">${t}</button>`).join('')}</div>`:''}
      <p class="ga-text" style="margin-top:14px">Gilt nur für dieses Gerät.</p></div>
    ${aussenWahl(L)}
    <p class="ga-text wt-quelle">${d?`Bericht von ${new Date(WT.bericht.zeit).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} Uhr. `:''}${WT.bericht?.quelle==='wettercom'?'Wetterdaten: <a href="https://www.wetter.com/" target="_blank" rel="noopener">Powered by wetter.com</a>.':`Wetterdaten: ${WT.bericht?.quelle==='dwd'?'Deutscher Wetterdienst, bereitgestellt von ':''}<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>, Lizenz CC BY 4.0.`} Dafür geht der auf etwa einen Kilometer gerundete Standort dorthin.</p></div>`;
  const n=app.querySelector('.wt-lauf'); if(n) n.scrollLeft=y;
}
function wtWaehlen(k,v){ WT.wahl[k]=v; wtMerke(WT_WAHL,WT.wahl); wtSzene(); renderWetter(); }

// ── Hintergrund ──────────────────────────────────────────
const wtRuhig=matchMedia('(prefers-reduced-motion: reduce)');
// Kennung: [Name, Wettercode, Tag, Wind in km/h]
const WT_PROBEN={sonne:['Sonne',0,1,8],nacht:['Klare Nacht',0,0,8],heiter:['Heiter',1,1,10],teils:['Wolken',2,1,14],bedeckt:['Bedeckt',3,1,12],nebel:['Nebel',45,1,4],niesel:['Niesel',53,1,5],regen1:['Leichter Regen',61,1,8],regen2:['Regen',63,1,16],regen3:['Starkregen',65,1,30],schauer:['Schauer',81,1,22],schnee1:['Leichter Schnee',71,1,5],schnee2:['Schnee',73,1,12],schnee3:['Schneetreiben',75,1,42],gewitter:['Gewitter',95,1,26]};
const BILD={art:'',menge:2,extra:'',tag:1,wind:0,hinten:null,vorn:null,teile:[],wolken:[],t:0,laeuft:false,blitz:0,naechster:0,wolke:{}};
function wtProbe(a){ clearTimeout(WT.probeEnde); WT.probe={art:a}; WT.probeEnde=setTimeout(()=>{ WT.probe=null; wtSzene(); if(S.screen==='wetter') renderWetter(); },10000); wtSzene(); renderWetter(); }
// Aus Code und gemeldeter Regenmenge (mm je Stunde) wird das Bild. Die Menge verschiebt die Stärke
// höchstens um eine halbe Stufe, damit Bild und Text zusammenpassen.
function wtBildFuer(code,tag,mm){
  let [,,,art,menge,extra='']=wtCode(code); if(art==='klar') art=tag?'sonne':'nacht';
  if(art==='regen'&&extra!=='niesel'&&mm>0) menge=Math.max(menge-.5,Math.min(menge+.5,mm<2.5?.5+mm*.4:mm<10?1.5+(mm-2.5)*.13:Math.min(3.3,2.5+(mm-10)*.05)));
  return {art,menge:Math.round(menge*4)/4,extra,tag:tag?1:0};
}
function wtSoll(){
  if(!WT.wahl.spiegeln) return null; if(WT.probe){ const p=WT_PROBEN[WT.probe.art]; return {...wtBildFuer(p[1],p[2]),wind:p[3]}; }
  const d=wtDa(); if(!d) return null; const l=wtLage(d), c=d.current;
  return {...wtBildFuer(l.c,l.tag,l.c===c.weather_code?c.precipitation*3600/(c.interval||900):NaN),wind:-Math.sin(d.current.wind_direction_10m*Math.PI/180)*d.current.wind_speed_10m};
}
const wtHier=()=>S.screen==='wetter'||S.screen==='dash'&&S.activeTab==='__home__';
// Färbung setzen und, wo sichtbar, die Bewegung starten
function wtSzene(){
  const w=wtSoll(), hier=w&&wtHier(), r=document.documentElement;
  if(hier){ if(r.dataset.wetter!==w.art) r.dataset.wetter=w.art; const st=w.extra==='niesel'||w.menge<1.5?'1':w.menge<2.5?'2':'3'; if(r.dataset.wetterStufe!==st) r.dataset.wetterStufe=st; try{ if(localStorage.getItem('fhem_schnee')!=='0') localStorage.setItem('fhem_schnee','0'); }catch{} } else{ delete r.dataset.wetter; delete r.dataset.wetterStufe; }
  if(!hier||wtRuhig.matches||document.hidden){ BILD.art=''; return; }
  if(['art','menge','extra','tag'].some(k=>BILD[k]!==w[k])){ Object.assign(BILD,w); wtTeile(); } BILD.wind=Math.max(-60,Math.min(60,w.wind));
  if(!BILD.laeuft){ BILD.laeuft=true; BILD.t=0; requestAnimationFrame(wtBild); }
}
function wtLeinwand(vorn){ const c=document.createElement('canvas'); c.className='wt-bild'+(vorn?' vorn':''); c.setAttribute('aria-hidden','true'); document.body.appendChild(c); return c; }
// Wie viele Teilchen und Wolken zu welcher Lage gehören
function wtTeile(){
  const {art,menge:m,extra}=BILD, z=Math.random, f=Math.min(2.2,innerWidth*innerHeight/330000), nass=art==='regen'||art==='gewitter';
  const n=nass?extra==='niesel'?(40+34*m)*f:(14+12*m**2.1)*f:art==='schnee'?extra==='griesel'?60*f:(8+13*m**2)*f:art==='nacht'?70*f:art==='teils'&&!BILD.tag?30*f:0;
  const w=nass?extra==='schauer'?4:extra==='niesel'?4:Math.round(3+m*1.5):art==='schnee'?Math.round(2+m):{heiter:2,teils:5,bedeckt:9,nebel:3+m}[art]||0;
  const neu=(n,k)=>Array.from({length:Math.round(n)},(_,i)=>({x:z()*1.3-.2,y:z(),r:z(),p:z()*6.28,vorn:i%k===0})); BILD.teile=neu(n,5); BILD.wolken=neu(w,1); BILD.naechster=0; BILD.blitz=0;
}
function wtWolke(f){
  if(BILD.wolke[f]) return BILD.wolke[f]; const c=document.createElement('canvas'); c.width=320; c.height=150; const g=c.getContext('2d');
  for(const [x,y,r] of [[90,95,55],[150,70,66],[215,88,58],[130,105,50],[185,108,46]]){ const v=g.createRadialGradient(x,y,0,x,y,r); v.addColorStop(0,`rgba(${f},.55)`); v.addColorStop(1,`rgba(${f},0)`); g.fillStyle=v; g.fillRect(0,0,320,150); }
  return BILD.wolke[f]=c;
}
// Wolken: Farbe, Deckkraft; Nebel liegt in breiten Bändern über die ganze Höhe
function wtWolken(g,b,h,dt,farbe,deck,neb){
  const c=wtWolke(farbe), n=BILD.wolken.length; g.globalAlpha=deck;
  BILD.wolken.forEach((o,i)=>{ const br=(neb?1.5:.75+o.r*.5)*Math.max(b,420), ho=br*(neb?.3:.47), w=br/b; o.x+=((BILD.wind||6)/2600+(o.r-.5)*.002)*dt; if(o.x>1.1) o.x=-w; if(o.x<-w-.1) o.x=1.1; g.drawImage(c,o.x*b,(neb?.04+i*.9/n:.02+(i%4)*.11+o.r*.06)*h-(neb?0:ho*.2),br,ho); }); g.globalAlpha=1;
}
function wtSonne(g,b,h,t,s){
  const R=astroDevice()?.Readings||{}, au=bStd(R.SunRise?.Value||R.ObsSunrise?.Value)??7, un=bStd(R.SunSet?.Value||R.ObsSunset?.Value)??18, f=Math.max(.06,Math.min(.94,(bJetzt()-au)/(un-au))), x=f*b, y=(.3-.24*Math.sin(Math.PI*f))*h, r=Math.min(b,h)*(.62+.03*Math.sin(t/2600)), v=g.createRadialGradient(x,y,0,x,y,r);
  v.addColorStop(0,`rgba(255,214,120,${s})`); v.addColorStop(.35,`rgba(255,200,110,${s*.4})`); v.addColorStop(1,'rgba(255,200,110,0)'); g.fillStyle=v; g.fillRect(0,0,b,h);
}
function wtSterne(g,b,h,t,dunkel){ for(const o of BILD.teile){ g.fillStyle=dunkel?`rgba(255,255,255,${(.2+.5*o.r*(.6+.4*Math.sin(t/1400+o.p))).toFixed(3)})`:`rgba(70,80,140,${(.14+.2*o.r*(.6+.4*Math.sin(t/1400+o.p))).toFixed(3)})`; g.beginPath(); g.arc(o.x*b,o.y*h*.8,.6+o.r*1.1,0,7); g.fill(); } }
function wtBild(t){
  if(!BILD.art||document.hidden||!wtHier()){ BILD.hinten?.remove(); BILD.vorn?.remove(); BILD.hinten=BILD.vorn=null; BILD.laeuft=false; BILD.art=''; return; }
  requestAnimationFrame(wtBild);
  const a=BILD.art, schnell=['regen','gewitter','schnee'].includes(a); if(BILD.t&&t-BILD.t<(schnell?31:80)) return;
  const dt=Math.min(.12,(t-(BILD.t||t))/1000); BILD.t=t; const b=innerWidth, h=innerHeight, q=Math.min(1.5,devicePixelRatio||1), dunkel=r_dunkel();
  BILD.hinten??=wtLeinwand(false); const mitVorn=WT.wahl.stark&&schnell; if(mitVorn) BILD.vorn??=wtLeinwand(true); else if(BILD.vorn){ BILD.vorn.remove(); BILD.vorn=null; }
  const L=[BILD.hinten,BILD.vorn].map(c=>{ if(!c) return null; const W=Math.round(b*q), H=Math.round(h*q); if(c.width!==W||c.height!==H){ c.width=W; c.height=H; } const g=c.getContext('2d'); g.setTransform(q,0,0,q,0,0); g.clearRect(0,0,b,h); return g; }), g=L[0];
  const auf=o=>o.vorn&&L[1]||g;
  const m=BILD.menge, x=BILD.extra, regen=a==='regen'||a==='gewitter', wind=BILD.wind;
  // Schauer kommen in Wellen: mal fast trocken, mal voll
  const welle=x==='schauer'?.25+.75*(.5+.5*Math.sin(t/3600))**1.3:1, teile=welle<1?BILD.teile.slice(0,Math.ceil(BILD.teile.length*welle)):BILD.teile;
  if(x==='schauer'&&BILD.tag) wtSonne(g,b,h,t,(dunkel?.26:.5)*(1.15-welle));
  if(regen) wtWolken(g,b,h,dt,dunkel?'150,172,196':'92,112,134',(dunkel?.1:.16)+m*(dunkel?.05:.09));
  if(a==='schnee'&&x!=='schauer') wtWolken(g,b,h,dt,dunkel?'190,205,220':'146,166,188',(dunkel?.08:.12)+m*.05);
  if(regen&&x==='niesel'){ // feine, langsame Tröpfchen, die in der Luft schweben
    for(const o of teile){ o.y+=(.13+o.r*.1)*dt; o.x+=(wind/1400+Math.sin(t/900+o.p)*.006)*dt; if(o.y>1.02){ o.y=-.02; o.x=Math.random()*1.1-.05; }
      const k=auf(o), l=2+o.r*2.4; k.strokeStyle=dunkel?`rgba(186,212,234,${.28+o.r*.24})`:`rgba(66,100,134,${.3+o.r*.22})`; k.lineWidth=1.1; k.lineCap='round'; k.beginPath(); k.moveTo(o.x*b,o.y*h); k.lineTo(o.x*b-wind/60,o.y*h-l); k.stroke(); }
  }else if(regen){ // je stärker, desto mehr, länger, schneller und dichter
    const s=Math.max(-1,Math.min(1,wind/70));
    for(const o of teile){ const v=.42+.27*m+o.r*(.16+.1*m), l=2.5+4.5*m+o.r*(2+4*m); o.y+=v*dt; o.x+=v*dt*s*h/b; if(o.y>1.05){ o.y=-.06; o.x=Math.random()*1.4-.2; } if(o.x>1.2) o.x-=1.4; if(o.x<-.2) o.x+=1.4;
      const k=auf(o), X=o.x*b, y=o.y*h, d=(k===g?.2:.13)+.03*m+o.r*.14; k.strokeStyle=dunkel?`rgba(176,208,236,${d})`:`rgba(52,92,130,${d})`; k.lineWidth=.8+.16*m+o.r*.35; k.lineCap='round'; k.beginPath(); k.moveTo(X,y); k.lineTo(X-l*s,y-l); k.stroke(); }
    if(m>=2.5){ // Starkregen: Gischt am unteren Rand
      const v=g.createLinearGradient(0,h*.55,0,h); v.addColorStop(0,'rgba(160,184,206,0)'); v.addColorStop(1,`rgba(160,184,206,${dunkel?.1:.3})`); g.fillStyle=v; g.fillRect(0,h*.55,b,h*.45); }
    if(a==='gewitter'){ // höchstens alle sechs Sekunden ein weiches Aufleuchten, nie schnelles Flackern
      if(!BILD.naechster) BILD.naechster=t+2500; if(t>BILD.naechster){ BILD.blitz=1; BILD.naechster=t+(m>2.5?6000:9000)+Math.random()*8000; }
      if(BILD.blitz>0){ g.fillStyle=`rgba(${dunkel?'205,215,255':'255,255,255'},${(BILD.blitz*.34).toFixed(3)})`; g.fillRect(0,0,b,h); BILD.blitz-=dt*1.4; } }
  }else if(a==='schnee'){
    const korn=x==='griesel', treiben=m>=2.5?1:0;
    let nr=0; for(const o of teile){ o.y+=(x==='mix'&&nr%2?.5:korn?.13+o.r*.06:.022+.012*m+o.r*(.03+.018*m))*dt; o.x+=wind/(900-treiben*560)*dt; if(o.y>1.03){ o.y=-.03; o.x=Math.random(); } if(o.x>1.05) o.x=-.05; if(o.x<-.05) o.x=1.05;
      if(x==='mix'&&nr++%2){ const k=auf(o); k.strokeStyle=dunkel?`rgba(176,208,236,${.26+o.r*.14})`:`rgba(52,92,130,${.24+o.r*.14})`; k.lineWidth=1.1; k.beginPath(); k.moveTo(o.x*b,o.y*h); k.lineTo(o.x*b-wind/12,o.y*h-9); k.stroke(); continue; }
      const k=auf(o), X=(o.x+Math.sin(t/1700+o.p)*(korn?.003:.014))*b; k.fillStyle=dunkel?`rgba(236,244,255,${.34+o.r*.42})`:`rgba(${k===g?'112,150,186':'140,172,202'},${.3+o.r*.36})`; k.beginPath(); k.arc(X,o.y*h,korn?.8+o.r*.6:1.1+o.r*(1.3+.6*m),0,7); k.fill(); }
  }else if(a==='nacht') wtSterne(g,b,h,t,dunkel);
  else{
    const hell=dunkel?'190,205,220':'255,255,255';
    if(a!=='bedeckt'&&a!=='nebel'){ if(BILD.tag) wtSonne(g,b,h,t,(dunkel?.34:.62)*(a==='teils'?.75:1)); else wtSterne(g,b,h,t,dunkel); }
    if(a==='heiter'||a==='teils') wtWolken(g,b,h,dt,hell,(dunkel?.2:.85)*(a==='heiter'?.6:1));
    if(a==='bedeckt'){ wtWolken(g,b,h,dt,hell,dunkel?.12:.5); wtWolken(g,b,h,0,dunkel?'140,156,174':'122,138,156',dunkel?.12:.26); }
    if(a==='nebel'){ // breite graue Schwaden über die ganze Höhe, darüber helle
      wtWolken(g,b,h,0,dunkel?'168,176,182':'150,156,160',(dunkel?.12:.34)+m*.05,true); g.save(); g.translate(0,h*.1); wtWolken(g,b,h,dt,hell,Math.min(1,(dunkel?.08:.5)+m*(dunkel?.04:.12)),true); g.restore(); }
  }
}
const r_dunkel=()=>document.documentElement.classList.contains('mode-dark');

const wtStil=document.createElement('style'); wtStil.textContent=`
.wt-bild{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:-1}.wt-bild.vorn{z-index:40}
.b-karte.wt-karte{width:100%;padding:16px 20px 14px;text-align:left;font:inherit;color:inherit;cursor:pointer;display:block}.wt-oben{display:flex;justify-content:space-between;align-items:center;gap:12px}.wt-karte .wt-oben b{display:block;font-size:44px;line-height:1.1;font-weight:400;letter-spacing:-2px}.wt-oben>span{min-width:0}
.wt-reihe{display:grid;grid-template-columns:repeat(6,1fr);margin-top:14px;padding-top:12px;border-top:1px solid var(--linie)}.wt-reihe>span,.wt-sp>span{display:flex;flex-direction:column;align-items:center;gap:4px}.wt-reihe small,.wt-sp small{font-size:13px}.wt-reihe b,.wt-sp b{font-size:15px}.wt-reihe i,.wt-sp i.ti{font-size:22px}
.wt-teils{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none;display:block}.wt-gross{flex:none;color:var(--auf-cont)}.wt-gross i{font-size:76px;font-weight:300}.wt-gross .wt-teils{width:76px;height:76px;stroke-width:1.5}.wt-karte .wt-gross i{font-size:56px}.wt-karte .wt-gross .wt-teils{width:56px;height:56px}
.wt-kopf{display:flex;justify-content:space-between;align-items:center;padding:6px 4px 10px}.wt-kopf b{display:block;font-size:76px;line-height:1;font-weight:350;letter-spacing:-4px}.wt-kopf p{font-size:21px;font-weight:500;margin:8px 0 2px;letter-spacing:-.2px}
.wt-wert{padding:16px}.wt-wert>i{font-size:22px;color:var(--auf-cont);display:block;margin-bottom:10px}.wt-wert b{display:block;font-size:22px;font-weight:500;letter-spacing:-.4px;margin-top:2px}
.b-karte.wt-eng{padding:14px 0}.wt-lauf{overflow-x:auto;scrollbar-width:none;padding:0 8px}.wt-lauf::-webkit-scrollbar{display:none}.wt-sp{display:flex}.wt-sp>span{width:54px;flex:none}.wt-lauf svg{display:block}.wt-lauf .li{fill:none;stroke:var(--prim);stroke-width:2.5;stroke-linejoin:round}.wt-lauf .fl{fill:var(--cont);opacity:.55}.wt-lauf svg.wt-teils{display:block}
.wt-regen{height:52px;align-items:flex-end;padding-top:6px}.wt-regen>span{justify-content:flex-end;height:100%}.wt-regen i{width:16px;border-radius:5px 5px 2px 2px;background:#3F87BE}.wt-regen small{height:17px;color:#2B6C9E!important;font-weight:550!important}html.mode-dark .wt-regen small{color:#9CCBEE!important}
.wt-woche{padding:6px 18px}.wt-woche>button{display:grid;grid-template-columns:50px 24px 44px 32px 1fr 32px 18px;gap:7px;align-items:center;width:100%;min-height:54px;padding:0;border:0;border-top:1px solid var(--linie);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;font-variant-numeric:tabular-nums}.wt-woche>button:first-child{border-top:0}.wt-woche>button>.ti-chevron-down{font-size:18px!important;color:var(--t2);transition:transform .2s}.wt-woche>button[aria-expanded=true]>.ti-chevron-down{transform:rotate(180deg)}.wt-woche em{display:block;font-style:normal;font-weight:400;font-size:12px;color:var(--t2)}.wt-woche i.ti{font-size:22px}.wt-woche>button>small{color:#2B6C9E;font-weight:550;text-align:right;font-size:13px}html.mode-dark .wt-woche>button>small,html.mode-dark .wt-tag .nass{color:#9CCBEE}.wt-woche span{text-align:right;font-size:15px}.wt-woche>button>u+span{text-align:left;font-weight:600}.wt-woche u{position:relative;height:7px;border-radius:4px;background:var(--leise)}.wt-woche u i{position:absolute;top:0;bottom:0;min-width:7px;border-radius:4px;background:var(--prim)}
.wt-tag{padding:2px 0 14px}.wt-tag p{margin:0 0 10px;font-size:14px;line-height:1.4;color:var(--t2)}.wt-tag table{width:100%;border-collapse:collapse;font-size:15px;font-variant-numeric:tabular-nums;margin-bottom:10px}.wt-tag th{font-size:12.5px;font-weight:500;color:var(--t2);text-align:left;padding:4px 6px 4px 0}.wt-tag td{height:44px;padding:0 6px 0 0;border-top:1px solid var(--linie);vertical-align:middle}.wt-tag td:first-child{width:24px;color:var(--t2)}.wt-tag td:nth-child(2){width:68px;white-space:nowrap}.wt-tag td:nth-child(2) b{display:inline-block;min-width:30px;margin-left:8px;vertical-align:middle;text-align:right}.wt-tag td:nth-child(2) i,.wt-tag td:nth-child(2) svg{display:inline-block;vertical-align:middle}.wt-tag td:nth-child(3){font-size:13.5px;line-height:1.25;color:var(--t2)}.wt-tag td:nth-child(4){width:52px}.wt-tag td:nth-child(5){width:62px;padding-right:0;white-space:nowrap}.wt-tag .nass{color:#2B6C9E;font-weight:500}.wt-tag td small{display:block;font-size:12px;font-weight:400;color:var(--t2);line-height:1.2}.wt-tag tr.nacht{background:color-mix(in srgb,var(--leise) 45%,transparent)}
.wt-extern{display:flex;align-items:center;gap:14px;margin-top:12px;color:inherit;text-decoration:none}.wt-extern span{flex:1;min-width:0}.wt-extern b,.wt-extern small{display:block}.wt-extern small{color:var(--t2);font-size:14px;margin-top:2px}
.wt-key{display:flex;flex-direction:column;gap:12px}.wt-key ol{margin:0;padding-left:20px;font-size:15px;line-height:1.45}.wt-key li+li{margin-top:6px}.wt-key a,.wt-link{color:var(--prim);text-decoration:underline}.wt-key input{height:50px;padding:0 16px;border:1px solid var(--rand);border-radius:16px;background:var(--leise);color:var(--t1);font:400 16px var(--font);box-sizing:border-box;width:100%}.wt-link{border:0;background:none;padding:6px 4px;font:inherit;cursor:pointer}
.wt-proben{display:flex;flex-wrap:wrap;gap:7px}.wt-quelle a{color:inherit}
html[data-wetter]{transition:none}
html[data-wetter=regen]{--v1:rgba(96,128,158,.44);--v2:rgba(70,108,142,.4);--v3:rgba(112,130,155,.3)}html[data-wetter=gewitter]{--v1:rgba(84,88,140,.5);--v2:rgba(62,70,118,.46);--v3:rgba(108,98,150,.32)}
html[data-wetter=regen][data-wetter-stufe="1"]{--v1:rgba(150,172,190,.36);--v2:rgba(122,152,176,.34);--v3:rgba(164,172,182,.24)}html[data-wetter=regen][data-wetter-stufe="3"]{--v1:rgba(70,96,126,.56);--v2:rgba(48,78,110,.52);--v3:rgba(82,98,126,.42)}
html[data-wetter=heiter]{--v1:rgba(244,190,92,.4);--v2:rgba(106,174,218,.42);--v3:rgba(220,200,160,.26)}
html[data-wetter=schnee]{--v1:rgba(160,192,220,.5);--v2:rgba(176,204,228,.55);--v3:rgba(172,184,214,.4)}html[data-wetter=nebel]{--v1:rgba(150,154,156,.42);--v2:rgba(160,168,172,.44);--v3:rgba(150,150,150,.34)}
html[data-wetter=schnee][data-wetter-stufe="1"]{--v1:rgba(186,208,228,.36);--v2:rgba(196,216,234,.4);--v3:rgba(192,200,222,.28)}html[data-wetter=schnee][data-wetter-stufe="3"]{--v1:rgba(132,164,196,.58);--v2:rgba(150,182,210,.6);--v3:rgba(146,160,194,.48)}
html[data-wetter=bedeckt]{--v1:rgba(130,144,156,.4);--v2:rgba(116,136,152,.38);--v3:rgba(140,142,154,.26)}html[data-wetter=teils]{--v1:rgba(236,190,110,.36);--v2:rgba(112,168,206,.42);--v3:rgba(150,170,200,.22)}
html[data-wetter=sonne]{--v1:rgba(246,190,86,.42);--v2:rgba(104,176,222,.42);--v3:rgba(248,206,140,.3)}html[data-wetter=nacht]{--v1:rgba(66,82,158,.42);--v2:rgba(46,64,134,.4);--v3:rgba(108,86,164,.28)}
@media(max-width:359px){.wt-woche>button{grid-template-columns:44px 22px 40px 28px 1fr 28px 16px;gap:5px}.wt-tag td:nth-child(3){font-size:0;padding:0}.wt-tag td:nth-child(2){width:62px}.wt-kopf b{font-size:64px}.wt-gross i{font-size:72px}}`;
document.head.appendChild(wtStil);

FHEM.registerScreen({id:'wetter',render:renderWetter,menu:{where:'settings',icon:'ti-cloud',farbe:'sensor',label:'Wetter',sub:'Messwerte, Bericht, Hintergrund'}});
FHEM.registerFunktion('wetter',{ async entfernen(){ if(await gvDa(WTB)){ await gaPerl('{setKeyValue("autodash_wettercom",undef);unlink("./log/autodash-wetter.json");""}'); for(const n of ['n.'+WTB,WTB]) if(await gvDa(n)) await gaOk('delete '+n); await fhemPost('save'); } try{ localStorage.removeItem(WT_SPEICHER); localStorage.removeItem(WT_WAHL); }catch{} } });
Object.assign(window,{WT});
try{ BEREICH_VON.wetter='start'; }catch{} // in der Leiste zählt die Seite zu Start
[wtSeiteMerken,wtSeiteAuf,wtAufklappen,wtQuelleWaehlen,wtSchluessel,wtSchluesselWeg,renderWetter,wtHolen,wtWaehlen,wtProbe].forEach(f=>{ window[f.name]=f; });
// Jede Sekunde nachsehen, ob die Seite gewechselt hat; der Bericht selbst wird selten geholt
setInterval(()=>{ if(document.hidden||S.screen==='loading'||S.screen==='setup') return; wtSzene(); if(Date.now()>WT.naechster) wtHolen(); },1000);
document.addEventListener('visibilitychange',wtSzene); wtRuhig.addEventListener?.('change',wtSzene);
FHEM.on('fest',()=>/^(n\.)?(Wetterbericht)(\.|$)/); // Namen, die sich nicht ändern lassen

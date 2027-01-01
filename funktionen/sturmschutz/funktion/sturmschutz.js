// Funktion: Sturmschutz. Fährt ausgewählte Rollläden bei Sturm hoch und hält sie oben, bis er vorbei ist.
//
// FHEM:  Sturmschutz         state aus|ruhe|sturm
//          Attribute   an 0|1, rollos "A,B", ab km/h, quelle "online" oder "Gerät:Reading" (":ms" am Ende: Meter je Sekunde),
//                      nacht 1 = auch nachts hochfahren, zurueck 1 = danach alte Stellung, melden 1 = aufs Handy
//          Readings    boe (jetzt), vor (stärkste Böe bis zu zwei Stunden voraus), seit, letzte (Wind zuletzt stark),
//                      fehler, frei (bleiben zu, weil von Hand geschlossen), streik (ließen sich nicht oben halten)
//                      vor_<Rollo> "Stellung|Tag" vor dem Sturm, hand_<Rollo>, los_<Rollo> (letzter eigener Befehl)
//        n.Sturmschutz.Takt  holt den Wind und löst damit den Auslöser aus
//        n.Sturmschutz       der Auslöser: schaltet um und prüft jeden Rollladen, der sich bewegt
// Gezählt wird in Böen, sie drücken den Behang aus der Schiene. Ende: eine Stunde lang 10 km/h unter der Grenze.
const E=escapeHtml, SW='Sturmschutz', SW_TAKT='n.Sturmschutz.Takt', SW_N='n.Sturmschutz', SW_VERSION='1';
const SW_HOLEN=String.raw`{my $n="Sturmschutz";my $h=$defs{$n};
if($h&&AttrVal($n,"an",0)){
my $gut=sub{my($b,$v)=@_;readingsBeginUpdate($h);readingsBulkUpdate($h,"fehler","");readingsBulkUpdate($h,"vor",sprintf("%.0f",$v>$b?$v:$b));readingsBulkUpdate($h,"boe",sprintf("%.0f",$b));readingsEndUpdate($h,1);};
my $aus=sub{readingsBeginUpdate($h);readingsBulkUpdate($h,"fehler",$_[0]);readingsBulkUpdate($h,"ohne",1);readingsEndUpdate($h,1);};
my $q=AttrVal($n,"quelle","online");
if($q ne "online"){
my($d,$r,$e)=split(/:/,$q);my $v=$defs{$d}?ReadingsVal($d,$r,""):"";
if($v=~/(\d+(?:\.\d+)?)/&&ReadingsAge($d,$r,99999)<3600){my $w=$1;$w*=3.6 if(($e//"") eq "ms");$gut->($w,$w);}else{$aus->("messer");}
}
elsif(ReadingsAge($n,"abruf",99999)>=590){
my $lat=AttrVal("global","latitude","");my $lon=AttrVal("global","longitude","");
if($lat!~/^-?\d/||$lon!~/^-?\d/){$aus->("ort");}
else{
readingsSingleUpdate($h,"abruf",1,0);require HttpUtils;
HttpUtils_NonblockingGet({url=>AttrVal($n,"adresse","https://api.open-meteo.com")."/v1/forecast?latitude=".sprintf("%.2f",$lat)."&longitude=".sprintf("%.2f",$lon)."&current=wind_gusts_10m&hourly=wind_gusts_10m&wind_speed_unit=kmh&timeformat=unixtime&past_days=0&forecast_days=2",timeout=>20,loglevel=>4,callback=>sub{
my($p,$err,$d)=@_;return if(!$defs{Sturmschutz});
my $j=$err?undef:eval{require JSON;JSON->new->decode($d)};my $b=ref($j) eq "HASH"&&ref($j->{current}) eq "HASH"?$j->{current}{wind_gusts_10m}:undef;
if(!defined($b)){$aus->($err?"netz":"antwort");return;}
my $v=$b;my $H=$j->{hourly};my $t=time();
if(ref($H) eq "HASH"&&ref($H->{time}) eq "ARRAY"){foreach my $i (0..$#{$H->{time}}){my $x=$H->{time}[$i]-$t;my $w=$H->{wind_gusts_10m}[$i];$v=$w if($x>0&&$x<=7200&&defined($w)&&$w>$v);}}
$gut->($b,$v);}});
}}}
undef}`;
const SW_PERL=String.raw`{my $n="Sturmschutz";my $h=$defs{$n};
if($h&&AttrVal($n,"an",0)){
my $t=int(time());my $sturm=ReadingsVal($n,"state","") eq "sturm"?1:0;
my @alle=grep{$defs{$_}} split(/,/,AttrVal($n,"rollos",""));my %dabei=map{$_=>1} @alle;
my $tag=defined(&isday)?(isday()?1:0):1;my $darf=($tag||AttrVal($n,"nacht",1))?1:0;
my $merk=sub{readingsSingleUpdate($h,$_[0],$_[1],0);};
my $liste=sub{my %x=map{$_=>1} split(/,/,ReadingsVal($n,$_[0],""));return \%x;};
my $dazu=sub{my($r,$d)=@_;my $x=$liste->($r);$x->{$d}=1;$merk->($r,join(",",sort keys %{$x}));};
my $somfy=sub{$defs{$_[0]}{TYPE} eq "SOMFY"?1:0};
my $kann=sub{my($d)=@_;my %s=map{(split(/:/,$_))[0]=>1} grep{$_ ne ""} split(/ /,getAllSets($d));$s{$_}=1 foreach(grep{$_ ne ""} split(/[: ]/,AttrVal($d,"webCmd","")));return \%s;};
my $wahl=sub{my($s,@l)=@_;foreach(@l){return $_ if($s->{$_});}return undef;};
my $prozent=sub{$wahl->($_[0],"pct","position","level")};
my $lage=sub{my($d)=@_;if(!$somfy->($d)){foreach("pct","position","level"){my $v=ReadingsVal($d,$_,"");return $1 if($v=~/^(\d+(?:\.\d+)?)/);}}return ReadingsVal($d,"state","");};
my $offen=sub{my($d)=@_;my $x=$lage->($d);return $x=~/^(off|hoch|auf|open|opened|up)$/i?1:0 if($somfy->($d));return $x=~/^[\d.]+$/?($x>=95?1:0):($x=~/^(on|hoch|auf|open|opened|up)$/i?1:0);};
my $hoch=sub{my($d)=@_;my $s=$kann->($d);my $b=$wahl->($s,"Hoch");if(!$b&&!$s->{"my"}&&!$s->{"go-my"}&&(my $p=$prozent->($s))){$b="$p 100";}$b||=$wahl->($s,"open","auf","up");$b||=$somfy->($d)?"off":"on";
$merk->("los_$d",$t);my $f=CommandSet(undef,"$d $b");Log3($n,2,"Sturmschutz: $d $b: $f") if($f);};
my $pruefe=sub{my($d,$s,$z)=@_;RemoveInternalTimer("Sturm_$d");InternalTimer(gettimeofday()+$s,sub{readingsSingleUpdate($defs{Sturmschutz},"pruefen",$z?"$d zwang":$d,1) if($defs{Sturmschutz});},"Sturm_$d");};
my $push=sub{my($text)=@_;return if(!AttrVal($n,"melden",0));my $th=ReadingsVal("Benachrichtigungen.Topic","state","");
return if($th!~/^[\w\-]+$/||ReadingsVal("Benachrichtigungen","state","off") ne "on");require HttpUtils;
HttpUtils_NonblockingGet({url=>"https://ntfy.sh/".$th,method=>"POST",data=>$text,header=>"Title: Sturmschutz",timeout=>10,callback=>sub{}});};
if($NAME ne $n){$pruefe->($NAME,5,0) if($sturm&&$dabei{$NAME});}
elsif($EVENT=~/^pruefen: (\S+)( zwang)?/&&$sturm&&$dabei{$1}){
my($d,$z)=($1,$2);my $los=ReadingsVal($n,"los_$d",0);
my $zu=$offen->($d)?0:1;my $sonne=ReadingsVal($d,"sonnenschutz","offen") eq "zu"?1:0;
if(!$z&&$t-ReadingsVal($n,"hand_$d",0)<120){my $x=$liste->("frei");if($zu){$x->{$d}=1;}else{delete $x->{$d};}$merk->("frei",join(",",sort keys %{$x}));}
if($liste->("frei")->{$d}){}
elsif(!$darf){$merk->("vor_$d",$lage->($d)."|$tag") if($zu&&!$sonne);}
elsif(!$z&&$t-$los<100){$pruefe->($d,101-($t-$los),0);}
elsif($z||$zu){
my $zahl=ReadingsVal($n,"zahl_$d",0);
if($zahl>=6){$dazu->("streik",$d);}
else{
if(!$z&&!$sonne){my $x=$lage->($d);$merk->("vor_$d","$x|$tag") if($x ne ""&&($x!~/^[\d.]+$/||$x<90));}
$merk->("zahl_$d",$zahl+1);$hoch->($d);$pruefe->($d,101,0);}
}}
elsif($EVENT=~/^boe:/){
my $ab=AttrVal($n,"ab",65);my $b=ReadingsNum($n,"vor",0);$merk->("letzte",$t) if($b>=$ab-10);
if(!$sturm&&$b>=$ab){
foreach(keys %{$h->{READINGS}}){delete $h->{READINGS}{$_} if(/^(vor|hand|los|zahl|pause|oben)_/||/^(frei|streik)$/);}
foreach my $d (@alle){$merk->("vor_$d",$lage->($d)."|$tag") if(!$offen->($d)&&ReadingsVal($d,"sonnenschutz","offen") ne "zu");}
$merk->("seit",$t);$merk->("spitze",$b);readingsSingleUpdate($h,"state","sturm",1);$sturm=1;
$push->("Böen bis $b km/h. Ausgewählte Rollläden ".($darf?"fahren hoch.":"bleiben bis zum Morgen zu."));}
if($sturm){
$merk->("spitze",$b) if($b>ReadingsNum($n,"spitze",0));
if($t-ReadingsNum($n,"letzte",$t)>=3600){
my $i=0;foreach my $d (@alle){
RemoveInternalTimer("Sturm_$d");if(ReadingsVal($n,"pause_$d",0)){readingsSingleUpdate($defs{$d},"manuellUebersteuerung",0,1);}
my($x,$g)=split(/\|/,ReadingsVal($n,"vor_$d",""));
next if(!AttrVal($n,"zurueck",0)||!defined($g)||$g ne $tag||$liste->("frei")->{$d}||!$offen->($d));
my $s=$kann->($d);my $c=$x=~/^[\d.]+$/?(($prozent->($s)//"pct")." ".int($x+0.5)):$x=~/^(my|go-my)$/i?$wahl->($s,"my","go-my"):($wahl->($s,"Runter","closed","close","zu","down")//($somfy->($d)?"on":"off"));
InternalTimer(gettimeofday()+1+3*$i++,sub{CommandSet(undef,"$d $c") if($defs{$d});},"SturmEnde_$d") if($c);}
readingsSingleUpdate($h,"state","ruhe",1);$push->("Der Sturm ist vorbei.");}
else{
my $i=0;foreach my $d (@alle){
if($darf&&$defs{"Sonnenschutz"}&&!ReadingsVal($d,"manuellUebersteuerung",0)&&!$liste->("frei")->{$d}){readingsSingleUpdate($defs{$d},"manuellUebersteuerung",1,1);$merk->("pause_$d",1);}
if(!$darf){delete $h->{READINGS}{$_."_$d"} foreach(qw(oben zahl));next;}next if(ReadingsVal($n,"oben_$d",0));$merk->("oben_$d",1);
$pruefe->($d,1+3*$i++,$somfy->($d)||!$offen->($d)?1:0);}
}}}
elsif($EVENT=~/^ohne:/&&$sturm&&ReadingsAge($n,"boe",0)>21600){
foreach my $d (@alle){readingsSingleUpdate($defs{$d},"manuellUebersteuerung",0,1) if(ReadingsVal($n,"pause_$d",0));}
readingsSingleUpdate($h,"state","ruhe",1);$push->("Seit sechs Stunden kein Windwert. Der Sturmschutz hält die Rollläden nicht mehr oben.");}
}
undef}`;

const SWS={laden:false,fehler:'',geladen:false,wahl:null};
const swDev=n=>S.allDevices.find(d=>d.Internals?.NAME===n), swDa=()=>!!swDev(SW), swAttr=(k,s='')=>swDev(SW)?.Attributes?.[k]??s, swLes=k=>swDev(SW)?.Readings?.[k]?.Value??'';
const swAn=()=>swDa()&&swAttr('an')==='1', swSturm=()=>swAn()&&swLes('state')==='sturm', swListe=()=>swAttr('rollos').split(',').filter(Boolean), swAus=k=>swLes(k).split(',').filter(Boolean);
// Gruppen sind meist dummys. Sie melden nicht, was ihre Rollläden tun.
function swRollos(){ const l=S.allDevices.filter(d=>detectType(d).type==='shutter'), echt=l.filter(d=>!/^(dummy|structure)$/.test(d.Internals.TYPE)); return (echt.length?echt:l).map(d=>d.Internals.NAME).sort((a,b)=>nameVon(a).localeCompare(nameVon(b),'de')); }
const swMesser=()=>S.allDevices.flatMap(d=>Object.entries(d.Readings||{}).filter(([k,v])=>/(wind|gust|b(ö|oe)e)/i.test(k)&&!/dir|richtung|grad|degree|window|chill|time|unit/i.test(k)&&/^\s*\d/.test(v.Value)&&d.Internals.NAME!==SW&&!/^fc\d/.test(k)).map(([k])=>[d.Internals.NAME+':'+k,nameVon(d.Internals.NAME)+', '+k]));
async function swLaden(){ await gaNachladen([SW,SW_TAKT,SW_N]).catch(()=>{}); SWS.geladen=true; }
const swMalen=()=>{ if(S.screen==='sturmschutz'){ const y=scrollY; renderSturmschutz(); scrollTo(0,y); } };
async function swLauf(fn){ if(SWS.laden) return; SWS.laden=true; SWS.fehler=''; swMalen(); try{ await fn(); await fhemPost('save'); await swLaden(); }catch(e){ SWS.fehler=e.message; } SWS.laden=false; swMalen(); }
const swMuster=l=>l.map(n=>n.replace(/[.\\+*?^$()[\]{}|]/g,'\\$&')).join('|');
async function swAusloeser(){ const l=swListe(); await gvTu('CommandDefMod',`${SW_N} notify ${SW}:(boe|pruefen|ohne):.*${l.length?`|(${swMuster(l)}):.*`:''} ${SW_PERL}`); await gaOk(`attr ${SW_N} room System`); }
async function swAnlegen(){
  if(!await gvDa(SW)){ await gaOk(`define ${SW} dummy`); await gaOk(`attr ${SW} room System`); }
  await gaOk(`attr ${SW} userattr an rollos ab quelle nacht zurueck melden adresse sturmVersion`);
  await gaOk(`attr ${SW} sturmVersion ${SW_VERSION}`); if(!swAttr('ab')) await gaOk(`attr ${SW} ab 65`);
  await swLaden(); await swAusloeser();
}
// Ein Messwert vom eigenen Gerät jede Minute, der Wetterdienst alle zehn (das regelt der Takt selbst)
async function swTaktAn(){ await gvTu('CommandDefMod',`${SW_TAKT} at +*00:01:00 ${SW_HOLEN}`); await gaOk(`attr ${SW_TAKT} room System`); await swSofort(); }
async function swSofort(){ await gaPerl(`{delete $defs{${SW}}{READINGS}{abruf} if($defs{${SW}});""}`); await gaOk(`set ${SW_TAKT} execNow`); await new Promise(r=>setTimeout(r,swAttr('quelle','online')==='online'?2500:600)); }
// Beim Ausschalten und Abwählen die Automatik dieser Rollläden wieder freigeben
const swFrei=l=>gaPerl(`{foreach my $d ($defs{${SW}}?qw(${l.join(' ')}):()){RemoveInternalTimer("Sturm_$d");readingsSingleUpdate($defs{$d},"manuellUebersteuerung",0,1) if($defs{$d}&&ReadingsVal("${SW}","pause_$d",0));delete $defs{${SW}}{READINGS}{$_."_$d"} foreach(qw(pause oben vor los zahl hand));}""}`);
function swSchalten(an){ return swLauf(async()=>{
  if(an){ await swAnlegen(); await gaOk(`attr ${SW} an 1`); await gaOk(`setreading ${SW} state ruhe`); await swLaden(); await swTaktAn(); }
  else { await swFrei(swListe()); await gaOk(`attr ${SW} an 0`); await gaOk(`setreading ${SW} state aus`); if(await gvDa(SW_TAKT)) await gaOk('delete '+SW_TAKT); }
}); }
function swWaehlen(n,an){ return swLauf(async()=>{
  const l=new Set(swListe()); an?l.add(n):l.delete(n); if(!an) await swFrei([n]);
  await gaOk(l.size?`attr ${SW} rollos ${[...l].join(',')}`:`deleteattr ${SW} rollos`); await swLaden(); await swAusloeser(); if(an&&swSturm()) await swSofort();
}); }
const swSetzen=(k,v)=>swLauf(async()=>{ await gaOk(`attr ${SW} ${k} ${v}`); await swLaden(); if(k==='quelle'||k==='ab') await swSofort(); });
let swUhr=0; // mehrmals tippen, einmal speichern
function swGrenze(d){ const neu=Math.min(130,Math.max(35,(SWS.ab??+swAttr('ab',65))+d)); SWS.ab=neu; swMalen(); clearTimeout(swUhr); swUhr=setTimeout(async()=>{ await swSetzen('ab',SWS.ab); SWS.ab=undefined; swMalen(); },900); }
async function swProbe(){
  const l=swListe().filter(swDev); if(!l.length||!confirm(`${l.length===1?'Der ausgewählte Rollladen fährt':l.length+' Rollläden fahren'} jetzt hoch. Ausprobieren?`)) return;
  for(const n of l){ isSomfy(n)?sendCmd(`set ${n} Hoch`):sendCmd(`set ${n} pct 100`); await new Promise(r=>setTimeout(r,700)); } showToast('Befehle gesendet');
}

const swStaerke=x=>x>=120?'Orkan':x>=105?'orkanartige Böen':x>=90?'schwere Sturmböen':x>=65?'Sturmböen':x>=50?'starke Windböen':'frischer Wind';
const SW_FEHLER={ort:'In FHEM ist kein Standort eingetragen. Trag ihn unter „Mehr“ in der Einrichtung ein.',netz:'Der Wetterdienst ist gerade nicht erreichbar.',antwort:'Der Wetterdienst hat keinen Wind gemeldet.',messer:'Dein Windmesser hat seit über einer Stunde nichts gemeldet.'};
const swUhrzeit=s=>new Date(s*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}), swNamen=l=>l.map(n=>nameVon(n)).join(', ');
function swStand(){
  if(SWS.laden) return ['ti-loader-2','grau','Einen Moment …','']; if(!swAn()) return ['ti-wind','grau','Ausgeschaltet','Die Rollläden bleiben auch bei Sturm, wo sie sind'];
  const b=parseFloat(swLes('boe')), v=parseFloat(swLes('vor')), wind=isNaN(b)?'':v>b?`Böen jetzt ${b}, bald bis ${v} km/h`:`Böen bis ${b} km/h`;
  if(swSturm()) return ['ti-tornado','heiz',`Sturm seit ${swUhrzeit(swLes('seit'))} Uhr`,wind]; return ['ti-wind','regel',wind||'Warte auf den ersten Windwert',wind?`Unter deiner Grenze von ${swAttr('ab',65)} km/h, es fährt nichts`:''];
}
function renderSturmschutz(){
  if(!SWS.geladen) swLaden().then(swMalen); const da=swAn(), L=swListe(), R=[...new Set([...swRollos(),...L])], ab=SWS.ab??+swAttr('ab',65), q=swAttr('quelle','online'), M=swMesser(), [i,f,t,s]=swStand(), fehler=da&&SW_FEHLER[swLes('fehler')];
  const zwei=(k,t,s,an)=>`<div class="b-zwei"><span><b>${t}</b><small>${s}</small></span>${bSchalter(an,t,`swSetzen('${k}',this.checked?1:0)`)}</div>`, thema=swDev('Benachrichtigungen.Topic')?.Internals?.STATE;
  const frei=swAus('frei').filter(n=>L.includes(n)), streik=swAus('streik').filter(n=>L.includes(n)), nachts=swSturm()&&swAttr('nacht','1')!=='1';
  app.innerHTML=bKopf('Sturmschutz','',{zurueck:"goScreen('automatik')"})+`<div class="b-seite"><fieldset class="sw-feld" ${SWS.laden?'disabled':''}>
    <div class="b-karte b-zwei"><span class="sw-kopf">${bFleck(i,f)}<span><b>${t}</b><small>${E(s)}</small></span></span>${bSchalter(da,'Sturmschutz','swSchalten(this.checked)')}</div>
    ${SWS.fehler?`<div class="info-box err">${E(SWS.fehler)}</div>`:''}${fehler?`<div class="info-box warn">${fehler} Solange fährt nichts von selbst hoch.</div>`:''}${da&&!L.length?'<div class="info-box warn">Wähl noch aus, welche Rollläden hochfahren sollen.</div>':''}
    ${nachts?'<div class="info-box">Nachts bleiben geschlossene Rollläden zu. Dauert der Sturm an, fahren sie am Morgen hoch.</div>':''}${swSturm()&&frei.length?`<div class="info-box">${E(swNamen(frei))}: von Hand geschlossen, bleibt deshalb bis zum Ende des Sturms in Ruhe.</div>`:''}${swSturm()&&streik.length?`<div class="info-box warn">${E(swNamen(streik))} ließ sich nicht oben halten. Etwas schließt ihn immer wieder, oder er antwortet nicht.</div>`:''}
    ${!da?'<p class="ga-text">Ab der Windstärke, die du einstellst, fahren ausgewählte Rollläden hoch und bleiben oben, bis der Sturm eine Stunde vorbei ist.</p>':`
    ${bUeber('Diese Rollläden')}<div class="b-karte b-liste">${R.map(n=>`<label class="b-zeile"><span class="b-haupt">${bFleck(typeIcon('shutter'),'rollo')}<span><b>${E(nameVon(n))}</b>${swDev(n)?'':'<small>gibt es nicht mehr</small>'}</span></span><input type="checkbox" ${L.includes(n)?'checked':''} onchange="swWaehlen('${E(n)}',this.checked)"></label>`).join('')||'<p class="ga-text" style="margin:0">Noch kein Rollladen gefunden.</p>'}</div>
    ${bUeber('Ab welchem Wind')}<div class="b-karte"><div class="sw-wert">${bRund('ti-minus','Weniger','swGrenze(-5)')}<span><b>${ab} km/h</b><small>${swStaerke(ab)}</small></span>${bRund('ti-plus','Mehr','swGrenze(5)',true)}</div>
      <p class="ga-text" style="margin:14px 0 0">Gemeint sind Böen. Ist es bei dir stürmischer, als der Wetterdienst meldet, stell die Grenze niedriger ein. Wie viel Wind deine Rollläden aushalten, steht in ihrer Anleitung oder auf dem Typenschild.</p></div>
    ${bUeber('Woher der Wind kommt')}<div class="b-karte at-form"><select class="ga-feld" aria-label="Quelle" style="margin:0" onchange="swSetzen('quelle',this.value)"><option value="online" ${q==='online'?'selected':''}>Wetterdienst für deinen Standort</option>${[...new Map([...(q==='online'?[]:[[q.split(':').slice(0,2).join(':'),q.split(':').slice(0,2).join(', ')]]),...M])].map(([k,t])=>`<option value="${E(k)}" ${q.startsWith(k)?'selected':''}>${E(t)}</option>`).join('')}</select>
      ${q==='online'?'<p class="ga-text" style="margin:12px 0 0">Alle zehn Minuten von Open-Meteo, mit Vorhersage. So fahren die Rollläden bis zu zwei Stunden vorher hoch. Gewitterböen können trotzdem überraschend kommen.</p>':`<div style="margin-top:12px">${bSeg([['kmh','km/h','',`swSetzen('quelle','${E(q.replace(/:ms$/,''))}')`],['ms','m/s','',`swSetzen('quelle','${E(q.replace(/:ms$/,''))}:ms')`]],q.endsWith(':ms')?'ms':'kmh')}</div><p class="ga-text" style="margin:12px 0 0">Jede Minute von deinem Messer. Wähl die Einheit, in der er misst.</p>`}</div>
    ${bUeber('Verhalten')}<div class="b-karte sw-liste">${zwei('nacht','Auch nachts hochfahren','Sonst bleiben sie im Dunkeln, wo sie sind, und fahren erst am Morgen hoch',swAttr('nacht','1')==='1')}${zwei('zurueck','Nach dem Sturm wieder schließen','Was vorher zu war, geht wieder zu. Ist es inzwischen Tag, bleibt es offen.',swAttr('zurueck')==='1')}${thema?zwei('melden','Aufs Handy melden','Wenn ein Sturm beginnt und wenn er vorbei ist',swAttr('melden')==='1'):''}</div>
    ${L.length?`<button class="back-btn" style="margin:0;width:100%" onclick="swProbe()">Ausgewählte jetzt hochfahren</button>`:''}
    <p class="ga-text">Schließt ein Zeitplan, eine Regel oder der Sonnenschutz während des Sturms einen dieser Rollläden, fährt er wieder hoch. Schließt du ihn selbst in AutoDash, bleibt er zu. Mit der Fernbedienung oder einem Wandtaster merkt AutoDash den Unterschied nicht.</p>`}</fieldset></div>`;
}
const swStil=document.createElement('style'); swStil.textContent=`.sw-feld{border:0;margin:0;padding:0;min-width:0;display:flex;flex-direction:column;gap:16px}.sw-feld>*{min-width:0}.sw-kopf{display:flex;align-items:center;gap:14px;min-width:0}.sw-kopf small,.sw-wert small{display:block;color:var(--t2);font-size:14px}.sw-wert{display:flex;align-items:center;justify-content:space-between;gap:14px;text-align:center}.sw-wert b{display:block;font-size:28px;font-weight:500;letter-spacing:-.5px}.sw-liste{display:flex;flex-direction:column;gap:16px}`; document.head.appendChild(swStil);

FHEM.registerScreen({id:'sturmschutz',render:renderSturmschutz,
  menu:{where:'automatik',reihe:22,farbe:'regel',icon:'ti-wind',label:'Sturmschutz',sub:'Rollläden bei Sturm hochfahren',stand:()=>!swDa()?'':!swAn()?'Aus':swSturm()?'Sturm':`Ab ${swAttr('ab',65)} km/h`}});
FHEM.on('start.karte',()=>{ if(!swSturm()||!swListe().length) return; const s=swStand(); return `<button class="b-breit" onclick="goScreen('sturmschutz');scrollTo(0,0)">${bFleck('ti-tornado','heiz')}<span><b>Sturm</b><small>${E(s[3])}. Rollläden werden oben gehalten.</small></span>${bIcon('ti-chevron-right')}</button>`; });
// Von Hand in AutoDash gefahren: merken, damit der Rollladen zu bleiben darf
FHEM.on('rollo.vonHand',n=>{ if(swSturm()&&swListe().includes(n)) gaPerl(`{readingsSingleUpdate($defs{${SW}},"hand_${n}",int(time()),0);""}`).catch(()=>{}); });
FHEM.on('geraet.seite',n=>swSturm()&&swListe().includes(n)?`<div class="info-box">Sturm: Der Sturmschutz hält diesen Rollladen oben.</div>`:undefined);
FHEM.on('fest',()=>/^(n\.)?Sturmschutz(\.|$)/);
FHEM.registerFunktion('sturmschutz',{
  async ausschalten(){ if(await gvDa(SW)){ await swLaden(); await swFrei(swListe()); } for(const n of [SW_TAKT,SW_N]) if(await gvDa(n)) await gaOk(`attr ${n} disable 1`); },
  async einschalten(){ for(const n of [SW_TAKT,SW_N]) if(await gvDa(n)) await gaOk(`deleteattr ${n} disable`); },
  async entfernen(){ if(await gvDa(SW)){ await swLaden(); await swFrei(swListe()); } for(const n of [SW_TAKT,SW_N,SW]) if(await gvDa(n)) await gaOk('delete '+n); await fhemPost('save'); }
});
setInterval(()=>{ if(!document.hidden&&!SWS.laden&&swDa()) swLaden().then(()=>{ if(S.screen==='sturmschutz'&&document.activeElement?.tagName!=='SELECT'&&SWS.ab===undefined) swMalen(); }); },60000);
setTimeout(()=>swLaden(),4000);
Object.assign(window,{SWS,swSchalten,swWaehlen,swSetzen,swGrenze,swProbe});

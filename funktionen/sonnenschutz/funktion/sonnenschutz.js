// Funktion: Sonnenschutz. Fährt Rollläden zu, solange die Sonne bei Hitze auf ihre Fenster scheint.
// Geschaltet wird alle zwei Minuten in FHEM; die Seiten zum Bedienen gehören zum Grundsystem.
//
// FHEM:  Sonnenschutz            on/off. Attribute:
//          aussen, vergleich     "Gerät:Reading", aussen auch "online"
//          strahlung             "Gerät:Reading" (kJ/m² je Stunde, mit ":W" am Ende W/m²), "online" oder leer
//          stellung              so viel Prozent bleiben offen; Rollläden mit my-Taste nehmen diese
//          warte                 so viele Minuten muss es kühler oder trüber sein, bevor wieder geöffnet wird
//        Sonnenschutz.<Wert>     Schwellwert, Fenster, MinSonnenhoehe, RadSchwelle, RaumSchwelle, Ausrichtung, TempDiff
//        Sonnenschutz.Fassade.X  Attribute mitglieder, raumZuordnung, fuehlerVergleich (erster|zweiter|aus)
//        Sonnenschutz.X          aktiv/inaktiv, Auslöser für Regeln und Meldungen
//        n.Sonnenschutz          der Takt
//   Readings am Rollladen: sonnenschutz (offen|zu), sonnenschutzWert (Stellung danach), manuellUebersteuerung
const SO='Sonnenschutz', SO_VERSION='1', SOX=escapeHtml;
const SO_ALT=['n.Sonnenschutz.Automatik','Sonnenschutz.Takt'], SO_DOIF=['Sonnenschutz.Sued','Sonnenschutz.West','Sonnenschutz.Ost'];
const SO_TAKT=String.raw`{
my $n="Sonnenschutz";my $h=$defs{$n};
if($h){
my $t0=time();
my $z=sub{my($d,$r,$std)=@_;return $std if(!$d||!$defs{$d});my $v=ReadingsVal($d,$r,"");return ($v=~/(-?\d+(?:\.\d+)?)/)?$1+0:$std;};
my $rd=atan2(1,1)/45;my $asin=sub{my $x=$_[0];$x=1 if($x>1);$x=-1 if($x<-1);return atan2($x,sqrt(1-$x*$x));};
my $lat=AttrVal("global","latitude","");my $lon=AttrVal("global","longitude","");my($alt,$az);
if($lat=~/^-?\d/&&$lon=~/^-?\d/){
my $j=$t0/86400+2440587.5-2451545.0;my $g=(357.529+0.98560028*$j)*$rd;my $l=(280.459+0.98564736*$j+1.915*sin($g)+0.020*sin(2*$g))*$rd;my $e=(23.439-0.00000036*$j)*$rd;
my $ra=atan2(cos($e)*sin($l),cos($l));my $de=$asin->(sin($e)*sin($l));my $w=(280.46061837+360.98564736629*$j+$lon)*$rd-$ra;my $b=$lat*$rd;
$alt=sprintf("%.1f",$asin->(sin($b)*sin($de)+cos($b)*cos($de)*cos($w))/$rd);
$az=atan2(-cos($de)*sin($w),sin($de)*cos($b)-cos($de)*sin($b)*cos($w))/$rd;$az+=360 if($az<0);$az=sprintf("%.1f",$az);}
my $an=ReadingsVal($n,"state","off") eq "on"?1:0;
my $tag=defined($alt)?($alt>-1?1:0):1;$tag=0 if($defs{"Tageszeit"}&&ReadingsVal("Tageszeit","state","") eq "NACHT");
my %q=map{$_=>AttrVal($n,$_,"")} ("aussen","strahlung","vergleich");
if($an&&defined($alt)&&$alt>-1&&grep({$_ eq "online"} values %q)&&$t0-($data{AutoDashSonne}//0)>=900){
$data{AutoDashSonne}=$t0;
HttpUtils_NonblockingGet({url=>"https://api.open-meteo.com/v1/forecast?current=temperature_2m,shortwave_radiation&timezone=UTC&latitude=".sprintf("%.2f",$lat)."&longitude=".sprintf("%.2f",$lon),timeout=>20,loglevel=>4,callback=>sub{my($p,$err,$d)=@_;my $h=$defs{Sonnenschutz};return if(!$h);
my($c)=(($d//"")=~/"current"\s*:\s*\{([^}]*)\}/);my($t)=(($c//"")=~/"temperature_2m"\s*:\s*(-?[\d.]+)/);my($s)=(($c//"")=~/"shortwave_radiation"\s*:\s*([\d.]+)/);
if(!defined($t)||!defined($s)){$data{AutoDashSonne}=time()-600;return;}
readingsBeginUpdate($h);readingsBulkUpdate($h,"onlineTemp",$t);readingsBulkUpdate($h,"onlineStrahlung",$s);readingsEndUpdate($h,0);}});}
my $mess=sub{my($a)=@_;my $x=$q{$a};return undef if($x eq "");
if($x eq "online"){my $r=$a eq "aussen"?"onlineTemp":"onlineStrahlung";return undef if(ReadingsAge($n,$r,99999)>5400);my $v=$z->($n,$r,undef);return $a eq "strahlung"&&defined($v)?$v*3.6:$v;}
my($d,$r,$ein)=split(/:/,$x);return undef if(!$defs{$d}||ReadingsAge($d,$r,0)>21600);my $v=$z->($d,$r,undef);return defined($v)&&($ein//"") eq "W"?$v*3.6:$v;};
my $t=$mess->("aussen");my $rad=$mess->("strahlung");my $v=$mess->("vergleich");
my $sw=$z->("$n.Schwellwert","state",24);my $fe=$z->("$n.Fenster","state",70);my $mi=$z->("$n.MinSonnenhoehe","state",10);my $rs=$z->("$n.RadSchwelle","state",1080);
my $ra=$z->("$n.RaumSchwelle","state",22);my $au=$z->("$n.Ausrichtung","state",0);my $td=$z->("$n.TempDiff","state",3);my $warte=AttrVal($n,"warte",20);my $soll=AttrVal($n,"stellung",30);
my $kann=sub{my($d)=@_;my %s=map{(split(/:/,$_))[0]=>1} grep{$_ ne ""} split(/ /,getAllSets($d));$s{$_}=1 foreach(grep{$_ ne ""} split(/[: ]/,AttrVal($d,"webCmd","")));return \%s;};
my $wahl=sub{my($s,@l)=@_;foreach(@l){return $_ if($s->{$_});}return undef;};
my $prozent=sub{my($s)=@_;return $wahl->($s,"pct","position","level");};
my $lage=sub{my($d)=@_;foreach("pct","position","level"){next if($defs{$d}{TYPE} eq "SOMFY");my $v=$z->($d,$_,undef);return $v if(defined($v));}return ReadingsVal($d,"state","");};
my $gleich=sub{my($x,$y)=@_;return ($x=~/^-?[\d.]+$/&&$y=~/^-?[\d.]+$/)?abs($x-$y)<=3:$x eq $y;};
my $zu=sub{my($d)=@_;my $s=$kann->($d);my $ist=$lage->($d);
return 0 if($ist=~/^-?[\d.]+$/&&$defs{$d}{TYPE} ne "SOMFY"?$ist<=$soll+3:($defs{$d}{TYPE} eq "SOMFY"&&$ist eq "on")||$ist=~/^(runter|zu|closed?|down|geschlossen|my|go-my)$/i);
my $b=$wahl->($s,"my","go-my");if(!$b&&(my $p=$prozent->($s))){$b="$p $soll";}$b||=$wahl->($s,"Runter","closed","close","down","zu");
return 0 if(!$b);CommandSet(undef,"$d $b");return 1;};
my $auf=sub{my($d)=@_;my $s=$kann->($d);my $b=$wahl->($s,"Hoch");if(!$b&&!$s->{"my"}&&!$s->{"go-my"}&&(my $p=$prozent->($s))){$b="$p 100";}$b||=$wahl->($s,"open","auf","up");$b||="off" if($defs{$d}{TYPE} eq "SOMFY");CommandSet(undef,"$d $b") if($b);};
my @status;my %akt;
foreach my $f (["Sued",180],["West",270],["Ost",90]){
my($k,$grad)=@{$f};my $fas="$n.Fassade.$k";next if(!$defs{$fas});
my $m=AttrVal($fas,"fuehlerVergleich","aus");my $grund="";my $schliesst=0;my $oeffnet=0;
if(!$an){$grund="aus";}elsif(!defined($alt)){$grund="ort";}elsif(!$tag){$grund="nacht";}
else{
my $x=$az-$grad-$au;$x-=360 while($x>180);$x+=360 while($x<-180);
if($alt<=$mi||abs($x)>=$fe){$grund="sonne";$oeffnet=1;}
elsif(!defined($t)||($q{strahlung} ne ""&&!defined($rad))||($m ne "aus"&&$q{vergleich} ne ""&&!defined($v))){$grund="messwert";}
else{
my $vgl=($m eq "aus"||$q{vergleich} eq "")?1:($m eq "erster"?$t-$v:$v-$t)>=$td?1:0;
my $hell=$q{strahlung} eq ""?1:$rad>=$rs?1:0;
if($t>$sw&&$hell&&$vgl){$schliesst=1;$grund="zu";}
else{$grund=!$hell?"trueb":$t<=$sw?"kuehl":"vergleich";
my $klar=($t<$sw-2||($q{strahlung} ne ""&&$rad<$rs*0.7)||!$vgl)?1:0;my $seit=ReadingsVal($n,"offen_$k",0);
if(!$klar){$akt{"offen_$k"}=0;}else{$seit||=int($t0);$akt{"offen_$k"}=$seit;$oeffnet=1 if($t0-$seit>=$warte*60-5);}}
}}
$akt{"offen_$k"}//=0;
my %raum=map{split(/=/,$_,2)} grep{/=/} split(/,/,AttrVal($fas,"raumZuordnung",""));my $zahl=0;
foreach my $d (map{s/^\s+|\s+$//gr} split(/,/,AttrVal($fas,"mitglieder",""))){
next if($d eq ""||$d=~/^!/||!$defs{$d});
my $s=ReadingsVal($d,"sonnenschutz","offen");my $hand=ReadingsVal($d,"manuellUebersteuerung",0)?1:0;
my $merk=sub{my($a,$w)=@_;readingsBeginUpdate($defs{$d});readingsBulkUpdate($defs{$d},"sonnenschutz",$a);readingsBulkUpdate($defs{$d},"sonnenschutzWert",$w);readingsEndUpdate($defs{$d},0);};
if($grund eq "nacht"&&$hand){readingsSingleUpdate($defs{$d},"manuellUebersteuerung",0,1);}
if($hand||$grund=~/^(aus|nacht)$/){$merk->("offen","") if($s ne "offen");next;}
if($s eq "zu"){
my $w=ReadingsVal($d,"sonnenschutzWert","");
if($w eq ""&&ReadingsAge($d,"sonnenschutz",0)>=90){$w=$lage->($d);readingsSingleUpdate($defs{$d},"sonnenschutzWert",$w,0) if($w ne "");}
if($oeffnet){$auf->($d) if($w eq ""||$gleich->($w,$lage->($d)));$merk->("offen","");}
else{$zahl++;}
}
elsif($schliesst){
if(defined($raum{$d})&&$defs{$raum{$d}}){my $rt;foreach("IST","temperature","measured_temperature","measuredTemperature","measured-temp","temp","params_temperature_0_tC","tC"){$rt=$z->($raum{$d},$_,undef);last if(defined($rt));}next if(defined($rt)&&$rt<$ra);}
if($zu->($d)){$merk->("zu","");$zahl++;}
}}
$akt{"f_$k"}=$grund;$akt{"zahl_$k"}=$zahl;
my $neu=$schliesst?"aktiv":($oeffnet||$grund=~/^(aus|nacht)$/)?"inaktiv":"";
CommandSet(undef,"$n.$k $neu") if($neu ne ""&&$defs{"$n.$k"}&&$defs{"$n.$k"}{TYPE} eq "dummy"&&ReadingsVal("$n.$k","state","") ne $neu);
}
readingsBeginUpdate($h);
readingsBulkUpdateIfChanged($h,$_,$akt{$_}) foreach(sort keys %akt);
readingsBulkUpdateIfChanged($h,"sonneAz",$az//"");readingsBulkUpdateIfChanged($h,"sonneHoehe",$alt//"");readingsBulkUpdateIfChanged($h,"tag",$tag);
readingsBulkUpdateIfChanged($h,"wTemp",$t//"");readingsBulkUpdateIfChanged($h,"wStrahlung",defined($rad)?sprintf("%.0f",$rad):"");readingsBulkUpdateIfChanged($h,"wVergleich",$v//"");
readingsEndUpdate($h,1);
}
}`;

const SOS={laden:false,fehler:'',zeit:0,wahl:null,ort:undefined};
const soDev=n=>S.allDevices.find(d=>d.Internals?.NAME===n), soDa=()=>!!soDev('n.'+SO), soAttr=k=>soDev(SO)?.Attributes?.[k]||'', soLes=k=>soDev(SO)?.Readings?.[k]?.Value??'';
// Läuft noch eine ältere Automatik, die nicht von dieser Funktion stammt?
const soAltDa=()=>[...SO_ALT,...SO_DOIF].filter(n=>{ const d=soDev(n); return d&&d.Internals.TYPE!=='dummy'; });
const soUmgestellt=()=>soLes('vorher').split(' ').filter(x=>x&&x!=='-');
const SO_WERTE=[['Schwellwert',24,'Auslösetemperatur (°C)'],['Fenster',70,'Toleranz Sonnenrichtung (°, je Seite)'],['MinSonnenhoehe',10,'Mindest-Sonnenhöhe (°)'],['RadSchwelle',1080,'Mindest-Strahlung (kJ/m² je Stunde)'],['RaumSchwelle',22,'Mindest-Raumtemperatur (°C)'],['Ausrichtung',0,'Abweichung des Hauses von Nord (°)'],['TempDiff',3,'Unterschied zum zweiten Fühler (°C)']];
const SO_SEITEN=[['Ost','Osten','Ostfassade'],['Sued','Süden','Südfassade'],['West','Westen','Westfassade']];
const SO_TEMP=/^(temperature|temperatur|temp|temp_?c|tc|params_temperature_0_tC|measured-temp|measuredTemperature|(temp\w*_?)?(outdoor|out|au(ß|ss)en)(_?temp\w*)?)$/i;
const soTempReading=n=>{ const R=soDev(n)?.Readings||{}; return Object.keys(R).filter(k=>SO_TEMP.test(k)&&!isNaN(parseFloat(R[k].Value))).sort((a,b)=>(b==='temperature')-(a==='temperature'))[0]; };
const soTempGeraete=()=>S.allDevices.map(d=>d.Internals.NAME).filter(n=>n!==SO&&soTempReading(n)).sort((a,b)=>nameVon(a).localeCompare(nameVon(b),'de'));
const soDraussen=n=>/(au(ß|ss)en|outdoor|garten|balkon|terrasse|vordach|wetter|weather)/i.test(n+' '+nameVon(n));
// Strahlung: stündliche Summe des DWD oder ein eigener Messwert in W/m²
const soStrahlGeraete=()=>S.allDevices.flatMap(d=>Object.keys(d.Readings||{}).filter(k=>/^(Rad1h_aktuell|solarradiation|solar_?radiation|globalstrahlung|radiation|irradiance)$/i.test(k)).map(k=>[d.Internals.NAME+':'+k+(/^Rad1h/.test(k)?'':':W'),nameVon(d.Internals.NAME)]));
async function soLaden(){
  if(SOS.ort===undefined) try{ const a=(await fhemJson('jsonlist2 global')).Results?.[0]?.Attributes||{}; SOS.ort=!!(a.latitude&&a.longitude); }catch{}
  await gaNachladen([SO,'n.'+SO,...SO_DOIF,...SO_SEITEN.map(x=>SO+'.Fassade.'+x[0]),...SO_WERTE.map(x=>SO+'.'+x[0])]).catch(()=>{});
}
const soMalen=()=>{ if(['sonnenschutz','sonnenschutzbedingungen'].includes(S.screen)){ const y=scrollY; render(); scrollTo(0,y); } };
async function soLauf(fn){ if(SOS.laden) return; SOS.laden=true; SOS.fehler=''; soMalen(); try{ await fn(); await fhemPost('save'); await soLaden(); }catch(e){ SOS.fehler=e.message; } SOS.laden=false; soMalen(); if(SOS.fehler) showToast(SOS.fehler,true); }
const soTakt=async()=>{ if(!soDa()) return; await fhemPost(`set n.${SO} execNow`); await new Promise(r=>setTimeout(r,600)); await soLaden(); };
const soSetzen=async(k,v)=>gvTu(v===''?'CommandDeleteAttr':'CommandAttr',v===''?`${SO} ${k}`:`${SO} ${k} ${v}`);
const soWert=(k,v)=>soLauf(async()=>{ if(v===''&&!soAttr(k)) return; await soSetzen(k,v); if(v==='online') await gaPerl('{$data{AutoDashSonne}=0;""}'); await soTakt(); if(v==='online'){ await new Promise(r=>setTimeout(r,2500)); await soTakt(); } });
async function soGrundlage(){
  const neu=async(n,alias,mehr=[])=>{ if(await gvDa(n)) return false; await gaOk(`define ${n} dummy`); await gvTu('CommandAttr',`${n} alias ${alias}`); await gaOk(`attr ${n} room System`); for(const c of mehr) await gaOk(c); return true; };
  if(await neu(SO,'Sonnenschutz',[`attr ${SO} setList on off`,`attr ${SO} webCmd on:off`])) await gaOk(`set ${SO} off`);
  await gaOk(`attr ${SO} userattr aussen strahlung vergleich stellung warte sonnenschutzVersion`);
  // Vorhandene Werte bleiben, nur nie gesetzte bekommen die Vorgabe
  for(const [k,w,t] of SO_WERTE) if(await neu(`${SO}.${k}`,t)||isNaN(parseFloat(await gaPerl(`{ReadingsVal("${SO}.${k}","state","")}`)))) await gaOk(`set ${SO}.${k} ${w}`);
  for(const [k,,t] of SO_SEITEN){
    await neu(`${SO}.Fassade.${k}`,t); const ua=(await gaPerl(`{AttrVal("${SO}.Fassade.${k}","userattr","")}`)).split(' ').filter(x=>x&&!/^(mitglieder|raumZuordnung|fuehlerVergleich)\b/.test(x));
    await gaOk(`attr ${SO}.Fassade.${k} userattr ${[...ua,'mitglieder','raumZuordnung','fuehlerVergleich:erster,zweiter,aus'].join(' ')}`);
    if(await neu(`${SO}.${k}`,`Sonnenschutz ${t}`)) await gaOk(`set ${SO}.${k} inaktiv`);
  }
}
async function soTaktAnlegen(){
  await gvTu('CommandDefMod',`n.${SO} at +*00:02:00 ${SO_TAKT.replace(/\n/g,'')}`);
  await gaOk(`attr n.${SO} room System`); await gaOk(`attr n.${SO} alias Sonnenschutz (Takt)`); await gaOk(`attr ${SO} sonnenschutzVersion ${SO_VERSION}`); await gaNachladen(['n.'+SO]);
}

// ── Einrichten ───────────────────────────────────────────
const soRollos=()=>sortIdsByRoomThenAlpha([...new Set(dashListen().rollo)]);
function soWahl(){
  if(SOS.wahl) return SOS.wahl; const L=dashListen(), a=(S.aussenSensor&&S.aussenSensor!=='-'?S.aussenSensor:'')||aussenAutomatisch(L)||'', da={};
  for(const [k] of SO_SEITEN) parseFacadeMembers(soDev(`${SO}.Fassade.${k}`)).forEach(m=>{ da[m.name]=k; });
  return SOS.wahl={aussen:a&&soTempReading(a)?a+':'+soTempReading(a):'online',seite:da};
}
const soWaehle=(n,k)=>{ const s=soWahl().seite; k?s[n]=k:delete s[n]; const b=$('so-los'); if(b) b.disabled=!Object.keys(s).length; };
const soEinrichten=()=>soLauf(async()=>{
  const w=soWahl(); if(!Object.keys(w.seite).length) throw new Error('Ordne mindestens einen Rollladen zu.');
  await soGrundlage(); await soSetzen('aussen',w.aussen); await soSetzen('strahlung',soStrahlGeraete()[0]?.[0]||'online'); await gaOk(`attr ${SO} stellung 30`); await gaOk(`attr ${SO} warte 20`);
  for(const [k] of SO_SEITEN){ const l=Object.keys(w.seite).filter(n=>w.seite[n]===k); if(l.length) await gvTu('CommandAttr',`${SO}.Fassade.${k} mitglieder ${l.join(',')}`); else if(soDev(`${SO}.Fassade.${k}`)?.Attributes?.mitglieder) await gaOk(`deleteattr ${SO}.Fassade.${k} mitglieder`); }
  await gaPerl('{$data{AutoDashSonne}=0;""}'); await soTaktAnlegen(); await gaOk(`set ${SO} on`); await soLaden(); await soTakt(); SOS.wahl=null;
});
function soTempWahl(an,fn,leer,ohne=''){
  const g=soTempGeraete().filter(n=>n!==ohne), o=l=>l.map(n=>{ const v=n+':'+soTempReading(n); return `<option value="${SOX(v)}" ${an.split(':')[0]===n?'selected':''}>${SOX(nameVon(n))} (${bGrad(parseFloat(soDev(n).Readings[soTempReading(n)].Value))})</option>`; }).join(''), a=g.filter(soDraussen), b=g.filter(n=>!soDraussen(n));
  return `<label class="b-karte b-aussen">${bFleck('ti-temperature','sensor')}<select onchange="${fn}">${leer}${a.length?`<optgroup label="Draußen">${o(a)}</optgroup>`:''}${b.length?`<optgroup label="Alle anderen">${o(b)}</optgroup>`:''}</select></label>`;
}
const soOnlineOpt=an=>`<option value="online" ${an==='online'?'selected':''}>Wetterdienst (Open-Meteo)</option>`;
function soStart(){
  const R=soRollos(), w=soWahl(), kopf=bKopf('Sonnenschutz','',{zurueck:"goScreen('automatik')"});
  if(SOS.laden) return kopf+'<div class="b-seite"><div class="b-karte"><p class="ga-text" style="margin:0">Wird eingerichtet …</p></div></div>';
  if(!R.length) return kopf+`<div class="b-seite"><div class="b-karte"><b>Noch keine Rollläden</b><p class="ga-text">Füge zuerst einen Rollladen hinzu, dann geht es hier weiter.</p><button class="btn-primary" style="width:100%" onclick="goScreen('geraete')">Gerät hinzufügen</button></div></div>`;
  const ort=SOS.ort===false?`<div class="info-box warn"><span>In FHEM ist noch kein Standort eingetragen. Ohne ihn lässt sich der Sonnenstand nicht berechnen.</span><button class="gv-knopf" onclick="S.zurueckZu='sonnenschutz';goScreen('einrichtung');enGeh('zuhause')">Standort eintragen</button></div>`:'';
  return kopf+`<div class="b-seite">${ort}
    <div class="b-karte so-ein"><b>Kühler bleiben an heißen Tagen</b><p>${bIcon('ti-sun')}<span>Scheint die Sonne auf ein Fenster und ist es draußen warm, fährt der Rollladen halb zu</span></p><p>${bIcon('ti-arrow-up')}<span>Ist die Sonne weitergezogen, fährt er wieder auf</span></p><p>${bIcon('ti-hand-stop')}<span>Bedienst du ihn selbst, lässt AutoDash ihn bis zum nächsten Tag in Ruhe</span></p></div>
    ${bUeber('Wie warm ist es draußen?')}${soTempWahl(w.aussen,'soWahl().aussen=this.value',soOnlineOpt(w.aussen))}
    ${bUeber('Wohin zeigen die Fenster?')}<div class="b-karte b-liste">${R.map(n=>`<label class="b-zeile"><span class="b-haupt">${bFenster(rolloPct(n),32,38)}<span><b>${nameHtml(n)}</b><small>${SOX(S.rooms.find(r=>r.deviceIds.includes(n))?.name||'')}</small></span></span><select onchange="soWaehle('${n}',this.value)" aria-label="Himmelsrichtung für ${SOX(nameVon(n))}"><option value="">Nicht dabei</option>${SO_SEITEN.map(([k,t])=>`<option value="${k}" ${w.seite[n]===k?'selected':''}>${t}</option>`).join('')}</select></label>`).join('')}</div>
    <p class="ga-text">Fenster nach Norden brauchen keinen Sonnenschutz. Steht dein Haus schräg, nimm die nächstliegende Richtung, drehen kannst du es danach.</p>
    ${SOS.fehler?`<div class="info-box err" role="alert">${SOX(SOS.fehler)}</div>`:''}
    <button id="so-los" class="btn-primary" style="width:100%" ${Object.keys(w.seite).length&&SOS.ort!==false?'':'disabled'} onclick="soEinrichten()">Einschalten</button></div>`;
}

// ── Umstellen von einer älteren Automatik ────────────────
const soUmstellen=()=>soLauf(async()=>{
  const q=ssQuellen(), alt=soAltDa(), namen=[];
  if(!q.aussen||!soTempReading(q.aussen)) throw new Error('Der Außenfühler der bisherigen Automatik ist nicht zu erkennen.');
  const strahl=q.strahlung&&soDev(q.strahlung)?.Readings?.Rad1h_aktuell?q.strahlung+':Rad1h_aktuell':'online', modi=Object.fromEntries(SO_SEITEN.map(([k])=>[k,facadeVergleichModus(soDev(`${SO}.Fassade.${k}`))]));
  // Erst alles anhalten, dann die neue Automatik anlegen: Beide zugleich dürfen nie fahren
  try{
    for(const n of alt){
      await gaOk(`attr ${n} disable 1`);
      if(SO_DOIF.includes(n)){ await gaOk(`rename ${n} ${n}.alt`); namen.push(n+'.alt'); }else namen.push(n);
    }
    await soGrundlage(); await gaOk(`setreading ${SO} vorher ${namen.join(' ')}`);
    await soSetzen('aussen',q.aussen+':'+soTempReading(q.aussen)); await soSetzen('strahlung',strahl); if(q.zweite&&soTempReading(q.zweite)) await soSetzen('vergleich',q.zweite+':'+soTempReading(q.zweite));
    await gaOk(`attr ${SO} stellung 30`); await gaOk(`attr ${SO} warte 20`);
    for(const [k] of SO_SEITEN) await gaOk(`attr ${SO}.Fassade.${k} fuehlerVergleich ${({vordach:'erster',rubicson:'zweiter',erster:'erster',zweiter:'zweiter'})[modi[k]]||'aus'}`);
    await soTaktAnlegen(); await soTakt();
  }catch(e){ await gaOk(`setreading ${SO} vorher ${namen.join(' ')||'-'}`).catch(()=>{}); await soZurueckTun(namen).catch(()=>{}); throw new Error('Nicht umgestellt, die bisherige Automatik läuft weiter: '+e.message); }
  S.allDevices=S.allDevices.filter(d=>!alt.includes(d.Internals?.NAME)||SO_ALT.includes(d.Internals.NAME)); await gaNachladen([...namen,...SO_DOIF]);
});
async function soZurueckTun(namen){
  if(await gvDa('n.'+SO)) await gaOk('delete n.'+SO);
  for(const n of namen){ if(!await gvDa(n)) continue; let z=n; if(n.endsWith('.alt')){ z=n.slice(0,-4); if(await gvDa(z)) await gaOk('delete '+z); await gaOk(`rename ${n} ${z}`); } await gaOk(`deleteattr ${z} disable`); }
  await gaOk(`setreading ${SO} vorher -`); S.allDevices=S.allDevices.filter(d=>d.Internals?.NAME!=='n.'+SO&&!namen.includes(d.Internals?.NAME));
}
const soZurueck=()=>{ if(confirm('Wieder die bisherige Automatik benutzen?')) return soLauf(async()=>{ const l=soUmgestellt(); await soZurueckTun(l); await gaNachladen(l.map(n=>n.replace(/\.alt$/,''))); }); };
const soAltWeg=()=>{ if(confirm('Die bisherige Automatik löschen? Sie liegt danach im Papierkorb der Geräteverwaltung.')) return soLauf(async()=>{ const l=[]; for(const n of soUmgestellt()) if(await gvDa(n)) l.push(n); if(l.length){ await gvBestand(true); await gvEntfernen(l,'Bisherige Sonnenschutz-Automatik'); } await gaOk(`setreading ${SO} vorher -`); }); };

// ── Anknüpfung an die Seiten des Grundsystems ────────────
FHEM.on('sonnenschutz.seite',()=>{
  if(Date.now()-SOS.zeit>20000&&!SOS.laden){ SOS.zeit=Date.now(); soLaden().then(()=>{ if(!SOS.laden&&!SOS.wahl) soMalen(); else if(SOS.ort===false) soMalen(); }); }
  return soDa()||soAltDa().length?undefined:soStart();
});
const SO_GRUND={ort:'In FHEM fehlt der Standort, ohne ihn ist der Sonnenstand unbekannt.',messwert:'Ein Messwert fehlt oder ist veraltet. Solange bleibt alles, wie es ist.'};
FHEM.on('sonnenschutz.band',()=>{
  if(SOS.laden) return '<div class="b-karte"><p class="ga-text" style="margin:0">Einen Moment …</p></div>';
  const fehl=SOS.fehler?`<div class="info-box err" role="alert">${SOX(SOS.fehler)}</div>`:'';
  if(!soDa()) return fehl+`<div class="b-karte"><b>Neue Automatik verfügbar</b><p class="ga-text" style="margin:6px 0 14px">Sie übernimmt deine Einstellungen, wartet bei Wolken etwas ab und fasst Rollläden nicht an, die inzwischen anders stehen. Deine bisherige bleibt erhalten, du kannst jederzeit zurück.</p><button class="btn-primary" style="width:100%" onclick="soUmstellen()">Umstellen</button></div>`;
  const G=SO_SEITEN.map(([k])=>soLes('f_'+k)), g=['ort','messwert'].find(x=>G.includes(x)), z=soUmgestellt().length;
  return fehl+(g?`<div class="info-box warn">${SO_GRUND[g]}</div>`:'')+(z?`<div class="b-karte"><b>Umgestellt</b><p class="ga-text" style="margin:6px 0 14px">Die bisherige Automatik ist angehalten. Läuft alles ein paar Tage gut, kannst du sie löschen.</p><div class="so-zwei"><button class="back-btn" onclick="soZurueck()">Zurück zur alten</button><button class="back-btn" onclick="soAltWeg()">Alte löschen</button></div></div>`:'');
});
FHEM.on('sonnenschutz.bedingungen',()=>{
  if(!soDa()) return; const a=soAttr('aussen'), s=soAttr('strahlung'), v=soAttr('vergleich'), st=+soAttr('stellung')||30, w=+(soAttr('warte')||20), W=soStrahlGeraete();
  return bUeber('Temperatur draußen')+soTempWahl(a,"soWert('aussen',this.value)",soOnlineOpt(a))+bUeber('Wie stark scheint die Sonne?')+`<label class="b-karte b-aussen">${bFleck('ti-sun','licht')}<select onchange="soWert('strahlung',this.value)"><option value="" ${s?'':'selected'}>Nicht beachten</option>${soOnlineOpt(s)}${W.map(([x,t])=>`<option value="${SOX(x)}" ${x===s?'selected':''}>${SOX(t)}</option>`).join('')}</select></label>
    ${bUeber('Zweiter Fühler zum Vergleich')}${soTempWahl(v,"soWert('vergleich',this.value)",`<option value="" ${v?'':'selected'}>Keiner</option>`,a.split(':')[0])}<p class="ga-text">Nur nötig, wenn du einen Fühler in der Sonne und einen im Schatten hast.</p>
    ${bUeber('Verhalten')}<div class="b-karte">${sonnenschutzSlider('so-stell','Rollläden bleiben offen zu',st,st+' %',0,80,5,"soWert('stellung',this.value)","$('so-stell').textContent=this.value+' %'")}${sonnenschutzSlider('so-warte','Bei Wolken wieder öffnen nach',w,w+' Min.',0,60,5,"soWert('warte',this.value)","$('so-warte').textContent=this.value+' Min.'")}</div><p class="ga-text">Rollläden mit my-Taste, zum Beispiel von Somfy, fahren stattdessen auf ihre gespeicherte Zwischenstellung.</p>`;
});
FHEM.on('sonnenschutz.geaendert',()=>{ soTakt().then(soMalen).catch(()=>{}); });
const soStil=document.createElement('style'); soStil.textContent='.so-ein{display:flex;flex-direction:column;gap:12px}.so-ein p{display:flex;gap:10px;margin:0;font-size:15px;line-height:1.4}.so-ein p i{flex:none;font-size:20px;line-height:21px}.so-zwei{display:grid;grid-template-columns:1fr 1fr;gap:10px}.so-zwei>button{width:100%;margin:0}'; document.head.appendChild(soStil);
Object.assign(window,{SOS,soWahl,soWaehle,soEinrichten,soUmstellen,soZurueck,soAltWeg,soWert,soTakt,soLaden});
// Neuen Ablauf nach einem Update selbst nach FHEM bringen
const _soStart=setInterval(()=>{ if(['loading','setup'].includes(S.screen)||!S.allDevices.length) return; clearInterval(_soStart); if(S.adminMode&&soDa()&&(parseInt(soAttr('sonnenschutzVersion'))||0)<+SO_VERSION) soGrundlage().then(soTaktAnlegen).then(()=>fhemPost('save')).catch(()=>{}); },1500);

FHEM.registerFunktion('sonnenschutz',{
  async ausschalten(){ if(await gvDa('n.'+SO)){ await gaOk(`attr n.${SO} disable 1`); await fhemPost('save'); } },
  async einschalten(){ if(await gvDa('n.'+SO)){ await gaOk(`deleteattr n.${SO} disable`); await fhemPost('save'); } },
  async entfernen(){
    if(!await gvDa('n.'+SO)) return; await soLaden(); const l=soUmgestellt();
    if(l.length){ await soZurueckTun(l); } // die Automatik von vorher läuft weiter
    else for(const n of ['n.'+SO,...SO_WERTE.map(x=>SO+'.'+x[0]),...SO_SEITEN.flatMap(x=>[SO+'.'+x[0],SO+'.Fassade.'+x[0]]),SO]) if(await gvDa(n)) await gaOk('delete '+n);
    await fhemPost('save');
  }
});

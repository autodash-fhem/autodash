// Funktion: Verlauf. Zeichnet Messwerte sparsam auf und zeigt sie als Kurven.
//
// FHEM:  Verlauf      Attribut reihen "Gerät:Reading:Schwelle[:s] …"  s = Einstellwert, darf beliebig alt sein
//                                                       r = Schaltzustand, wird als 0 oder 100 geschrieben
//        n.Verlauf    der Takt, alle 5 Minuten
// Dateien in ./log/verlauf/, je Messwert zwei:
//   <Gerät>-<Reading>.csv    "Sekunden Wert"          nur bei Änderung, mindestens stündlich, 100 bis 130 Tage
//   <Gerät>-<Reading>.tage   "Datum min mittel max"   bleibt für immer
//   bestand                  je FHEM-Protokoll "Name|Geräte|Dateien|Bytes (alles, 1 Jahr, 3 Monate)|von|bis"
//   einlesen                 "Zustand Prozess Beginn Bytes gelesen Nummer Werte,Werte,…"
//                            Zustand: wahl (Nutzer soll wählen), laeuft, fertig, weg (abgebrochen), ohne (abgelehnt)
//   gelesen                  Messwerte "Gerät:Reading", deren alte Protokolle schon übernommen sind
//
// Berechnetes ist immer kenntlich: Lücken bis 6 Stunden überbrückt eine gepunktete Linie, längere bleiben
// offen. Kennzahlen rechnen nur mit Messungen. "Wetterdienst" holt der Browser auf Wunsch von Open-Meteo,
// dorthin gehen nur die auf etwa einen Kilometer gerundeten Koordinaten; gespeichert wird davon nichts.
const VL='Verlauf', VL_VERSION='3', VL_WD='wetterdienst', VE=escapeHtml;
const VL_TAKT=String.raw`{
my $n="Verlauf";my $h=$defs{$n};my $o="./log/verlauf";
if($h&&(-d $o||mkdir($o))){
my $liest="";if(open(my $d,"<","$o/einlesen")){$liest=<$d>//"";close($d);}$liest=($liest=~/^laeuft (\d+)/&&kill(0,$1))?1:0;
my $t=int(time());my @l=localtime($t);my $gestern=POSIX::strftime("%Y-%m-%d",0,0,12,$l[3]-1,$l[4],$l[5]);
my $m=($data{autodashVerlauf}||={});my $viel=0;
foreach my $r (split(/ /,AttrVal($n,"reihen",""))){
my ($g,$k,$s,$fest)=split(/:/,$r);next if(!$defs{$g});
my $f="$g-$k";$f=~s/[^\w.\-]/_/g;$f="$o/$f";
my $v=ReadingsVal($g,$k,"");
$v=$v=~/^(on|true|open|an|1)\b/i?100:$v=~/^(off|false|closed|aus|0)\b/i?0:"" if(($fest||"") eq "r");
if($v=~/^\s*(-?\d+(?:\.\d+)?)/){$v=$1+0;
if($fest||ReadingsAge($g,$k,0)<43200){
my $a=$m->{$f};
if(!$a||abs($v-$a->[1])>=$s||$t-$a->[0]>=3300){
if(open(my $d,">>","$f.csv")){
print $d ($t-300)." ".$a->[1]."\n" if($a&&$t-$a->[0]>600&&$t-$a->[0]<4000&&$v!=$a->[1]);
print $d "$t $v\n";close($d);$m->{$f}=[$t,$v];}
}}}
if(($m->{"$f.tag"}||"") ne $gestern&&!$liest&&$viel<3&&-s "$f.csv"){
$viel++;my $bis="";
if(open(my $d,"<","$f.tage")){while(<$d>){$bis=$1 if(/^(\d{4}-\d\d-\d\d) /);}close($d);}
if($bis lt $gestern){
my (%x,$pt,$pv,@z,$ab,$tz,$tg);my $alt=$t-100*86400;
if(open(my $d,"<","$f.csv")){
while(<$d>){next if(!/^(\d+) (\S+)/);my($z,$w)=($1,$2);$ab//=$z;push(@z,$_) if($z>=$alt);
my $st=int($z/3600);if(!defined($tz)||$tz!=$st){$tz=$st;$tg=POSIX::strftime("%Y-%m-%d",localtime($z));}
if($tg gt $bis&&$tg le $gestern){my $y=($x{$tg}||=[$w,0,0,$w]);$y->[0]=$w if($w<$y->[0]);$y->[3]=$w if($w>$y->[3]);
my $q=(defined($pt)&&$z>$pt&&$z-$pt<7200)?$z-$pt:1;$y->[1]+=(defined($pt)?$pv:$w)*$q;$y->[2]+=$q;}
($pt,$pv)=($z,$w);}
close($d);}
if(%x&&open(my $d,">>","$f.tage")){print $d "$_ $x{$_}[0] ".sprintf("%.2f",$x{$_}[1]/$x{$_}[2])." $x{$_}[3]\n" foreach(sort keys %x);close($d);}
if(defined($ab)&&$ab<$t-130*86400&&open(my $d,">","$f.neu")){print $d @z;close($d);rename("$f.neu","$f.csv");}
}
$m->{"$f.tag"}=$gestern;
}
}
}
}`;
// Alte FileLog-Dateien übernehmen. Ohne Auswahl entsteht nur der Bestand (Größe, erste und letzte Zeile).
// Mit Auswahl liest ein Kindprozess mit niedriger Priorität Protokoll für Protokoll, höchstens tage zurück.
// Jedes fertige ist gleich als Kurve da, die laufende Aufzeichnung geht dabei weiter.
const vlUebernahme=(wahl,tage)=>String.raw`{
my $o="./log/verlauf";mkdir($o) if(!-d $o);my %w;my @q;my $r="nichts";my %wahl=map{$_=>1} qw(${(wahl||[]).join(' ')});my $grenze=${tage?`time()-${tage}*86400`:0};my $gtag=POSIX::strftime("%Y-%m-%d",localtime($grenze));
my %da;if(open(my $d,"<","$o/gelesen")){while(<$d>){chomp;$da{$_}=1;}close($d);}
else{foreach my $x (split(/ /,AttrVal("Verlauf","reihen",""))){my($g,$k)=split(/:/,$x);my $f="$g-$k";$f=~s/[^\w.\-]/_/g;my $z="";if(open(my $e,"<","$o/$f.tage")){$z=<$e>//"";close($e);}$da{"$g:$k"}=1 if($z=~/^(\S+)/&&$1 lt POSIX::strftime("%Y-%m-%d",localtime(time()-3*86400)));}
if(open(my $d,">","$o/gelesen")){print $d "$_\n" foreach(sort keys %da);close($d);}}
if(open(my $d,"<","$o/uebernahme")){my $z=<$d>//0;close($d);
foreach my $p (glob("/proc/[0-9]*")){my $c=(stat($p))[10]//0;next if(abs($c-$z)>4||!open(my $e,"<","$p/stat"));my $x=<$e>//"";close($e);kill(9,$1) if($x=~/^(\d+) \(.*\) \S (\d+) /&&$2==$$);}
unlink("$o/uebernahme");}
my $l="";if(open(my $d,"<","$o/einlesen")){$l=<$d>//"";close($d);}
if($l=~/^laeuft (\d+)/&&kill(0,$1)){$r="laeuft";}
else{
foreach my $x (split(/ /,AttrVal("Verlauf","reihen",""))){my($g,$k,$s)=split(/:/,$x);my $f="$g-$k";$f=~s/[^\w.\-]/_/g;$w{$g}{$k}=["$o/$f",$s] if(!$da{"$g:$k"});}
my $summe=0;
foreach my $n (grep{$defs{$_}{TYPE} eq "FileLog"} sort keys %defs){
my ($p,$re)=split(/\s+/,$defs{$n}{DEF}//"",2);next if(!$p||!$re||$re eq "fakelog"||%wahl&&!$wahl{$n});
my @g=grep{my $g=$_;eval{$g=~/^$re$/}||grep{eval{"$g:$_: 1"=~/^$re$/}} keys %{$w{$g}}} sort keys %w;next if(!@g);
my $ld=AttrVal("global","logdir","");$ld="./log" if($ld eq "");$p=~s/%L/$ld/;$p=~s/%./*/g;
my @d=grep{!/\.(gz|bz2)$/&&-s $_&&(stat($_))[9]>=$grenze} sort glob($p);next if(!@d);
my ($b,$b1,$b3,$ab,$bis)=(0,0,0,"","");
foreach my $x (@d){my $c=-s $x;my $a=time()-(stat($x))[9];$b+=$c;$b1+=$c if($a<=366*86400);$b3+=$c if($a<=92*86400);next if(!open(my $d,"<",$x));my $z=<$d>//"";$ab=$1 if($z=~/^(\d{4}-\d\d-\d\d)_/&&($ab eq ""||$1 lt $ab));
seek($d,-4000,2);while(<$d>){$bis=$1 if(/^(\d{4}-\d\d-\d\d)_/&&$1 gt $bis);}close($d);}
$summe+=$b;push(@q,[$n,\@g,\@d,"$b,$b1,$b3",$ab,$bis]);}
if(@q){
if(open(my $d,">","$o/bestand")){print $d join("|",$_->[0],join(",",@{$_->[1]}),scalar(@{$_->[2]}),@{$_}[3..5])."\n" foreach(@q);close($d);}
my $jetzt=int(time());my $melde=sub{my($wie,$pid,$gel,$nr,$n)=@_;if(open(my $d,">","$o/einlesen.neu")){print $d "$wie $pid $jetzt $summe $gel $nr ".join(",",@{$n})."\n";close($d);rename("$o/einlesen.neu","$o/einlesen");}};
if(!%wahl){$r="wahl";$melde->("wahl",0,0,0,[]);}
else{
my $pid=defined(&fhemFork)?fhemFork():fork();
if(!defined($pid)){$r="fehler";}
elsif($pid){$r="laeuft";$melde->("laeuft",$pid,0,0,[]);}
else{
eval{POSIX::nice(12);select(undef,undef,undef,0.3);my $alt=$jetzt-100*86400;my %std;my %woher;my ($gel,$nr)=(0,0);my @n;my $zuletzt=time();
my $heute=POSIX::strftime("%Y-%m-%d",localtime($jetzt));
foreach my $q (@q){my %g=map{$_=>1} @{$q->[1]};my %e;my $anz=0;my $c=0;
foreach my $datei (@{$q->[2]}){next if(!open(my $d,"<",$datei));
while(<$d>){$gel+=length($_);
if(!(++$c%5000)&&time()-$zuletzt>=2){$zuletzt=time();$melde->("laeuft",$$,$gel,$nr,[@n,$anz]);}
next if(!/^(\d{4})-(\d\d)-(\d\d)_(\d\d):(\d\d):(\d\d) (\S+) (\S+): (-?\d+(?:\.\d+)?)(?:\s|$)/);
my($tg,$g,$k,$v)=("$1-$2-$3",$7,$8,$9+0);next if($tg lt $gtag);my $x=$g{$g}&&$w{$g}{$k};next if(!$x);
next if(($woher{"$g:$k"}||=$q->[0]) ne $q->[0]);
my $z=($std{"$tg$4"}||=POSIX::mktime(0,0,$4,$3,$2-1,$1-1900,0,0,-1))+$5*60+$6;next if($z>$jetzt);$anz++;
my $y=($e{"$g:$k"}||={x=>$x,f=>[],t=>{}});
if($z>=$alt&&(!defined($y->{lt})||$z-$y->{lt}>=240&&(abs($v-$y->{lv})>=$x->[1]||$z-$y->{lt}>=3300))){push(@{$y->{f}},"$z $v\n");($y->{lt},$y->{lv})=($z,$v);}
my $a=($y->{t}{$tg}||=[$v,0,0,$v]);$a->[0]=$v if($v<$a->[0]);$a->[3]=$v if($v>$a->[3]);
my $s=(defined($y->{pt})&&$z>$y->{pt}&&$z-$y->{pt}<7200)?$z-$y->{pt}:1;$a->[1]+=(defined($y->{pv})?$y->{pv}:$v)*$s;$a->[2]+=$s;($y->{pt},$y->{pv})=($z,$v);
}close($d);}
%std=();
foreach my $y (values %e){my $f=$y->{x}[0];
my $bis=$y->{lt}//0;my @live;if(open(my $d,"<","$f.csv")){@live=grep{/^(\d+) /&&$1>$bis} <$d>;close($d);}
if(open(my $d,">","$f.neu")){print $d @{$y->{f}},@live;close($d);rename("$f.neu","$f.csv");}
my ($lt)=reverse(grep{$_ lt $heute} sort keys %{$y->{t}});my @lt;if(open(my $d,"<","$f.tage")){@lt=grep{/^(\S+) /&&$1 gt ($lt//"")} <$d>;close($d);}
if(open(my $d,">","$f.tage.neu")){foreach my $tg (sort keys %{$y->{t}}){next if($tg ge $heute);my $a=$y->{t}{$tg};print $d "$tg $a->[0] ".sprintf("%.2f",$a->[1]/$a->[2])." $a->[3]\n";}print $d @lt;close($d);rename("$f.tage.neu","$f.tage");}
}
if(open(my $d,">>","$o/gelesen")){foreach my $g (@{$q->[1]}){print $d "$g:$_\n" foreach(sort keys %{$w{$g}});}close($d);}
push(@n,$anz);$nr++;$melde->("laeuft",$$,$gel,$nr,\@n);
}
$melde->("fertig",$$,$summe,$nr,\@n);
};
POSIX::_exit(0);
}}}}
$r}`;
// Abbrechen oder ablehnen: fertige Geräte behalten ihre Kurven, der Rest lässt sich später noch holen
const VL_ABBRUCH=String.raw`{my $o="./log/verlauf";my $l="";if(open(my $d,"<","$o/einlesen")){$l=<$d>//"";close($d);}
if($l=~/^(laeuft|wahl) (\d+)(.*)/){my($w,$p,$rest)=($1,$2,$3);kill(9,$p) if($p&&$w eq "laeuft"&&kill(0,$p));if(open(my $d,">","$o/einlesen")){print $d ($w eq "wahl"?"ohne":"weg")." $p$rest\n";close($d);}}
"ok"}`;
const VL_STAND=String.raw`{my $o="./log/verlauf";my ($l,$b)=("","");if(open(my $d,"<","$o/einlesen")){$l=<$d>//"";close($d);}if(open(my $d,"<","$o/bestand")){local $/;$b=<$d>//"";close($d);}
chomp($l);$l=~s/^laeuft/halb/ if($l=~/^laeuft (\d+)/&&!kill(0,$1));$l=~s/^\S+/alt/ if(-e "$o/uebernahme");$b=~s/\n/~/g;"$l#$b#".int(time())}`;
// Liest Reihen ab $von. Antwort je Reihe eine Zeile: "Minuten seit $von,Wert …" oder bei Tagen "Datum,min,mittel,max …"
const vlFrage=(reihen,von,tage)=>String.raw`{my $von=${Math.floor(von)};my @a;
foreach my $r (qw(${reihen.join(' ')})){(my $f=$r)=~s/[^\w.\-]/_/g;$f="./log/verlauf/$f";my @p;
${tage?String.raw`my $ab=POSIX::strftime("%Y-%m-%d",localtime($von));
if(open(my $d,"<","$f.tage")){while(<$d>){my @x=split(/\s+/);push(@p,join(",",@x[0..3])) if(@x>=4&&$x[0] ge $ab);}close($d);}`
:String.raw`if(open(my $d,"<","$f.csv")){my $g=-s $d;my $b=8192;
while($b<$g){seek($d,-$b,2);<$d>;my $z=<$d>//"";last if($z=~/^(\d+) /&&$1<=$von);$b*=2;}
if($b>=$g){seek($d,0,0);}else{seek($d,-$b,2);<$d>;}
my $vor;while(<$d>){next if(!/^(\d+) (\S+)/);if($1<$von){$vor=$2;next;}push(@p,"0,$vor") if(!@p&&defined($vor)&&$1-$von<5400);push(@p,int(($1-$von)/60).",$2");}
push(@p,"0,$vor") if(!@p&&defined($vor));close($d);}`}
push(@a,join(" ",@p));}
join("|",@a);}`;

// ── Welche Messwerte gibt es? ────────────────────────────
const VL_ARTEN={
  temp:{t:'Temperatur',m:'Temperaturen',e:'°',n:1,s:.1,icon:'ti-temperature',spanne:2,re:/^(temperature|measured_temperature|measuredTemperature|measured-temp|temp|params_temperature_0_tC|tC|IST)$/},
  feuchte:{t:'Luftfeuchte',m:'Luftfeuchte',e:' %',n:0,s:1,icon:'ti-droplet',spanne:10,re:/^(humidity|hum|rh|relHumidity|humidity_0|hum_0|params_humidity_0_rh)$/i},
  ventil:{t:'Ventil',m:'Heizkörperventile',e:' %',n:0,s:2,icon:'ti-adjustments-horizontal',spanne:20,min:0,re:/^(valveposition|ValvePosition|actuator)$/},
  co2:{t:'CO₂',m:'Raumluft',e:' ppm',n:0,s:20,icon:'ti-wind',spanne:200,re:/^co2$/i},
  druck:{t:'Luftdruck',m:'Luftdruck',e:' hPa',n:0,s:.5,icon:'ti-gauge',spanne:8,re:/^(pressure|pressureNN|airpress)$/i},
  hell:{t:'Helligkeit',m:'Helligkeit',e:' lx',n:0,s:20,icon:'ti-sun',spanne:100,min:0,re:/^(luminosity|illuminance|lux)$/i},
  strom:{t:'Leistung',m:'Stromverbrauch',e:' W',n:0,s:5,icon:'ti-bolt',spanne:20,min:0,re:/^(power|power_\d|apower)$/},
};
const VL_SOLL=/^(SOLL|desiredTemperature|desired-temp)$/;
const VLS={g:'',art:'',zeit:'tag',vor:0,dazu:[],daten:new Map(),funken:null,funkenZeit:0,karte:{},fehler:'',laeuft:false,ueber:false,nicht:new Set(),spalte:0,stand:undefined};
const vlDev=n=>S.allDevices.find(d=>d.Internals?.NAME===n), vlDa=()=>!!vlDev(VL)&&!!vlDev('n.'+VL);
const vlZahl=(x,a)=>x===undefined||isNaN(x)?'–':Number(x).toFixed(VL_ARTEN[a].n).replace(/^-(?=[0.]*$)/,'').replace('-','−').replace('.',',')+VL_ARTEN[a].e;
let _vlR=null,_vlRZ=0;
// Eine Reihe je Gerät und Art; bei Heizungen hängt die Zieltemperatur an der Temperatur
function vlReihen(){
  if(_vlR&&Date.now()-_vlRZ<5000) return _vlR;
  const out=[];
  for(const g of new Set([...S.selectedIds].map(id=>isSensorDupId(id)?realNameFromDupId(id):id))){
    const d=vlDev(g), R=d?.Readings||{}; if(!d||/[:\s]/.test(g)) continue;
    for(const [art,A] of Object.entries(VL_ARTEN)){
      const l=Object.keys(R).filter(k=>A.re.test(k)&&/^\s*-?\d/.test(R[k].Value)); if(!l.length) continue;
      for(const k of art==='strom'?l:[l.includes('IST')?'IST':l[0]]) out.push({g,k,art,id:g+'-'+k,soll:art==='temp'?Object.keys(R).find(x=>VL_SOLL.test(x)&&!/^\d*$/.test(x)):undefined});
    }
  }
  _vlRZ=Date.now(); return _vlR=out;
}
const vlName=r=>r.id===VL_WD?'Wetterdienst':nameVon(r.g)+(/^power_\d$/.test(r.k)?' '+(+r.k.slice(-1)+1):''), vlRaum=r=>S.rooms.find(x=>x.deviceIds.includes(r.g))?.name||'';
const vlWert=r=>{ const st=S.deviceStates[r.g]||{}, x=parseFloat(st[r.k]??vlDev(r.g)?.Readings?.[r.k]?.Value); return x; };
const vlAttr=()=>vlReihen().flatMap(r=>[[r.g,r.k,VL_ARTEN[r.art].s].join(':'),...(r.soll?[[r.g,r.soll,.1,'s'].join(':')]:[])]).concat([...new Set(dashListen().heizung.map(id=>hzQuelle(isSensorDupId(id)?realNameFromDupId(id):id)).filter(q=>q?.relais).map(q=>[q.g,q.k,1,'r'].join(':')))]);
async function vlAnlegen(){
  const alt=(vlDev(VL)?.Attributes?.reihen||'').split(' ').filter(Boolean), schluessel=x=>x.split(':').slice(0,2).join(':'), da=new Set(alt.map(schluessel)), alle=[...alt.filter(x=>vlDev(x.split(':')[0])),...vlAttr().filter(x=>!da.has(schluessel(x)))];
  if(!alle.length) throw new Error('Keine Messwerte gefunden');
  if(!await gvDa(VL)){ await gaOk(`define ${VL} dummy`); await gaOk(`attr ${VL} alias Verlauf`); await gaOk(`attr ${VL} room System`); }
  await gaOk(`attr ${VL} userattr reihen verlaufVersion`);
  await gvTu('CommandAttr',`${VL} reihen ${alle.join(' ')}`);
  await vlBestand();
  await gvTu('CommandDefMod',`n.${VL} at +*00:05:00 ${VL_TAKT.replace(/\n/g,'')}`);
  await gaOk(`attr n.${VL} room System`); await gaOk(`attr ${VL} verlaufVersion ${VL_VERSION}`); await fhemPost('save');
  await fhemPost(`set n.${VL} execNow`); await vlStandLaden();
  await gaNachladen([VL,'n.'+VL]);
}
async function vlBestand(wahl,tage){
  const e=await gaPerl(vlUebernahme(wahl,tage).replace(/\n/g,'')); if(!/^(nichts|wahl|laeuft)$/.test(e)) throw new Error(e.slice(0,200)||'Protokolle nicht lesbar'); return e;
}
// Was liegt an Protokollen vor, wie weit ist das Einlesen?
async function vlStandLaden(){
  const [l,b,t]=(await gaPerl(VL_STAND.replace(/\n/g,''))).split('#'); if(t===undefined) return;
  const [wie,,beginn,summe,gelesen,nr,werte]=l.split(' '), alt=VLS.stand;
  VLS.stand=wie?{wie,summe:+summe,gelesen:+gelesen,nr:+nr,sek:+t-beginn,werte:(werte||'').split(',').filter(Boolean).map(Number),bestand:(b||'').split('~').filter(Boolean).map(x=>{ const [log,g,dateien,bytes,von,bis]=x.split('|'); return {log,g:g.split(','),dateien:+dateien,B:bytes.split(',').map(Number),bytes:+bytes.split(',')[0],von,bis}; })}:null;
  VLS.ueber=wie==='laeuft'; if(alt&&VLS.stand&&(alt.nr!==VLS.stand.nr||alt.wie!==wie)){ VLS.daten.clear(); VLS.funkenZeit=0; }
}
let _vlFolgt=false;
async function vlFolgen(){
  if(_vlFolgt) return; _vlFolgt=true;
  try{ do{ await vlStandLaden(); vlStandZeigen(); if(!VLS.ueber) break; await new Promise(r=>setTimeout(r,3000)); }while(S.screen==='verlauf'); }catch(e){ console.warn('Verlauf:',e); } _vlFolgt=false;
  if(S.screen==='verlauf'){ if(VLS.g) renderVerlauf(); else vlFunken(); }
}
const vlMenge=b=>b>=1e9?(b/1e9).toFixed(1).replace('.',',')+' GB':b>=1e6?Math.round(b/1e6)+' MB':Math.max(1,Math.round(b/1e3))+' KB';
const vlRest=s=>s<50?'weniger als eine Minute':s<5400?`etwa ${Math.max(1,Math.round(s/60))} ${Math.round(s/60)===1?'Minute':'Minuten'}`:`etwa ${(s/3600).toFixed(1).replace('.',',').replace(',0','')} Stunden`;
const vlMonat=d=>d?new Date(d+'T12:00').toLocaleDateString('de-DE',{month:'long',year:'numeric'}):'', vlZahlen=n=>n.toLocaleString('de-DE');
function vlStandHtml(){
  const s=VLS.stand; if(!s||!s.bestand.length) return ''; if(s.wie==='wahl') return vlWahlHtml(s); if(s.wie==='ohne') return vlSpaeterHtml('Alte Protokolle übernehmen','Was FHEM früher mitgeschrieben hat, als Kurve zeigen'); const B=s.bestand, p=s.summe?Math.min(99,Math.floor(s.gelesen/s.summe*100)):0, ab=B.map(x=>x.von).filter(Boolean).sort()[0], n=new Set(B.flatMap(x=>x.g)), dateien=B.reduce((a,x)=>a+x.dateien,0), laeuft=s.wie==='laeuft';
  const zeile=(x,i)=>{ const w=s.werte[i], da=i<s.nr||s.wie==='fertig', jetzt=laeuft&&i===s.nr; return `<li>${bIcon(da?w?'ti-circle-check':'ti-circle-minus':jetzt?'ti-loader-2':'ti-circle',jetzt?'vl-dreht':'')}<span><b>${VE(x.g.map(nameVon).join(', '))}</b><small>${[x.von?`${vlMonat(x.von)} bis ${vlMonat(x.bis)}`:'',vlMenge(x.bytes)].filter(Boolean).join(', ')}</small></span><em>${da?w?vlZahlen(w)+(w===1?' Wert':' Werte'):'Keine Messwerte':jetzt?w?vlZahlen(w)+' Werte':'Wird gelesen':laeuft?'Wartet':'Nicht gelesen'}</em></li>`; };
  const liste=`<ul class="vl-liste">${B.map(zeile).join('')}</ul>`;
  const fund=`${dateien} ${dateien===1?'Datei':'Dateien'} von ${n.size} ${n.size===1?'Gerät':'Geräten'}, ${vlMenge(s.summe)}${ab?`, ab ${vlMonat(ab)}`:''}`;
  if(!laeuft&&s.wie!=='halb') return `<details class="b-karte vl-stand" ${VLS.standAuf?'open':''} ontoggle="VLS.standAuf=this.open"><summary><b>${s.wie==='weg'?'Alte Protokolle nur teilweise übernommen':'Alte Protokolle übernommen'}</b><small>${fund}</small></summary>${liste}${S.adminMode?`<button class="back-btn" style="margin:14px 0 0" ${VLS.laeuft?'disabled':''} onclick="vlNochmal()">Nach weiteren Protokollen suchen</button>`:''}</details>`;
  const rest=s.gelesen>0&&s.sek>8?s.sek/s.gelesen*(s.summe-s.gelesen):NaN;
  return `<div class="b-karte vl-stand"><div class="vl-sk"><b>${laeuft?'Alte Protokolle werden eingelesen':'Einlesen wurde unterbrochen'}</b><b>${p} %</b></div><div class="vl-balken" role="progressbar" aria-label="Einlesen" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.max(2,p)}%"></i></div><small>${laeuft?isNaN(rest)?'Restzeit wird berechnet':`Noch ${vlRest(rest)}`:'FHEM wurde vermutlich neu gestartet'}</small><small>Gefunden: ${fund}</small>${liste}
    ${S.adminMode?`<div class="vl-kn">${laeuft?'':'<button class="btn-primary" onclick="vlNochmal()">Neu auswählen</button>'}<button class="back-btn" style="margin:0" onclick="vlAbbruch()">Rest überspringen</button></div>`:''}</div>`;
}
// Auswahl: welche Geräte, wie weit zurück. Größe und Zeitraum stehen dabei
const VL_ZURUECK=[[92,'3 Monate',2],[366,'1 Jahr',1],[0,'Alles',0]];
const vlGewaehlt=s=>s.bestand.filter(x=>!VLS.nicht.has(x.log)&&x.B[VLS.spalte]>0);
const vlSpaeterHtml=(t,k)=>S.adminMode?`<button class="b-breit" onclick="vlNochmal()">${bFleck('ti-history','sensor')}<span><b>${t}</b><small>${k}</small></span>${bIcon('ti-chevron-right')}</button>`:'';
function vlWahlHtml(s){
  if(!S.adminMode) return ''; const G=vlGewaehlt(s), n=new Set(s.bestand.flatMap(x=>x.g)), ohne=[...new Set(vlReihen().map(r=>r.g))].filter(g=>!n.has(g)), summe=G.reduce((a,x)=>a+x.B[VLS.spalte],0), an=s.bestand.filter(x=>x.B[VLS.spalte]>0);
  return `<div class="b-karte vl-stand"><div class="vl-sk"><b>Welche alten Protokolle übernehmen?</b></div><small>FHEM hat für ${n.size} ${n.size===1?'Gerät':'Geräte'} schon mitgeschrieben. Neue Werte zeichnet AutoDash auch ohne sie auf.</small>
    <div class="vl-wz"><small>Wie weit zurück?</small>${bSeg(VL_ZURUECK.map(([t,x,i])=>[i,x,'',`VLS.spalte=${i};vlStandZeigen()`]),VLS.spalte,'heiz')}</div>
    <ul class="vl-liste">${s.bestand.map((x,i)=>{ const da=x.B[VLS.spalte]>0; return `<li><label><span><b>${VE(x.g.map(nameVon).join(', '))}</b><small>${da?[x.von?vlMonat(x.von)===vlMonat(x.bis)?vlMonat(x.von):`${vlMonat(x.von)} bis ${vlMonat(x.bis)}`:'',vlMenge(x.B[VLS.spalte])].filter(Boolean).join(', '):'In diesem Zeitraum nichts'}</small></span><input type="checkbox" ${da?'':'disabled'} ${da&&!VLS.nicht.has(x.log)?'checked':''} aria-label="${VE(x.g.map(nameVon).join(', '))}" onchange="vlHaken(${i},this.checked)"></label></li>`; }).join('')}</ul>
    ${an.length>2?`<button class="b-text" onclick="vlAlle(${G.length<an.length})">${G.length<an.length?'Alle anhaken':'Keine anhaken'}</button>`:''}
    ${ohne.length?`<small>Ohne altes Protokoll: ${VE(ohne.map(nameVon).join(', '))}</small>`:''}
    <div class="vl-kn"><button class="btn-primary" ${G.length&&!VLS.laeuft?'':'disabled'} onclick="vlLesen()">${VLS.laeuft?'Wird gestartet …':G.length?`${G.length===1?'1 Protokoll':G.length+' Protokolle'} einlesen, ${vlMenge(summe)}`:'Nichts ausgewählt'}</button><button class="back-btn" style="margin:0" onclick="vlOhne()">Ohne alte Werte beginnen</button></div></div>`;
}
function vlHaken(i,an){ VLS.nicht[an?'delete':'add'](VLS.stand.bestand[i].log); vlStandZeigen(); }
function vlAlle(an){ VLS.stand.bestand.forEach(x=>VLS.nicht[an?'delete':'add'](x.log)); vlStandZeigen(); }
async function vlTun(f){ if(VLS.laeuft) return; VLS.laeuft=true; VLS.fehler=''; vlStandZeigen(); try{ await f(); await vlStandLaden(); }catch(e){ VLS.fehler=e.message; } VLS.laeuft=false; if(S.screen==='verlauf') renderVerlauf(); }
const vlLesen=()=>vlTun(()=>vlBestand(vlGewaehlt(VLS.stand).map(x=>x.log),VL_ZURUECK.find(x=>x[2]===VLS.spalte)[0]));
const vlOhne=()=>vlTun(()=>gaPerl(VL_ABBRUCH.replace(/\n/g,'')));
const vlNochmal=()=>vlTun(async()=>{ if(await vlBestand()==='nichts') showToast('Alle passenden Protokolle sind schon übernommen'); scrollTo(0,0); });
function vlStandZeigen(){ const e=app.querySelector('#vl-stand'); if(e&&S.screen==='verlauf') e.innerHTML=vlStandHtml(); if(VLS.funkenZeit===0) vlFunken(); }
async function vlAbbruch(){ if(!confirm('Rest überspringen? Fertige Geräte behalten ihre Kurven, die übrigen kannst du später noch einlesen.')) return; try{ await gaPerl(VL_ABBRUCH.replace(/\n/g,'')); await vlStandLaden(); renderVerlauf(); }catch(e){ showToast(e.message,true); } }
async function vlHolen(ids,von,tage){
  const t=await gaPerl(vlFrage(ids,von,tage).replace(/\n/g,''));
  if(/^(ERROR|Unknown|syntax|Can't)/i.test(t)) throw new Error(t.slice(0,200));
  const Z=t.split('|'); return ids.map((_,i)=>(Z[i]||'').split(' ').filter(Boolean).map(p=>{ const x=p.split(','); return tage?{t:new Date(x[0]+'T12:00').getTime()/1000,lo:+x[1],v:+x[2],hi:+x[3]}:{t:von+x[0]*60,v:+x[1]}; }));
}

// ── Zeitraum ─────────────────────────────────────────────
const VL_ZEIT={tag:86400,woche:7*86400,monat:30*86400,jahr:365*86400};
function vlFenster(zeit,vor){
  const j=Math.floor(Date.now()/1000/300)*300+300; if(!vor) return [j-VL_ZEIT[zeit],j];
  const d=new Date(); d.setHours(0,0,0,0); const n={tag:1,woche:7,monat:30,jahr:365}[zeit], a=new Date(d), b=new Date(d);
  a.setDate(a.getDate()-n*vor+(n>1?1:0)); b.setDate(b.getDate()-n*(vor-1)+(n>1?1:0)); return [a/1000,b/1000];
}
const vlD=(t,o)=>new Date(t*1000).toLocaleDateString('de-DE',o), vlU=t=>new Date(t*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
function vlTitel(zeit,vor){
  if(!vor) return {tag:'Letzte 24 Stunden',woche:'Letzte 7 Tage',monat:'Letzte 30 Tage',jahr:'Letzte 12 Monate'}[zeit];
  const [a,b]=vlFenster(zeit,vor), o=zeit==='jahr'?{month:'short',year:'numeric'}:{day:'numeric',month:'short'};
  return zeit==='tag'?vor===1?'Gestern':vlD(a,{weekday:'short',day:'numeric',month:'long'}):vlD(a,o)+' bis '+vlD(b-3600,o);
}
// Mehrere Messungen zu einem Punkt mit Spanne zusammenfassen; im Monat ein Punkt je Tag, damit das Bild ruhig bleibt
function vlRaster(p,von,s){
  const B=new Map(); p.forEach(x=>{ const i=Math.floor((x.t-von)/s), b=B.get(i)||B.set(i,{t:von+(i+.5)*s,lo:x.v,hi:x.v,su:0,n:0}).get(i); b.lo=Math.min(b.lo,x.v); b.hi=Math.max(b.hi,x.v); b.su+=x.v; b.n++; });
  return [...B.values()].map(b=>({...b,v:b.su/b.n}));
}
// Berechnete Außenwerte des Wetterdienstes: Stundenwerte, fürs Jahr Tageswerte
async function vlWetterdienst(art,von,bis,tage){
  const a=vlDev('global')?.Attributes||(await fhemJson('jsonlist2 global')).Results?.[0]?.Attributes||{}, lat=parseFloat(a.latitude), lon=parseFloat(a.longitude);
  if(isNaN(lat)||isNaN(lon)) throw new Error('Der Standort fehlt noch, einstellen unter „Mehr“, Einrichtung');
  const w=art==='temp'?'temperature_2m':'relative_humidity_2m', tag=t=>{ const d=new Date(t*1000); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }, jetzt=Date.now()/1000, alt=tage||von<jetzt-88*86400;
  const q=new URLSearchParams({latitude:lat.toFixed(2),longitude:lon.toFixed(2),timezone:'auto',start_date:tag(von),end_date:tag(Math.min(bis,alt?jetzt-86400:jetzt)),...(tage?{daily:['min','mean','max'].map(x=>w+'_'+x).join()}:{hourly:w,timeformat:'unixtime'})});
  const r=await fetch(`https://${alt?'archive-':''}api.open-meteo.com/v1/${alt?'archive':'forecast'}?${q}`,{credentials:'omit',referrerPolicy:'no-referrer'}); if(!r.ok) throw new Error('Wetterdienst antwortet nicht (HTTP '+r.status+')');
  const d=await r.json(), z=tage?d.daily:d.hourly; if(!z?.time) throw new Error('Wetterdienst: unvollständige Antwort');
  return z.time.map((t,i)=>tage?{t:new Date(t+'T12:00').getTime()/1000,lo:z[w+'_min'][i],v:z[w+'_mean'][i],hi:z[w+'_max'][i]}:{t,v:z[w][i]}).filter(p=>p.v!==null&&p.v!==undefined&&p.t>=von&&p.t<=Math.min(bis,jetzt));
}
async function vlDaten(R,zeit,vor){
  const wd=R.find(r=>r.id===VL_WD); if(wd){
    const [von,bis]=vlFenster(zeit,vor), k=[VL_WD,wd.art,von-von%3600,zeit].join(); let hinweis='';
    if(!VLS.daten.has(k)){ const p=vlWetterdienst(wd.art,von,bis,zeit==='jahr'); VLS.daten.set(k,p); p.catch(()=>VLS.daten.delete(k)); }
    const [D,W]=await Promise.all([vlDaten(R.filter(r=>r!==wd),zeit,vor),VLS.daten.get(k).catch(e=>{ hinweis=e.message==='Failed to fetch'?'Wetterdienst nicht erreichbar':e.message; return []; })]);
    const p=zeit==='monat'?vlRaster(W,new Date(von*1000).setHours(0,0,0,0)/1000,86400).filter(x=>x.t>=von&&x.t<=bis):W, reihen=[...D.reihen]; reihen.splice(R.indexOf(wd),0,{r:wd,p,soll:null}); return {...D,reihen,wd:true,hinweis};
  }
  const [von,bis]=vlFenster(zeit,vor), tage=zeit==='jahr', ids=R.flatMap(r=>[r.id,...(r.soll&&!tage&&zeit!=='monat'?[r.g+'-'+r.soll]:[])]), k=[ids,von,bis].join();
  if(!VLS.daten.has(k)){ if(VLS.daten.size>40) VLS.daten.clear(); const p=vlHolen(ids,von,tage); VLS.daten.set(k,p); p.catch(()=>VLS.daten.delete(k)); }
  const D=await VLS.daten.get(k); let i=0;
  return {von,bis,zeit,reihen:R.map(r=>{ let p=D[i++].filter(x=>x.t<=bis), soll=r.soll&&!tage&&zeit!=='monat'?D[i++].filter(x=>x.t<=bis):null;
    if(zeit==='monat') p=vlRaster(p,new Date(von*1000).setHours(0,0,0,0)/1000,86400).filter(x=>x.t>=von&&x.t<=bis); return {r,p,soll}; })};
}

// ── Zeichnen ─────────────────────────────────────────────
// Glatte Linie ohne Überschwinger (monoton kubisch), an Lücken unterbrochen
function vlPfad(P){
  if(!P.length) return ''; if(P.length===1) return `M${P[0][0]-1} ${P[0][1]}h2`;
  const n=P.length, d=[], m=[]; for(let i=0;i<n-1;i++) d.push((P[i+1][1]-P[i][1])/Math.max(.01,P[i+1][0]-P[i][0]));
  m[0]=d[0]; m[n-1]=d[n-2]; for(let i=1;i<n-1;i++) m[i]=d[i-1]*d[i]<=0?0:2*d[i-1]*d[i]/(d[i-1]+d[i]);
  let s=`M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`; for(let i=0;i<n-1;i++){ const h=(P[i+1][0]-P[i][0])/3; s+=`C${(P[i][0]+h).toFixed(1)} ${(P[i][1]+m[i]*h).toFixed(1)} ${(P[i+1][0]-h).toFixed(1)} ${(P[i+1][1]-m[i+1]*h).toFixed(1)} ${P[i+1][0].toFixed(1)} ${P[i+1][1].toFixed(1)}`; } return s;
}
const vlStuecke=(p,luecke)=>{ const o=[]; p.forEach((x,i)=>{ if(!i||x.t-p[i-1].t>luecke) o.push([]); o.at(-1).push(x); }); return o; };
const VL_LUECKE={tag:7800,woche:7800,monat:100000,jahr:100000}, VL_BRUECKE={tag:21600,woche:21600,monat:0,jahr:0};
// Wert an der Stelle t: die nächste Messung, in einer überbrückten Lücke ein geschätzter Wert
function vlStelle(p,t,zeit){
  let i=p.findIndex(x=>x.t>=t); if(i<0) i=p.length; const a=p[i-1], b=p[i];
  if(a&&b&&b.t-a.t>VL_LUECKE[zeit]&&b.t-a.t<=VL_BRUECKE[zeit]&&Math.min(t-a.t,b.t-t)>600) return {t,v:a.v+(b.v-a.v)*(t-a.t)/(b.t-a.t),ge:true};
  const n=!a?b:!b?a:t-a.t<b.t-t?a:b; return n&&Math.abs(n.t-t)<=VL_LUECKE[zeit]?n:null;
}
function vlSkala(lo,hi,spanne,min,platz){
  if(hi-lo<spanne){ const m=(hi+lo)/2; lo=m-spanne/2; hi=m+spanne/2; } const r=(hi-lo)*.08; lo-=r*(platz||1); hi+=r; if(min!==undefined&&lo<min) lo=min;
  const roh=(hi-lo)/4, z=10**Math.floor(Math.log10(roh)), s=[1,2,2.5,5,10].map(x=>x*z).find(x=>x>=roh)||z*10, T=[]; for(let t=Math.ceil(lo/s)*s;t<=hi+1e-9;t+=s) T.push(+t.toFixed(4)); return {lo,hi,T};
}
function vlMarken(von,bis,zeit,W){
  const o=[], d=new Date(von*1000); d.setMinutes(0,0,0);
  if(zeit==='tag'){ d.setHours(Math.ceil((d.getHours()+(von%3600?1:0))/6)*6); for(;d/1000<=bis;d.setHours(d.getHours()+6)) o.push([d/1000,d.getHours()?d.getHours()+' Uhr':vlD(d/1000,{weekday:'short'}).replace('.',''),!d.getHours()]); }
  else{ d.setHours(0); const s=zeit==='woche'?1:zeit==='monat'?7:0;
    if(s){ d.setDate(d.getDate()+(d/1000<von?1:0)); if(s===7) while(d.getDay()!==1) d.setDate(d.getDate()+1); for(;d/1000<bis;d.setDate(d.getDate()+s)) o.push([d/1000,vlD(d/1000,s===1?{weekday:'short'}:{day:'numeric',month:'short'}).replace(/\.$/,''),true]); }
    else{ d.setDate(1); d.setMonth(d.getMonth()+1); for(let i=0;d/1000<bis;d.setMonth(d.getMonth()+1),i++) o.push([d/1000,W<560&&i%2?'':vlD(d/1000,{month:'short'}).replace('.',''),true]); } }
  return o;
}
// el bekommt das Bild; D aus vlDaten. Der Kopf (Wert und Zeit) folgt dem Finger
function vlBild(el,D,o={}){
  const W=Math.max(240,el.clientWidth), H=o.h||230, L=0, O=14, U=22, art=D.reihen[0].r.art, A=VL_ARTEN[art], viele=D.reihen.length>1;
  const alle=D.reihen.flatMap(x=>[...x.p.flatMap(p=>viele||p.lo===undefined?[p.v]:[p.lo,p.hi]),...(viele||!x.soll?[]:x.soll.map(p=>p.v))]);
  const kopf=(html)=>{ const k=el.previousElementSibling; if(k?.classList.contains('vl-kopf')) k.innerHTML=html; };
  if(!alle.length){ el.innerHTML=`<div class="vl-leer" style="height:${H}px">${bIcon('ti-chart-line')}<span>${VLS.ueber&&VLS.stand?`Alte Protokolle werden eingelesen, ${Math.floor(VLS.stand.gelesen/VLS.stand.summe*100)} %`:D.zeit==='jahr'?'Der erste Tag ist noch nicht zu Ende':'Noch keine Werte in diesem Zeitraum'}</span></div>`; kopf(vlKopf(D,null)); return; }
  const {lo,hi,T}=vlSkala(Math.min(...alle),Math.max(...alle),A.spanne,A.min,viele?1:o.h?3.4:2.6), R=38, X=t=>L+(t-D.von)/(D.bis-D.von)*(W-L-R), Y=v=>O+(hi-v)/(hi-lo)*(H-O-U);
  const id='vl'+(vlBild.n=(vlBild.n||0)+1), farbe=i=>viele?`var(--vl${D.reihen[i].r.platz||1})`:art==='temp'?'var(--heiz)':art==='feuchte'?'var(--vl1)':'var(--prim)';
  let s=T.map(t=>`<path class="gi" d="M${L} ${Y(t).toFixed(1)}H${W-R}"></path><text x="${W}" y="${(Y(t)+4).toFixed(1)}" text-anchor="end">${String(t).replace('-','−').replace('.',',')}${A.e==='°'?'°':''}</text>`).join('');
  s+=vlMarken(D.von,D.bis,D.zeit,W).map(([t,x,strich])=>{ const p=X(t); if(p>W-R+1) return ''; const mitte=D.zeit==='woche'?X(t+43200):p, da=mitte>10&&mitte<W-R-6; return (strich&&p>2?`<path class="gi" d="M${p.toFixed(1)} ${O}V${H-U}"></path>`:'')+(x&&da?`<text x="${mitte.toFixed(1)}" y="${H-5}" text-anchor="${mitte<24&&D.zeit!=='woche'?'start':'middle'}">${x}</text>`:''); }).join('');
  D.reihen.forEach((x,i)=>{
    const St=vlStuecke(x.p,VL_LUECKE[D.zeit]), P=l=>l.map(p=>[X(p.t),Y(p.v)]);
    if(!viele){
      if(x.p[0]?.lo!==undefined) s+=St.map(l=>l.length<2?'':`<path fill="${farbe(i)}" opacity=".18" d="${vlPfad(l.map(p=>[X(p.t),Y(p.hi)]))}L${l.slice().reverse().map(p=>X(p.t).toFixed(1)+' '+Y(p.lo).toFixed(1)).join('L')}Z"></path>`).join('');
      else s+=`<linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${farbe(i)}" stop-opacity=".26"></stop><stop offset="1" stop-color="${farbe(i)}" stop-opacity=".02"></stop></linearGradient>`+St.map(l=>l.length<2?'':`<path fill="url(#${id})" d="${vlPfad(P(l))}V${H-U}H${X(l[0].t).toFixed(1)}Z"></path>`).join('');
      if(x.soll?.length){ let d='', a=null; x.soll.forEach(p=>{ d+=a===null?`M${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`:`H${X(p.t).toFixed(1)}V${Y(p.v).toFixed(1)}`; a=p; }); s+=`<path class="so" d="${d}H${X(Math.min(D.bis,Date.now()/1000)).toFixed(1)}"></path>`; }
    }
    St.slice(1).forEach((l,j)=>{ const a=St[j].at(-1), b=l[0]; if(b.t-a.t<=VL_BRUECKE[D.zeit]) s+=`<path class="br" stroke="${farbe(i)}" d="M${X(a.t).toFixed(1)} ${Y(a.v).toFixed(1)}L${X(b.t).toFixed(1)} ${Y(b.v).toFixed(1)}"></path>`; });
    s+=St.map(l=>`<path class="li" stroke="${farbe(i)}" d="${vlPfad(P(l))}"></path>`).join('');
  });
  const x0=D.reihen[0], punkt=(t,v,f,k='')=>`<circle class="pu ${k}" cx="${X(t).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="4.5" fill="${f}"></circle>`;
  if(!viele&&!o.klein&&x0.p.length>3){ // Höchster und tiefster Wert stehen direkt an der Kurve
    const mx=x0.p.reduce((a,b)=>(b.hi??b.v)>(a.hi??a.v)?b:a), mn=x0.p.reduce((a,b)=>(b.lo??b.v)<(a.lo??a.v)?b:a);
    if((mx.hi??mx.v)-(mn.lo??mn.v)>=A.spanne/4) for(const [p,v,ob] of [[mx,mx.hi??mx.v,1],[mn,mn.lo??mn.v,0]]){ const px=Math.max(22,Math.min(W-R-22,X(p.t))), py=Y(v)+(ob?-9:18); s+=punkt(p.t,v,farbe(0),'kl')+`<text class="ex" x="${px.toFixed(1)}" y="${Math.max(11,Math.min(H-U-4,py)).toFixed(1)}" text-anchor="middle">${vlZahl(v,art)}</text>`; }
  }
  if(!(D.zeit==='jahr'||o.vor)) D.reihen.forEach((x,i)=>{ const p=x.p.at(-1); if(p&&!viele) s+=punkt(p.t,p.v,farbe(i),'end'); });
  s+='<g class="zg"></g>';
  const was=D.reihen.map(x=>`${vlName(x.r)}: ${x.p.length?`von ${vlZahl(Math.min(...x.p.map(p=>p.lo??p.v)),art)} bis ${vlZahl(Math.max(...x.p.map(p=>p.hi??p.v)),art)}`:'keine Werte'}`).join('; ');
  el.innerHTML=`<svg class="vl-svg" tabindex="0" role="img" aria-label="${VE(A.t+', '+was)}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${s}</svg>`; kopf(vlKopf(D,null));
  const svg=el.firstChild, zg=svg.querySelector('.zg'); let akt=null;
  const zeige=t=>{ akt=t; if(t===null){ zg.innerHTML=''; svg.classList.remove('zeigt'); kopf(vlKopf(D,null)); return; }
    const N=D.reihen.map(x=>vlStelle(x.p,t,D.zeit)), z=N.find(Boolean); if(!z) return;
    svg.classList.add('zeigt'); zg.innerHTML=`<path d="M${X(z.t).toFixed(1)} ${O}V${H-U}"></path>`+N.map((p,i)=>p?punkt(p.t,p.v,farbe(i)):'').join(''); kopf(vlKopf(D,{t:z.t,N})); };
  const ort=e=>{ const b=svg.getBoundingClientRect(); zeige(D.von+Math.max(0,Math.min(1,(e.clientX-b.left-L)/(W-L-R)))*(D.bis-D.von)); };
  svg.onpointerdown=e=>{ try{ svg.setPointerCapture(e.pointerId); }catch{} ort(e); }; svg.onpointermove=e=>{ if(e.pointerType==='mouse'||e.buttons||e.pressure) ort(e); };
  svg.onpointerup=svg.onpointercancel=e=>{ if(e.pointerType!=='mouse') setTimeout(()=>zeige(null),1200); }; svg.onpointerleave=e=>{ if(e.pointerType==='mouse') zeige(null); };
  svg.onkeydown=e=>{ const r={ArrowLeft:-1,ArrowRight:1}[e.key]; if(e.key==='Escape') zeige(null); if(!r) return; e.preventDefault(); const p=(x0.p.length?x0:D.reihen.find(x=>x.p.length)).p; let i=akt===null?p.length-1:p.findIndex(q=>q.t>=akt)+r; zeige(p[Math.max(0,Math.min(p.length-1,i))]?.t??null); }; svg.onblur=()=>zeige(null);
}
function vlWann(t,zeit){ const d=vlD(t,{weekday:'short',day:'numeric',month:'short'}); return zeit==='jahr'||zeit==='monat'?vlD(t,{weekday:'short',day:'numeric',month:'long'}):zeit==='tag'?`${new Date(t*1000).toDateString()===new Date().toDateString()?'Heute':vlD(t,{weekday:'long'})}, ${vlU(t)} Uhr`:`${d}, ${vlU(t)} Uhr`; }
// Großer Wert über der Kurve: jetzt, oder die Stelle unter dem Finger
function vlKopf(D,z){
  const art=D.reihen[0].r.art, viele=D.reihen.length>1, jetzt=(!VLS.vor||D.karte)&&!(D.wd&&/monat|jahr/.test(D.zeit));
  if(viele) return `<div class="vl-leg">${D.reihen.map((x,i)=>{ const p=z?z.N[i]:null; return `<span><i style="background:var(--vl${x.r.platz||1})"></i>${VE(vlName(x.r))}<b>${z?p?(p.ge?'etwa ':'')+vlZahl(p.v,art):'–':jetzt?vlZahl(x.r.id===VL_WD?x.p.at(-1)?.v:vlWert(x.r),art):x.p.length?'Ø '+vlZahl(vlMittel(x.p,D.zeit),art):'–'}</b></span>`; }).join('')}</div><small>${z?vlWann(z.t,D.zeit):jetzt?'Jetzt':'Im Mittel'}</small>`;
  const x=D.reihen[0], p=z?.N[0]; let v, u;
  if(p){ v=p.v; const so=x.soll?.filter(q=>q.t<=p.t).at(-1)?.v; u=vlWann(p.t,D.zeit)+(p.ge?', geschätzt':'')+(p.lo!==undefined&&p.hi>p.lo?`, ${vlZahl(p.lo,art)} bis ${vlZahl(p.hi,art)}`:'')+(so!==undefined?`, Ziel ${vlZahl(so,art)}`:''); }
  else if(jetzt){ v=vlWert(x.r); u='Jetzt'+(x.soll?.length?`, Ziel ${vlZahl(x.soll.at(-1).v,art)}`:''); }
  else{ v=vlMittel(x.p,D.zeit); u='Im Mittel'; }
  return `<strong>${vlZahl(v,art)}</strong><small>${u}</small>`;
}
const vlFuss=D=>{ if(D.reihen.length>1||!D.reihen[0].p.length) return ''; const p=D.reihen[0].p, a=D.reihen[0].r.art; return `<div class="vl-fuss">${[['Tiefster',Math.min(...p.map(x=>x.lo??x.v))],['Mittel',vlMittel(p,D.zeit)],['Höchster',Math.max(...p.map(x=>x.hi??x.v))]].map(([t,v])=>`<span><small>${t}</small><b>${vlZahl(v,a)}</b></span>`).join('')}</div>`; };
function vlMittel(p,z){ let su=0,n=0; p.forEach((x,i)=>{ const d=z==='jahr'||z==='monat'?1:i<p.length-1?Math.min(7200,p[i+1].t-x.t):300; su+=x.v*d; n+=d; }); return n?su/n:NaN; }
function vlNotiz(D){
  const T=[]; if(D.hinweis) T.push(VE(D.hinweis));
  if(VL_BRUECKE[D.zeit]&&D.reihen.some(x=>x.p.some((p,i)=>i&&p.t-x.p[i-1].t>VL_LUECKE[D.zeit]&&p.t-x.p[i-1].t<=VL_BRUECKE[D.zeit]))) T.push('Gepunktet: keine Messung, dazwischen geschätzt.');
  if(D.wd&&!D.hinweis) T.push('Wetterdienst: für euren Ort berechnet, nicht gemessen. Daten: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>, Lizenz <a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a>.');
  return T.map(t=>`<p class="vl-notiz">${t}</p>`).join('');
}
function vlTabelle(D){
  const art=D.reihen[0].r.art, s={tag:3600,woche:6*3600,monat:86400,jahr:30*86400}[D.zeit], B=new Map(); D.reihen.forEach((x,i)=>x.p.forEach(p=>{ const k=Math.floor((p.t-D.von)/s); const b=B.get(k)||B.set(k,D.reihen.map(()=>[])).get(k); b[i].push(p.v); }));
  const f=t=>D.zeit==='jahr'?'ab '+vlD(t,{day:'numeric',month:'short'}):D.zeit==='monat'?vlD(t,{day:'numeric',month:'short'}):vlD(t,{weekday:'short'}).replace('.','')+' '+vlU(t);
  return `<details class="vl-tab"><summary>Werte als Tabelle</summary><table><thead><tr><th>Ab</th>${D.reihen.map(x=>`<th>${VE(D.reihen.length>1?vlName(x.r):'Mittel')}</th>`).join('')}</tr></thead><tbody>${[...B].sort((a,b)=>a[0]-b[0]).map(([k,b])=>`<tr><td>${f(D.von+k*s)}</td>${b.map(l=>`<td>${l.length?vlZahl(l.reduce((a,x)=>a+x,0)/l.length,art):'–'}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;
}

// ── Kleine Kurven in Listen ──────────────────────────────
// Ein Abruf für alle, höchstens alle fünf Minuten
async function vlFunken(){
  if(!vlDa()||VLS.funkenLaeuft||Date.now()-VLS.funkenZeit<300000) return; VLS.funkenLaeuft=true; VLS.funkenZeit=Date.now();
  try{ const R=vlReihen(), von=Math.floor(Date.now()/1000)-86400, D=await vlHolen(R.map(r=>r.id),von); VLS.funken={von,d:Object.fromEntries(R.map((r,i)=>[r.id,D[i]]))}; vlNeuZeichnen(); }catch(e){ VLS.fehler=e.message; }
  VLS.funkenLaeuft=false;
}
function vlFunke(r,w=72,h=30){
  const p=VLS.funken?.d[r.id], von=VLS.funken?.von; if(!p||p.length<2||p.at(-1).t-p[0].t<3600) return `<span class="vl-funke" style="width:${w}px"></span>`;
  const V=p.map(x=>x.v), A=VL_ARTEN[r.art], S_=vlSkala(Math.min(...V),Math.max(...V),A.spanne,A.min), X=t=>(t-von)/86400*(w-8)+2, Y=v=>3+(S_.hi-v)/(S_.hi-S_.lo)*(h-6), f=r.art==='temp'?'var(--heiz)':r.art==='feuchte'?'var(--vl1)':'var(--prim)';
  // Für die kleine Fläche genügt ein Punkt je halbe Stunde
  const l=vlRaster(p,von,1800), e=l.at(-1);
  return `<svg class="vl-funke" aria-hidden="true" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${vlStuecke(l,7800).map(q=>`<path stroke="${f}" d="${vlPfad(q.map(x=>[X(x.t),Y(x.v)]))}"></path>`).join('')}<circle cx="${X(e.t).toFixed(1)}" cy="${Y(e.v).toFixed(1)}" r="3" fill="${f}"></circle></svg>`;
}
const vlNeuZeichnen=()=>{ const y=scrollY; if(S.screen==='verlauf'&&!VLS.g) renderVerlauf(); else if(S.screen==='dash'&&app.querySelector('.vl-funke')) renderDash(); else return; scrollTo(0,y); };

// ── Seiten ───────────────────────────────────────────────
const vlFinde=(id,art)=>id===VL_WD?{id:VL_WD,g:'',k:'',art}:vlReihen().find(x=>x.id===id);
const vlR=(g,art,k)=>vlReihen().find(r=>r.g===g&&r.art===art&&(!k||r.k===k));
const vlAussen=()=>S.aussenSensor==='-'?'':S.aussenSensor||aussenAutomatisch(dashListen())||'';
// Beim Außenfühler bleibt "Wetterdienst" an, wenn er einmal gewählt wurde
const vlVorwahl=r=>{ try{ return ['temp','feuchte'].includes(r.art)&&vlAussen()===r.g&&localStorage.getItem('fhem_verlauf_wd')?[VL_WD]:[]; }catch{ return []; } };
function vlOeffnen(id,von){ const r=vlReihen().find(x=>x.id===id); if(!r) return; Object.assign(VLS,{g:r.g,art:r.art,k:r.k,vor:0,dazu:vlVorwahl(r),zeit:VLS.zeit||'tag',von:von||''}); goScreen('verlauf'); scrollTo(0,0); }
function vlZurueck(){ if(VLS.von==='geraet'){ const g=VLS.g; VLS.g=''; gvOeffnen(g); return; } VLS.g=''; renderVerlauf(); scrollTo(0,0); }
function vlZeit(z){ VLS.zeit=z; VLS.vor=0; renderVerlauf(); }
function vlSchritt(d){ VLS.vor=Math.max(0,VLS.vor+d); renderVerlauf(); }
function vlDazu(id){ const Z=VLS.dazu, i=Z.indexOf(id); if(id===VL_WD&&vlAussen()===VLS.g) try{ localStorage.setItem('fhem_verlauf_wd',i>=0?'':'1'); }catch{} if(i>=0) Z[i]=''; else if(!Z[0]) Z[0]=id; else Z[1]=id; const y=scrollY; renderVerlauf(); scrollTo(0,y); }
async function vlStarten(){ if(VLS.laeuft) return; VLS.laeuft=true; VLS.fehler=''; renderVerlauf(); try{ await vlAnlegen(); VLS.funkenZeit=0; }catch(e){ VLS.fehler=e.message; } VLS.laeuft=false; if(S.screen==='verlauf') renderVerlauf(); vlFunken(); }
function vlSeite(r){
  const andere=vlReihen().filter(x=>x.g===r.g&&x.id!==r.id), gleich=[...(['temp','feuchte'].includes(r.art)?[vlFinde(VL_WD,r.art)]:[]),...vlReihen().filter(x=>x.art===r.art&&x.id!==r.id)], zu=VLS.dazu;
  if(VLS.ueber||VLS.stand===undefined) vlFolgen();
  app.innerHTML=bKopf(VE(vlName(r)),VE([vlRaum(r)!==vlName(r)?vlRaum(r):'',VL_ARTEN[r.art].t].filter(Boolean).join(', ')),{zurueck:'vlZurueck()'})+`<div class="b-seite">
    ${andere.length?bSeg([r,...andere].sort((a,b)=>Object.keys(VL_ARTEN).indexOf(a.art)-Object.keys(VL_ARTEN).indexOf(b.art)).slice(0,4).map(x=>[x.id,x.art==='strom'?vlName(x).replace(nameVon(x.g),'').trim()||'Leistung':VL_ARTEN[x.art].t,'',`vlWechsel('${x.id}')`]),r.id,'heiz'):''}
    ${bSeg([['tag','Tag','',"vlZeit('tag')"],['woche','Woche','',"vlZeit('woche')"],['monat','Monat','',"vlZeit('monat')"],['jahr','Jahr','',"vlZeit('jahr')"]],VLS.zeit,'heiz')}
    <div class="b-karte vl"><div class="vl-nav">${bRund('ti-chevron-left','Früher','vlSchritt(1)')}<b>${vlTitel(VLS.zeit,VLS.vor)}</b>${bRund('ti-chevron-right','Später','vlSchritt(-1)')}</div><div class="vl-kopf"></div><div class="vl-bild" style="height:230px"></div><div class="vl-unten"></div></div>
    ${gleich.length?`${bUeber('Vergleichen mit')}<div class="vl-chips">${gleich.map(x=>{ const i=zu.indexOf(x.id); return `<button aria-pressed="${i>=0}" onclick="vlDazu('${x.id}')">${i>=0?`<i style="background:var(--vl${i+2})"></i>`:''}${VE(vlName(x))}</button>`; }).join('')}</div>${['temp','feuchte'].includes(r.art)&&!zu.includes(VL_WD)?'<p class="ga-text">„Wetterdienst“ zeigt die Werte draußen, auch für die Zeit vor deiner Aufzeichnung. Dafür geht euer ungefährer Standort an Open-Meteo.</p>':''}`:''}
    <div class="vl-tabelle"></div></div>`;
  const spaeter=app.querySelector('[aria-label="Später"]'); if(spaeter&&!VLS.vor) spaeter.disabled=true;
  const el=app.querySelector('.vl-bild'), R=[r,...zu.map((id,i)=>{ const x=id&&vlFinde(id,r.art); return x?{...x,platz:i+2}:null; }).filter(Boolean)];
  vlDaten(R,VLS.zeit,VLS.vor).then(D=>{ if(!el.isConnected) return; el.style.height=''; vlBild(el,D,{vor:VLS.vor}); app.querySelector('.vl-unten').innerHTML=vlFuss(D)+vlNotiz(D); if(D.reihen.some(x=>x.p.length)) app.querySelector('.vl-tabelle').innerHTML=vlTabelle(D); })
    .catch(e=>{ if(el.isConnected) el.innerHTML=`<div class="info-box err" role="alert">Nicht geladen: ${VE(e.message)}</div>`; });
}
function vlWechsel(id){ const r=vlReihen().find(x=>x.id===id); Object.assign(VLS,{art:r.art,k:r.k,dazu:vlVorwahl(r)}); renderVerlauf(); }
function renderVerlauf(){
  if(S.screen!=='verlauf') return;
  const r=vlDa()&&VLS.g&&vlR(VLS.g,VLS.art,VLS.k); if(r) return vlSeite(r); VLS.g='';
  const R=vlReihen(), meld=VLS.fehler?`<div class="info-box err" role="alert">${VE(VLS.fehler)}</div>`:''; let h;
  if(!vlDa()) h=`<div class="b-karte vl-ein"><b>Kurven für deine Messwerte</b><p>${bIcon('ti-chart-line')}<span>Temperatur, Luftfeuchte und mehr als Tag, Woche, Monat und Jahr</span></p><p>${bIcon('ti-history')}<span>Was FHEM schon mitgeschrieben hat, kannst du übernehmen</span></p><button class="btn-primary" style="width:100%" ${VLS.laeuft||!S.adminMode?'disabled':''} onclick="vlStarten()">${VLS.laeuft?'Wird eingerichtet …':'Aufzeichnen'}</button></div>`;
  else{ vlFunken(); const G=Object.keys(VL_ARTEN).map(a=>[a,R.filter(x=>x.art===a)]).filter(x=>x[1].length);
    const zeile=x=>{ const p=VLS.funken?.d[x.id]||[], V=p.map(q=>q.v), n=vlName(x), ra=vlRaum(x); return `<div class="b-zeile"><button class="b-haupt vl-z" onclick="vlOeffnen('${x.id}')"><span><b>${VE(n)}</b><small>${V.length>1&&Math.max(...V)>Math.min(...V)?`${vlZahl(Math.min(...V),x.art)} bis ${vlZahl(Math.max(...V),x.art)}`:VE(ra||'Noch keine Kurve')}</small></span>${vlFunke(x,innerWidth<360?56:84,34)}<strong>${vlZahl(vlWert(x),x.art)}</strong></button></div>`; };
    const st=`<div id="vl-stand">${vlStandHtml()}</div>`, offen=/^(laeuft|halb|wahl)$/.test(VLS.stand?.wie||''); if(VLS.stand===undefined||VLS.ueber) vlFolgen();
    h=`${offen||!VLS.stand?st:''}${G.map(([a,l])=>{ const s=new Map(sortIdsByRoomThenAlpha(l.map(x=>x.g)).map((g,i)=>[g,i])); return bUeber(VL_ARTEN[a].m)+`<div class="b-karte b-liste">${l.sort((x,y)=>s.get(x.g)-s.get(y.g)).map(zeile).join('')}</div>`; }).join('')}${offen||!VLS.stand?'':st}`; }
  app.innerHTML=bKopf('Verlauf',vlDa()?'Letzte 24 Stunden':'',{zurueck:"goScreen('settings')"})+`<div class="b-seite">${meld}${h}</div>`;
}
const vlStil=document.createElement('style'); vlStil.textContent=`:root{--vl1:#257de0;--vl2:#f47230;--vl3:#00b894}html.mode-dark{--vl1:#338ced;--vl2:#e76624;--vl3:#00a888}
.vl-svg{display:block;touch-action:pan-y;outline-offset:4px;border-radius:8px;overflow:visible;user-select:none;-webkit-user-select:none}.vl-svg text{font:500 12px var(--font);fill:var(--t2)}.vl-svg .ex{font-weight:600;fill:var(--t1);paint-order:stroke;stroke:var(--s);stroke-width:3px;stroke-linejoin:round}.vl-svg .gi{stroke:var(--linie);stroke-width:1;fill:none}.vl-svg .li{fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.vl-svg .br{fill:none;stroke-width:2;stroke-dasharray:1 5;stroke-linecap:round;opacity:.8}.vl-notiz{margin:12px 0 0;font-size:13px;line-height:1.4;color:var(--t2)}.vl-notiz a{color:inherit}.vl-svg .so{fill:none;stroke:var(--t2);stroke-width:1.5;stroke-dasharray:6 4;opacity:.75}.vl-svg .pu{stroke:var(--s);stroke-width:2}.vl-svg .zg path{stroke:var(--t2);stroke-width:1}.vl-svg.zeigt .end,.vl-svg.zeigt .ex,.vl-svg.zeigt .kl{opacity:0}
.vl-kopf{min-height:58px;margin-bottom:10px}.vl-kopf strong{display:block;font-size:34px;font-weight:450;letter-spacing:-1px;line-height:1.1;font-variant-numeric:tabular-nums}.vl-kopf small{display:block;font-size:14px;color:var(--t2);margin-top:3px}.vl-leg{display:flex;flex-direction:column;gap:5px}.vl-leg span{display:flex;align-items:center;gap:9px;font-size:15px}.vl-leg i,.vl-chips i{width:11px;height:11px;border-radius:50%;flex:none}.vl-leg b{margin-left:auto;white-space:nowrap;font-variant-numeric:tabular-nums}
.vl-nav{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:-4px -4px 14px}.vl-nav b{text-align:center;font-size:15px}.vl-nav button:disabled{opacity:.35}.vl-fuss{display:grid;grid-template-columns:repeat(3,1fr);margin-top:14px;padding-top:14px;border-top:1px solid var(--linie);text-align:center}.vl-fuss small{display:block;font-size:13px;color:var(--t2)}.vl-fuss b{font-size:17px;font-variant-numeric:tabular-nums}
.vl-chips{display:flex;flex-wrap:wrap;gap:8px}.vl-chips button{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border:1px solid var(--rand);border-radius:22px;background:var(--glas);color:var(--t1);font:500 14.5px var(--font);cursor:pointer}.vl-chips button[aria-pressed=true]{background:var(--cont);color:var(--auf-cont);border-color:transparent}
.vl-leer{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--t2);font-size:15px;text-align:center}.vl-leer i{font-size:30px;opacity:.6}.vl-funke{flex:none;display:block}.vl-funke path{fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.vl-z>span:first-child{flex:1;min-width:0}.vl-z strong{flex:none;min-width:58px;text-align:right;font-size:18px;font-weight:500;font-variant-numeric:tabular-nums}
.vl-tab summary{cursor:pointer;font-size:14.5px;color:var(--t2);padding:12px 4px}.vl-tab table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}.vl-tab th,.vl-tab td{text-align:right;padding:7px 4px;border-top:1px solid var(--linie)}.vl-tab th:first-child,.vl-tab td:first-child{text-align:left}.vl-ein{display:flex;flex-direction:column;gap:12px}.vl-ein p{display:flex;gap:10px;margin:0;font-size:15px;line-height:1.4}.vl-ein p i{flex:none;font-size:20px;line-height:21px}
.vl-karte .vl-k{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px}.vl-karte .vl-kopf{min-height:0}.vl-karte .vl-kopf strong{display:none}.vl-karte .vl-kopf small{margin:0}.vl-arten{display:flex;gap:6px}.vl-arten button{height:44px;padding:0 13px;border:0;border-radius:22px;background:var(--leise);color:var(--t1);font:500 14px var(--font);cursor:pointer}.vl-arten button[aria-pressed=true]{background:var(--cont);color:var(--auf-cont)}.vl-karte .gv-knopf{margin-top:14px;width:100%}`; document.head.appendChild(vlStil);
vlStil.textContent+=`#vl-stand:empty{display:none}.vl-stand{display:flex;flex-direction:column;gap:6px}details.vl-stand{display:block}.vl-stand summary{cursor:pointer;list-style-position:outside}.vl-stand small{display:block;font-size:14px;color:var(--t2);line-height:1.4}.vl-sk{display:flex;justify-content:space-between;gap:12px;font-size:16px}.vl-balken{height:10px;border-radius:5px;background:var(--leise);overflow:hidden;margin:6px 0 4px}.vl-balken i{display:block;height:100%;border-radius:5px;background:var(--prim);transition:width .6s}.vl-liste{list-style:none;margin:12px 0 0;padding:0}.vl-liste li{display:flex;align-items:center;gap:11px;padding:10px 0;border-top:1px solid var(--linie)}.vl-liste i{flex:none;font-size:20px;color:var(--t2)}.vl-liste .ti-circle-check{color:var(--prim)}.vl-liste span{flex:1;min-width:0}.vl-liste b{display:block;font-size:15px}.vl-liste small{font-size:13px}.vl-liste em{flex:none;max-width:38%;font-style:normal;font-size:13px;color:var(--t2);text-align:right;font-variant-numeric:tabular-nums}.vl-dreht{animation:vldreh 1.2s linear infinite}@keyframes vldreh{to{transform:rotate(1turn)}}@media(prefers-reduced-motion:reduce){.vl-dreht{animation:none}}.vl-liste label{display:flex;align-items:center;gap:12px;width:100%;cursor:pointer}.vl-liste input{width:24px;height:24px;flex:none;accent-color:var(--prim)}.vl-wz{margin-top:10px}.vl-wz>small{margin-bottom:7px}.vl-sk b:last-child:not(:first-child){white-space:nowrap}.vl-kn{display:flex;flex-direction:column;gap:9px;margin-top:12px}.vl-kn button{width:100%}`;
FHEM.registerScreen({id:'verlauf',render:renderVerlauf,menu:{where:'settings',icon:'ti-chart-line',farbe:'sensor',label:'Verlauf',sub:'Kurven der Messwerte'}});

// ── Karte auf der Geräteseite, kleine Kurve in der Sensorliste ─
FHEM.on('geraet.verlauf',n=>{
  if(!vlDa()) return; const R=vlReihen().filter(r=>r.g===n); if(!R.length) return;
  const r=R.find(x=>x.id===VLS.karte[n])||R[0];
  // Die Seite wird erst nach diesem Aufruf eingesetzt
  setTimeout(()=>{ const el=app.querySelector(`.vl-karte[data-id="${CSS.escape(r.id)}"] .vl-bild`); if(!el||el.dataset.da) return; el.dataset.da=1; vlDaten([r],'tag',0).then(D=>{ if(!el.isConnected) return; D.karte=true; el.style.height=''; vlBild(el,D,{h:160}); }).catch(()=>{ el.textContent='Nicht geladen'; }); });
  return `<div class="b-karte vl-karte" data-id="${VE(r.id)}"><div class="vl-k"><b>${VE(R.length>1?'Verlauf':VL_ARTEN[r.art].t)}</b>${R.length>1?`<span class="vl-arten">${R.slice(0,3).map(x=>`<button aria-pressed="${x===r}" onclick="VLS.karte['${n}']='${x.id}';renderVerwaltung()">${x.art==='strom'?VE(vlName(x).replace(nameVon(n),'').trim()||'Leistung'):{temp:'Temp.',feuchte:'Feuchte'}[x.art]||VL_ARTEN[x.art].t}</button>`).join('')}</span>`:''}</div><div class="vl-kopf"></div><div class="vl-bild" style="height:160px"></div><button class="gv-knopf" onclick="vlOeffnen('${r.id}','geraet')">Woche, Monat, Jahr</button></div>`;
});
// ── Heizzeiten ───────────────────────────────────────────
// Wann wurde heute und gestern geheizt? Beim Heizkörper sagt es das Ventil, bei der Fußbodenheizung das
// Relais. Welches Relais zu einem Raum gehört, weiß der Platz heizung.stellglied (Name → {g,k,relais}).
const HZ={tag:{},da:new Map(),holt:new Set()}, HZ_AB=5; // ab so viel Prozent gilt das Ventil als offen
function hzQuelle(n){ const r=vlReihen().find(x=>x.g===n&&x.art==='ventil'); if(r) return {g:r.g,k:r.k}; const q=FHEM.run('heizung.stellglied',n); return q&&vlDev(q.g)&&!/[:\s]/.test(q.g+q.k)?q:null; }
const hzTag=vor=>{ const d=new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate()-vor); const e=new Date(d); e.setDate(e.getDate()+1); return [d/1000,e/1000]; };
const hzDauer=m=>{ m=Math.round(m/5)*5; const h=Math.floor(m/60); return [h?h+' Std.':'',m%60||!h?m%60+' Min.':''].filter(Boolean).join(' '); };
// Messungen zu Stücken [von, bis, Prozent]; geschrieben wird mindestens stündlich, danach fehlt etwas
function hzStuecke(p,von,bis){
  const o=[]; p.forEach((x,i)=>{ const a=Math.max(x.t,von), e=Math.min(p[i+1]?.t??bis,x.t+7800,bis); if(e>a) o.push([a,e,x.v]); }); return o;
}
function hzAuswerten(p,von,bis){
  const st=hzStuecke(p,von,bis), an=st.filter(x=>x[2]>=HZ_AB), z=[];
  // Kurze Pausen gehören dazu, das Ventil regelt ständig nach
  an.forEach(x=>{ const l=z.at(-1); if(l&&x[0]-l[1]<=1200){ l[1]=x[1]; l[2]=Math.max(l[2],x[2]); } else z.push([...x]); });
  return {st,z:z.filter(x=>x[1]-x[0]>=600),min:an.reduce((a,x)=>a+x[1]-x[0],0)/60,gemessen:st.reduce((a,x)=>a+x[1]-x[0],0)};
}
async function hzLaden(n,vor){
  const q=hzQuelle(n), k=n+'|'+vor, alt=HZ.da.get(k), [von,ende]=hzTag(vor); if(!q||HZ.holt.has(k)||alt&&alt.von===von&&(vor||Date.now()-alt.z<240000)) return; HZ.holt.add(k);
  try{ const [p]=await vlHolen([q.g+'-'+q.k],von); HZ.da.set(k,{z:Date.now(),von,ende,p:p.filter(x=>x.t<=ende)}); }catch(e){ if(!alt) HZ.da.set(k,{z:Date.now()-180000,von,ende,p:[],fehler:e.message}); }
  HZ.holt.delete(k); const el=app.querySelector(`.hz[data-n="${CSS.escape(n)}"]`); if(el&&(HZ.tag[n]||0)===vor) el.innerHTML=hzInhalt(n);
}
function hzInhalt(n){
  const vor=HZ.tag[n]||0, d=HZ.da.get(n+'|'+vor), q=hzQuelle(n), wahl=`<span class="vl-arten">${['Heute','Gestern'].map((t,i)=>`<button aria-pressed="${i===vor}" onclick="hzWahl('${n}',${i})">${t}</button>`).join('')}</span>`;
  const kopf=t=>`<div class="hz-k"><span><b>Heizzeiten</b><small>${t}</small></span>${wahl}</div>`;
  if(!d) return kopf('Wird geladen …')+'<div class="hz-b"></div>';
  if(d.fehler) return kopf('Nicht geladen');
  const bis=Math.min(d.ende,Date.now()/1000), L=d.ende-d.von, X=t=>((t-d.von)/L*1000).toFixed(1), a=hzAuswerten(d.p,d.von,bis);
  if(!a.st.length) return kopf(vor?'Von gestern gibt es keine Aufzeichnung':'Die Aufzeichnung beginnt gerade');
  const mal=a.z.map(z=>`${vlU(z[0])} bis ${bis-z[1]<60&&!vor?'jetzt':vlU(z[1])}`), text=a.min>=5?`${hzDauer(a.min)} geheizt`:'Nicht geheizt';
  // Wo nichts gemessen wurde, bleibt die Bahn leer statt "aus" vorzutäuschen
  const balken=a.st.map(x=>`<rect class="hz-m" x="${X(x[0])}" y="38" width="${(X(x[1])-X(x[0])).toFixed(1)}" height="2"></rect>${x[2]>=HZ_AB?(h=>`<rect class="hz-h" x="${X(x[0])}" y="${(40-h).toFixed(1)}" width="${Math.max(3,X(x[1])-X(x[0])).toFixed(1)}" height="${h.toFixed(1)}"></rect>`)(10+30*Math.min(100,x[2])/100):''}`).join('');
  return kopf(text)+`<div class="hz-b"><svg viewBox="0 0 1000 40" preserveAspectRatio="none" role="img" aria-label="${text}${mal.length?': '+mal.join(', '):''}">${[250,500,750].map(x=>`<line x1="${x}" x2="${x}" y1="0" y2="40"></line>`).join('')}${balken}${vor?'':`<line class="hz-j" x1="${X(bis)}" x2="${X(bis)}" y1="0" y2="40"></line>`}</svg></div>
    <div class="hz-u" aria-hidden="true">${[0,6,12,18,24].map(x=>`<span style="left:${x/.24}%">${x===24?'24 Uhr':x}</span>`).join('')}</div>${mal.length?`<p class="hz-z">${mal.map(x=>`<span>${x}</span>`).join('')}</p>`:''}${q?.relais?'':'<small>Je höher der Balken, desto weiter war das Ventil offen</small>'}`;
}
function hzWahl(n,i){ HZ.tag[n]=i; const el=app.querySelector(`.hz[data-n="${CSS.escape(n)}"]`); if(el) el.innerHTML=hzInhalt(n); hzLaden(n,i); }
FHEM.on('geraet.karte',(n,typ)=>{ if(typ!=='thermostat'||!vlDa()||!hzQuelle(n)) return ''; setTimeout(()=>hzLaden(n,HZ.tag[n]||0)); return `<div class="hz" data-n="${VE(n)}">${hzInhalt(n)}</div>`; });
// In der Liste der Heizungen genügt die Dauer von heute
let _hzListe=0;
async function hzListe(){
  if(Date.now()-_hzListe<300000) return; _hzListe=Date.now(); const N=[...new Set(dashListen().heizung.map(id=>isSensorDupId(id)?realNameFromDupId(id):id))].map(n=>[n,hzQuelle(n)]).filter(x=>x[1]); if(!N.length) return;
  const [von,ende]=hzTag(0); try{ const D=await vlHolen(N.map(([,q])=>q.g+'-'+q.k),von); N.forEach(([n],i)=>HZ.da.set(n+'|0',{z:Date.now(),von,ende,p:D[i]})); }catch{ return; }
  if(S.screen==='dash'){ const y=scrollY; renderDash(); scrollTo(0,y); }
}
FHEM.on('geraet.zeile',(n,typ)=>{ if(typ!=='thermostat'||!vlDa()||!hzQuelle(n)) return; hzListe(); const d=HZ.da.get(n+'|0'); if(!d||d.von!==hzTag(0)[0]) return; const m=hzAuswerten(d.p,d.von,Math.min(d.ende,Date.now()/1000)).min; return m>=5?`Heute ${hzDauer(m)} geheizt`:undefined; });
const hzStil=document.createElement('style'); hzStil.textContent='.hz{display:grid;gap:8px;width:100%;margin-top:14px;padding:14px;box-sizing:border-box;border-radius:18px;background:var(--leise)}.hz-k{display:flex;align-items:center;justify-content:space-between;gap:10px}.hz-k>:first-child{min-width:0}.hz .vl-arten{flex:none;gap:4px}.hz .vl-arten button{padding:0 11px}.hz-k b{display:block;font-size:15px}.hz small{color:var(--t2);font-size:13.5px;line-height:1.35}.hz-b{height:44px}.hz-b svg{display:block;width:100%;height:100%;overflow:visible}.hz-b line{stroke:var(--br);stroke-width:1;vector-effect:non-scaling-stroke}.hz-b .hz-j{stroke:var(--t1);stroke-width:2}.hz-m{fill:var(--t2);opacity:.45}.hz-m,.hz-h{shape-rendering:crispEdges}.hz-h{fill:var(--heiz)}.hz-u{position:relative;height:16px;color:var(--t2);font-size:12px;margin-top:-4px}.hz-u span{position:absolute;transform:translateX(-50%)}.hz-u span:first-child{transform:none}.hz-u span:last-child{transform:translateX(-100%);white-space:nowrap}.hz-z{display:flex;flex-wrap:wrap;gap:4px 14px;margin:0;font-size:14px;font-variant-numeric:tabular-nums}'; document.head.appendChild(hzStil);

// Gefundene Protokolle nicht übersehen lassen
FHEM.on('start.hinweis',()=>{ if(!S.adminMode||VLS.stand?.wie!=='wahl'||VLS.spaeter) return; const n=new Set(VLS.stand.bestand.flatMap(x=>x.g)).size;
  return `<div class="ga-hinweis"><div><b>Alte Messwerte gefunden</b><span>FHEM hat für ${n} ${n===1?'Gerät':'Geräte'} schon mitgeschrieben. Welche sollen als Kurve erscheinen?</span></div><div class="ga-reihe"><button class="ga-hell" onclick="VLS.g='';goScreen('verlauf');scrollTo(0,0)">Auswählen</button><button class="ga-leer" onclick="VLS.spaeter=true;renderDash()">Später</button></div></div>`; });
FHEM.on('sensor.kurve',n=>{ if(!vlDa()||innerWidth<360) return; const r=vlReihen().find(x=>x.g===n&&x.art==='temp'); if(!r) return; vlFunken(); return vlFunke(r,60,28); });
Object.assign(window,{hzWahl,VLS,vlOeffnen,vlZurueck,vlZeit,vlSchritt,vlDazu,vlStarten,vlWechsel,vlReihen,vlAnlegen,vlAbbruch,vlStandLaden,vlStandZeigen,vlHaken,vlAlle,vlLesen,vlOhne,vlNochmal,vlDaten,renderVerlauf});
let _vlBreite=innerWidth; addEventListener('resize',()=>{ if(innerWidth===_vlBreite) return; _vlBreite=innerWidth; if(S.screen==='verlauf') renderVerlauf(); else if(app.querySelector('.vl-karte')) renderVerwaltung(); });
// Selbst einrichten, neue Sensoren aufnehmen, Ablauf nach Updates erneuern
const _vlStart=setInterval(()=>{ if(['loading','setup'].includes(S.screen)||!S.allDevices.length) return; clearInterval(_vlStart); if(!S.adminMode) return;
  const da=new Set((vlDev(VL)?.Attributes?.reihen||'').split(' ').map(x=>x.split(':').slice(0,2).join(':'))), neu=vlAttr().some(x=>!da.has(x.split(':').slice(0,2).join(':')));
  if(neu||vlDa()&&(parseInt(vlDev(VL).Attributes?.verlaufVersion)||0)<+VL_VERSION) vlStarten().then(()=>{ if(S.screen==='dash') renderDash(); }); else if(vlDa()) vlStandLaden().then(()=>{ if(VLS.stand?.wie==='wahl'&&S.screen==='dash') renderDash(); }).catch(()=>{}); },2500);

FHEM.registerFunktion('verlauf',{
  async ausschalten(){ if(await gvDa('n.'+VL)){ await gaOk(`attr n.${VL} disable 1`); await fhemPost('save'); } },
  async einschalten(){ if(await gvDa('n.'+VL)){ await fhemPost(`deleteattr n.${VL} disable`); await fhemPost('save'); } },
  async entfernen(){
    await gaPerl(VL_ABBRUCH.replace(/\n/g,'')); const weg=confirm('Auch die aufgezeichneten Messwerte löschen? Mit „Abbrechen“ bleiben sie für später erhalten.');
    for(const n of ['n.'+VL,VL]) if(await gvDa(n)) await gaOk('delete '+n);
    if(weg) await gaPerl('{require File::Path;File::Path::remove_tree("./log/verlauf");delete $data{autodashVerlauf};""}'); await fhemPost('save');
  }
});
FHEM.on('fest',()=>/^(n\.)?(Verlauf)(\.|$)/); // Namen, die sich nicht ändern lassen

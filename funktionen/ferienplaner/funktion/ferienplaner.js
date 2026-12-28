// Funktion: Ferienplaner ("Zuhause" / "Verreist") für Rollläden & Heizung.
//
// Die Umschaltung läuft komplett in FHEM (notify n.Ferienplaner), auch wenn
// kein Dashboard offen ist. Dieses Modul legt die drei FHEM-Geräte auf
// Knopfdruck an und pflegt nur deren Attribute:
//   zeitraeume       "2026-12-23~2027-01-12~Zuhause~Weihnachtsferien,..."
//   heizung          "Ziel=weekprofile-Gerät,..." (Ziel: Ventil oder WeekdayTimer)
//   verreistVersatz  zufällige Verzögerung der Rollläden in Minuten
//   verreistTemp     Temperatur im Profil "Verreist"
// Zuhause:  normale Rollladen-Timer pausieren, "FerienTimer.*" gelten;
//           Heizung nutzt das weekprofile-Profil "Ferien".
// Verreist: normale Timer laufen mit Zufallsversatz weiter;
//           Heizung nutzt das Profil "Verreist", am letzten Tag "Ferien".
// MAX-Ventile bekommen jeden Wochentag im Voraus: Im Ventil steht für jeden Tag immer der Plan
// der nächsten sieben Tage. Ist ein Montag vorbei, kommt nachts der Plan für den nächsten.

const FERIEN_VERSION='5';
const FERIEN_DEV='Ferienplaner';
const FERIEN_TAGE=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
// So heißen die Betriebsarten in der Anzeige, in FHEM bleiben sie wie bisher
const FERIEN_NAME={Normal:'Normal',Zuhause:'Ferienplan',Verreist:'Verreist'};
const FERIEN_PROFILE={Zuhause:'Ferien',Verreist:'Verreist'};
// Quelle: Hessisches Kultusministerium, kultus.hessen.de (Stand Dezember 2026)
const FERIEN_HESSEN=[
  ['2026-12-23','2027-01-12','Weihnachtsferien'],['2027-03-22','2027-04-02','Osterferien'],
  ['2027-06-28','2027-08-06','Sommerferien'],['2027-10-04','2027-10-16','Herbstferien'],
  ['2027-12-23','2028-01-11','Weihnachtsferien'],['2028-04-03','2028-04-14','Osterferien'],
  ['2028-07-03','2028-08-11','Sommerferien'],['2028-10-09','2028-10-20','Herbstferien'],
  ['2028-12-27','2029-01-12','Weihnachtsferien'],['2029-03-29','2029-04-13','Osterferien'],
  ['2029-07-16','2029-08-24','Sommerferien'],['2029-10-15','2029-10-26','Herbstferien'],
  ['2029-12-24','2030-01-11','Weihnachtsferien'],['2030-04-08','2030-04-22','Osterferien'],
  ['2030-07-22','2030-08-30','Sommerferien']
];

// ── FHEM-Seite ───────────────────────────────────────────
// MAX-Ventile: Der Funk darf nur 1 % der Zeit senden, ein Plan für alle Ventile braucht eine Stunde und mehr.
// tage_<Ventil> hält je Wochentag (So bis Sa) fest, was dort stehen soll: N normal, Z Ferien, V verreist.
// Fehlende Tage gehen in Portionen raus, der heutige zuerst und mit der jetzigen Temperatur. offen_<Ventil>
// ("Versuche:fehlende Tage") bleibt, bis das Ventil alles bestätigt hat; geprüft wird alle 30 Minuten.
// Antwortet ein Ventil zweimal nicht, geht nur noch ein Tag als Probe raus. sicherung_<Ventil> nennt den
// normalen Plan und bleibt, bis er wieder vollständig im Ventil steht.
// $ende: Schaltzeit 23:55 mit gleicher Temperatur, sonst fallen manche MAX-Ventile abends auf 17°.
// Lesbar mit einfachen ";" notiert; ferienFhemBefehle() verdoppelt sie.
const FERIEN_PERL=String.raw`{
my $n="Ferienplaner";
if($NAME eq "global"){fhem("sleep 30 quiet".chr(59)." setreading $n pruefen jetzt");}
else{
my $q=$defs{$n};
my $neu=($EVENT=~/neu/)?1:0;
my $np=($neu||$EVENT=~/plan/)?1:0;
my $heute=POSIX::strftime("%Y-%m-%d",localtime);
my ($m,$h,$info)=("Normal","Normal","");
my @hinweis;
foreach my $e (split(",",AttrVal($n,"zeitraeume",""))){
my ($von,$bis,$x,$text)=split("~",$e);
next if(!defined($x)||$x!~/^(Zuhause|Verreist)$/||$heute lt $von||$heute gt $bis);
my $hx=($x eq "Verreist"&&$heute eq $bis)?"Zuhause":$x;
$h=$hx if($h ne "Verreist");
if($m ne "Verreist"){$m=$x;$info="$text bis $bis";}
}
my $gut=sub{my ($j)=@_;my $x=eval{JSON->new->decode($j)};return "" if(ref($x) ne "HASH");return (7==grep{ref($x->{$_}) eq "HASH"&&@{$x->{$_}{time}//[]}} keys %{$x})?$j:"";};
my $profil=sub{my ($wp,$p)=@_;return $gut->(CommandGet(undef,"$wp profile_data $p -1")//"");};
my $gleich=sub{my @x=map{my $o=eval{JSON->new->decode($_)};ref($o) eq "HASH"?join("/",map{my $d=$_;$d.join(",",map{sprintf("%.1f",$_)} @{$o->{$d}{temp}}).join(",",@{$o->{$d}{time}})} sort keys %{$o}):""} @_;return $x[0] ne ""&&$x[0] eq $x[1];};
my $aktiv=sub{my ($t,$wp)=@_;
return $gut->($defs{$t}{weekprofiles}{$wp}{PROFILE_JSON}//"") if(InternalVal($t,"TYPE","") eq "WeekdayTimer");
return "" if(grep{ReadingsVal($t,"weekprofile-$_-temp","") eq ""} ("0-Sat","1-Sun","2-Mon","3-Tue","4-Wed","5-Thu","6-Fri"));
return $gut->(JSON->new->encode(weekprofile_readDevProfile($t,"MAX",$wp)));};
my %z=map{split("=",$_,2)} grep{/=/} split(",",AttrVal($n,"heizung",""));
foreach my $t (sort keys %z){
my $wp=$z{$t};
if(!$defs{$t}||!$defs{$wp}){push @hinweis,"$t: Geraet fehlt";delete $z{$t};next;}
if($profil->($wp,"Ferien") eq ""){my $j=$aktiv->($t,$wp);if($j ne ""){CommandSet(undef,"$wp profile_data Ferien $j");}else{push @hinweis,"$t: jetziger Plan nicht lesbar, Ferienplan bitte im Editor anlegen";}}
if($profil->($wp,"Verreist") eq ""){my $g=sprintf("%.1f",AttrVal($n,"verreistTemp",17));CommandSet(undef,"$wp profile_data Verreist ".JSON->new->encode({map{$_=>{time=>["24:00"],temp=>[$g]}} ("Mon","Tue","Wed","Thu","Fri","Sat","Sun")}));}
}
my $ende=sub{my ($wp,$p)=@_;
my $x=eval{JSON->new->decode($profil->($wp,$p))};
return undef if(ref($x) ne "HASH");
my $c=0;
foreach my $d (values %{$x}){
my ($u,$g)=($d->{time},$d->{temp});
if(@{$u}>1&&$u->[-2]=~/^23:5[5-9]$/){if($g->[-1]!=$g->[-2]){$g->[-1]=$g->[-2];$c=1;}}
elsif(@{$u}<13){splice(@{$u},-1,1,"23:55","24:00");push @{$g},$g->[-1];$c=1;}
}
CommandSet(undef,"$wp profile_data $p ".JSON->new->encode($x)) if($c);
return $x;};
my @tag=("Sun","Mon","Tue","Wed","Thu","Fri","Sat");
my @lt=localtime;
my $jetzt=sprintf("%02d:%02d",$lt[2],$lt[1]);
my $text=sub{my ($d)=@_;return join(",",map{(sprintf("%.1f",$d->{temp}[$_]),$_<$#{$d->{time}}?($d->{time}[$_]=~s{\s}{}gr):())} (0..$#{$d->{time}}));};
my $wartet=sub{my ($t)=@_;my $l=$defs{$t}{IODev};$l=ref($l) eq "HASH"?$l->{sendQueue}:undef;return ref($l) eq "ARRAY"?scalar(grep{($_->{dst}//"") eq ($defs{$t}{addr}//"-")&&($_->{cmd}//"") eq "ConfigWeekProfile"} @{$l}):0;};
my $fehlt=sub{my ($t,$x)=@_;
my $a=weekprofile_readDevProfile($t,"MAX",$n);
return grep{ref($a) ne "HASH"||$text->($a->{$_}) ne $text->($x->{$_})} map{$tag[($lt[6]+$_)%7]} (0..6);};
my $max=sub{return InternalVal($_[0],"TYPE","") eq "MAX";};
my @art=map{
my $t=POSIX::strftime("%Y-%m-%d",localtime(POSIX::mktime(0,0,12,$lt[3]+$_,$lt[4],$lt[5],0,0,-1)));
my $r="N";
foreach my $e (split(",",AttrVal($n,"zeitraeume",""))){
my ($von,$bis,$x)=split("~",$e);
next if(!defined($x)||$x!~/^(Zuhause|Verreist)$/||$t lt $von||$t gt $bis);
$r=($x eq "Verreist"&&$t ne $bis)?"V":"Z" if($r ne "V");
}
$r} (0..6);
my %wt=map{$tag[($lt[6]+$_)%7]=>$art[$_]} (0..6);
my $soll=join("",map{$wt{$_}} @tag);
my $sichern=sub{my ($t,$wp)=@_;
return 1 if(ReadingsVal($n,"sicherung_$t","") ne "");
my $s="Sicherung.$t";
my $j=$aktiv->($t,$wp);
$j=$profil->($wp,$s) if($profil->($wp,$s) ne ""&&($j eq ""||!$max->($t)&&grep{my $v=$profil->($wp,$_);$v ne ""&&$gleich->($v,$j)} ("Ferien","Verreist")));
if($j eq ""||CommandSet(undef,"$wp profile_data $s $j")||$profil->($wp,$s) eq ""){push @hinweis,"$t: Normalplan nicht lesbar, nicht umgeschaltet";return 0;}
readingsSingleUpdate($q,"sicherung_$t","$wp:$s",0);
return 1;};
my @w=grep{InternalVal($_,"TYPE","") eq "WeekdayTimer"} sort keys %defs;
my @f=grep{/^FerienTimer\./} @w;
my @r=grep{!/^FerienTimer\./&&InternalVal($_,"DEF","")!~/weekprofile/&&InternalVal($_,"DEVICE","")=~/rollo|jalousie|shutter|blind|rolladen|rollladen/i} @w;
my $d="RolloRunterSonnenuntergang";
my $wechsel=0;
if($m ne ReadingsVal($n,"rollomodus","Normal")||$neu){
$wechsel=1;
foreach my $t (split(",",ReadingsVal($n,"pausiert",""))){CommandAttr(undef,"$t disable 0") if($defs{$t});}
foreach my $t (split(",",ReadingsVal($n,"versetzt",""))){CommandAttr(undef,"$t commandTemplate ".ReadingsVal($n,"vorlage_$t",'set $NAME $EVENT')) if($defs{$t});delete $q->{READINGS}{"vorlage_$t"};}
CommandDeleteAttr(undef,"$d wait") if($defs{$d}&&ReadingsVal($n,"abendversatz",0));
my (@p,@v);
my $abend=0;
if($m eq "Zuhause"&&@f){
@p=grep{!AttrVal($_,"disable",0)} @r;
foreach my $t (@p){CommandAttr(undef,"$t disable 1");}
}
foreach my $t (@f){my $soll=($m eq "Zuhause")?0:1;CommandAttr(undef,"$t disable $soll") if(AttrVal($t,"disable",0) ne $soll);}
my $sek=int(60*AttrVal($n,"verreistVersatz",20));
if($m eq "Verreist"&&$sek>0){
foreach my $t (grep{!AttrVal($_,"disable",0)&&InternalVal($_,"COMMAND","") eq ""} @r){
my $c=AttrVal($t,"commandTemplate",'set $NAME $EVENT');
next if($c=~/["{}]/);
readingsSingleUpdate($q,"vorlage_$t",$c,0);
CommandAttr(undef,$t.' commandTemplate {fhem("sleep ".int(rand('.$sek.'))." quiet".chr(59)." '.$c.'")}');
push @v,$t;
}
if($defs{$d}&&AttrVal($d,"wait","") eq ""){CommandAttr(undef,"$d wait rand($sek)");$abend=1;}
}
readingsSingleUpdate($q,"pausiert",join(",",@p),0);
readingsSingleUpdate($q,"versetzt",join(",",@v),0);
readingsSingleUpdate($q,"abendversatz",$abend,0);
readingsSingleUpdate($q,"rollomodus",$m,1);
}
if($h ne ReadingsVal($n,"heizmodus","Normal")||$neu){
$wechsel=1;
foreach my $t (grep{!$max->($_)} map{/^sicherung_(.+)$/?$1:()} keys %{$q->{READINGS}}){
next if($h ne "Normal"&&defined($z{$t}));
my ($wp,$p)=split(":",ReadingsVal($n,"sicherung_$t",""),2);
if($defs{$t}&&$defs{$wp}){
my $err=($profil->($wp,$p) eq "")?"Sicherung fehlt":CommandSet(undef,"$wp send_to_device $p $t");
if($err){push @hinweis,"$t: Normalplan nicht wiederhergestellt ($err)";next;}
}
delete $q->{READINGS}{"sicherung_$t"};
}
if($h ne "Normal"){
my $p=($h eq "Verreist")?"Verreist":"Ferien";
foreach my $t (grep{!$max->($_)} sort keys %z){
my $wp=$z{$t};
if($profil->($wp,$p) eq ""){push @hinweis,"$t: Profil $p fehlt";next;}
next if(!$sichern->($t,$wp));
my $err=CommandSet(undef,"$wp send_to_device $p $t");
push @hinweis,"$t: $err" if($err);
}
}
readingsSingleUpdate($q,"heizmodus",$h,1);
}
my (%funk,%fe,%probe,%eilt);
foreach my $t (map{/^(?:offen|tage)_(.+)$/?$1:()} keys %{$q->{READINGS}}){
if(!$max->($t)){delete $q->{READINGS}{"offen_$t"};delete $q->{READINGS}{"tage_$t"};next;}
my $o=ReadingsVal($n,"offen_$t","");
next if($o!~/^([^:]+):(.+):\d+$/);
my ($wp,$p)=($1,$2);
readingsSingleUpdate($q,"sicherung_$t","$wp:$p",0) if($p=~/^Sicherung\./&&ReadingsVal($n,"sicherung_$t","") eq ""&&$defs{$wp}&&$profil->($wp,$p) ne "");
readingsSingleUpdate($q,"offen_$t","0:9",0);
}
my %alle=map{$_=>1} grep{$max->($_)} (keys %z,map{/^(?:sicherung|offen|tage)_(.+)$/?$1:()} keys %{$q->{READINGS}});
foreach my $t (sort keys %alle){
my $s=defined($z{$t})?$soll:"NNNNNNN";
if($s eq "NNNNNNN"&&ReadingsVal($n,"sicherung_$t","") eq ""){delete $q->{READINGS}{"offen_$t"};delete $q->{READINGS}{"tage_$t"};next;}
next if(!$sichern->($t,$z{$t}//""));
my ($sw,$sp)=split(":",ReadingsVal($n,"sicherung_$t",""),2);
my %p;
$p{N}=$ende->($sw,$sp) if($s=~/N/);
$p{Z}=$ende->($z{$t},"Ferien") if($s=~/Z/);
$p{V}=$ende->($z{$t},"Verreist") if($s=~/V/);
if(grep{!$p{$_}} keys %p){push @hinweis,"$t: Heizplan fehlt, nicht umgeschaltet";next;}
my $x={map{$tag[$_]=>$p{substr($s,$_,1)}{$tag[$_]}} (0..6)};
my @f=$fehlt->($t,$x);
my $anders=($np||ReadingsVal($n,"tage_$t","") ne $s)?1:0;
readingsSingleUpdate($q,"tage_$t",$s,0) if(ReadingsVal($n,"tage_$t","") ne $s);
if(!@f&&!$neu){
delete $q->{READINGS}{"offen_$t"};
if($s eq "NNNNNNN"){delete $q->{READINGS}{"sicherung_$t"};delete $q->{READINGS}{"tage_$t"};}
next;
}
my ($zahl,$alt)=split(":",ReadingsVal($n,"offen_$t","0:9"));
if($anders){$zahl=0;$eilt{$t}=1;}
elsif($wartet->($t)){next;}
else{$zahl=(@f<($alt//9))?0:$zahl+1;}
push @hinweis,"$t: Heizplan nicht bestaetigt, bitte Batterie und Funk pruefen" if($zahl>=8);
readingsSingleUpdate($q,"offen_$t","$zahl:".scalar(@f),0);
$funk{$t}=$x;$fe{$t}={map{$_=>1} @f};$probe{$t}=1 if($zahl>=2);
}
if(%funk){
my $weg=sub{return ReadingsVal("Heizabsenkung","s_$_[0]","")=~/^(ab|gesendet)/||ReadingsVal("Heizkomfort","k_$_[0]","") ne "";};
foreach my $t (keys %funk){
my $l=$defs{$t}{IODev};$l=ref($l) eq "HASH"?$l->{sendQueue}:undef;
my $was=($fe{$t}{$tag[$lt[6]]}&&!$weg->($t))?qr/^(ConfigWeekProfile|SetTemperature)$/:qr/^ConfigWeekProfile$/;
if(ref($l) eq "ARRAY"&&@{$l}>1){my $e=shift @{$l};@{$l}=($e,grep{!(($_->{dst}//"") eq ($defs{$t}{addr}//"-")&&!$_->{sent}&&($_->{cmd}//"")=~$was)} @{$l});}
}
my $grenze=($EVENT=~/alles/)?999:%eilt?21:14;
my %hat;
foreach my $i (0..6){
my $d=$tag[($lt[6]+$i)%7];
foreach my $t (sort keys %funk){
my $x=$funk{$t};
my $los=($fe{$t}{$d}&&$grenze>0&&!($probe{$t}&&$hat{$t}))?1:0;
if($los){CommandSet(undef,"$t weekProfile $d ".$text->($x->{$d}));$grenze--;$hat{$t}=1;}
next if($i||(!$los&&!$neu)||ReadingsVal($t,"mode","") ne "auto"||$weg->($t));
my ($k)=grep{$jetzt lt sprintf("%05s",$x->{$d}{time}[$_])} (0..$#{$x->{$d}{time}});
my $g=sprintf("%.1f",$x->{$d}{temp}[$k//-1]);
if($los||$g!=ReadingsNum($t,"desiredTemperature",0)){CommandSet(undef,"$t desiredTemperature auto $g");$grenze--;}
}
}
}
fhem("sleep 1800 ferienfunk quiet".chr(59)." setreading $n pruefen jetzt") if(grep{/^offen_/} keys %{$q->{READINGS}});
if($wechsel||join(" | ",@hinweis) ne ReadingsVal($n,"hinweis","")){
readingsSingleUpdate($q,"hinweis",join(" | ",@hinweis),1);
readingsSingleUpdate($q,"zeitraum",$info,1);
CommandSet(undef,"$n $m");
Log3($n,3,"$n: Rolllaeden $m, Heizung $h".(@hinweis?" - ".join(" | ",@hinweis):""));
CommandSave(undef,undef);
}
}
}`;
function ferienFhemBefehle(){
  const code=FERIEN_PERL.replace(/\n/g,'').replace(/;/g,';;');
  return [
    `defmod ${FERIEN_DEV} dummy`,
    `attr ${FERIEN_DEV} userattr zeitraeume heizung verreistVersatz verreistTemp ferienVersion`,
    `attr ${FERIEN_DEV} room Ereignisse`,
    `attr ${FERIEN_DEV} alias Ferienplaner (wird vom Dashboard verwaltet)`,
    `defmod n.${FERIEN_DEV} notify global:INITIALIZED|${FERIEN_DEV}:pruefen:.* ${code}`,
    `attr n.${FERIEN_DEV} room Ereignisse`,
    `defmod ${FERIEN_DEV}.Taeglich at *00:01:00 setreading ${FERIEN_DEV} pruefen jetzt`,
    `attr ${FERIEN_DEV}.Taeglich room Ereignisse`,
    `attr ${FERIEN_DEV} ferienVersion ${FERIEN_VERSION}`
  ];
}
// Wie fhemPost, wertet aber auch FHEMs Fehlertext aus (HTTP-Status ist immer 200)
async function ferienCmd(cmd){
  const out=(await fhemPost(cmd)||'').trim();
  if(out && !/^Wrote configuration/i.test(out)) throw new Error(out.slice(0,200));
}
async function ferienEinrichten(){
  const btn=$('ferien-setup-btn'); if(btn){ btn.disabled=true; btn.textContent='Wird eingerichtet …'; }
  try{
    // Vorgängerversion (v53) abschalten, damit nicht zwei Automatiken umschalten
    for(const n of ['n.Ferien.Heizung','Ferienmodus.Auto','Ferienmodus.Start','Ferienmodus.Ende','Ferienmodus']){
      if(ferienDevice(n)) await ferienCmd('delete '+n);
    }
    for(const c of ferienFhemBefehle()) await ferienCmd(c);
    const d=await fhemJson('jsonlist2 '+FERIEN_DEV);
    if(!(d.Results||[]).length) throw new Error('Gerät wurde nicht angelegt');
    if(d.Results[0].Attributes?.verreistVersatz===undefined) await ferienCmd(`attr ${FERIEN_DEV} verreistVersatz 20`);
    if(d.Results[0].Attributes?.verreistTemp===undefined) await ferienCmd(`attr ${FERIEN_DEV} verreistTemp 17`);
    await ferienCmd('save');
    const all=await fhemJson('jsonlist2');
    S.allDevices=(all.Results||[]).filter(x=>!EXCLUDED_TYPES.includes(x.Internals?.TYPE||''));
    // Laufende Ferien gleich noch einmal ans Ventil schicken, damit der Plan jetzt gilt
    if((ferienReading('heizmodus')||'Normal')!=='Normal') await ferienPruefen(true);
    showToast('Ferienplaner ist eingerichtet');
  }catch(e){ showToast('Einrichten fehlgeschlagen: '+e.message,true); }
  renderFerienmodusScreen();
}

// ── Zugriff auf den Zustand ──────────────────────────────
function ferienDevice(name){ return S.allDevices.find(d=>d.Internals?.NAME===(name||FERIEN_DEV)); }
function ferienAttr(k){ return ferienDevice()?.Attributes?.[k]||''; }
function ferienReading(k){ return ferienDevice()?.Readings?.[k]?.Value||''; }
function ferienInstalliert(){ return !!ferienDevice() && !!ferienDevice('n.'+FERIEN_DEV); }
function ferienAktuell(){ return ferienInstalliert() && ferienAttr('ferienVersion')===FERIEN_VERSION; }
// Läuft in FHEM noch der Ablauf einer älteren Version? (nie eine neuere zurückstufen)
function ferienVeraltet(){ return ferienInstalliert() && (parseInt(ferienAttr('ferienVersion'))||0)<+FERIEN_VERSION; }
// Neuen Ablauf nach FHEM bringen; die Zeiträume und Zuordnungen bleiben
let _ferienNeu=null;
function ferienNachziehen(){
  return _ferienNeu??=(async()=>{
    for(const c of ferienFhemBefehle()) await ferienCmd(c);
    await ferienCmd('save');
    const d=ferienDevice(); if(d) (d.Attributes??={}).ferienVersion=FERIEN_VERSION;
  })().finally(()=>{ _ferienNeu=null; });
}
function ferienModus(){ return ferienReading('rollomodus')||'Normal'; }
function ferienHeute(){ const h=new Date(); return h.getFullYear()+'-'+String(h.getMonth()+1).padStart(2,'0')+'-'+String(h.getDate()).padStart(2,'0'); }
function ferienDatum(iso,kurz){
  const [y,m,d]=iso.split('-').map(Number);
  return new Date(y,m-1,d).toLocaleDateString('de-DE', kurz?{day:'2-digit',month:'2-digit'}:{day:'numeric',month:'long'});
}
function ferienTageBis(iso){
  const p=s=>{ const [y,m,d]=s.split('-').map(Number); return Date.UTC(y,m-1,d); };
  return Math.round((p(iso)-p(ferienHeute()))/86400000);
}
function ferienGespeichert(){
  return ferienAttr('zeitraeume').split(',').filter(Boolean).map(e=>{
    const [von,bis,modus,name]=e.split('~'); return {von,bis,modus,name:name||'Zeitraum'};
  }).filter(e=>e.von&&e.bis&&e.modus);
}
// Offizielle Ferien (nächste vier) + eigene Zeiträume, nach Beginn sortiert
function ferienListe(){
  const heute=ferienHeute(), stored=ferienGespeichert();
  const istOffiziell=e=>FERIEN_HESSEN.some(([v,b,n])=>v===e.von&&b===e.bis&&n===e.name);
  const off=FERIEN_HESSEN.filter(([,b])=>b>=heute).slice(0,4).map(([von,bis,name])=>{
    const s=stored.find(e=>e.von===von&&e.bis===bis&&e.name===name);
    return {von,bis,name,modus:s?s.modus:'Normal',eigen:false};
  });
  const own=stored.filter(e=>!istOffiziell(e)&&e.bis>=heute).map(e=>({...e,eigen:true}));
  return [...off,...own].sort((a,b)=>a.von<b.von?-1:a.von>b.von?1:(a.eigen?-1:1));
}
function ferienHeizung(){
  const out={};
  ferienAttr('heizung').split(',').filter(Boolean).forEach(p=>{ const i=p.indexOf('='); if(i>0) out[p.slice(0,i)]=p.slice(i+1); });
  return out;
}
async function ferienSetAttr(k,v){
  const d=ferienDevice(); if(!d) return;
  await ferienCmd(v===''?`deleteattr ${FERIEN_DEV} ${k}`:`attr ${FERIEN_DEV} ${k} ${v}`);
  if(!d.Attributes) d.Attributes={};
  if(v==='') delete d.Attributes[k]; else d.Attributes[k]=String(v);
}
// FHEM neu entscheiden lassen. neu=true: auch bei gleichem Modus alles neu anwenden
async function ferienPruefen(neu){
  if(ferienVeraltet()) await ferienNachziehen();
  await ferienCmd(`setreading ${FERIEN_DEV} pruefen ${neu===true?'neu':neu||'jetzt'}`);
  await ferienCmd('save');
  const [a,b]=await Promise.all([fhemJson('jsonlist2 '+FERIEN_DEV),fhemJson('jsonlist2 TYPE=WeekdayTimer').catch(()=>({}))]);
  for(const f of [...(a.Results||[]),...(b.Results||[])]){
    const i=S.allDevices.findIndex(d=>d.Internals?.NAME===f.Internals?.NAME);
    if(i>=0) S.allDevices[i]=f; else S.allDevices.push(f);
  }
}
// Führt eine Änderung aus, meldet Fehler und zeichnet den aktuellen Screen neu
async function ferienAktion(fn,okText){
  try{ await fn(); if(okText) showToast(okText); }
  catch(e){ showToast('Nicht gespeichert: '+e.message,true); }
  if(['ferienmodus','ferienheizung','shuttertimers','verwaltung','automatik'].includes(S.screen)){ const y=scrollY; render(); scrollTo(0,y); }
}

// ── Zeiträume ────────────────────────────────────────────
async function ferienSpeichereListe(list){
  const heute=ferienHeute();
  const v=list.filter(e=>e.bis>=heute&&(e.eigen||e.modus!=='Normal')).map(e=>[e.von,e.bis,e.modus,e.name].join('~')).join(',');
  await ferienSetAttr('zeitraeume',v);
  await ferienPruefen(false);
}
function setFerienModus(i,modus){
  const list=ferienListe(); if(!list[i]) return;
  list[i].modus=modus;
  return ferienAktion(()=>ferienSpeichereListe(list),`${list[i].name}: ${FERIEN_NAME[modus]}`);
}
function deleteFerienZeitraum(i){
  const list=ferienListe(); if(!list[i]||!list[i].eigen) return;
  if(!confirm('Zeitraum „'+list[i].name+'" löschen?')) return;
  list.splice(i,1);
  return ferienAktion(()=>ferienSpeichereListe(list),'Zeitraum gelöscht');
}
function toggleFerienForm(){ S.ferienForm=!S.ferienForm; renderFerienmodusScreen(); }
function addFerienZeitraum(){
  const von=$('ferien-von').value, bis=$('ferien-bis').value, modus=$('ferien-modus').value;
  const name=($('ferien-name').value.replace(/[^\p{L}\p{N} .\-]/gu,'').trim()||'Eigener Zeitraum').slice(0,40);
  if(!von||!bis){ showToast('Bitte Beginn und Ende angeben',true); return; }
  if(bis<von){ showToast('Das Ende liegt vor dem Beginn',true); return; }
  if(bis<ferienHeute()){ showToast('Der Zeitraum ist schon vorbei',true); return; }
  S.ferienForm=false;
  return ferienAktion(()=>ferienSpeichereListe([...ferienListe(),{von,bis,modus,name,eigen:true}]),'Zeitraum gespeichert');
}

// ── Rollläden: Ferien-Zeitpläne ──────────────────────────
function isFerienTimer(d){ return /^FerienTimer\./.test(d.Internals?.NAME||''); }
function ferienTimers(){ return shutterWeekdayTimers().filter(isFerienTimer); }
async function createFerienTimer(target,segDef){
  const label=target.replace(/^Rollo\.?/i,'').replace(/[^A-Za-z0-9]/g,'')||'Rollo';
  let name='FerienTimer.'+label, i=1;
  while(ferienDevice(name)) name='FerienTimer.'+label+(++i);
  await ferienCmd(`define ${name} WeekdayTimer ${target} ${segDef}`);
  await ferienCmd(`attr ${name} disable 1`);
  await ferienCmd(`attr ${name} commandTemplate set $NAME  $EVENT`);
  await ferienCmd(`attr ${name} room Ereignisse`);
  S.allDevices.push({Internals:{NAME:name,TYPE:'WeekdayTimer',DEF:target+' '+segDef},Attributes:{disable:'1'},Readings:{}});
}
// g=null: nur die derzeit eingeschalteten Zeitpläne aus allen Profilen
function ferienAktiveNormalTimer(){
  const pausiert=new Set(ferienReading('pausiert').split(','));
  return Object.values(shutterTimerGroups()).flat().filter(d=>d.Attributes?.disable!=='1'||pausiert.has(d.Internals.NAME));
}
function ferienAusProfil(g){
  const src=g?(shutterTimerGroups()[g]||[]):ferienAktiveNormalTimer();
  return ferienAktion(async()=>{
    for(const d of src){
      const def=d.Internals.DEF.trim(), t=def.split(/\s+/)[0];
      await createFerienTimer(t,def.slice(t.length).trim());
    }
    await ferienPruefen(ferienModus()==='Zuhause');
  },'Übernommen – jetzt die Zeiten anpassen');
}
function openFerienRolloPicker(){
  const used=new Set(ferienTimers().map(d=>parseWeekdayTimerDef(d.Internals.DEF).target));
  const list=candidateShutterTargets().filter(n=>!used.has(n)&&ferienDevice(n)?.Internals?.TYPE!=='WeekdayTimer');
  const ov=document.createElement('div');
  ov.id='ferien-rollo-overlay';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:200;display:flex;align-items:flex-end;justify-content:center';
  ov.onclick=e=>{ if(e.target===ov) ov.remove(); };
  ov.innerHTML=`<div style="background:var(--s);border-radius:var(--rx) var(--rx) 0 0;padding:1.25rem 1.25rem 2rem;width:100%;max-width:480px;max-height:70vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.875rem"><span style="font-size:15px;font-weight:600">Rollladen zum Ferienplan hinzufügen</span>
    <div class="icon-btn" onclick="$('ferien-rollo-overlay').remove()"><i class="ti ti-x" aria-hidden="true"></i></div></div>
    ${list.map(n=>`<div class="assign-row" style="cursor:pointer;margin-bottom:.5rem" onclick="pickFerienRollo('${escapeHtml(n)}')"><div style="font-size:14px">${escapeHtml(ferienDevice(n)?.Attributes?.alias||n)}</div></div>`).join('')||'<p class="hint">Alle Rollläden haben schon einen Ferienplan.</p>'}
  </div>`;
  document.body.appendChild(ov);
}
function pickFerienRollo(target){
  $('ferien-rollo-overlay')?.remove();
  return ferienAktion(async()=>{ await createFerienTimer(target,'de 1234560|09:00|Hoch'); await ferienPruefen(ferienModus()==='Zuhause'); },'Hinzugefügt');
}
function setZeitplanAnsicht(p){ S.timerPlan=p; if(S.screen==='shuttertimers') renderShutterTimersScreen(); else goScreen('shuttertimers'); }
function setZeitplanTag(t){ S.timerTag=t; renderShutterTimersScreen(); }

// Umschalter Normal | Ferien für den Kopf der Rolladensteuerung
function ferienUmschalterHtml(){
  if(!ferienInstalliert()) return '';
  const f=S.timerPlan==='ferien', m=ferienModus();
  const seg=(id,label,on)=>`<button type="button" aria-pressed="${on}" onclick="setZeitplanAnsicht('${id}')" style="height:44px;border:0;border-radius:9px;font:600 14px var(--font);cursor:pointer;color:var(--t1);background:${on?'var(--s)':'transparent'}">${label}</button>`;
  const next=ferienListe().find(e=>e.modus==='Zuhause');
  const info=f?(m==='Zuhause'?'Ferienplan gilt gerade':next?`Gilt ab ${ferienDatum(next.von)}`:'Noch für keine Ferien ausgewählt')
    :(m==='Zuhause'&&ferienReading('pausiert')?'Normalplan pausiert':m==='Verreist'?'Läuft zeitversetzt (verreist)':'Normalplan gilt gerade');
  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;background:var(--s3);border-radius:12px;padding:4px;margin-bottom:.75rem">${seg('normal','Normal',!f)}${seg('ferien','Ferien',f)}</div>
  <div class="assign-row" style="cursor:pointer;justify-content:space-between;margin-bottom:1.25rem" onclick="goScreen('ferienmodus')">
    <div><div style="font-size:14px;font-weight:500">${info}</div><div style="font-size:12px;color:var(--t2)">Ferien auswählen im Ferienplaner</div></div>
    <i class="ti ti-chevron-right" style="color:var(--t3)" aria-hidden="true"></i></div>`;
}
// Balkenübersicht: wann ist welcher Rollladen offen (Achse 4–24 Uhr)
function zeitplanBalkenHtml(timers,marker){
  const tag=S.timerTag||'1';
  const min=t=>{ const m=/^(\d{1,2}):(\d{2})/.exec(t||''); return m?+m[1]*60+ +m[2]:null; };
  const pct=m=>Math.max(0,Math.min(100,(m-240)/12));
  const plan=d=>{
    const segs=parseWeekdayTimerDef(d.Internals.DEF).segs.filter(s=>s.weekdays.includes(tag));
    const z=a=>segs.filter(s=>s.action===a).map(s=>min(s.time)).filter(x=>x!==null).sort((x,y)=>x-y)[0]??null;
    return {auf:z('Hoch'),zu:z('Runter')};
  };
  const sm=/(\d{2}:\d{2}):\d{2}/.exec(sonnenuntergangCheckTimeText(sonnenuntergangCheckDevice())||'');
  const abend=sm?min(sm[1]):null;
  const hm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  const rows=timers.map(d=>{
    const target=parseWeekdayTimerDef(d.Internals.DEF).target, p=plan(d);
    const zu=p.zu!==null?p.zu:abend;
    const n=marker?marker(target):null, alt=n?plan(n).auf:null;
    const text=p.auf===null?(p.zu!==null?'zu '+hm(p.zu):'keine Fahrt'):hm(p.auf)+(zu!==null&&zu>p.auf?' bis '+hm(zu):'');
    return `<div style="margin-bottom:.8rem"><div style="display:flex;justify-content:space-between;gap:10px;font-size:13px;margin-bottom:5px"><span style="font-weight:500">${escapeHtml(ferienDevice(target)?.Attributes?.alias||target)}</span><span style="color:var(--t2);white-space:nowrap">${text}</span></div>
      <div style="position:relative;height:12px;border-radius:6px;background:var(--s3)">${p.auf!==null?`<div style="position:absolute;top:0;bottom:0;border-radius:6px;background:var(--a);left:${pct(p.auf)}%;right:${100-pct(zu!==null&&zu>p.auf?zu:1440)}%"></div>`:''}
      ${alt!==null?`<div style="position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--t1);left:${pct(alt)}%"></div>`:''}</div></div>`;
  }).join('');
  const chip=(t,l)=>`<div class="chip${tag===t?' on':''}" onclick="setZeitplanTag('${t}')">${l}</div>`;
  return `<div class="dev-card" style="margin:0 0 1rem">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.9rem"><div class="card-name">Rollläden offen</div><div style="display:flex;gap:6px">${chip('1','Montag')}${chip('6','Samstag')}</div></div>
    ${rows}
    <div style="position:relative;height:16px;font-size:11px;color:var(--t2)"><span style="position:absolute;left:0">4</span>${[8,12,16,20].map(x=>`<span style="position:absolute;left:${(x-4)*5}%;transform:translateX(-50%)">${x}</span>`).join('')}<span style="position:absolute;right:0">24 Uhr</span></div>
    ${marker?'<div style="font-size:12px;color:var(--t2);margin-top:.4rem">Der dunkle Strich zeigt die normale Zeit.</div>':''}
  </div>`;
}
function renderFerienZeitplan(){
  const timers=ferienTimers(), groups=shutterTimerGroups();
  // Vergleichszeit: bevorzugt ein eingeschalteter bzw. gerade pausierter Normal-Timer
  const pausiert=new Set(ferienReading('pausiert').split(','));
  const alle=Object.values(groups).flat();
  const aktiv=d=>d.Attributes?.disable!=='1'||pausiert.has(d.Internals.NAME);
  const marker=t=>{ const c=alle.filter(d=>parseWeekdayTimerDef(d.Internals.DEF).target===t); return c.find(aktiv)||c[0]||null; };
  const leer=`<div class="dev-card" style="margin:0 0 1rem"><div class="card-name">Noch kein Ferienplan</div>
    <p style="font-size:13px;color:var(--t2);line-height:1.5;margin:.5rem 0 .9rem">Übernimm vorhandene Zeitpläne als Vorlage und ändere danach nur die Zeiten. Ein ganzes Profil enthält auch die ausgeschalteten Zeitpläne, sie würden in den Ferien fahren.</p>
    ${ferienAktiveNormalTimer().length?`<button class="go-btn" onclick="ferienAusProfil(null)">Nur eingeschaltete übernehmen (${ferienAktiveNormalTimer().length})</button>`:''}
    ${Object.keys(groups).sort().map(g=>`<button class="back-btn" style="margin-bottom:.5rem" onclick="ferienAusProfil('${g}')">${g} komplett übernehmen (${groups[g].length})</button>`).join('')}</div>`;
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Rollladen-Zeiten</h1><div class="sub">Ferienplan</div></div>
    <div class="icon-btn" onclick="goScreen('zeitplaene')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    ${ferienUmschalterHtml()}
    ${timers.length?zeitplanBalkenHtml(timers,marker)+timers.map(d=>renderShutterTimerCard(d,true)).join(''):leer}
    <button class="back-btn" style="margin-top:.5rem" onclick="openFerienRolloPicker()">+ Rollladen hinzufügen</button>
    <p class="hint" style="margin-top:1rem">Mit „Ferienplan“ gelten nur diese Zeiten, alle normalen Rollladen-Zeitpläne pausieren. Das abendliche Schließen bei Sonnenuntergang läuft weiter.</p>
  </div>`;
}

// ── Heizung ──────────────────────────────────────────────
// Alle Ziele, die einen Wochenplan annehmen: MAX-Thermostate und die
// WeekdayTimer der virtuellen Ventile. ventil = Gerät für den Plan-Editor.
function ferienHeizZiele(){
  const cfg=ferienHeizung(), out=[];
  S.allDevices.forEach(d=>{
    const n=d.Internals?.NAME, def=d.Internals?.DEF||'';
    if(d.Internals?.TYPE==='MAX' && /thermostat/i.test(def)){
      let wp=cfg[n]||d.Attributes?.weekprofile;
      if(!wp||ferienDevice(wp)?.Internals?.TYPE!=='weekprofile') wp=weekprofileFor(n);
      out.push({ziel:n,ventil:n,wp,label:d.Attributes?.alias||n});
    }else if(d.Internals?.TYPE==='WeekdayTimer'){
      const m=/weekprofile:([^\s:]+)/.exec(def); if(!m) return;
      const v=def.trim().split(/\s+/)[0];
      out.push({ziel:n,ventil:v,wp:m[1],label:ferienDevice(v)?.Attributes?.alias||v});
    }
  });
  return out.sort((a,b)=>a.label.localeCompare(b.label,'de'));
}
function ferienKonstantProfil(temp){
  const o={}; FERIEN_TAGE.forEach(d=>{ o[d]={time:['24:00'],temp:[Number(temp).toFixed(1)]}; });
  return JSON.stringify(o);
}
function setFerienHeizZiel(i,on){
  const z=ferienHeizZiele()[i]; if(!z||!z.wp) return;
  return ferienAktion(async()=>{
    const cfg=ferienHeizung();
    if(on) cfg[z.ziel]=z.wp; else delete cfg[z.ziel];
    await ferienSetAttr('heizung',Object.entries(cfg).map(([k,v])=>k+'='+v).join(','));
    await ferienPruefen(ferienModus()!=='Normal');
  });
}
async function setFerienHeizWp(i,wp){
  const z=ferienHeizZiele()[i]; if(!z||!wp) return;
  if(!S.weekprofileMap) S.weekprofileMap={};
  S.weekprofileMap[z.ziel]=wp;
  await saveConfig();
  renderFerienHeizungScreen();
}
async function editFerienProfil(i){
  const z=ferienHeizZiele()[i]; if(!z) return;
  await openWeekProfile(z.ventil,{dev:z.wp,profile:'Ferien',back:'ferienheizung'});
}
// Aus dem Wochenplan-Editor nach dem Speichern: gilt das Profil gerade, neu senden
// Steht ein Plan (N normal, Z Ferien, V verreist) schon für einen der nächsten Tage in einem Ventil?
const ferienImVentil=b=>Object.entries(ferienDevice()?.Readings||{}).some(([k,v])=>k.startsWith('tage_')&&v.Value.includes(b));
async function ferienProfilGespeichert(profil){
  if(!ferienInstalliert()) return false;
  if(FERIEN_PROFILE[ferienReading('heizmodus')]===profil){ await ferienPruefen(true); return true; }
  if(ferienImVentil(profil==='Ferien'?'Z':profil==='Verreist'?'V':'N')) await ferienPruefen('plan');
  return false;
}
function setFerienTemp(v){
  return ferienAktion(async()=>{
    await ferienSetAttr('verreistTemp',v);
    for(const wp of new Set(Object.values(ferienHeizung()))) await ferienCmd(`set ${wp} profile_data Verreist ${ferienKonstantProfil(v)}`);
    await ferienPruefen(ferienReading('heizmodus')==='Verreist'||ferienImVentil('V')&&'plan');
  },'Gespeichert');
}
function setFerienVersatz(v){
  return ferienAktion(async()=>{ await ferienSetAttr('verreistVersatz',v); await ferienPruefen(ferienModus()==='Verreist'); },'Gespeichert');
}
function renderFerienHeizungScreen(){
  const cfg=ferienHeizung(), wps=allWeekprofileDevices();
  const rows=ferienHeizZiele().map((z,i)=>{
    const on=!!cfg[z.ziel];
    return `<div class="dev-card" style="margin:0 0 .75rem">
      <div class="toggle-wrap"><div><div class="card-name">${escapeHtml(z.label)}</div><div style="font-size:12px;color:var(--t2);margin-top:2px">${z.wp?escapeHtml(z.wp):'Kein Wochenprofil zugeordnet'}</div></div>
      ${z.wp?`<label class="toggle"><input type="checkbox" aria-label="${escapeHtml(z.label)}" ${on?'checked':''} onchange="setFerienHeizZiel(${i},this.checked)"><span class="toggle-slider"></span></label>`:''}</div>
      ${!z.wp?`<div class="url-row" style="margin:.7rem 0 0"><select onchange="setFerienHeizWp(${i},this.value)"><option value="">Wochenprofil wählen</option>${wps.map(w=>`<option>${escapeHtml(w)}</option>`).join('')}</select></div>`:''}
      ${on?`<button class="back-btn" style="margin-top:.8rem" onclick="editFerienProfil(${i})">Ferienplan bearbeiten</button>`:''}
    </div>`;
  }).join('');
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Heizung in den Ferien</h1><div class="sub">Welche Heizkörper machen mit</div></div>
    <div class="icon-btn" onclick="goScreen('ferienmodus')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">${rows||'<p class="hint">Keine Thermostate gefunden.</p>'}
    <p class="hint" style="margin-top:.5rem">Beim Einschalten wird der jetzige Plan als „Ferien" kopiert. Teilen sich mehrere Heizkörper ein Wochenprofil, teilen sie auch den Ferienplan.</p>
  </div>`;
}

// ── Hauptseite ───────────────────────────────────────────
function renderFerienmodusScreen(){
  const kopf=`<div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Ferien</h1><div class="sub">Schulferien Hessen</div></div>
    <div class="icon-btn" onclick="goScreen('automatik')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>`;
  if(!ferienAktuell()){
    const upd=ferienInstalliert();
    app.innerHTML=kopf+`<div class="room-editor"><div class="dev-card" style="margin:0">
      <div class="card-name">${upd?'Aktualisierung nötig':'Einmal einrichten'}</div>
      <p style="font-size:13px;color:var(--t2);line-height:1.5;margin:.6rem 0 1rem">${upd?'Die Automatik in FHEM stammt aus einer anderen Version. Deine Zeiträume bleiben erhalten.':'Legt in FHEM drei Geräte an: Ferienplaner, n.Ferienplaner und Ferienplaner.Taeglich. An deinen Zeitplänen ändert sich dadurch noch nichts.'}</p>
      <button class="go-btn" id="ferien-setup-btn" style="margin:0" onclick="ferienEinrichten()">${upd?'Aktualisieren':'In FHEM einrichten'}</button>
    </div></div>`;
    return;
  }
  const list=ferienListe(), hero=list[0], heiz=Object.keys(ferienHeizung()).length, ft=ferienTimers().length;
  const versatz=ferienAttr('verreistVersatz')||'20', temp=ferienAttr('verreistTemp')||'17', hinweis=ferienReading('hinweis');
  const zeit=e=>ferienDatum(e.von)+' bis '+ferienDatum(e.bis);
  const wann=e=>{ const t=ferienTageBis(e.von); return t<=0?'läuft':t===1?'ab morgen':`in ${t} Tagen`; };
  const heroSeg=m=>`<button type="button" aria-pressed="${hero.modus===m}" onclick="setFerienModus(0,'${m}')" style="height:44px;border:0;border-radius:9px;cursor:pointer;font:600 14px var(--font);${hero.modus===m?'background:#fff;color:#3A220C':'background:transparent;color:#fff'}">${FERIEN_NAME[m]}</button>`;
  const del=(e,i,c)=>e.eigen?`<span class="card-config-btn" style="${c||''}" onclick="deleteFerienZeitraum(${i})" title="Zeitraum löschen"><i class="ti ti-trash" aria-hidden="true"></i></span>`:'';
  const feld='width:100%;height:44px;padding:0 10px;border:0.5px solid var(--br2);border-radius:var(--rm);background:var(--s);color:var(--t1);font:14px var(--font)';
  const kv=(a,b)=>`<div style="color:var(--t2)">${a}</div><div>${b}</div>`;
  app.innerHTML=kopf+`<div class="room-editor">
  ${hinweis?`<div class="info-box warn"><i class="ti ti-alert-triangle" aria-hidden="true"></i><div>${escapeHtml(hinweis)}</div></div>`:''}
  <div style="background:var(--a2);color:#fff;border-radius:var(--rl);padding:1.1rem;margin-bottom:1.25rem">
    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:.9rem"><div><div style="font-size:18px;font-weight:600">${escapeHtml(hero.name)}</div><div style="font-size:14px;margin-top:3px">${zeit(hero)}</div></div>
    <div style="display:flex;align-items:flex-start;gap:8px"><span style="font-size:13px;font-weight:600;white-space:nowrap;background:rgba(0,0,0,.25);border-radius:9px;padding:4px 10px">${wann(hero)}</span>${del(hero,0,'color:#fff')}</div></div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;background:rgba(0,0,0,.25);border-radius:12px;padding:4px">${['Normal','Zuhause','Verreist'].map(heroSeg).join('')}</div>
  </div>
  <p class="section-label" style="padding:0">Danach</p>
  <div class="dev-card" style="margin:0 0 1.25rem;padding:.25rem 1.1rem">
    ${list.slice(1).map((e,k)=>`<div style="display:flex;align-items:center;gap:8px;min-height:60px;border-bottom:0.5px solid var(--br)"><div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:500">${escapeHtml(e.name)}</div><div style="font-size:12.5px;color:var(--t2);margin-top:2px">${zeit(e)}${e.von.slice(0,4)!==ferienHeute().slice(0,4)?' '+e.bis.slice(0,4):''}</div></div>
      <select aria-label="${escapeHtml(e.name)}" onchange="setFerienModus(${k+1},this.value)" style="${feld};width:auto">${['Normal','Zuhause','Verreist'].map(m=>`<option value="${m}" ${e.modus===m?'selected':''}>${FERIEN_NAME[m]}</option>`).join('')}</select>${del(e,k+1)}</div>`).join('')}
    <button type="button" onclick="toggleFerienForm()" style="border:0;background:none;min-height:50px;width:100%;text-align:left;color:var(--a);font:600 14px var(--font);cursor:pointer">${S.ferienForm?'Abbrechen':'+ Eigenen Zeitraum eintragen'}</button>
    ${S.ferienForm?`<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding-bottom:1rem;font-size:12px;color:var(--t2)">
      <label style="grid-column:1/-1">Name<input id="ferien-name" type="text" maxlength="40" placeholder="z. B. Skiurlaub" style="${feld}"></label>
      <label>Von<input id="ferien-von" type="date" min="${ferienHeute()}" style="${feld}"></label><label>Bis einschließlich<input id="ferien-bis" type="date" min="${ferienHeute()}" style="${feld}"></label>
      <label style="grid-column:1/-1">Modus<select id="ferien-modus" style="${feld}"><option>Verreist</option><option value="Zuhause">Ferienplan</option></select></label>
      <button class="go-btn" style="grid-column:1/-1;margin:0" onclick="addFerienZeitraum()">Speichern</button></div>`:''}
  </div>
  <p class="section-label" style="padding:0">Was die Auswahl bewirkt</p>
  <div class="dev-card" style="margin:0 0 .75rem"><div class="card-name">Ferienplan</div>
    <div style="display:grid;grid-template-columns:84px 1fr;gap:6px 10px;font-size:13.5px;line-height:1.45;margin:.7rem 0 .9rem">
    ${kv('Rollläden',ft?`eigener Ferienplan, ${ft} ${ft===1?'Eintrag':'Einträge'}`:'noch kein Ferienplan, bleibt wie normal')}${kv('Heizung',heiz?`Profil „Ferien" für ${heiz} Heizkörper`:'noch kein Heizkörper ausgewählt')}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="back-btn" onclick="setZeitplanAnsicht('ferien')">Rollläden</button><button class="back-btn" onclick="goScreen('ferienheizung')">Heizung</button></div></div>
  <div class="dev-card" style="margin:0 0 .75rem"><div class="card-name">Verreist</div>
    ${sonnenschutzSlider('ferien-versatz-val','Rollläden täglich zufällig später, bis zu',versatz,versatz+' min',0,60,5,'setFerienVersatz(this.value)',"document.getElementById('ferien-versatz-val').textContent=this.value+' min'")}
    ${sonnenschutzSlider('ferien-temp-val','Heizung durchgehend',temp,temp.replace('.',',')+' °C',5,21,0.5,'setFerienTemp(this.value)',"document.getElementById('ferien-temp-val').textContent=this.value.replace('.',',')+' °C'")}
    <div style="font-size:12.5px;color:var(--t2);line-height:1.45;margin-top:.7rem">Am letzten Tag heizt der Ferienplan schon wieder vor.${heiz?'':' Bisher ist kein Heizkörper ausgewählt.'}</div></div>
  <p class="hint">Überschneiden sich Zeiträume, gilt Verreist vor Ferienplan. FHEM prüft täglich um 00:01. MAX-Heizkörper bekommen den Ferienplan schon in der Woche davor, jede Nacht einen Tag. So bleibt genug Sendezeit, und der Plan läuft auch ohne FHEM.</p>
  </div>`;
}

FHEM.registerScreen({ id:'ferienmodus', render:renderFerienmodusScreen,
  menu:{ where:'automatik', reihe:20, farbe:'ferien', icon:'ti-beach', label:'Ferien', sub:'Eigene Pläne für freie Tage', stand:()=>{ const f=ferienLaeuft(); return f?`${f.modus==='Verreist'?'Verreist':f.modus==='Zuhause'?'Gilt':'Laufen'} bis ${ferienDatum(f.bis)}`:''; } } });
FHEM.registerScreen({ id:'ferienheizung', render:renderFerienHeizungScreen });

// ── Ferien auf Start, in der Automatik und direkt am Gerät ──
const ferienLaeuft=()=>ferienInstalliert()?ferienListe().find(e=>e.von<=ferienHeute()&&e.bis>=ferienHeute()):null;
const ferienZeichen=e=>/weihnacht|winter|ski/i.test(e.name)?'ti-snowflake':/oster|frühling|pfingst/i.test(e.name)?'ti-flower':/herbst/i.test(e.name)?'ti-leaf':'ti-beach';
function ferienBand(){
  const f=ferienLaeuft(); if(!f) return;
  const t=f.modus==='Zuhause'?'Ferienpläne gelten bis ':f.modus==='Verreist'?'Verreist bis ':'Alles läuft normal, bis ';
  return `<button class="b-breit b-band f-ferien" onclick="goScreen('ferienmodus')">${bFleck(f.modus==='Verreist'?'ti-plane':ferienZeichen(f),'ferien')}<span><b>${escapeHtml(f.name)}</b><small>${t}${ferienDatum(f.bis)}</small></span>${bIcon('ti-chevron-right')}</button>`;
}
// Umschalten geht nur, solange Ferien laufen. Sonst führt es zur Übersicht.
function ferienAutomatikModus(){
  if(!ferienInstalliert()) return;
  const f=ferienLaeuft(), i=f?ferienListe().findIndex(e=>e.von===f.von&&e.bis===f.bis&&e.name===f.name):-1, js=m=>f?`setFerienModus(${i},'${m}')`:"goScreen('ferienmodus')";
  return bSeg([['Normal','Normal','ti-home',js('Normal')],['Zuhause','Ferienplan',f?ferienZeichen(f):'ti-beach',js('Zuhause')],['Verreist','Verreist','ti-plane',js('Verreist')]],f?f.modus:'Normal','ferien');
}
const ferienTimerFuer=n=>ferienTimers().filter(d=>parseWeekdayTimerDef(d.Internals.DEF).target===n);
function ferienRolloZeile(n){
  if(ferienModus()!=='Zuhause') return;
  const l=ferienTimerFuer(n).flatMap(d=>parseWeekdayTimerDef(d.Internals.DEF).segs).filter(s=>s.weekdays.includes(String(new Date().getDay()))); if(!l.length) return;
  const z=a=>l.find(s=>s.action===a)?.time.replace(/^0/,''), a=z('Hoch'), b=z('Runter');
  return `${bIcon('ti-beach')}${a?a+(b?' bis '+b:' auf'):b+' zu'}`;
}
function ferienAmGeraet(n,typ){
  if(!ferienInstalliert()) return;
  const m=typ==='shutter'?ferienModus():ferienReading('heizmodus')||'Normal', f=ferienLaeuft(), next=ferienListe().find(e=>e.modus==='Zuhause'&&e.von>ferienHeute());
  const o={gilt:m==='Zuhause',bis:f?ferienDatum(f.bis):'',wann:m==='Verreist'?'du bist verreist':next?'ab '+ferienDatum(next.von):'keine Ferien gewählt',pausiert:ferienReading('pausiert').split(',').filter(Boolean)};
  const mehr=`<button class="voll" onclick="goScreen('ferienmodus')">Ferien verwalten</button>`;
  o.verreist={gilt:m==='Verreist',wann:m==='Verreist'?'':'gilt, wenn ihr weg seid'};
  if(typ==='shutter'){
    const min=ferienAttr('verreistVersatz')||20;
    o.verreist.html=`<p class="ga-text">Es gelten die normalen Zeiten, aber jede Fahrt kommt zufällig bis zu ${escapeHtml(String(min))} Minuten später. So sieht das Haus bewohnt aus.</p><div class="ferien-knoepfe">${mehr}</div>`;
    const l=ferienTimerFuer(n), irgend=ferienTimers().length;
    // Fährt er in den Ferien über eine Gruppe mit?
    const g=l.length||!GV.bestand?[]:ferienTimers().map(d=>[d,parseWeekdayTimerDef(d.Internals.DEF).target]).filter(([,t])=>t!==n&&gpFaehrtMit(t,n));
    o.html=l.length?gpBalken(l,'ferien')+l.map(d=>gpZeiten(d,'ferien',true)).join('')+`<div class="ferien-knoepfe"><button onclick="ferienVonNormal('${n}')">Von Normal kopieren</button>${mehr}</div>`
      :g.length?gpBalken(g.map(x=>x[0]),'ferien')+g.map(([,t])=>`<button class="b-breit flach" onclick="gvOeffnen('${t}')">${bFleck('ti-stack-2','regel')}<span><b>Fährt mit: ${escapeHtml(nameVon(t))}</b><small>Zeiten der Gruppe ansehen</small></span>${bIcon('ti-chevron-right')}</button>`).join('')+`<div class="ferien-knoepfe"><button onclick="ferienVonNormal('${n}')">Eigene Zeiten</button>${mehr}</div>`
      :`<p class="ga-text">${irgend?'Dieser Rollladen hat keine Ferienzeiten. In den Ferien fährt er morgens nicht von selbst.':'Es gibt noch keine Ferienzeiten. In den Ferien läuft deshalb alles wie normal. Sobald ein Rollladen eigene Ferienzeiten hat, pausieren die normalen Zeiten bei allen.'}</p><div class="ferien-knoepfe"><button onclick="ferienVonNormal('${n}')">Ferienzeiten anlegen</button>${mehr}</div>`;
  }else{
    const z=ferienHeizZiele(), i=z.findIndex(x=>x.ventil===n||x.ziel===n), an=i>=0&&ferienHeizung()[z[i].ziel];
    if(i<0) return;
    // Rund um die Ferien steckt der normale Plan in der Sicherung, das Ventil hat an einzelnen Tagen schon den Ferienplan
    const si=/^(.+?):(.+)$/.exec(ferienReading('sicherung_'+z[i].ziel)); if(si) o.normal={wp:si[1],profil:si[2]};
    if(an){ const k='f:'+z[i].ziel; gpPlanHolen(k,z[i].wp,'Ferien'); const p=GP.plan[k]; o.html=(!p?'<p class="ga-text">Wird geladen …</p>':p.leer?'<p class="ga-text">Der Ferienplan ist noch leer.</p>':gpHeizBild(p)+(o.gilt?gpAbweichung(n,p,'ferienNeuSenden()'):''))+`<button class="back-btn" onclick="ferienPlanVomGeraet(${i})">Zeiten und Temperaturen ändern</button><div class="ferien-knoepfe"><button onclick="GP.plan={};setFerienHeizZiel(${i},false)">Macht nicht mit</button>${mehr}</div>`; }
    if(an){
      const k='v:'+z[i].ziel; gpPlanHolen(k,z[i].wp,'Verreist'); const p=GP.plan[k];
      o.verreist.html=(!p?'<p class="ga-text">Wird geladen …</p>':p.leer?`<p class="ga-text">Der Raum wird dann durchgehend auf ${bGrad(parseFloat(ferienAttr('verreistTemp')||17))} gehalten. Der Plan entsteht, sobald ihr das erste Mal verreist seid.</p>`:gpHeizBild(p)+(o.verreist.gilt?gpAbweichung(n,p,'ferienNeuSenden()'):''))
        +`<p class="ga-text">Am letzten Tag gilt schon der Ferienplan, damit es bei der Rückkehr warm ist.</p>${p&&!p.leer?`<button class="back-btn" onclick="ferienPlanVomGeraet(${i},'Verreist')">Zeiten und Temperaturen ändern</button>`:''}<div class="ferien-knoepfe">${mehr}</div>`;
    }else{ delete o.verreist; if(o.gilt) o.gilt=false; o.wann='macht nicht mit'; o.html=`<p class="ga-text">${z[i].wp?'Dieser Heizkörper heizt in den Ferien wie immer. Beim Einschalten wird der jetzige Plan als Ferienplan kopiert.':'Diesem Heizkörper ist noch kein Wochenprofil zugeordnet.'}</p><div class="ferien-knoepfe">${z[i].wp?`<button onclick="GP.plan={};setFerienHeizZiel(${i},true)">In den Ferien mitmachen</button>`:`<button onclick="goScreen('ferienheizung')">Profil zuordnen</button>`}${mehr}</div>`; }
  }
  return o;
}
const ferienNeuSenden=()=>ferienAktion(()=>ferienPruefen(true),'Wird übertragen, das kann einige Minuten dauern');
window.ferienNeuSenden=ferienNeuSenden;
async function ferienPlanVomGeraet(i,profil='Ferien'){ const z=ferienHeizZiele()[i]; if(!z) return; GP.plan={}; await openWeekProfile(z.ventil,{dev:z.wp,profile:profil,back:'verwaltung'}); }
// Ferienzeiten eines Rollladens aus seinem normalen Zeitplan, sonst 9 Uhr
function ferienVonNormal(n){
  const alt=ferienTimerFuer(n), pausiert=new Set(ferienReading('pausiert').split(',')), N=shutterWeekdayTimers().filter(d=>!isFerienTimer(d)&&parseWeekdayTimerDef(d.Internals.DEF).target===n), q=N.find(d=>d.Attributes?.disable!=='1'||pausiert.has(d.Internals.NAME))||N[0];
  if(alt.length&&!q){ showToast('Dieser Rollladen hat keinen eigenen normalen Zeitplan',true); return; }
  if(alt.length&&!confirm('Die jetzigen Ferienzeiten durch die normalen ersetzen?')) return;
  // Mit dem ersten Ferienplan pausieren in laufenden Ferien alle normalen Zeiten
  if(!ferienTimers().length&&ferienModus()==='Zuhause'&&!confirm('Es sind gerade Ferien. Mit den ersten Ferienzeiten pausieren die normalen Zeiten bei allen Rollläden, bis die Ferien vorbei sind. Rollläden ohne Ferienzeiten fahren dann morgens nicht. Trotzdem anlegen?')) return;
  const seg=q?q.Internals.DEF.trim().slice(n.length).trim():'de 1234560|09:00|Hoch';
  return ferienAktion(async()=>{ if(alt.length){ const d=alt[0]; await ferienCmd(`modify ${d.Internals.NAME} ${n} ${seg}`); d.Internals.DEF=`${n} ${seg}`; }else await createFerienTimer(n,seg); await ferienPruefen(ferienModus()==='Zuhause'); },'Gespeichert, die Zeiten kannst du jetzt ändern');
}

// ── Anknüpfung an das Grundsystem ────────────────────────
FHEM.on('start.band',ferienBand);
FHEM.on('rollo.band',()=>{ const f=ferienLaeuft(); return f&&f.modus!=='Normal'?ferienBand():undefined; });
FHEM.on('heizung.band',()=>{ const f=ferienLaeuft(); return f&&f.modus!=='Normal'?ferienBand():undefined; });
FHEM.on('rollo.zeile',ferienRolloZeile);
FHEM.on('automatik.modus',ferienAutomatikModus);
FHEM.on('geraet.ferien',ferienAmGeraet);
const istFerienProfil=id=>ferienInstalliert() && (id==='Ferien'||id==='Verreist');
FHEM.on('rollladen.timerAusblenden',d=>isFerienTimer(d)||undefined);
FHEM.on('rollladen.kopf',()=>ferienUmschalterHtml()||undefined);
FHEM.on('rollladen.ansicht',()=>{ if(S.timerPlan==='ferien'&&ferienInstalliert()){ renderFerienZeitplan(); return true; } });
FHEM.on('wochenplan.profilAusblenden',n=>n.startsWith('Sicherung.')||undefined);
FHEM.on('wochenplan.ohneSenden',id=>istFerienProfil(id)||id.startsWith('Sicherung.')||undefined);
FHEM.on('wochenplan.name',id=>id.startsWith('Sicherung.')?'Normaler Plan':undefined);
FHEM.on('wochenplan.gespeichert',id=>id.startsWith('Sicherung.')?ferienProfilGespeichert(id).then(()=>(ferienReading('heizmodus')||'Normal')==='Normal'?'Gespeichert. Geänderte Tage gehen jetzt ans Ventil.':'Gespeichert. Der normale Plan gilt wieder nach den Ferien.'):undefined);
FHEM.on('wochenplan.gespeichert',id=>!id.startsWith('Sicherung.')&&istFerienProfil(id)?ferienProfilGespeichert(id).then(aktiv=>aktiv?'Gespeichert und übertragen, der Plan gilt gerade.':'Gespeichert. FHEM überträgt den Plan in der Woche vor den Ferien von selbst, jede Nacht einen Tag.'):undefined);

// Nach einem Update zieht FHEM von selbst nach. Laufende Ferien gehen dabei neu ans Ventil,
// das räumt auch alte, noch wartende Befehle aus der Funk-Warteschlange.
const _ferienStart=setInterval(async()=>{
  if(['loading','setup'].includes(S.screen)||!S.allDevices.length) return;
  clearInterval(_ferienStart); if(!S.adminMode||!ferienVeraltet()) return;
  try{ await ferienNachziehen(); await ferienPruefen((ferienReading('heizmodus')||'Normal')!=='Normal'); showToast('Ferienplaner in FHEM aktualisiert'); if(S.screen==='ferienmodus') render(); }
  catch(e){ showToast('Ferienplaner konnte in FHEM nicht aktualisiert werden: '+e.message,true); }
},1500);
// Ab- und Anschalten über den Updater. Vor dem Ausschalten stellt FHEM den
// Normalbetrieb wieder her; die Zeiträume werden im Reading "geparkt" bewahrt.
async function ferienStand(){
  let r; try{ r=(await fhemJson('jsonlist2 '+FERIEN_DEV)).Results?.[0]; }catch{}
  return r?{attr:r.Attributes||{},les:n=>r.Readings?.[n]?.Value||'',namen:Object.keys(r.Readings||{})}:null;
}
async function ferienAufNormal(alles){
  let d=await ferienStand(); if(!d) return false;
  if(d.attr.zeitraeume) await ferienCmd(`deleteattr ${FERIEN_DEV} zeitraeume`);
  // Vor dem Entfernen muss alles in die Warteschlange, danach ist niemand mehr da, der nachsendet
  await ferienCmd(`setreading ${FERIEN_DEV} pruefen ${alles?'plan alles':'jetzt'}`);
  for(let i=0;i<10;i++){
    d=await ferienStand();
    if((d.les('rollomodus')||'Normal')==='Normal'&&(d.les('heizmodus')||'Normal')==='Normal'&&d.namen.every(n=>!n.startsWith('sicherung_')||d.les(n.replace('sicherung','tage'))==='NNNNNNN')) return true;
    await new Promise(r=>setTimeout(r,1000));
  }
  throw new Error('FHEM konnte nicht alles auf Normal stellen. '+d.les('hinweis'));
}
FHEM.registerFunktion('ferienplaner',{
  async ausschalten(){
    const d=await ferienStand(); if(!d) return;
    if(d.attr.zeitraeume) await ferienCmd(`setreading ${FERIEN_DEV} geparkt ${d.attr.zeitraeume}`);
    await ferienAufNormal(); await ferienCmd('save');
  },
  async einschalten(){
    const d=await ferienStand(), g=d?.les('geparkt'); if(!g) return;
    await ferienCmd(`attr ${FERIEN_DEV} zeitraeume ${g}`);
    await ferienCmd(`deletereading ${FERIEN_DEV} geparkt`).catch(()=>{});
    await ferienCmd(`setreading ${FERIEN_DEV} pruefen jetzt`); await ferienCmd('save');
  },
  async entfernen(){
    if(!await ferienAufNormal(true)) return;
    const w=(await fhemJson('jsonlist2 TYPE=WeekdayTimer').catch(()=>({}))).Results||[];
    for(const n of [...w.map(x=>x.Name).filter(n=>/^FerienTimer\./.test(n)),'n.'+FERIEN_DEV,FERIEN_DEV+'.Taeglich',FERIEN_DEV]) await ferienCmd('delete '+n);
    await ferienCmd('save');
  }
});

[ferienFhemBefehle, ferienEinrichten, ferienDevice, ferienReading, ferienInstalliert, ferienModus, setFerienModus, deleteFerienZeitraum, toggleFerienForm, addFerienZeitraum,
 isFerienTimer, ferienTimers, ferienAusProfil, openFerienRolloPicker, pickFerienRollo, setZeitplanAnsicht, setZeitplanTag, ferienUmschalterHtml, zeitplanBalkenHtml, renderFerienZeitplan,
 ferienVonNormal, ferienPlanVomGeraet, setFerienHeizZiel, setFerienHeizWp, editFerienProfil, ferienProfilGespeichert, setFerienTemp, setFerienVersatz, renderFerienHeizungScreen, renderFerienmodusScreen]
  .forEach(fn=>{ window[fn.name]=fn; });
FHEM.on('fest',()=>/^(n\.)?(Ferienplaner)(\.|$)/); // Namen, die sich nicht ändern lassen
FHEM.on('attribute',()=>({heizung:['Ferienplan','Ferienplan']}));

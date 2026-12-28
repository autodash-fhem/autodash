// Funktion: Heizung lernen und vorausschauend heizen.
//
// Misst je Raum, wie schnell er warm wird, wie stark er nachts auskühlt und wie
// viel nach dem Abschalten nachkommt. Daraus entsteht eine Vorhersage, wann das
// Heizen beginnen muss. Ab drei Messungen heizt der Takt rechtzeitig vor: Er stellt die
// Temperatur der nächsten Schaltzeit schon vorher ein, höchstens vier Stunden. MAX-Ventile bekommen
// "auto <Temperatur>", das gilt genau bis zur nächsten Schaltzeit, dann führt wieder ihr eigener Plan.
// Fällt der Server aus, heizt also alles ganz normal nach Plan weiter. Nicht vorgeheizt wird bei
// Ventilen auf "Von Hand", nach eigenem Verstellen, im Sommermodus und solange niemand da ist.
//
// Attribute:  raeume  "Gerät:Ist:Soll:Stellgerät:Stellwert:Art:Zeitplan …"  Art r=Relais, v=Ventil in %,
//                     Zeitplan = WeekdayTimer virtueller Thermostate
//             vorheizen  0 schaltet das Vorheizen ab,  ohne  Geräte, die nur gemessen werden
//             aussen  "Gerät:Reading" des Außenfühlers
// Readings je Raum (Leerzeichen trennt Einträge, Komma die Felder):
//   w_  Aufheizen:   Beginn, Minuten, Grad, außen, Minuten bis zur ersten Wirkung, Vorhersage
//   x_  Ziel in 12 Stunden verfehlt:  Beginn, fehlende Grad, außen
//   u_  Nachheizen:  Abschaltzeit, Grad
//   k_  Auskühlen:   Beginn, Anteil je Stunde vom Unterschied zu draußen
//   o_  Tag:         Datum, Öffnung in %, außen, Anteil am Ziel in %
//   z_  laufender Zwischenstand
//   v_  heizt gerade vor: Ziel|Schaltzeit|gesendet|Versuche|Solltemperatur davor
//   p_  Ergebnis:    Schaltzeit, Ziel, erreichte Temperatur, Minuten vorher begonnen
const HL='Heizungslernen', HL_VERSION='2', HL_BRAUCHT=3, HL_HOECHSTENS=240;
const HL_TAKT=String.raw`{
my $n="Heizungslernen"; my $h=$defs{$n}; my $t=time();
if($h){
my @l=localtime($t); my $tag=sprintf("%04d-%02d-%02d",$l[5]+1900,$l[4]+1,$l[3]); my $std=$l[2];
my $z=sub{my($d,$r)=@_;my $v=ReadingsVal($d,$r,"");$v=~/(-?\d+(?:\.\d+)?)/?$1:undef};
my $dazu=sub{my($r,$w,$max)=@_;my @a=split(/ /,ReadingsVal($n,$r,""));push(@a,$w);shift(@a) while(@a>$max);setReadingsVal($h,$r,join(" ",@a),FmtDateTime($t))};
my $med=sub{my @s=sort{$a<=>$b}@_;@s?($s[int(($#s)/2)]+$s[int(@s/2)])/2:undef};
my ($ad,$ar)=split(/:/,AttrVal($n,"aussen",""));
my $A=$ad?$z->($ad,$ar||"temperature"):undef;
my $sommer=ReadingsVal("Sommermodus","state","AUS") eq "AN";
my %ohne=map{$_=>1}split(/ /,AttrVal($n,"ohne",""));
my %weg=map{$_=>1}split(/ /,ReadingsVal("Heizabsenkung","weg",""));
my $dauer=sub{my($g,$dT)=@_;
my @w=map{[split(/,/,$_)]}split(/ /,ReadingsVal($n,"w_$g",""));
return undef if(@w<3);
if(defined($A)){my @d=grep{$_->[3] ne ""}@w;@w=sort{abs($a->[3]-$A)<=>abs($b->[3]-$A)}@d if(@d>=3);}
@w=@w[0..6] if(@w>7);
$dT-=0.2;$dT=0 if($dT<0);
return int($med->(map{$_->[4]}@w)+$med->(map{($_->[1]-$_->[4])/($_->[2]-0.2)}@w)*$dT+0.5);};
my $plan=sub{my($g,$w,$i)=@_;my $d=("Sun","Mon","Tue","Wed","Thu","Fri","Sat")[($l[6]+$i)%7];my @p;
if($defs{$g}{TYPE} eq "MAX"){
my ($r)=grep{/^weekprofile-\d-$d-time$/}keys(%{$defs{$g}{READINGS}});
if($r){my @z=split(/\//,ReadingsVal($g,$r,""));(my $k=$r)=~s/time$/temp/;my @q=split(/\//,ReadingsVal($g,$k,""));
foreach my $j (0..$#z){my ($u,$m)=$z[$j]=~/(\d\d):(\d\d)/;my ($v)=($q[$j]//"")=~/(\d+(?:\.\d+)?)/;push(@p,[$u*60+$m,$v]) if(defined($u)&&defined($v));}}
}
elsif($w&&$defs{$w}&&!AttrVal($w,"disable",0)&&ref($defs{$w}{weekprofiles}) eq "HASH"){
my ($e)=values(%{$defs{$w}{weekprofiles}});my $x=eval{JSON->new->decode($e->{PROFILE_JSON}//"")};
if(ref($x) eq "HASH"&&ref($x->{$d}) eq "HASH"){my $s=0;foreach my $j (0..$#{$x->{$d}{time}}){push(@p,[$s,$x->{$d}{temp}[$j]+0]);$s=$x->{$d}{time}[$j]=~/(\d+):(\d+)/?$1*60+$2:1440;}}
}
return @p;};
foreach my $c (split(/ /,AttrVal($n,"raeume",""))){
my ($g,$ri,$rs,$hd,$hr,$art,$timer)=split(/:/,$c);
next if(!$g||!$defs{$g});
my $tol=$art eq "v"?0.5:0.2;
my %s=map{split(/=/,$_,2)}split(/\|/,ReadingsVal($n,"z_$g",""));
my ($T,$S)=($z->($g,$ri),$z->($g,$rs));
my $H;
if($hd&&$defs{$hd}){my $v=ReadingsVal($hd,$hr,"");$H=$v=~/^(on|1|true)/i&&$art ne "v"?100:$v=~/^(\d+)/?$1:0;}
my $alt=ReadingsAge($g,$ri,999999)>46800;
if(defined($T)&&defined($S)&&$T>3&&!$alt&&!$sommer){
my $vor=$s{S};
if(defined($vor)&&$S-$vor>=0.5&&$S-$T>=$tol+0.4&&!$s{a}){
%s=(%s,a=>int($t),T=>$T,Z=>$S,w=>0,x=>"",A=>defined($A)?$A:"",v=>"");
$s{v}=$dauer->($g,$S-$tol-$T)//"";
}
if($s{a}){
my $m=int(($t-$s{a})/60);
$s{w}=1 if($H||!defined($H));
$s{Z}=$S if($S>$s{Z});
$s{x}=$m if($s{x} eq ""&&$T>=$s{T}+0.2);
if($S<$s{Z}-0.1||$T<$s{T}-0.6){delete(@s{qw(a T Z w x A v)});}
elsif($T>=$s{Z}-$tol){
$dazu->("w_$g",join(",",int($s{a}),$m,sprintf("%.2f",$T-$s{T}),$s{A} eq ""?"":sprintf("%.1f",$s{A}),$s{x},$s{v}),40) if($s{w}&&$m>=10&&$T-$s{T}>=0.4);
delete(@s{qw(a T Z w x A v)});
}
elsif($m>720){$dazu->("x_$g",join(",",int($s{a}),sprintf("%.1f",$s{Z}-$T),$s{A} eq ""?"":sprintf("%.1f",$s{A})),20);delete(@s{qw(a T Z w x A v)});}
}
if(defined($H)&&$art ne "v"){
if(($s{H}||0)>0&&$H==0&&$T>=$S-0.3){%s=(%s,u=>int($t),U=>$T,M=>$T);}
if($s{u}){
$s{M}=$T if($T>$s{M});
if($H>0||$t-$s{u}>14400){$dazu->("u_$g",join(",",int($s{u}),sprintf("%.2f",$s{M}-$s{U})),30) if($t-$s{u}>=3600);delete(@s{qw(u U M)});}
}
}
if(defined($H)&&defined($A)){
my $nacht=($std>=21||$std<7);
if($H==0&&$nacht){
if(!$s{k}){%s=(%s,k=>int($t),K=>"");}
elsif($s{K} eq ""&&$t-$s{k}>=5400){%s=(%s,k=>int($t),K=>$T,q=>0,Q=>0);}
elsif($s{K} ne ""){$s{q}+=$T-$A;$s{Q}++;}
}
elsif($s{k}){
my $d=($t-$s{k})/3600;
if($s{K} ne ""&&$d>=3&&$s{Q}&&$s{q}/$s{Q}>=3&&$T<=$s{K}){$dazu->("k_$g",join(",",int($s{k}),sprintf("%.4f",($s{K}-$T)/$d/($s{q}/$s{Q}))),20);}
delete(@s{qw(k K q Q)});
}
}
if(defined($H)){
if(($s{D}||"") ne $tag){
$dazu->("o_$g",join(",",$s{D},int($s{h}/$s{n}+0.5),$s{j}?sprintf("%.1f",$s{o}/$s{j}):"",int(100*$s{g}/$s{n}+0.5)),60) if($s{D}&&$s{n}>=200);
%s=(%s,D=>$tag,h=>0,n=>0,o=>0,j=>0,g=>0);
}
$s{n}++;$s{h}+=$H;$s{g}++ if($T>=$S-0.5);
if(defined($A)){$s{o}+=$A;$s{j}++;}
}
$s{S}=$S;$s{H}=defined($H)?$H:0;
my ($vz,$vt,$vg,$vn,$v0)=split(/\|/,ReadingsVal($n,"v_$g",""));
if($vt&&$t>=$vt){$dazu->("p_$g",join(",",$vt,$vz,$T,int(($vt-$vg)/60+0.5)),14);delete($h->{READINGS}{"v_$g"});$vt=0;}
my $frei=AttrVal($n,"vorheizen",1)&&!$ohne{$g}&&!$weg{$g}&&ReadingsVal("Heizabsenkung","s_$g","") eq ""&&ReadingsVal("Heizkomfort","k_$g","") eq "";
if(!$frei){delete($h->{READINGS}{"v_$g"}) if($vt);}
else{
my $min=$l[2]*60+$l[1]+$l[0]/60;my ($jetzt,$vorh,$um,$Z);
foreach my $i (0,1){foreach my $p ($plan->($g,$timer,$i)){
my $m=$p->[0]+1440*$i;
if($m<=$min){$jetzt=$vorh=$p->[1];next;}
if(defined($vorh)&&$p->[1]>=$vorh+0.5){($um,$Z)=($m,$p->[1]);last;}
$vorh=$p->[1];
}last if(defined($um));}
my $hand=($defs{$g}{TYPE} eq "MAX"&&ReadingsVal($g,"mode","auto") ne "auto")||!defined($jetzt)||abs($S-$jetzt)>0.3;
if(defined($um)&&$um-$min<=245&&!$hand&&$Z-$tol-$T>0.05){
my $m=$dauer->($g,$Z-$tol-$T);
if(defined($m)&&$um-$min<=($m>240?240:$m)+3){
my $ts=60*int(($t+($um-$min)*60)/60+0.5);
my $neu=!$vt||abs($vt-$ts)>120;
if($neu||($t-$vg>=900&&$vn<3)){
$Z=sprintf("%.1f",$Z);
if($defs{$g}{TYPE} eq "MAX"){CommandSet(undef,"$g desiredTemperature auto $Z");}
else{CommandSetReading(undef,"$g $rs $Z");$s{S}=$jetzt;}
setReadingsVal($h,"v_$g",join("|",$Z,$ts,$neu?int($t):$vg,$neu?1:$vn+1,$S),FmtDateTime($t));
}
}
}
}
}
elsif($s{a}||$s{k}||$s{u}){delete(@s{qw(a T Z w x A v u U M k K q Q)});}
setReadingsVal($h,"z_$g",join("|",map{"$_=$s{$_}"}sort(keys(%s))),FmtDateTime($t));
}
setReadingsVal($h,"takt",int($t),FmtDateTime($t));
if(ReadingsVal($n,"tag","") ne $tag){setReadingsVal($h,"tag",$tag,FmtDateTime($t));WriteStatefile();}
}
}`;
const HLS={d:null,geladen:0,neu:null,fehler:'',laeuft:false};

// ── Einrichten ───────────────────────────────────────────
async function hlRaeume(){
  const B=await gvBestand(true), L=dashListen(), out=[], ohne=[];
  for(const n of [...new Set(L.heizung.map(id=>isSensorDupId(id)?realNameFromDupId(id):id))]){
    const d=geraetZu(n), R=d?.Readings||{}, hat=k=>R[k]!==undefined; if(!d) continue;
    const ist=['IST','temperature','measured-temp','measured_temperature'].find(hat), soll=['SOLL','desiredTemperature','desired-temp','desired_temperature'].find(hat);
    if(!ist||!soll){ if(isThermostatLikeType(detectNaturalType(d).type)) ohne.push(n); continue; }
    let dev='', rd='', art='r';
    if(ist==='IST'){
      // Virtuelles Thermostat: Die Regel, die seinen Istwert liest, nennt das Relais
      for(const x of B.filter(x=>/^(DOIF|notify)$/.test(x.t)&&x.def.includes('['+n+':IST]'))){ const m=/\bset\s+(\S+)\s+on(?:\s+(\d+))?/.exec(x.def); if(m){ dev=m[1]; rd=m[2]?'relay_'+m[2]:'state'; break; } }
    }else{ const v=['valveposition','ValvePosition','actuator'].find(hat); if(v){ dev=n; rd=v; art='v'; } }
    out.push([n,ist,soll,dev,rd,art,ist==='IST'&&weekdayTimerFor(n)||''].join(':'));
  }
  const id=(S.aussenSensor&&S.aussenSensor!=='-'?S.aussenSensor:'')||aussenAutomatisch(L)||'', R=geraetZu(id)?.Readings||{};
  const rd=Object.keys(R).find(k=>/^(temperature|temperatur|temp|IST|measured-temp)$/i.test(k)&&!isNaN(parseFloat(R[k].Value)));
  return {raeume:out.join(' '),aussen:id&&rd?id+':'+rd:'',ohne:ohne.filter(n=>!out.some(c=>c.split(':')[3]===n))};
}
async function hlAnlegen(){
  const c=await hlRaeume(); if(!c.raeume) throw new Error('Kein Thermostat mit Ist- und Solltemperatur gefunden');
  if(!await gvDa(HL)){ await gaOk(`define ${HL} dummy`); await gaOk(`attr ${HL} room System`); await gaOk(`attr ${HL} alias Heizung lernen`); }
  await gaOk(`attr ${HL} userattr raeume aussen vorheizen ohne lernenVersion`);
  await gaOk(`attr ${HL} raeume ${c.raeume}`);
  if(c.aussen) await gaOk(`attr ${HL} aussen ${c.aussen}`);
  if(await gvDa(HL+'.Takt')) await gvTu('CommandModify',`${HL}.Takt +*00:05:00 ${HL_TAKT}`);
  else{ await gvTu('CommandDefine',`${HL}.Takt at +*00:05:00 ${HL_TAKT}`); await gaOk(`attr ${HL}.Takt room System`); }
  await gaOk(`attr ${HL} lernenVersion ${HL_VERSION}`); await fhemPost('save'); HLS.neu=null;
}
async function hlTun(f){
  if(HLS.laeuft) return; HLS.laeuft=true; HLS.fehler=''; renderHeizungslernen();
  try{ await f(); await hlLaden(); }catch(e){ HLS.fehler=e.message; }
  HLS.laeuft=false; if(S.screen==='heizungslernen') renderHeizungslernen();
}
const hlStarten=()=>hlTun(hlAnlegen);
const hlOhne=()=>(HLS.d?.Attributes?.ohne||'').split(' ').filter(Boolean), hlAn=()=>HLS.d?.Attributes?.vorheizen!=='0';
const hlAttr=(k,v)=>hlTun(async()=>{ if(v==='') await gvTu('CommandDeleteAttr',`${HL} ${k}`); else await gvTu('CommandAttr',`${HL} ${k} ${v}`); await fhemPost(`set ${HL}.Takt execNow`); await fhemPost('save'); });
const hlVorheizen=an=>hlAttr('vorheizen',an?'':'0');
const hlRaumAn=(n,an)=>hlAttr('ohne',(an?hlOhne().filter(x=>x!==n):[...new Set([...hlOhne(),n])]).join(' '));
// Heizt der Raum gerade vor? {ziel, um}
function hlVor(n,d=HLS.d||geraetZu(HL)){ const v=(d?.Readings?.['v_'+n]?.Value||'').split('|'); return +v[1]>Date.now()/1000?{ziel:+v[0],um:+v[1],seit:+v[2]}:null; }
function hlVergessen(n){
  if(!confirm(`Alles Gelernte für „${nameVon(n)}“ vergessen und neu messen?`)) return;
  hlTun(async()=>{ for(const k of 'wxukozvp') await fhemPost(`deletereading ${HL} ${k}_${n.replace(/\./g,'\\.')}`); });
}
async function hlLaden(){
  HLS.d=(await fhemJson('jsonlist2 '+HL)).Results?.[0]||null; HLS.geladen=Date.now(); HLS.fertig=true;
  if(HLS.d&&!HLS.neu) HLS.neu=await hlRaeume().catch(()=>null);
}

// ── Auswerten ────────────────────────────────────────────
const hlMed=l=>{ const s=[...l].sort((a,b)=>a-b), n=s.length; return n?(s[(n-1)>>1]+s[n>>1])/2:NaN; };
const hlListe=(k,n)=>(HLS.d?.Readings?.[k+'_'+n]?.Value||'').split(' ').filter(Boolean).map(x=>x.split(','));
function hlWerte(n,art){
  const w=hlListe('w',n).map(x=>x.map(y=>y===''?NaN:+y)), A=aussenTemperatur(dashListen());
  // Tage mit ähnlicher Außentemperatur zählen, wie im Takt
  let nah=w; const mit=w.filter(x=>!isNaN(x[3])); if(!isNaN(A)&&mit.length>=3) nah=[...mit].sort((a,b)=>Math.abs(a[3]-A)-Math.abs(b[3]-A));
  nah=nah.slice(0,7);
  const vor=w.filter(x=>!isNaN(x[5])).slice(-10), seit=Date.now()/1000-14*86400;
  return {n:w.length,tot:hlMed(nah.map(x=>x[4])),rate:hlMed(nah.map(x=>(x[1]-x[4])/(x[2]-.2))),tol:art==='v'?.5:.2,A,
    fehler:vor.length?vor.reduce((a,x)=>a+Math.abs(x[1]-x[5]),0)/vor.length:NaN,vorn:vor.length,
    nach:hlMed(hlListe('u',n).map(x=>+x[1])),k:hlMed(hlListe('k',n).map(x=>+x[1])),
    zuwenig:hlListe('x',n).filter(x=>+x[0]>seit).map(x=>+x[1]),
    tage:hlListe('o',n).map(x=>({tag:x[0],auf:+x[1],A:x[2]===''?NaN:+x[2],ziel:+x[3]}))};
}
const HL_TAGE=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
// Plan eines Tages als [[Beginn, Temperatur], …]; null = wird noch geladen
function hlPlan(n,tag){
  const d=geraetZu(n); if(d?.Internals?.TYPE==='MAX') return maxPlan(d,tag);
  const wp=weekprofileFor(n), t=isVirtualThermo(n)?weekdayTimerFor(n):null; if(!wp) return [];
  const k='n:'+n; gpPlanHolen(k,wp,t?'':'master',t); const p=GP.plan[k]; if(!p) return null; if(p.leer||!p[tag]) return [];
  return p[tag].time.map((x,i)=>[i?bStd(p[tag].time[i-1]):0,parseFloat(p[tag].temp[i])]).filter(x=>x[0]!==null&&x[0]<24);
}
// Nächster Sprung nach oben: {in: Stunden ab jetzt, um, auf, von}
function hlNaechster(n){
  const j=bJetzt(), h=new Date().getDay(); let vor=null;
  for(let i=0;i<3;i++){ const l=hlPlan(n,HL_TAGE[(h+i)%7]); if(l===null) return null;
    for(const [t,g] of l){ if(vor!==null&&g>=vor+.5&&i*24+t>j) return {in:i*24+t-j,um:t,tag:i,auf:g,von:vor}; vor=g; } }
  return {};
}
function hlVorhersage(n,w){
  const s=hlNaechster(n); if(!s||!s.auf||w.n<HL_BRAUCHT||isNaN(w.rate)) return s&&s.auf?{s}:null;
  const T=thermoWerte(n).ist; if(isNaN(T)) return {s};
  // So kalt ist der Raum dann vermutlich: Er kühlt aus, bis die alte Solltemperatur ihn hält
  const kalt=!isNaN(w.k)&&!isNaN(w.A)?w.A+(T-w.A)*Math.exp(-w.k*s.in):T-.2*s.in, dann=Math.min(Math.max(kalt,s.von-.3),Math.max(T,s.von)), dT=s.auf-w.tol-dann;
  if(dT<=.1) return {s,warm:true};
  const m=Math.max(5,Math.round((w.tot+w.rate*Math.max(0,dT-.2))/5)*5);
  return {s,min:Math.min(m,HL_HOECHSTENS),lang:m>HL_HOECHSTENS};
}
const hlDauer=m=>m<90?`${Math.round(m)} Minuten`:`${(m/60).toFixed(1).replace('.',',')} Stunden`;
const hlZahl=(x,n=1)=>x.toFixed(n).replace('.',',');
const hlTag=i=>['Heute','Morgen','Übermorgen'][i];

// ── Seite ────────────────────────────────────────────────
function hlKarte(c){
  const [n,,,dev,,art]=c.split(':'), w=hlWerte(n,art), v=hlVorhersage(n,w), th=thermoWerte(n), fakt=[];
  let kopf='', balken='';
  const lauf=hlVor(n), an=hlAn()&&!hlOhne().includes(n), P=hlListe('p',n), zul=P[P.length-1], uhr=z=>new Date(z*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
  if(lauf) kopf=`Heizt gerade vor, damit es um ${uhr(lauf.um)} Uhr ${bGrad(lauf.ziel)} warm ist`;
  else if(w.n<HL_BRAUCHT) kopf=w.n?`Noch ${HL_BRAUCHT-w.n===1?'eine Messung':HL_BRAUCHT-w.n+' Messungen'} bis zur ersten Vorhersage`:'Wartet auf das nächste Aufheizen';
  else if(v?.min){
    const b=v.s.tag*24+v.s.um-v.min/60, i=Math.floor(b/24), u=b-i*24, tag=i<0?'Jetzt':hlTag(i);
    kopf=an?`Heizt voraussichtlich ${b<=bJetzt()?'gleich':tag.toLowerCase()+' ab '+bUhr(u)+' Uhr'} vor`:`Müsste ${b<=bJetzt()?'jetzt':tag.toLowerCase()+' um '+bUhr(u)+' Uhr'} anfangen`;
    balken=bTag(i===v.s.tag?[[u,v.s.um]]:[[0,v.s.um]],'heiz',v.s.tag===0);
  }else if(v?.warm) kopf='Muss nicht vorheizen, der Raum bleibt warm genug';
  else kopf=v?'Vorhersage folgt':'Kein Heizplan mit einem Aufheizen gefunden';
  if(v?.s) fakt.push(['ti-target',`${hlTag(v.s.tag)} ${bUhr(v.s.um)} Uhr soll es ${bGrad(v.s.auf)} warm sein${v.lang?'. Das dauert länger als 4 Stunden, mehr würde AutoDash nicht vorheizen':''}`]);
  if(zul) fakt.push(['ti-checkbox',`Zuletzt um ${uhr(zul[0])} Uhr ${bGrad(+zul[2])} erreicht, Ziel ${bGrad(+zul[1])}. Vorgeheizt ab ${uhr(zul[0]-zul[3]*60)} Uhr`]);
  if(w.n>=HL_BRAUCHT&&!isNaN(w.rate)) fakt.push(['ti-clock',`Ein Grad dauert etwa ${hlDauer(w.rate)}, die erste Wirkung kommt nach ${hlDauer(w.tot)}`]);
  if(w.vorn) fakt.push(['ti-checkbox',`${w.vorn===1?'Die erste Vorhersage lag':`Die letzten ${w.vorn} Vorhersagen lagen im Schnitt`} ${hlDauer(w.fehler)} daneben`]);
  if(!isNaN(w.nach)&&w.nach>=.2) fakt.push(['ti-flame',`Wird nach dem Abschalten noch ${hlZahl(w.nach)}° wärmer`]);
  if(!isNaN(w.k)&&!isNaN(w.A)&&!isNaN(th.ist)&&th.ist>w.A) fakt.push(['ti-moon',`Kühlt heute in 8 Stunden um etwa ${hlZahl((th.ist-w.A)*(1-Math.exp(-w.k*8)))}° ab, wenn nicht geheizt wird`]);
  if(w.zuwenig.length>=3) fakt.push(['ti-alert-triangle',`Hat sein Ziel in 14 Tagen ${w.zuwenig.length}-mal nicht erreicht, es fehlten etwa ${hlZahl(hlMed(w.zuwenig))}°`]);
  if(!dev) fakt.push(['ti-info-circle','Das Relais oder Ventil ist nicht bekannt, deshalb fehlen Öffnungszeit und Auskühlen']);
  const T=w.tage.slice(-14);
  return `<div class="b-karte hl"><div class="hl-kopf">${bRing(w.n<HL_BRAUCHT?w.n+'/'+HL_BRAUCHT:bIcon('ti-check'),w.n/HL_BRAUCHT,'heiz',52,6,15)}<span><b>${nameHtml(n)}</b><small>${kopf}</small></span></div>
    ${balken}${fakt.map(([i,t])=>`<p>${bIcon(i)}<span>${escapeHtml(t)}</span></p>`).join('')}
    ${T.length>2?`<div class="hl-tage" role="img" aria-label="Wie weit offen, letzte ${T.length} Tage: ${T.map(x=>x.auf+' Prozent').join(', ')}">${T.map(x=>`<i style="height:${Math.max(3,x.auf)}%"></i>`).join('')}</div><small>So weit war ${art==='v'?'das Ventil':'der Heizkreis'} im Tagesmittel offen, zuletzt ${T[T.length-1].auf} %</small>`:''}
    ${hlAn()?`<div class="b-zwei"><span><b>Vorheizen</b></span>${bSchalter(an,nameVon(n)+' vorheizen',`hlRaumAn('${n}',this.checked)`)}</div>`:''}
    ${w.n?`<button class="b-text" onclick="hlVergessen('${n}')">Neu lernen</button>`:''}</div>`;
}
// Passt die Heizkurve? Nur kühle Tage zählen, und erst wenn genug davon da sind
function hlKurve(R){
  const X=R.map(c=>{ const [n,,,,,art]=c.split(':'), t=hlWerte(n,art).tage.filter(x=>x.A<=7).slice(-10); return t.length>=5?{n,auf:t.reduce((a,x)=>a+x.auf,0)/t.length,ziel:t.reduce((a,x)=>a+x.ziel,0)/t.length}:null; }), da=X.filter(Boolean);
  if(!da.length) return ['Heizkurve','Braucht mindestens fünf kühle Tage, dann steht hier, ob der Vorlauf zu warm oder zu kühl ist.','grau'];
  const knapp=da.filter(x=>x.auf>=85&&x.ziel<70);
  if(knapp.length) return ['Vorlauf vielleicht zu kühl',`${knapp.map(x=>nameVon(x.n)).join(', ')}: fast immer offen und trotzdem oft unter dem Ziel. Bekommt der Kreis genug Durchfluss, könnte die Heizkurve etwas zu niedrig sein.`,'heiz'];
  if(da.length===R.length&&da.every(x=>x.auf<=40&&x.ziel>=85)) return ['Vorlauf vielleicht zu warm','Alle Räume werden auch an kühlen Tagen mit wenig Öffnung warm. Die Heizkurve könnte etwas niedriger sein.','licht'];
  return ['Heizkurve passt','An kühlen Tagen werden die Räume warm, ohne dass die Kreise ständig offen sind oder fast nie.','ferien'];
}
function renderHeizungslernen(){
  if(!HLS.geladen||Date.now()-HLS.geladen>60000){ HLS.geladen=Date.now(); hlLaden().catch(e=>{ HLS.fehler=e.message; }).then(()=>{ if(S.screen==='heizungslernen') renderHeizungslernen(); }); }
  const d=HLS.d, R=(d?.Attributes?.raeume||'').split(' ').filter(Boolean), takt=+(d?.Readings?.takt?.Value||0), alt=takt&&Date.now()/1000-takt>1200;
  const fehler=HLS.fehler?`<div class="info-box err" role="alert">${escapeHtml(HLS.fehler)}</div>`:'';
  let h;
  if(HLS.d===null&&!HLS.fehler&&!HLS.fertig) h='<p class="ga-text">Wird geladen …</p>';
  else if(!d||!R.length) h=`<div class="b-karte hl"><b>Warm, wenn es warm sein soll</b><p>${bIcon('ti-eye')}<span>Misst je Raum, wie lange ein Grad dauert und wie schnell er auskühlt</span></p><p>${bIcon('ti-clock')}<span>Heizt nach drei Messungen rechtzeitig vor, damit die Temperatur zur Schaltzeit erreicht ist</span></p><p>${bIcon('ti-calendar')}<span>Dein Heizplan bleibt, wie er ist. Du trägst nur ein, wann es warm sein soll</span></p><button class="btn-primary" style="width:100%" ${HLS.laeuft?'disabled':''} onclick="hlStarten()">${HLS.laeuft?'Wird eingerichtet …':'Einschalten'}</button></div>`;
  else{
    const neu=HLS.neu&&(HLS.neu.raeume!==d.Attributes.raeume||HLS.neu.aussen&&HLS.neu.aussen!==d.Attributes.aussen), K=hlKurve(R), wartet=R.some(c=>hlNaechster(c.split(':')[0])===null);
    if(wartet&&!HLS.warten){ HLS.warten=true; setTimeout(()=>{ HLS.warten=false; if(S.screen==='heizungslernen') renderHeizungslernen(); },1500); }
    const bereit=R.filter(c=>{ const [n,,,,,art]=c.split(':'); return hlWerte(n,art).n>=HL_BRAUCHT; }).length;
    h=`<div class="b-karte b-zwei"><span><b>Vorausschauend heizen</b><small>${!hlAn()?'Aus, AutoDash misst nur':bereit===R.length?'Beginnt je Raum so früh wie nötig, höchstens 4 Stunden vorher':bereit?`${bereit} von ${R.length} Räumen haben genug Messungen`:'Beginnt, sobald ein Raum drei Messungen hat'}</small></span>${bSchalter(hlAn(),'Vorausschauend heizen','hlVorheizen(this.checked)')}</div>${alt?'<div class="info-box err" role="alert">Seit über 20 Minuten kommt keine Messung mehr. Läuft FHEM richtig, hilft es, unten neu einzurichten.</div>':''}
      <div class="b-karte hl"><p>${bIcon('ti-eye')}<span>${takt?`Letzte Messung ${new Date(takt*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} Uhr. `:'Die erste Messung kommt in wenigen Minuten. '}</span></p>${d.Attributes.aussen?'':`<p>${bIcon('ti-alert-triangle')}<span>Ohne Außenfühler sind die Vorhersagen ungenauer. Wählen kannst du ihn unter „Mehr, Startseite“.</span></p>`}</div>
      ${R.map(hlKarte).join('')}
      <div class="b-breit">${bFleck('ti-chart-line',K[2])}<span><b>${K[0]}</b><small>${escapeHtml(K[1])}</small></span></div>
      ${HLS.neu?.ohne?.length?`<p class="ga-text">Nicht dabei, weil Ist- oder Solltemperatur fehlt: ${escapeHtml(HLS.neu.ohne.map(nameVon).join(', '))}</p>`:''}
      ${neu||alt?`<button class="btn-primary" ${HLS.laeuft?'disabled':''} onclick="hlStarten()">${HLS.laeuft?'Wird eingerichtet …':neu?'Geänderte Geräte übernehmen':'Neu einrichten'}</button>`:''}`;
  }
  app.innerHTML=bKopf('Heizung lernen','',{zurueck:"goScreen('automatik')"})+`<style>.hl{display:flex;flex-direction:column;gap:10px}.hl>p{display:flex;gap:10px;margin:0;font-size:15px;line-height:1.4;color:var(--t1)}.hl>p i{flex:none;font-size:20px;line-height:21px;color:var(--a2)}.hl-kopf{display:flex;align-items:center;gap:12px}.hl-kopf>span:last-child{min-width:0}.hl-kopf>span:last-child b{display:block}.hl-tage{display:flex;align-items:flex-end;gap:4px;height:44px}.hl-tage i{flex:1;max-width:22px;border-radius:4px 4px 0 0;background:var(--heiz)}</style><div class="b-seite">${fehler}${h}</div>`;
}
FHEM.registerScreen({id:'heizungslernen',render:renderHeizungslernen,menu:{where:'automatik',reihe:35,farbe:'heiz',icon:'ti-school',label:'Heizung lernen',sub:'Heizt vor, damit es pünktlich warm ist'}});
FHEM.on('heizung.vorheizen',n=>{ const v=hlVor(n,geraetZu(HL)); return v?{...v,text:`Heizt vor, damit es um ${new Date(v.um*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} Uhr ${bGrad(v.ziel)} warm ist.`,js:"goScreen('heizungslernen')"}:undefined; });
setInterval(()=>{ if(document.hidden||HLS.laeuft||!geraetZu(HL)||!['dash','verwaltung'].includes(S.screen)) return; gaNachladen([HL]).catch(()=>{}); },60000);
// Neuen Ablauf nach einem Update selbst nach FHEM bringen
const _hlStart=setInterval(()=>{ if(['loading','setup'].includes(S.screen)||!S.allDevices.length) return; clearInterval(_hlStart); if(S.adminMode&&geraetZu(HL)&&(parseInt(geraetZu(HL).Attributes?.lernenVersion)||0)<+HL_VERSION) hlAnlegen().then(()=>gaNachladen([HL])).catch(e=>console.warn('Heizung lernen:',e)); },2000);
FHEM.registerFunktion('heizungslernen',{
  async ausschalten(){ if(await gvDa(HL+'.Takt')){ await gaOk(`attr ${HL}.Takt disable 1`); await fhemPost('save'); } },
  async einschalten(){ if(await gvDa(HL+'.Takt')){ await gaOk(`deleteattr ${HL}.Takt disable`); await fhemPost('save'); } },
  async entfernen(){ for(const n of [HL+'.Takt',HL]) if(await gvDa(n)) await gaOk('delete '+n); await fhemPost('save'); }
});
window.HLS=HLS;
[renderHeizungslernen,hlVergessen,hlRaeume,hlWerte,hlVorhersage,hlLaden].forEach(f=>{ window[f.name]=f; }); Object.assign(window,{hlStarten,hlVorheizen,hlRaumAn,hlVor});

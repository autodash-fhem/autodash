// Funktion: Heizung bei Abwesenheit. Senkt Räume ab, solange die zugehörigen Personen weg sind.
// Wer da ist, weiß die Funktion "Anwesenheit"; geschaltet wird jede Minute in FHEM.
//
// FHEM:  Heizabsenkung    state = Zahl der abgesenkten Räume
//          Attribute: raeume  "Gerät~Art~Personen~Zeitplan~Minuten …"  Art m=MAX, v=virtuell (SOLL), h=anderes
//                             Personen mit Komma oder "-" für alle, Zeitplan = WeekdayTimer oder "-"
//                     temp (so weit absenken), aufheizen (Minuten bis wieder warm), messen 0/1, aus 1
//                     rueckkehr  "Mo–Fr,Sa,So" Uhrzeit, zu der es spätestens wieder warm ist, oder "-"
//          Readings:  s_<Gerät>  "Phase|Ziel|seit|Versuche|vorher|Plan beim Verstellen|Art|Zeitplan"
//                     weg     Räume, deren Personen lange genug fort sind,  bald  Räume, die für die Rückkehr heizen
//                     grund   warum gerade nirgends abgesenkt wird, hinweis  Geräte ohne Antwort
//        n.Heizabsenkung  der Takt
//
// Phasen: gesendet → ab (bestätigt) → zurueck → leer.  "hand": während der Abwesenheit verstellt, das
// gilt bis zur nächsten Schaltzeit. MAX-Ventile halten die Absenkung im Handbetrieb ohne weiteren Funk
// und bekommen zum Schluss "auto" mit der Temperatur, die laut Plan gerade gilt.
const HA='Heizabsenkung', HA_VERSION='2', HX=escapeHtml;
const HA_TAKT=String.raw`{
my $n="Heizabsenkung";my $h=$defs{$n};
if($h){
my $t=time();my @l=localtime($t);my $uhr=sprintf("%02d:%02d",$l[2],$l[1]);
my $tag=("Sun","Mon","Tue","Wed","Thu","Fri","Sat")[$l[6]];
my $zahl=sub{my $v=$_[0]//"";return 4.5 if($v=~/^off/);return 30.5 if($v=~/^on/);$v=~/(-?\d+(?:\.\d+)?)/?$1+0:undef;};
my $med=sub{my @s=sort{$a<=>$b}@_;@s?($s[int(($#s)/2)]+$s[int(@s/2)])/2:undef;};
my $grund=AttrVal($n,"aus",0)?"aus":ReadingsVal("Sommermodus","state","AUS") eq "AN"?"sommer":(!$defs{"n.Anwesenheit"}||AttrVal("n.Anwesenheit","disable",0))?"anwesenheit":ReadingsVal("Anwesenheit","gast",0)?"gast":"";
$grund||="fritzbox" if(ReadingsVal("Anwesenheit","hinweis","")=~/:(weg|401)\b/&&ReadingsAge("Anwesenheit","hinweis",0)>1800);
my $verreist=ReadingsVal("Ferienplaner","rollomodus","Normal") eq "Verreist";
my %ferien=map{(split(/=/,$_))[0]=>1} split(/,/,AttrVal("Ferienplaner","heizung",""));
my $plan=sub{my($g,$art,$w)=@_;my($jetzt,$max);
if($art eq "m"){
my ($r)=grep{/^weekprofile-\d-$tag-time$/} keys %{$defs{$g}{READINGS}};
if($r){my @z=split(/\//,ReadingsVal($g,$r,""));(my $k=$r)=~s/time$/temp/;my @p=map{$zahl->($_)} split(/\//,ReadingsVal($g,$k,""));
foreach my $i (0..$#z){next if(!defined($p[$i])||$z[$i]!~/(\d\d:\d\d)/);$jetzt=$p[$i] if($1 le $uhr);$max=$p[$i] if(!defined($max)||$p[$i]>$max);}}
}
elsif($w ne "-"&&$defs{$w}&&!AttrVal($w,"disable",0)&&ref($defs{$w}{weekprofiles}) eq "HASH"){
my ($e)=values %{$defs{$w}{weekprofiles}};my $x=eval{JSON->new->decode($e->{PROFILE_JSON}//"")};
if(ref($x) eq "HASH"&&ref($x->{$tag}) eq "HASH"){my $d=$x->{$tag};
foreach my $i (0..$#{$d->{time}}){my $p=$zahl->($d->{temp}[$i]);next if(!defined($p));$jetzt//=$p if($uhr lt sprintf("%05s",$d->{time}[$i]));$max=$p if(!defined($max)||$p>$max);}}
}
return ($jetzt,$max);};
my $mess=sub{my($g)=@_;
my @w=map{[split(/,/,$_)]} split(/ /,ReadingsVal("Heizungslernen","w_$g",""));@w=grep{@{$_}>=5&&$_->[2]>0.2&&$_->[4] ne ""} @w;
return undef if(@w<3);
my ($ad,$ar)=split(/:/,AttrVal("Heizungslernen","aussen",""));my $A=$ad?$zahl->(ReadingsVal($ad,$ar||"temperature","")):undef;
if(defined($A)){my @d=grep{$_->[3] ne ""} @w;@w=sort{abs($a->[3]-$A)<=>abs($b->[3]-$A)} @d if(@d>=3);}
@w=@w[0..6] if(@w>7);
my $r=$med->(map{($_->[1]-$_->[4])/($_->[2]-0.2)} @w);$r=1 if($r<1);
return [$med->(map{$_->[4]} @w),$r];};
my $schlange=sub{my($g)=@_;my $q=$defs{$g}{IODev};$q=ref($q) eq "HASH"?$q->{sendQueue}:undef;return ref($q) eq "ARRAY"?$q:undef;};
my $mein=sub{my($g,$p)=@_;return ($p->{dst}//"") eq ($defs{$g}{addr}//"-")&&($p->{cmd}//"") eq "SetTemperature";};
my $wartet=sub{my($g,$art)=@_;my $q=$art eq "m"?$schlange->($g):undef;return $q?scalar(grep{$mein->($g,$_)} @{$q}):0;};
my $setze=sub{my($g,$art,$wie,$x)=@_;$x=sprintf("%.1f",$x);
if($art eq "m"){
my $q=$schlange->($g);
if($q&&@{$q}>1){my $e=shift @{$q};@{$q}=($e,grep{!$mein->($g,$_)||$_->{sent}} @{$q});}
return CommandSet(undef,"$g desiredTemperature $wie $x");}
return CommandSetReading(undef,"$g SOLL $x") if($art eq "v");
return CommandSet(undef,"$g controlMode auto") if($wie eq "auto"&&ReadingsVal($g,"controlMode","") ne "");
return CommandSet(undef,"$g ".(ReadingsVal($g,"desired-temp","") ne ""?"desired-temp":"desiredTemperature")." $x");};
my %r=map{my @f=split(/~/,$_);$f[0]=>[@f[1..4]]} split(/ /,AttrVal($n,"raeume",""));
my %da=map{$_=>1} keys %r;
foreach my $k (map{/^s_(.+)$/?$1:()} keys %{$h->{READINGS}}){next if($r{$k});my @f=split(/\|/,ReadingsVal($n,"s_$k",""));$r{$k}=[$f[6]//"m","-",$f[7]//"-",0];}
my $unten=AttrVal($n,"temp",17);my $auf=AttrVal($n,"aufheizen",120);my $anzahl=0;my $sichern=0;my @hin;my @weg;my @bald;
my $rk=(split(/,/,AttrVal($n,"rueckkehr","-,-,-")))[$l[6]==0?2:$l[6]==6?1:0]//"-";$rk=$rk=~/^(\d+):(\d+)$/?$1*60+$2:undef;
foreach my $g (sort keys %r){
my($art,$wer,$w,$warte)=@{$r{$g}};$w//="-";$warte//=60;
if(!$defs{$g}){delete $h->{READINGS}{"s_$g"};next;}
next if(ReadingsVal("Heizkomfort","k_$g","") ne "");
my $soll=$zahl->($art eq "v"?ReadingsVal($g,"SOLL",""):ReadingsVal($g,"desiredTemperature",ReadingsVal($g,"desired-temp","")));
next if(!defined($soll));
my $alt=ReadingsVal($n,"s_$g","");
my($ph,$ziel,$zeit,$v,$vor,$hp)=split(/\|/,$alt);$ph//="";$ziel=$zahl->($ziel);$zeit||=0;$v||=0;$vor=$zahl->($vor);$hp//="";
my($p,$pmax)=$plan->($g,$art,$w);
my $b=$p//$vor//$soll;
my $hand=($art eq "m"&&ReadingsVal($g,"mode","auto") ne "auto")?1:0;
my $seit=0;
if($da{$g}&&!$grund&&!($verreist&&($ferien{$g}||$ferien{$w}))){
my @p=grep{$defs{$_}} split(/,/,$wer eq "-"?"":$wer);@p=("Anwesenheit") if(!@p);
if(!grep{ReadingsVal($_,"state","") ne "absent"} @p){foreach(@p){my $x=time_str2num(ReadingsTimestamp($_,"state",FmtDateTime($t)));$seit=$x if($x>$seit);}}
}
my $weg=$seit?($t-$seit)/60:-1;
my $z=$unten;
if($seit&&$weg<1440&&AttrVal($n,"messen",1)&&(my $m=$mess->($g))){
my $d=0.2+($auf-$m->[0])/$m->[1];$d=0 if($d<0);
my $x=POSIX::ceil((($pmax//$b)-$d)*2-0.01)/2;$z=$x if($x>$z);
}
my $ab=($seit&&$weg>=$warte&&$b-$z>=0.5)?1:0;
if($seit&&$weg>=$warte){
my $T=$zahl->(ReadingsVal($g,$art eq "v"?"IST":"temperature",ReadingsVal($g,"measured-temp","")));
my $m=$mess->($g);my $dT=defined($T)?($pmax//$b)-$T-0.4:1;$dT=0 if($dT<0);
my $vorl=$m?$m->[0]+$m->[1]*$dT:$auf;$vorl=240 if($vorl>240);$vorl=30 if($vorl<30);
my $min=$l[2]*60+$l[1];
if(defined($rk)&&$weg<1440&&$min>=$rk-$vorl&&$min<$rk+120){push(@bald,$g) if($ab||$ph ne "");$ab=0;}
else{push(@weg,$g);}
}
my $neu="";
if($ab){
if($ph eq ""){$neu="gesendet" if(!$hand&&$soll>$z);$vor=$soll if($neu);}
elsif($ph eq "zurueck"){$neu="gesendet";}
elsif($ph eq "gesendet"){
if(abs($soll-$ziel)<0.05&&($art ne "m"||$hand)){$ph="ab";$v=0;}
elsif($t-$zeit>=900&&!$wartet->($g,$art)){$neu="gesendet";$v++;}
}
elsif($ph eq "ab"&&abs($soll-$ziel)<0.05){$neu="gesendet" if(abs($z-$ziel)>=1||($weg>=1440&&$z<$ziel));}
elsif($ph eq "ab"&&$art ne "m"&&defined($p)&&abs($soll-$p)<0.05){$neu="gesendet";}
elsif($ph eq "ab"){$ph="hand";$hp=$p//"";}
elsif($ph eq "hand"){
if(abs($soll-$ziel)<0.05&&($art ne "m"||$hand)){$ph="ab";}
elsif(defined($p)&&$hp ne ""&&abs($p-$hp)>=0.05){$neu="gesendet";}
}
if($neu){$setze->($g,$art,"manual",$z);$ziel=$z;}
}
elsif($ph eq "hand"&&!$hand){$ph="";}
elsif($ph=~/^(gesendet|ab|hand)$/){$neu="zurueck";$v=0;}
elsif($ph eq "zurueck"){
if(!$hand&&abs($soll-$b)<0.05){$ph="";}
elsif($t-$zeit>=900&&!$wartet->($g,$art)){if($hand||$v<3){$neu="zurueck";$v++;}else{$ph="";}}
}
if($neu eq "zurueck"){$setze->($g,$art,"auto",$b);$ziel=$b;}
if($neu){$ph=$neu;$zeit=int($t);$hp="";if($art ne "m"){$ph=$neu eq "zurueck"?"":"ab";}}
if($ph eq ""){if($alt ne ""){delete $h->{READINGS}{"s_$g"};$sichern=1;}}
else{
my $s=join("|",$ph,defined($ziel)?sprintf("%.1f",$ziel):"",$zeit,$v,$vor//"",$hp,$art,$w);
if($s ne $alt){setReadingsVal($h,"s_$g",$s,FmtDateTime($t));$sichern=1;}
$anzahl++ if($ph=~/^(gesendet|ab)$/);push(@hin,$g) if($v>=3);
}
}
readingsBeginUpdate($h);
readingsBulkUpdateIfChanged($h,"state",$anzahl);
readingsBulkUpdateIfChanged($h,"grund",$grund||($verreist?"verreist":""));
readingsBulkUpdateIfChanged($h,"hinweis",join(" ",@hin));
readingsBulkUpdateIfChanged($h,"weg",join(" ",@weg));
readingsBulkUpdateIfChanged($h,"bald",join(" ",@bald));
readingsEndUpdate($h,1);
WriteStatefile() if($sichern);
}
}`;

const HAS={raum:'',laden:false,fehler:'',zeit:0};
const haDev=n=>S.allDevices.find(d=>d.Internals?.NAME===n), haDa=()=>!!haDev(HA)&&!!haDev('n.'+HA), haAttr=k=>haDev(HA)?.Attributes?.[k]||'', haLes=k=>haDev(HA)?.Readings?.[k]?.Value??'';
const haGrad=x=>Number(x).toFixed(1).replace('.',',').replace(',0','')+'°', haListe=l=>l.length>1?l.slice(0,-1).join(', ')+' und '+l.at(-1):l[0]||'';
// Personen aus der Funktion "Anwesenheit"
const haPersonen=()=>haDev('n.Anwesenheit')?(haDev('Anwesenheit')?.Attributes?.personen||'').split(' ').filter(Boolean).map(x=>{ const g=x.split('~')[0]; return {g,name:haDev(g)?.Attributes?.alias||g.replace(/^Anwesend\./,'')}; }):[];
const haRaeume=()=>haAttr('raeume').split(' ').filter(Boolean).map(x=>{ const [g,art,wer,timer,warten]=x.split('~'); return {g,art,wer:wer==='-'?[]:wer.split(','),timer,warten:+warten}; });
const haName=n=>gvRaumName(n)||nameVon(n);
function gvRaumName(n){ const r=S.rooms.find(r=>r.deviceIds.includes(n)); if(!r) return ''; const T=haAlle().filter(x=>r.deviceIds.includes(x.g)); return T.length>1?'':r.name; }
// Alle Thermostate, die eine Zieltemperatur haben
function haAlle(){
  const L=dashListen(); return [...new Set(L.heizung.map(id=>isSensorDupId(id)?realNameFromDupId(id):id))].map(g=>{
    const d=haDev(g), R=d?.Readings||{}; if(!d) return null;
    const art=d.Internals.TYPE==='MAX'?'m':R.SOLL!==undefined?'v':R.desiredTemperature||R['desired-temp']?'h':''; if(!art||art==='m'&&!R.desiredTemperature) return null;
    return {g,art,wer:[],timer:art==='v'&&weekdayTimerFor(g)||'-',warten:art==='v'?240:60};
  }).filter(Boolean);
}
// Heißt ein Raum oder Thermostat wie eine Person, richtet er sich nach ihr
const haPasst=(n,p)=>{ const w=(n+' '+(haDev(n)?.Attributes?.alias||'')+' '+(S.rooms.find(r=>r.deviceIds.includes(n))?.name||'')).toLowerCase().split(/[^a-zäöüß0-9]+/), x=p.name.toLowerCase(); return x.length>1&&w.some(y=>y===x||y===x+'s'); };
const haVorschlag=n=>haPersonen().filter(p=>haPasst(n,p)).map(p=>p.g);
const haText=l=>l.map(r=>[r.g,r.art,r.wer.join(',')||'-',r.timer||'-',r.warten].join('~')).join(' ');
async function haLaden(){ await gaNachladen([HA,'n.'+HA,'Anwesenheit','n.Anwesenheit','Heizungslernen']).catch(()=>{}); const P=haPersonen().map(p=>p.g); if(P.length) await gaNachladen(P).catch(()=>{}); }
const haSetzen=async(k,v)=>{ if(v==='') await gvTu('CommandDeleteAttr',`${HA} ${k}`); else await gvTu('CommandAttr',`${HA} ${k} ${v}`); const d=haDev(HA); if(d){ d.Attributes??={}; if(v==='') delete d.Attributes[k]; else d.Attributes[k]=String(v); } };
const haTakt=async()=>{ await fhemPost(`set n.${HA} execNow`); await new Promise(r=>setTimeout(r,700)); await haLaden(); };
async function haLauf(fn){ if(HAS.laden) return; HAS.laden=true; HAS.fehler=''; const s=S.screen; try{ await fn(); await fhemPost('save'); }catch(e){ HAS.fehler=e.message; } HAS.laden=false; if(S.screen===s){ const y=scrollY; s==='heizabsenkung'?renderHeizabsenkung():render(); scrollTo(0,y); } if(HAS.fehler&&s!=='heizabsenkung') showToast(HAS.fehler,true); }
async function haAnlegen(){
  const neu=!await gvDa(HA);
  if(neu) await gaOk(`define ${HA} dummy`);
  await gaOk(`attr ${HA} userattr raeume temp aufheizen messen aus rueckkehr heizabsenkungVersion`);
  if(neu){ await gaOk(`attr ${HA} alias Heizung bei Abwesenheit`); await gaOk(`attr ${HA} room System`); await gaOk(`attr ${HA} temp 17`); await gaOk(`attr ${HA} aufheizen 120`); await gvTu('CommandAttr',`${HA} raeume ${haText(haAlle().map(r=>({...r,wer:haVorschlag(r.g)})))}`); }
  await gvTu('CommandDefMod',`n.${HA} at +*00:01:00 ${HA_TAKT.replace(/\n/g,'')}`);
  await gaOk(`attr n.${HA} room System`); await gaOk(`attr ${HA} heizabsenkungVersion ${HA_VERSION}`); await haLaden();
}
const haEinschalten=()=>haLauf(async()=>{ if(!haAlle().length) throw new Error('Kein Thermostat mit Zieltemperatur gefunden'); await haAnlegen(); });
const haAendern=(g,f)=>haLauf(async()=>{ const l=haRaeume(), r=l.find(x=>x.g===g); f(r); await haSetzen('raeume',haText(l)); await haTakt(); });
const haMit=(g,an)=>haLauf(async()=>{ let l=haRaeume(); if(an){ if(!l.some(x=>x.g===g)) l.push({...haAlle().find(x=>x.g===g),wer:haVorschlag(g)}); }else l=l.filter(x=>x.g!==g); await haSetzen('raeume',haText(l)); await haTakt(); });
const haWer=(g,p,an)=>haAendern(g,r=>{ r.wer=p?an?[...new Set([...r.wer,p])]:r.wer.filter(x=>x!==p):[]; });
const haWarten=(g,m)=>haAendern(g,r=>{ r.warten=+m; });
const haWert=(k,v)=>haLauf(async()=>{ await haSetzen(k,v); await haTakt(); });
// Uhrzeit, zu der es spätestens wieder warm ist: Montag bis Freitag, Samstag, Sonntag
const haRueck=()=>{ const l=haAttr('rueckkehr').split(','); return [0,1,2].map(i=>/^\d\d:\d\d$/.test(l[i]||'')?l[i]:''); };
const haRueckSetzen=(i,v)=>{ const l=haRueck(); l[i]=v; return haWert('rueckkehr',l.some(Boolean)?l.map(x=>x||'-').join(','):''); };
const haAn=an=>haWert('aus',an?'':'1');

// ── Zustand ──────────────────────────────────────────────
const haStand=g=>{ const s=haLes('s_'+g); if(!s) return null; const [ph,ziel,zeit]=s.split('|'); return {ph,ziel:parseFloat(ziel),zeit:+zeit}; };
const haUhr=z=>{ const t=new Date(z*1000), h=new Date(), u=t.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}); return t.toDateString()===h.toDateString()?u+' Uhr':t.toLocaleDateString('de-DE',{day:'numeric',month:'long'})+', '+u+' Uhr'; };
const haPersonName=g=>haPersonen().find(p=>p.g===g)?.name;
const haNach=r=>{ const l=r.wer.map(haPersonName).filter(Boolean); return l.length?haListe(l):''; };
const haVonHand=r=>r.art==='m'&&!haStand(r.g)&&/^man/.test(String(S.deviceStates[r.g]?.mode??haDev(r.g)?.Readings?.mode?.Value??'').toLowerCase());
// Messwerte wie im Takt: genug Messungen, dann so weit absenken, dass es rechtzeitig wieder warm wird
function haMessung(g){
  const l=(haDev('Heizungslernen')?.Readings?.['w_'+g]?.Value||'').split(' ').filter(Boolean).map(x=>x.split(',')).filter(x=>x.length>=5&&+x[2]>.2&&x[4]!=='');
  if(l.length<3) return {n:l.length};
  const med=a=>{ a=[...a].sort((x,y)=>x-y); return (a[(a.length-1)>>1]+a[a.length>>1])/2; }, tot=med(l.map(x=>+x[4])), rate=Math.max(1,med(l.map(x=>(x[1]-x[4])/(x[2]-.2))));
  return {n:l.length,tot,rate,grad:Math.max(0,Math.floor((.2+((+haAttr('aufheizen')||120)-tot)/rate)*2+.01)/2)};
}
const haDauer=m=>m<90?`${Math.round(m/5)*5||5} Minuten`:`${(m/60).toFixed(1).replace('.',',').replace(',0','')} Stunden`;
const HA_GRUND={aus:'Ausgeschaltet',sommer:'Pausiert im Sommermodus',anwesenheit:'Pausiert, die Anwesenheit läuft nicht',gast:'Pausiert, solange Gäste im Haus sind',fritzbox:'Pausiert, die Fritzbox antwortet nicht',verreist:'Ihr seid verreist, es gilt der Plan für „Verreist“'};
function haZeile(r){
  const s=haStand(r.g), nach=haNach(r);
  if(s?.ph==='ab') return `Abgesenkt auf ${haGrad(s.ziel)} seit ${haUhr(s.zeit)}`;
  if(s?.ph==='gesendet') return `Wird auf ${haGrad(s.ziel)} abgesenkt`;
  if(haLes('bald').split(' ').includes(r.g)) return 'Heizt für eure Rückkehr';
  if(s?.ph==='zurueck') return 'Heizt gleich wieder nach Plan';
  if(s?.ph==='hand') return 'Von Hand verstellt, gilt bis zur nächsten Schaltzeit';
  if(haVonHand(r)) return 'Steht auf „Von Hand“, wird nicht abgesenkt';
  return nach?`Richtet sich nach ${nach}`:'Wenn alle weg sind';
}

// ── Seiten ───────────────────────────────────────────────
function haRaumSeite(meld){
  const r=haRaeume().find(x=>x.g===HAS.raum), g=HAS.raum, P=haPersonen(), m=haMessung(g), w=thermoWerte(g), temp=+haAttr('temp')||17, messen=haAttr('messen')!=='0';
  const zurueck={zurueck:"HAS.raum='';renderHeizabsenkung();scrollTo(0,0)"};
  if(!r) return bKopf(HX(haName(g)),'',zurueck)+`<div class="b-seite">${meld}<div class="b-karte b-zwei"><span><b>Bei Abwesenheit absenken</b><small>Heizt immer nach Plan</small></span>${bSchalter(false,'Bei Abwesenheit absenken',`haMit('${g}',this.checked)`)}</div></div>`;
  const mess=!messen?`Es gilt die feste Temperatur, ${haGrad(temp)}.`:m.rate?`Ein Grad dauert hier etwa ${haDauer(m.rate)}, die erste Wirkung kommt nach ${haDauer(m.tot)}. ${m.grad>=.5?`Damit es rechtzeitig wieder warm ist, senkt AutoDash höchstens um ${haGrad(m.grad)} ab, nie unter ${haGrad(temp)}.`:'Kurz abzusenken lohnt sich hier nicht.'} Seid ihr länger als einen Tag weg, geht es auf ${haGrad(temp)}.`:`${haDev('Heizungslernen')?`${m.n} von 3 Messungen sind da.`:'„Heizung lernen“ läuft noch nicht.'} Bis dahin gilt die feste Temperatur, ${haGrad(temp)}.`;
  return bKopf(HX(haName(g)),HX(haZeile(r)),zurueck)+`<div class="b-seite">${meld}
    ${haVonHand(r)?`<div class="info-box warn gp-abw"><span>Dieses Ventil steht auf „Von Hand“. AutoDash lässt es in Ruhe, bis es wieder nach Plan läuft.</span><button class="gv-knopf" onclick="setThermoMode('${g}','auto');showToast('Wird ans Ventil geschickt')">Nach Plan heizen</button></div>`:''}
    <div class="b-karte b-zwei"><span><b>Bei Abwesenheit absenken</b></span>${bSchalter(true,'Bei Abwesenheit absenken',`haMit('${g}',this.checked)`)}</div>
    ${bUeber('Richtet sich nach')}<div class="b-karte b-liste"><label class="b-zeile"><span class="b-haupt">${bFleck('ti-home','sensor')}<span><b>Alle im Haus</b><small>Senkt ab, wenn niemand mehr da ist</small></span></span><input type="radio" name="ha-wer" ${haNach(r)?'':'checked'} onchange="haWer('${g}','')" aria-label="Alle im Haus"></label>
      ${P.map(p=>`<label class="b-zeile"><span class="b-haupt">${bFleck('ti-user','sensor')}<span><b>${HX(p.name)}</b></span></span><input type="checkbox" ${r.wer.includes(p.g)?'checked':''} onchange="haWer('${g}','${p.g}',this.checked)" aria-label="${HX(p.name)}"></label>`).join('')}</div>
    <p class="ga-text">Bei mehreren Personen senkt AutoDash erst ab, wenn alle davon weg sind.</p>
    ${bUeber('Absenken nach')}${bSeg([['30','30 Min.','',`haWarten('${g}',30)`],['60','1 Std.','',`haWarten('${g}',60)`],['120','2 Std.','',`haWarten('${g}',120)`],['240','4 Std.','',`haWarten('${g}',240)`]],String(r.warten),'heiz')}
    <p class="ga-text">${r.art==='v'?'Eine Fußbodenheizung reagiert träge. Bei kurzer Abwesenheit abzusenken bringt wenig und kühlt den Raum für lange Zeit aus.':'Kurze Wege wie der Einkauf sollen nichts auslösen.'}</p>
    ${bUeber('Wie weit?')}<div class="b-karte"><p class="ga-text" style="margin:0">${mess}</p></div></div>`;
}
function renderHeizabsenkung(){
  if(S.screen!=='heizabsenkung') return;
  if(Date.now()-HAS.zeit>20000&&!HAS.laden){ HAS.zeit=Date.now(); haLaden().then(()=>{ if(S.screen==='heizabsenkung'&&!HAS.laden){ const y=scrollY; renderHeizabsenkung(); scrollTo(0,y); } }); }
  const meld=HAS.fehler?`<div class="info-box err" role="alert">${HX(HAS.fehler)}</div>`:'', P=haPersonen(), da=haDa();
  if(da&&HAS.raum){ app.innerHTML=haRaumSeite(meld); return; }
  let h;
  if(!da) h=P.length?`<div class="b-karte ha-ein"><b>Weniger heizen, wenn niemand da ist</b><p>${bIcon('ti-door-exit')}<span>Seid ihr länger weg, sinken die Räume auf 17°</span></p><p>${bIcon('ti-user')}<span>Einzelne Zimmer können sich nach einer Person richten</span></p><p>${bIcon('ti-door-enter')}<span>Kommt jemand heim, gilt sofort wieder der Heizplan</span></p><button class="btn-primary" style="width:100%" ${HAS.laden?'disabled':''} onclick="haEinschalten()">${HAS.laden?'Wird eingerichtet …':'Einschalten'}</button></div>`
    :`<div class="b-karte ha-ein"><b>AutoDash muss wissen, wer zuhause ist</b><p>${bIcon('ti-home-check')}<span>Richte zuerst die Anwesenheit ein. Danach geht es hier weiter.</span></p><button class="btn-primary" style="width:100%" onclick="${window.renderAnwesenheit?"goScreen('anwesenheit')":"goScreen('updates')"}">${window.renderAnwesenheit?'Anwesenheit einrichten':'Funktion Anwesenheit holen'}</button></div>`;
  else{
    const R=haRaeume(), an=haAttr('aus')!=='1', grund=haLes('grund'), ab=R.filter(r=>/^(ab|gesendet)$/.test(haStand(r.g)?.ph||'')), rest=haAlle().filter(x=>!R.some(r=>r.g===x.g)), stumm=haLes('hinweis').split(' ').filter(Boolean), temp=+haAttr('temp')||17, messen=haAttr('messen')!=='0', fertig=R.filter(r=>haMessung(r.g).rate).length;
    const knopf=(r,klein)=>`<div class="b-zeile"><button class="b-haupt" onclick="HAS.raum='${r.g}';renderHeizabsenkung();scrollTo(0,0)">${bFleck(klein?'ti-temperature':haStand(r.g)?'ti-temperature-minus':r.wer.length&&haNach(r)?'ti-user':'ti-home','heiz')}<span><b>${HX(haName(r.g))}</b><small>${klein?'Heizt immer nach Plan':HX(haZeile(r))}</small></span></button>${bIcon('ti-chevron-right')}</div>`;
    const neuPassend=R.filter(r=>!haNach(r)&&haVorschlag(r.g).length&&!HAS.nein?.[r.g]).slice(0,1).map(r=>`<div class="b-karte"><b>${HX(haName(r.g))} nur nach ${HX(haListe(haVorschlag(r.g).map(haPersonName)))} richten?</b><p class="ga-text" style="margin:6px 0 14px">Dann sinkt die Temperatur dort schon, wenn nur diese Person weg ist.</p><div class="ha-zwei"><button class="btn-primary" onclick="haAendern('${r.g}',r=>{ r.wer=haVorschlag(r.g); })">Ja</button><button class="back-btn" style="margin:0" onclick="(HAS.nein??={})['${r.g}']=1;renderHeizabsenkung()">Nein</button></div></div>`).join('');
    h=`<div class="b-karte b-zwei"><span><b>Bei Abwesenheit absenken</b><small>${an&&grund?HX(HA_GRUND[grund]||''):ab.length?`${ab.length===1?'Ein Raum ist':ab.length+' Räume sind'} gerade abgesenkt`:an?'Alles heizt nach Plan':'Ausgeschaltet'}</small></span>${bSchalter(an,'Bei Abwesenheit absenken','haAn(this.checked)')}</div>
      ${!P.length?`<div class="info-box warn">Es ist niemand mehr bei der Anwesenheit eingetragen. Ohne Personen senkt AutoDash nicht ab.</div>`:''}
      ${stumm.length?`<div class="info-box warn">${HX(haListe(stumm.map(haName)))} ${stumm.length>1?'antworten':'antwortet'} nicht. AutoDash versucht es alle 15 Minuten wieder. Prüf dort die Batterie.</div>`:''}${neuPassend}
      ${bUeber('Räume')}<div class="b-karte b-liste">${R.map(r=>knopf(r)).join('')}${rest.map(r=>knopf(r,true)).join('')}</div>
      ${bUeber('Wie weit absenken?')}<div class="b-karte">${sonnenschutzSlider('ha-temp','Auf',temp,haGrad(temp),12,20,.5,"haWert('temp',this.value)","$('ha-temp').textContent=this.value.replace('.',',')+'°'")}</div>
      <div class="b-karte b-zwei"><span><b>Messwerte beachten</b><small>${!haDev('Heizungslernen')?'Dafür muss „Heizung lernen“ laufen':fertig?`Für ${fertig} von ${R.length} Räumen gibt es schon genug`:'Noch nicht genug Messungen, bis dahin gilt die feste Temperatur'}</small></span>${bSchalter(messen,'Messwerte beachten',"haWert('messen',this.checked?'':'0')")}</div>
      ${messen?`${haDev('Heizungslernen')||!window.renderHeizungslernen?'':`<button class="back-btn" onclick="goScreen('heizungslernen')">Heizung lernen starten</button>`}${bUeber('Nach der Rückkehr wieder warm in')}${bSeg([['60','1 Std.','',"haWert('aufheizen',60)"],['120','2 Std.','',"haWert('aufheizen',120)"],['180','3 Std.','',"haWert('aufheizen',180)"],['240','4 Std.','',"haWert('aufheizen',240)"]],haAttr('aufheizen')||'120','heiz')}<p class="ga-text">Träge Räume senkt AutoDash weniger ab, damit das zu schaffen ist. Es zählt nur für Räume mit Messwerten.</p>`:''}
      ${bUeber('Spätestens wieder warm um')}<div class="b-karte b-liste">${['Montag bis Freitag','Samstag','Sonntag'].map((t,i)=>`<div class="b-zeile"><span class="b-haupt"><span><b>${t}</b></span></span><input type="time" class="ha-uhr" aria-label="${t} spätestens wieder warm" value="${haRueck()[i]}" onchange="haRueckSetzen(${i},this.value)"></div>`).join('')}</div>
      <p class="ga-text">Dann heizt AutoDash rechtzeitig, auch wenn noch niemand da ist. Kommt zwei Stunden lang niemand, wird wieder abgesenkt. Ohne Uhrzeit beginnt das Heizen erst, wenn jemand heimkommt.</p>
      <p class="ga-text">Verstellst du einen Raum, während niemand da ist, gilt das bis zur nächsten Schaltzeit. „Verreist“ im Ferienplaner geht vor.</p>`;
  }
  app.innerHTML=bKopf('Heizung bei Abwesenheit','',{zurueck:"goScreen('automatik')"})+`<div class="b-seite">${meld}${h}</div>`;
}
const haStil=document.createElement('style'); haStil.textContent='.ha-uhr{height:44px;min-width:112px;padding:0 10px;border:0;border-radius:12px;background:var(--leise);color:var(--t1);font:inherit}.ha-ein{display:flex;flex-direction:column;gap:12px}.ha-ein p{display:flex;gap:10px;margin:0;font-size:15px;line-height:1.4}.ha-ein p i{flex:none;font-size:20px;line-height:21px}.ha-zwei{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ha-zwei>button{width:100%;height:48px}'; document.head.appendChild(haStil);
FHEM.registerScreen({id:'heizabsenkung',render:renderHeizabsenkung,
  menu:{where:'automatik',reihe:26,farbe:'heiz',icon:'ti-temperature-minus',label:'Heizung bei Abwesenheit',sub:'Räume absenken, wenn niemand da ist',stand:()=>{ if(!haDa()) return ''; const n=haRaeume().filter(r=>/^(ab|gesendet)$/.test(haStand(r.g)?.ph||'')).length; return haAttr('aus')==='1'?'Aus':n?`${n} ${n===1?'Raum':'Räume'} abgesenkt`:'An'; }}});

// ── Anknüpfung ───────────────────────────────────────────
// Auf der Seite einer Person: welche Räume nur nach ihr gehen
FHEM.on('anwesenheit.person',p=>{
  if(!haDa()||!p.g) return;
  const R=haRaeume().sort((a,b)=>haPasst(b.g,p)-haPasst(a.g,p)); if(!R.length) return;
  return bUeber('Räume, die sich danach richten')+`<div class="b-karte b-liste">${R.map(r=>{ const a=r.wer.filter(x=>x!==p.g).map(haPersonName).filter(Boolean); return `<label class="b-zeile"><span class="b-haupt">${bFleck('ti-temperature','heiz')}<span><b>${HX(haName(r.g))}</b>${a.length?`<small>auch nach ${HX(haListe(a))}</small>`:''}</span></span><input type="checkbox" ${r.wer.includes(p.g)?'checked':''} onchange="haWer('${r.g}','${p.g}',this.checked)" aria-label="${HX(haName(r.g))}"></label>`; }).join('')}</div><p class="ga-text">Ist ${HX(p.alt||p.name)} weg, sinkt dort die Temperatur. Alle übrigen Räume warten, bis niemand mehr da ist.</p>`;
});
FHEM.on('anwesenheit.start',()=>haPersonen().length?`<button class="b-breit" onclick="HAS.raum='';goScreen('heizabsenkung');scrollTo(0,0)">${bFleck('ti-temperature-minus','heiz')}<span><b>Heizung bei Abwesenheit</b><small>${haDa()?haAttr('aus')==='1'?'Ausgeschaltet':'Räume absenken, wenn jemand weg ist':'Noch nicht eingerichtet'}</small></span>${bIcon('ti-chevron-right')}</button>`:undefined);
FHEM.on('heizung.abgesenkt',n=>{
  const r=haDa()&&haRaeume().find(x=>x.g===n), s=r&&haStand(n); if(!s||!/^(ab|gesendet|zurueck)$/.test(s.ph)) return;
  const wer=haNach(r); return {ziel:s.ziel,text:s.ph==='zurueck'?'Es ist wieder jemand da. Der Heizplan gilt, sobald das Ventil geantwortet hat.':`${s.ph==='ab'?'Abgesenkt':'Wird abgesenkt'} auf ${haGrad(s.ziel)}, weil ${wer?`${wer} weg ${r.wer.length>1?'sind':'ist'}`:'niemand zuhause ist'}.`,js:`HAS.raum='${n}';goScreen('heizabsenkung');scrollTo(0,0)`};
});
Object.assign(window,{HAS,haEinschalten,haAendern,haMit,haWer,haWarten,haWert,haAn,haRueckSetzen,haAlle,haVorschlag,haMessung,haRaeume,haLaden,haTakt,haStand});
window.renderHeizabsenkung=renderHeizabsenkung;
// Solange Heizung oder ein Gerät zu sehen ist, den Stand frisch halten
setInterval(()=>{ if(document.hidden||HAS.laden||!haDa()||!['dash','verwaltung'].includes(S.screen)) return; gaNachladen([HA]).catch(()=>{}); },30000);
// Neuen Ablauf nach einem Update selbst nach FHEM bringen
const _haStart=setInterval(()=>{ if(['loading','setup'].includes(S.screen)||!S.allDevices.length) return; clearInterval(_haStart); if(S.adminMode&&haDa()&&(parseInt(haAttr('heizabsenkungVersion'))||0)<+HA_VERSION) haAnlegen().then(()=>fhemPost('save')).catch(()=>{}); },1500);

// Vor dem Aus- und Abschalten heizt alles wieder nach Plan
async function haAlleZurueck(){ await haSetzen('aus','1'); await haTakt(); }
FHEM.registerFunktion('heizabsenkung',{
  async ausschalten(){ if(await gvDa(HA)){ const alt=(await fhemJson('jsonlist2 '+HA)).Results?.[0]?.Attributes?.aus; await gaOk(`setreading ${HA} vorher ${alt||0}`); await haAlleZurueck(); await fhemPost('save'); } },
  async einschalten(){ if(await gvDa(HA)){ const v=(await fhemJson('jsonlist2 '+HA)).Results?.[0]?.Readings?.vorher?.Value; if(v!=='1') await haSetzen('aus',''); await fhemPost('save'); } },
  async entfernen(){
    if(!await gvDa(HA)) return; await haAlleZurueck();
    // Funkventile brauchen einen Moment, bis sie "nach Plan" bestätigen
    for(let i=0;i<20&&Object.keys((await fhemJson('jsonlist2 '+HA)).Results?.[0]?.Readings||{}).some(k=>k.startsWith('s_'));i++){ await new Promise(r=>setTimeout(r,1500)); await fhemPost(`set n.${HA} execNow`); }
    for(const n of ['n.'+HA,HA]) if(await gvDa(n)) await gaOk('delete '+n); await fhemPost('save');
  }
});
FHEM.on('fest',()=>/^(n\.)?(Heizabsenkung)(\.|$)/); // Namen, die sich nicht ändern lassen

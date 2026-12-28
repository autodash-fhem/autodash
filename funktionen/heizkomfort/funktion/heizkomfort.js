// Funktion: Komfort-Knopf für Heizkörperventile. Jeder Tipp verlängert um eine Stunde.
//
// FHEM:  Heizkomfort    Attribut temperaturen "Ventil=Temperatur …" (ohne Eintrag 20)
//          Befehle über Readings:  start "Ventil Temperatur Art", stopp "Ventil", pruefen
//          k_<Ventil>  "Ende|Temperatur|Phase|Ziel|gesendet|Versuche|vorher Modus|vorher Ziel|Art"
//        n.Heizkomfort  der Ablauf; prüft jede Minute, aber nur solange ein Komfort läuft
//
// MAX bekommt "auto 20": Das gilt bis zur nächsten Schaltzeit, danach schickt FHEM es bei Bedarf neu.
// Fällt FHEM aus, kehrt das Ventil so von selbst zum Plan zurück. Weitere Tipps kosten keinen Funk.
// Heizt der Plan gerade wärmer, bleibt es dabei. Wer von Hand verstellt, beendet den Komfort.
const HK='Heizkomfort', HK_VERSION='1', HK_GRAD=20, HK_MAX=12;
const HK_ABLAUF=String.raw`{
my $n="Heizkomfort";my $h=$defs{$n};
if($h){
my $t=time();my @l=localtime($t);my $uhr=sprintf("%02d:%02d",$l[2],$l[1]);my $tag=("Sun","Mon","Tue","Wed","Thu","Fri","Sat")[$l[6]];
my $zahl=sub{my $v=$_[0]//"";return 4.5 if($v=~/^off/);return 30.5 if($v=~/^on/);$v=~/(-?\d+(?:\.\d+)?)/?$1+0:undef;};
my $plan=sub{my($g)=@_;my $x;
my ($r)=grep{/^weekprofile-\d-$tag-time$/} keys %{$defs{$g}{READINGS}};
if($r){my @z=split(/\//,ReadingsVal($g,$r,""));(my $k=$r)=~s/time$/temp/;my @p=map{$zahl->($_)} split(/\//,ReadingsVal($g,$k,""));
foreach my $i (0..$#z){$x=$p[$i] if(defined($p[$i])&&$z[$i]=~/(\d\d:\d\d)/&&$1 le $uhr);}}
return $x;};
my $rd=sub{return ReadingsVal($_[0],"desiredTemperature","") ne ""?"desiredTemperature":"desired-temp";};
my $mein=sub{my($g,$p)=@_;return ($p->{dst}//"") eq ($defs{$g}{addr}//"-")&&($p->{cmd}//"") eq "SetTemperature";};
my $schlange=sub{my($g)=@_;my $q=$defs{$g}{IODev};$q=ref($q) eq "HASH"?$q->{sendQueue}:undef;return ref($q) eq "ARRAY"?$q:[];};
my $setze=sub{my($g,$art,$wie,$x)=@_;$x=sprintf("%.1f",$x);
if($art eq "m"){my $q=$schlange->($g);
if(@{$q}>1){my $e=shift @{$q};@{$q}=($e,grep{!$mein->($g,$_)||$_->{sent}} @{$q});}
return CommandSet(undef,"$g desiredTemperature $wie $x");}
return CommandSet(undef,"$g ".$rd->($g)." $x");};
my $stopp="";
if($EVENT=~/^start:? (\S+) ([\d.]+) (\w)/){
my($g,$x,$art)=($1,$2,$3);
if($defs{$g}){
my @k=split(/\|/,ReadingsVal($n,"k_$g",""),-1);
if(@k&&$k[2] ne "zurueck"){$k[0]+=3600;$k[0]=int($t+${HK_MAX}*3600) if($k[0]>$t+${HK_MAX}*3600);$k[1]=$x;}
else{
my $weg=ReadingsVal("Heizabsenkung","s_$g","");
my $m=$art eq "m"?ReadingsVal($g,"mode","auto"):"auto";$m="auto" if($weg ne ""||@k&&$k[6] eq "auto");$m="manual" if($m ne "auto");
my $s=$zahl->(ReadingsVal($g,$rd->($g),""));if($weg ne ""){my $v=(split(/\|/,$weg))[4];$s=$v if(defined($v)&&$v ne "");}$s=$k[7] if(@k&&$k[7] ne "");
@k=(int($t+3600),$x,"","",0,0,$m,$s//"",$art);
delete $defs{Heizabsenkung}{READINGS}{"s_$g"} if($weg ne "");
}
setReadingsVal($h,"k_$g",join("|",@k),FmtDateTime($t));
}}
elsif($EVENT=~/^stopp:? (\S+)/){$stopp=$1;}
my $anzahl=0;
foreach my $g (map{/^k_(.+)$/?$1:()} keys %{$h->{READINGS}}){
if(!$defs{$g}){delete $h->{READINGS}{"k_$g"};next;}
my($ende,$x,$ph,$ziel,$zeit,$v,$vm,$vs,$art)=split(/\|/,ReadingsVal($n,"k_$g",""),-1);
my $soll=$zahl->(ReadingsVal($g,$rd->($g),""))//0;my $p=$art eq "m"?$plan->($g):undef;
my $m=$art eq "m"?ReadingsVal($g,"mode","auto"):$vm;my $w=$art eq "m"?scalar(grep{$mein->($g,$_)} @{$schlange->($g)}):0;
my $weg=0;
if($ph ne "zurueck"&&$t<$ende&&($stopp eq ""||($stopp ne $g&&$stopp ne "alle"))){
my $will=(defined($p)&&$vm eq "auto"&&$p>$x)?$p:$x;my $los=0;
if(abs($soll-$will)<0.05&&$m eq $vm&&!($ph eq ""&&$w)){$ph="ok";$ziel=$will;$v=0;}
elsif($ph eq ""){$los=1;}
elsif($ph eq "gesendet"){if($ziel ne ""&&abs($ziel-$will)>=0.05){$los=1;}elsif($t-$zeit>=900&&!$w){$los=1;$v++;}}
elsif($ziel ne ""&&abs($ziel-$will)>=0.05&&abs($soll-$ziel)<0.05){$los=1;}
elsif(defined($p)&&abs($soll-$p)<0.05){$los=1;}
else{$weg=1;}
if($los){$setze->($g,$art,$vm,$will);$ph="gesendet";$ziel=$will;$zeit=int($t);}
$anzahl++ if(!$weg);
}
else{
my $z=$vm eq "auto"?$p//$vs:$vs;$z=$x if($z eq "");
if($ph ne "zurueck"){
if($ph ne "gesendet"&&!$w&&$m eq $vm&&abs($soll-$z)<0.05){$weg=1;}
else{$setze->($g,$art,$vm,$z);$ph="zurueck";$ziel=$z;$zeit=int($t);$v=0;$weg=1 if($art ne "m");}
}
elsif(!$w&&$m eq $vm&&abs($soll-$z)<0.05){$weg=1;}
elsif($t-$zeit>=900&&!$w){if($v<4){$setze->($g,$art,$vm,$z);$ziel=$z;$zeit=int($t);$v++;}else{$weg=1;}}
}
if($weg){delete $h->{READINGS}{"k_$g"};}
else{setReadingsVal($h,"k_$g",join("|",$ende,$x,$ph,$ziel,$zeit,$v,$vm,$vs,$art),FmtDateTime($t));}
}
readingsSingleUpdate($h,"state",$anzahl,1) if(ReadingsVal($n,"state","") ne $anzahl);
fhem("sleep 60 heizkomfort quiet".chr(59)." setreading $n pruefen 1") if(grep{/^k_/} keys %{$h->{READINGS}});
WriteStatefile() if($EVENT=~/^st/);
}
}`.replaceAll('${HK_MAX}',HK_MAX);

const HKS={ort:{},laeuft:null};
const hkDev=n=>S.allDevices.find(d=>d.Internals?.NAME===n), hkDa=()=>!!hkDev(HK)&&!!hkDev('n.'+HK);
const hkArt=n=>{ const d=hkDev(n), R=d?.Readings||{}; return !d||R.SOLL!==undefined?'':d.Internals.TYPE==='MAX'?(/thermostat/i.test(d.Internals.DEF||'')?'m':''):R['desired-temp']||R.desiredTemperature?'h':''; };
const hkTemps=()=>Object.fromEntries((hkDev(HK)?.Attributes?.temperaturen||'').split(' ').filter(Boolean).map(x=>x.split('=')));
const hkTemp=n=>parseFloat(hkTemps()[n])||HK_GRAD, hkZahl=x=>String(x).replace('.',',')+'°';
function hkStand(n){
  const o=HKS.ort[n]; if(o&&Date.now()<o.bis) return o.ende?{ende:o.ende,temp:o.temp}:null;
  const v=hkDev(HK)?.Readings?.['k_'+n]?.Value; if(!v) return null; const k=v.split('|'); return k[2]==='zurueck'||+k[0]*1000<Date.now()?null:{ende:+k[0],temp:parseFloat(k[1])};
}
const hkUhr=s=>new Date(s*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
const hkLaden=()=>gaNachladen([HK,'n.'+HK]);
// Einmal anlegen, auch wenn zwei Tipps gleichzeitig kommen
const hkAnlegen=()=>HKS.laeuft??=(async()=>{
  if(!await gvDa(HK)){ await gaOk(`define ${HK} dummy`); await gaOk(`attr ${HK} alias Komfort-Knopf`); await gaOk(`attr ${HK} room System`); }
  await gaOk(`attr ${HK} userattr temperaturen heizkomfortVersion`);
  await gvTu('CommandDefMod',`n.${HK} notify global:INITIALIZED|${HK}:(start|stopp|pruefen):.* ${HK_ABLAUF.replace(/\n/g,'')}`);
  await gaOk(`attr n.${HK} room System`); await gaOk(`attr ${HK} heizkomfortVersion ${HK_VERSION}`); await fhemPost('save'); await hkLaden();
})().finally(()=>{ HKS.laeuft=null; });
const hkZeichnen=()=>{ if(['dash','verwaltung'].includes(S.screen)){ const y=scrollY; render(); scrollTo(0,y); } };
async function hkBefehl(n,cmd,o){
  HKS.ort[n]={...o,bis:Date.now()+15000}; hkZeichnen();
  try{ if(!hkDa()) await hkAnlegen(); await gaOk(`setreading ${HK} ${cmd}`); await new Promise(r=>setTimeout(r,500)); await gaNachladen([HK,...(hkDev('Heizabsenkung')?['Heizabsenkung']:[])]); }
  catch(e){ showToast('Nicht übernommen: '+e.message,true); }
  // Weitere Tipps abwarten, damit die Anzeige nicht springt
  if(HKS.ort[n]===undefined||HKS.ort[n].nr===o.nr) delete HKS.ort[n]; hkZeichnen();
}
let _hkNr=0;
function hkKlick(n){
  if(S.deviceConfig?.[n]?.locked) return;
  const s=hkStand(n), t=hkTemp(n), jetzt=Math.floor(Date.now()/1000), ende=(s?s.ende:jetzt)+3600; if(ende>jetzt+HK_MAX*3600+60){ showToast(`Mehr als ${HK_MAX} Stunden am Stück gehen nicht`); return; }
  return hkBefehl(n,`start ${n} ${t} ${hkArt(n)}`,{ende,temp:t,nr:++_hkNr});
}
const hkEnde=n=>hkBefehl(n,`stopp ${n}`,{ende:0,nr:++_hkNr});
let _hkWarten;
function hkTempUm(n,d){
  const neu=Math.max(15,Math.min(28,hkTemp(n)+d)), T=hkTemps(); T[n]=neu; const v=Object.entries(T).filter(([,x])=>+x!==HK_GRAD).map(x=>x.join('=')).join(' ');
  const dev=hkDev(HK); if(dev){ dev.Attributes??={}; dev.Attributes.temperaturen=v; hkZeichnen(); }
  clearTimeout(_hkWarten); _hkWarten=setTimeout(async()=>{ try{ if(!hkDa()) await hkAnlegen(); if(v) await gaOk(`attr ${HK} temperaturen ${v}`); else await fhemPost(`deleteattr ${HK} temperaturen`); await fhemPost('save'); await hkLaden(); hkZeichnen(); }catch(e){ showToast('Nicht gespeichert: '+e.message,true); } },dev?700:0);
}
function hkKnoepfe(n){
  const s=hkStand(n), t=hkTemp(n);
  return s?`<button class="hk an" onclick="hkKlick('${n}')" aria-label="${escapeHtml(nameVon(n))}: eine Stunde länger">${bIcon('ti-flame')}<span>${hkZahl(s.temp)} bis ${hkUhr(s.ende)}</span><b>+1 Std.</b></button><button class="hk zu" onclick="hkEnde('${n}')" aria-label="${escapeHtml(nameVon(n))}: Komfort beenden">${bIcon('ti-x')}</button>`
    :`<button class="hk" onclick="hkKlick('${n}')" aria-label="${escapeHtml(nameVon(n))}: eine Stunde auf ${hkZahl(t)}">${bIcon('ti-flame')}<span>1 Std. ${hkZahl(t)}</span></button>`;
}
FHEM.on('heizung.zeile',n=>hkArt(n)&&!S.deviceConfig?.[n]?.locked?`<div class="hk-reihe">${hkKnoepfe(n)}</div>`:undefined);
FHEM.on('heizung.komfort',n=>!!hkStand(n)||undefined);
FHEM.on('heizung.geraet',n=>{
  if(!hkArt(n)) return; const s=hkStand(n), t=hkTemp(n);
  return `<div class="b-karte hk-karte"><fieldset ${S.deviceConfig?.[n]?.locked?'disabled':''}><div class="b-zwei"><span><b>Komfort</b><small>${s?`Danach heizt der Raum wieder nach Plan`:'Jeder Tipp heizt eine Stunde länger'}</small></span><span class="hk-temp">${bRund('ti-minus','Komfort-Temperatur niedriger',`hkTempUm('${n}',-.5)`)}<b>${hkZahl(t)}</b>${bRund('ti-plus','Komfort-Temperatur höher',`hkTempUm('${n}',.5)`)}</span></div><div class="hk-reihe">${hkKnoepfe(n)}</div></fieldset></div>`;
});
const hkStil=document.createElement('style'); hkStil.textContent=`.b-zeile:has(>.hk-reihe){flex-wrap:wrap}.hk-reihe{display:flex;gap:8px;flex-basis:100%}.b-zeile>.hk-reihe{padding-left:64px;margin-top:-2px}
.hk{display:inline-flex;align-items:center;gap:7px;height:44px;padding:0 16px 0 12px;border:0;border-radius:22px;background:var(--cont);color:var(--auf-cont);font:600 14px var(--font);cursor:pointer;white-space:nowrap}.hk i{font-size:19px}.hk.an{background:var(--prim);color:var(--auf-prim)}.hk.an b{font-weight:600;padding-left:9px;border-left:1px solid color-mix(in oklab,currentColor 35%,transparent)}.hk.zu{width:44px;padding:0;justify-content:center}
.hk-karte{margin-bottom:12px}.hk-karte fieldset{border:0;margin:0;padding:0;min-width:0}.hk-karte fieldset:disabled{opacity:.5}@media(max-width:370px){.b-zeile>.hk-reihe:has(.an){padding-left:0}}.hk-karte .hk-reihe{margin-top:14px}.hk-karte .hk:first-child{flex:1;justify-content:center;height:50px;border-radius:25px;font-size:16px}.hk-karte .hk.zu{width:50px;height:50px;border-radius:25px}.hk-temp{display:flex;align-items:center;gap:8px;flex:none!important}.hk-temp>b{min-width:46px;text-align:center;font-size:17px}`; document.head.appendChild(hkStil);
Object.assign(window,{HKS,hkKlick,hkEnde,hkTempUm,hkStand,hkAnlegen});
// Restzeit und Ende auf allen Geräten aktuell halten
setInterval(async()=>{ if(document.hidden||!hkDa()||S.screen!=='dash'&&!(S.screen==='verwaltung'&&GV.v==='geraet')) return; const l=()=>Object.entries(hkDev(HK)?.Readings||{}).filter(([k])=>k.startsWith('k_')).map(([k,v])=>k+v.Value.split('|').slice(0,3)).join(); const a=l(); await gaNachladen([HK]).catch(()=>{}); if(a!==l()&&app.querySelector('.hk')) hkZeichnen(); },20000);
const _hkStart=setInterval(()=>{ if(['loading','setup'].includes(S.screen)||!S.allDevices.length) return; clearInterval(_hkStart); if(S.adminMode&&(!hkDa()||(parseInt(hkDev(HK).Attributes?.heizkomfortVersion)||0)<+HK_VERSION)) hkAnlegen().then(hkZeichnen).catch(()=>{}); },1500);

async function hkAlleZurueck(){
  await fhemPost(`setreading ${HK} stopp alle`);
  for(let i=0;i<20&&Object.keys((await fhemJson('jsonlist2 '+HK)).Results?.[0]?.Readings||{}).some(k=>k.startsWith('k_'));i++){ await new Promise(r=>setTimeout(r,1500)); await fhemPost(`setreading ${HK} pruefen 1`); }
}
FHEM.registerFunktion('heizkomfort',{
  async ausschalten(){ if(await gvDa(HK)) await fhemPost(`setreading ${HK} stopp alle`); },
  async entfernen(){ if(!await gvDa(HK)) return; await hkAlleZurueck(); for(const n of ['n.'+HK,HK]) if(await gvDa(n)) await gaOk('delete '+n); await fhemPost('save'); }
});
FHEM.on('fest',()=>/^(n\.)?(Heizkomfort)(\.|$)/); // Namen, die sich nicht ändern lassen

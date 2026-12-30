// Funktion: Auto, Teil Laden und Verbrauch. Ladebuch, Strecke, Verbrauch, Kosten, Warnungen, Meldungen aufs Handy.
//
// n.AutoBuch (notify) wertet zwanzig Sekunden nach neuen Werten den Stand aus. Dateien in ./log:
//   autodash-auto        L Beginn Ende von% bis% kWh zuHause Cent       eine Ladung
//                        T Datum km kWhFahrt kWhStand Außentemperatur 12V Cent kmGemessen   ein Tag, "-" = unbekannt
//                        S Sekunden % Reichweite                        Ladestand, 40 Tage lang
//   autodash-auto.stand  Zwischenstand des laufenden Tages und der laufenden Ladung
// kWh rechnen mit dem Ladestand und der Kapazität, die das Auto meldet. Orte und Uhrzeiten von Fahrten stehen nirgends.
// Attribute von AutoStand: strompreis "Cent zu Hause Cent unterwegs", autoMelden "voll offen warnung"
const E=escapeHtml, AT='AutoStand', BU_N='n.AutoBuch', BU_DATEI='./log/autodash-auto', BU_VERLUST=0.1, BU_NAH=0.25;
const BU={offen:false,da:false,laedt:false,zeit:0,L:[],T:[],P:[],monat:0,tag:-1,alle:{}};
const BU_PERL=String.raw`{my $n="AutoStand";RemoveInternalTimer("AutoBuch");InternalTimer(gettimeofday()+20,sub{
my $o="./log/autodash-auto";my $t=int(time());my @l=localtime($t);my $tag=sprintf("%04d-%02d-%02d",$l[5]+1900,$l[4]+1,$l[3]);
my $soc=ReadingsNum($n,"ladestand",-1);return if($soc<=0||$soc>100);
my $km=ReadingsNum($n,"kilometer",0);my $cap=ReadingsNum($n,"kapazitaet",0);my $v=ReadingsNum($n,"batterie12",0);
my $ja=sub{ReadingsVal($n,$_[0],"")=~/^(true|1)$/i?1:0};my $laedt=$ja->("laedt");my $faehrt=$ja->("faehrt");
my $au=ReadingsVal($n,"aussen","");$au="-" if($au!~/^-?\d+(\.\d+)?$/);
my ($pd,$pu)=split(/ /,AttrVal($n,"strompreis",""));$pd||="-";$pu||="-";
my %m;if(open(my $d,"<","$o.stand")){while(<$d>){$m{$1}=$2 if(/^(\w+)=(.+)$/);}close($d);}
my $push=sub{my($art,$text)=@_;return if(AttrVal($n,"autoMelden","")!~/\b$art\b/);my $th=ReadingsVal("Benachrichtigungen.Topic","state","");
return if($th!~/^[\w\-]+$/||ReadingsVal("Benachrichtigungen","state","off") ne "on");require HttpUtils;
HttpUtils_NonblockingGet({url=>"https://ntfy.sh/".$th,method=>"POST",data=>$text,header=>"Title: Auto",timeout=>10,callback=>sub{}});};
my @aus;
if(($m{tag}||"") ne $tag){
push(@aus,sprintf("T %s %.1f %.2f %.2f %s %s %s %.1f",$m{tag},$m{km}||0,$m{fahrt}||0,$m{steh}||0,$m{tn}?sprintf("%.1f",$m{ts}/$m{tn}):"-",$m{v}||"-",$pd,$m{fk}||0)) if($m{tag});
delete @m{qw(km fahrt fk steh ts tn v)};$m{tag}=$tag;
if($m{pr}&&$t-$m{pr}<30*86400){}else{$m{pr}=$t;my @b;if(open(my $d,"<",$o)){@b=grep{!/^S (\d+)/||$1>$t-40*86400} <$d>;close($d);if(open(my $e,">","$o.neu")){print $e @b;close($e);rename("$o.neu",$o);}}}
}
if(defined($m{soc})){
my $dk=($m{ka}||0)>0&&$km>$m{ka}?$km-$m{ka}:0;$dk=0 if($dk>1500);my $e=($m{soc}-$soc)*$cap/100;
if($m{lad}||$laedt||$e< -0.05*$cap){$m{km}+=$dk if($dk);}
elsif($dk>0||$faehrt){$m{km}+=$dk;if($dk<20||$e/$dk>0.05){$m{fahrt}+=$e;$m{fk}+=$dk;if($au ne "-"&&$dk>0){$m{ts}+=$au*$dk;$m{tn}+=$dk;}}}
elsif($e>0){$m{steh}+=$e;}
}
if($laedt){if(!$m{lad}){$m{lad}=$t;$m{ls}=$soc;$m{lh}=ReadingsVal($n,"entfernung","")=~/^([\d.]+)$/&&$1<0.25?1:0;}$m{lz}=$t;}
elsif($m{lad}){
if($soc-$m{ls}>=1){push(@aus,sprintf("L %d %d %s %s %.2f %d %s",$m{lad},$t-$m{lz}>900?$m{lz}:$t,$m{ls},$soc,($soc-$m{ls})*$cap/100,$m{lh},$m{lh}?$pd:$pu));$push->("voll","Das Auto hat fertig geladen: ".int($soc+0.5)." Prozent");}
delete @m{qw(lad ls lh lz)};}
if($v>9&&$v<13.3&&!$laedt&&!$faehrt){$m{v}=$v;
if($v<11.9&&$t-($m{wv}||0)>3*86400){$m{wv}=$t;$push->("warnung","Die 12-Volt-Batterie im Auto ist schwach: $v Volt");}}
my @r=map{ReadingsNum($n,"reifen_$_",0)} qw(vl vr hl hr);
if(!grep{$_<=0} @r){my $x=abs($r[0]-$r[1])>=0.3||abs($r[2]-$r[3])>=0.3||grep{$_<2} @r;
if($x&&$t-($m{wr}||0)>3*86400){$m{wr}=$t;$push->("warnung","Reifendruck am Auto prüfen");}}
if($m{f}&&!$faehrt){RemoveInternalTimer("AutoZu");InternalTimer(gettimeofday()+240,sub{$push->("offen","Das Auto ist nicht abgeschlossen") if(ReadingsVal($n,"verriegelt","")=~/^(false|0)$/i&&!$ja->("faehrt"));},"AutoZu");}
$m{f}=$faehrt;
if(!defined($m{ps})||abs($soc-$m{ps})>=1||$t-$m{pz}>=21600){push(@aus,"S $t $soc ".ReadingsNum($n,"reichweite",0));$m{ps}=$soc;$m{pz}=$t;}
$m{soc}=$soc;$m{ka}=$km if($km>0);
if(@aus&&open(my $d,">>",$o)){print $d "$_\n" foreach(@aus);close($d);}
if(open(my $d,">","$o.standneu")){print $d "$_=$m{$_}\n" foreach(sort keys %m);close($d);rename("$o.standneu","$o.stand");}
},"AutoBuch");undef}`;
async function buAnlegen(){ await gvTu('CommandDefMod',`${BU_N} notify AutoStand:(laedt|ladestand|kilometer|stand):.* ${BU_PERL}`); await gaOk(`attr ${BU_N} room System`); }
async function buWeg(){ if(await gvDa(BU_N)) await gaOk('delete '+BU_N); await gaPerl(`{unlink("${BU_DATEI}","${BU_DATEI}.stand","${BU_DATEI}.neu","${BU_DATEI}.standneu");RemoveInternalTimer("AutoBuch");RemoveInternalTimer("AutoZu");""}`); Object.assign(BU,{L:[],T:[],P:[],da:false}); }

// ── Lesen und rechnen ────────────────────────────────────
async function buLaden(){
  if(BU.laedt) return; BU.laedt=true;
  try{
    const t=await gaPerl(`{my $x="";foreach my $f ("${BU_DATEI}","${BU_DATEI}.stand"){if(open(my $d,"<",$f)){local $/;$x.=<$d>//"";close($d);}$x.="#\\n";}$x}`), [a,b]=t.split('#\n');
    const L=[],T=[],P=[], z=x=>x==='-'||x===undefined?null:+x;
    for(const r of a.split('\n')){ const w=r.trim().split(' ');
      if(w[0]==='L'){ const x={von:+w[1],bis:+w[2],s0:+w[3],s1:+w[4],kwh:+w[5],heim:w[6]==='1',ct:z(w[7])}, v=L.at(-1); if(v&&x.von-v.bis<1800&&v.heim===x.heim&&Math.abs(x.s0-v.s1)<=1.5){ v.bis=x.bis; v.s1=x.s1; v.kwh+=x.kwh; } else L.push(x); }
      else if(w[0]==='T') T.push({tag:w[1],km:+w[2],fahrt:+w[3],steh:+w[4],temp:z(w[5]),v:z(w[6]),ct:z(w[7]),fk:+w[8]});
      else if(w[0]==='S') P.push({t:+w[1],s:+w[2]}); }
    const m=Object.fromEntries((b||'').split('\n').filter(x=>x.includes('=')).map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
    if(m.tag) T.push({tag:m.tag,km:+m.km||0,fahrt:+m.fahrt||0,steh:+m.steh||0,temp:+m.tn?m.ts/m.tn:null,v:z(m.v),ct:null,fk:+m.fk||0});
    Object.assign(BU,{L,T,P,da:true,zeit:Date.now()});
  }catch(e){ console.warn('Auto:',e); }
  BU.laedt=false;
}
const buPreise=()=>{ const [a,b]=(AU_.d?.Attributes?.strompreis||'').split(' '); return [+a||0,+b||0]; };
const buZ=(x,n=1)=>Number(x).toLocaleString('de-DE',{minimumFractionDigits:n,maximumFractionDigits:n}), buEuro=x=>x.toLocaleString('de-DE',{style:'currency',currency:'EUR'});
// Bezahlt wird, was die Steckdose abgibt: etwa ein Zehntel mehr, als im Akku ankommt
const buKosten=l=>{ const ct=l.ct||buPreise()[l.heim?0:1]; return ct?l.kwh/(1-BU_VERLUST)*ct/100:null; };
const buTagKosten=t=>{ const ct=t.ct||buPreise()[0]; return ct?Math.max(0,t.fahrt)/(1-BU_VERLUST)*ct/100:null; };
const buGut=t=>t.fk>=1&&t.fahrt>0&&t.fahrt/t.fk>.04&&t.fahrt/t.fk<.8; // fk: Kilometer, zu denen der Verbrauch bekannt ist
const buSchnitt=T=>{ const l=T.filter(buGut), k=l.reduce((a,t)=>a+t.fk,0); return k?{km:k,v:l.reduce((a,t)=>a+t.fahrt,0)/k*100}:null; };
function buVerbrauch(){ // die letzten Fahrtage, bis 150 km zusammen sind; am Anfang der Wert vom Auto
  const l=[]; let k=0; for(let i=BU.T.length-1;i>=0&&k<150;i--) if(buGut(BU.T[i])){ l.push(BU.T[i]); k+=BU.T[i].fk; }
  if(k>=20) return {...buSchnitt(l),eigen:true}; const a=atZahl('seit_km'), b=atZahl('seit_kwh'); return a>=10&&b>0&&b/a<.8?{km:a,v:b/a*100}:null;
}
function buReichweite(){ const v=buVerbrauch(), s=atZahl('ladestand'), c=atZahl('kapazitaet'); return v&&s&&c?s/100*c/v.v*100:null; }

// ── Warnungen ────────────────────────────────────────────
const BU_REIFEN=[['reifen_vl','Vorne links'],['reifen_vr','Vorne rechts'],['reifen_hl','Hinten links'],['reifen_hr','Hinten rechts']];
function buReifen(){
  const w=BU_REIFEN.map(([k,t])=>({t,p:atZahl(k)||0})); if(w.every(x=>!x.p)) return null;
  for(const [a,b] of [[0,1],[2,3]]) if(w[a].p&&w[b].p&&Math.abs(w[a].p-w[b].p)>=.3) w[w[a].p<w[b].p?a:b].wenig=true; w.forEach(x=>{ if(x.p&&x.p<2) x.wenig=true; }); return w;
}
function bu12(){ // nur Ruhewerte: beim Fahren und Laden wird die kleine Batterie selbst geladen
  const v=atZahl('batterie12'); if(!v) return ''; if(!atJa('laedt')&&!atJa('faehrt')&&v<12) return 'niedrig';
  const T=BU.T.filter(t=>t.v).slice(-14); if(T.length<8) return ''; const neu=T.slice(-3).reduce((a,t)=>a+t.v,0)/3, alt=Math.max(...T.slice(0,-3).map(t=>t.v)); return alt-neu>=.4?'fällt':'';
}
function buWarnungen(){
  const o=[], b=bu12(), r=buReifen()?.filter(x=>x.wenig)||[];
  if(b) o.push(['12-Volt-Batterie prüfen',b==='niedrig'?`Die kleine Batterie hat nur ${buZ(atZahl('batterie12'))} Volt. Ist sie leer, lässt sich das Auto nicht mehr öffnen und starten.`:'Die Spannung der kleinen Batterie sinkt seit Tagen.']);
  if(r.length) o.push(['Reifendruck prüfen',r.map(x=>`${x.t} ${buZ(x.p)} bar`).join(', ')+'. Das ist deutlich zu wenig.']); return o;
}

// ── Seite ────────────────────────────────────────────────
const buUhr=t=>new Date(t*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}), buTag=d=>d.toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit'}), buIso=d=>d.toLocaleDateString('sv-SE');
function buAuf(){ BU.offen=true; BU.monat=0; BU.tag=-1; BU.alle={}; atMalen(); scrollTo(0,0); buLaden().then(atMalen); }
function buZu(){ BU.offen=false; atMalen(); scrollTo(0,0); }
function buMonat(d){ BU.monat=Math.min(0,BU.monat+d); atMalen(); }
function buWahl(i){ BU.tag=i; atMalen(); }
async function buPreis(){
  const w=['bu-p1','bu-p2'].map(i=>parseFloat(($(i)?.value||'').replace(',','.'))||0); if(w.some(x=>x<0||x>200)){ showToast('Trag den Preis in Cent ein, zum Beispiel 32',true); return; }
  document.activeElement?.blur(); try{ if(w[0]||w[1]) await gaOk(`attr ${AT} strompreis ${w[0]} ${w[1]}`); else await gaOk(`deleteattr ${AT} strompreis`); await fhemPost('save'); await atLaden(); showToast('Gespeichert'); }catch(e){ showToast(e.message,true); } atMalen();
}
async function buMelden(k,an){
  const s=new Set((AU_.d?.Attributes?.autoMelden||'').split(' ').filter(Boolean)); an?s.add(k):s.delete(k);
  try{ await gaOk(s.size?`attr ${AT} autoMelden ${[...s].join(' ')}`:`deleteattr ${AT} autoMelden`); await fhemPost('save'); await atLaden(); }catch(e){ showToast(e.message,true); } atMalen();
}
function buAlle(k){ BU.alle[k]=!BU.alle[k]; atMalen(); }
const buKurz=(k,l,n)=>l.length>n+1?(BU.alle[k]?l:l.slice(0,n)).join('')+`<button class="back-btn st-neu" onclick="buAlle('${k}')">${BU.alle[k]?'Weniger zeigen':`Alle ${l.length} zeigen`}</button>`:l.join('');
const buZahl=(t,w,s='')=>`<div class="bu-zahl"><small>${t}</small><b>${w}</b>${s?`<small>${s}</small>`:''}</div>`;
function buBalken(){
  const T=BU.T.filter(buGut).slice(-14); if(T.length<2) return '<p class="ga-text" style="margin:0">Ab dem zweiten Tag mit einer Fahrt siehst du hier den Verbrauch je Tag.</p>';
  const i=BU.tag>=0&&BU.tag<T.length?BU.tag:T.length-1, t=T[i], W=T.map(x=>x.fahrt/x.fk*100), max=Math.max(...W), k=buTagKosten(t);
  return `<div class="bu-wahl"><b>${buZ(W[i])} kWh pro 100 km</b><small>${buTag(new Date(t.tag+'T12:00'))} · ${buZ(t.km,0)} km${k===null?'':' · '+buEuro(k)}${t.temp===null?'':' · '+buZ(t.temp,0)+'° draußen'}</small></div>
    <div class="bu-balken">${T.map((x,j)=>`<button class="${j===i?'an':''}" onclick="buWahl(${j})" aria-label="${buTag(new Date(x.tag+'T12:00'))}: ${buZ(W[j])} kWh pro 100 km"><span><i style="height:${Math.max(4,W[j]/max*100).toFixed(0)}%"></i></span><small>${+x.tag.slice(8)}.</small></button>`).join('')}</div>`;
}
function buKurve(){
  const bis=Date.now()/1000, von=bis-7*86400, vor=BU.P.filter(p=>p.t<von).at(-1), P=[...(vor?[{t:von,s:vor.s}]:[]),...BU.P.filter(p=>p.t>=von)]; if(P.length<2) return '';
  P.push({t:bis,s:atZahl('ladestand')??P.at(-1).s}); const X=t=>((t-von)/(bis-von)*700).toFixed(1), Y=s=>(100-s).toFixed(1), d='M'+P.map((p,i)=>i&&p.t-P[i-1].t>5400&&Math.abs(p.s-P[i-1].s)>1?`${X(p.t-1800)} ${Y(P[i-1].s)}L${X(p.t)} ${Y(p.s)}`:`${X(p.t)} ${Y(p.s)}`).join('L');
  const tage=[...Array(7)].map((_,i)=>{ const x=new Date(); x.setHours(0,0,0,0); x.setDate(x.getDate()-6+i); return x; });
  return `${bUeber('Ladestand, 7 Tage')}<div class="b-karte bu-kurve"><div class="bu-bild"><svg viewBox="0 0 700 100" preserveAspectRatio="none" role="img" aria-label="Ladestand der letzten sieben Tage, zwischen ${Math.round(Math.min(...P.map(p=>p.s)))} und ${Math.round(Math.max(...P.map(p=>p.s)))} Prozent">${[0,50,100].map(y=>`<line x1="0" x2="700" y1="${y}" y2="${y}"></line>`).join('')}<path d="${d}"></path></svg><small style="top:0">100 %</small><small style="top:50%">50 %</small></div><div class="bu-tage">${tage.map(x=>`<small style="left:${((x/1000-von)/(bis-von)*100).toFixed(1)}%">${x.toLocaleDateString('de-DE',{weekday:'short'}).replace('.','')}</small>`).join('')}</div></div>`;
}
function buHtml(){
  const heute=new Date(), M=new Date(heute.getFullYear(),heute.getMonth()+BU.monat,1), N=new Date(heute.getFullYear(),heute.getMonth()+BU.monat+1,1), a=buIso(M), b=buIso(N);
  const L=BU.L.filter(l=>l.von>=M/1000&&l.von<N/1000), T=BU.T.filter(t=>t.tag>=a&&t.tag<b), km=T.reduce((s,t)=>s+t.km,0), kwh=L.reduce((s,l)=>s+l.kwh,0), K=L.map(buKosten), teuer=K.some(x=>x!==null)?K.reduce((s,x)=>s+(x||0),0):null, ohne=L.filter((l,i)=>K[i]===null).length;
  const sch=buSchnitt(T), fk=T.map(buTagKosten), fahrt=T.length&&fk[0]!==null&&sch?T.filter(buGut).reduce((s,t)=>s+buTagKosten(t),0)/sch.km*100:null, steh=T.reduce((s,t)=>s+t.steh,0), v=buVerbrauch(), rw=buReichweite(), [p1,p2]=buPreise();
  const G=[['Unter 0°',-99,0],['0 bis 10°',0,10],['10 bis 20°',10,20],['Über 20°',20,99]].map(([t,x,y])=>[t,buSchnitt(BU.T.filter(d=>d.temp!==null&&d.temp>=x&&d.temp<y))]).filter(x=>x[1]&&x[1].km>=10), cap=atZahl('kapazitaet');
  const melden=(AU_.d?.Attributes?.autoMelden||'').split(' '), thema=gvDev('Benachrichtigungen.Topic')?.Readings?.state?.Value||'', kmH=atZahl('tag_km'), kwhH=atZahl('tag_kwh');
  const zwei=(k,t,s)=>`<div class="b-zwei"><span><b>${t}</b><small>${s}</small></span>${bSchalter(melden.includes(k),t,`buMelden('${k}',this.checked)`)}</div>`;
  return bKopf('Laden und Verbrauch','',{zurueck:'buZu()'})+`<div class="b-seite">${!BU.da?'<p class="ga-text">Wird geladen …</p>':`
    <div class="b-karte"><div class="bu-monat">${bRund('ti-chevron-left','Monat zurück','buMonat(-1)')}<b>${M.toLocaleDateString('de-DE',{month:'long',year:'numeric'})}</b>${BU.monat<0?bRund('ti-chevron-right','Monat vor','buMonat(1)'):'<span class="bu-platz"></span>'}</div>
      <div class="bu-zahlen">${buZahl('Gefahren',buZ(km,0)+' km')}${buZahl('Geladen',buZ(kwh)+' kWh',L.length===1?'1 Ladung':L.length+' Ladungen')}${buZahl('Verbrauch',sch?buZ(sch.v)+' kWh':'–','pro 100 km')}${buZahl('Ladekosten',teuer===null?'–':buEuro(teuer),fahrt===null?(p1?'':'Preis fehlt'):buEuro(fahrt)+' pro 100 km')}</div>
      ${ohne&&teuer!==null?`<p class="ga-text" style="margin:14px 0 0">Bei ${ohne===1?'einer Ladung':ohne+' Ladungen'} fehlt der Strompreis.</p>`:''}${steh>=.5?`<p class="ga-text" style="margin:14px 0 0">Im Stand gingen ${buZ(steh)} kWh weg, etwa beim Vorheizen.</p>`:''}</div>
    ${bUeber('Verbrauch')}<div class="b-karte">${rw?`<div class="bu-wahl bu-rw"><b>Etwa ${buZ(rw,0)} km Reichweite</b><small>Bei ${buZ(v.v)} kWh pro 100 km ${v.eigen?'auf deinen letzten Fahrten':'seit dem letzten Laden'}. Das Auto sagt ${buZ(atZahl('reichweite')||0,0)} km.</small></div>`:''}${buBalken()}${kmH>0?`<p class="ga-text" style="margin:14px 0 0">Heute laut Auto: ${buZ(kmH,0)} km${kwhH>0?`, ${buZ(kwhH)} kWh`:''}</p>`:''}</div>
    ${G.length>1&&cap?bUeber('Kälte und Wärme')+`<div class="b-karte bu-liste">${G.map(([t,x])=>`<div><span><b>${t}</b><small>${buZ(x.v)} kWh pro 100 km</small></span><strong>${buZ(cap/x.v*100,0)} km</strong></div>`).join('')}<p class="ga-text" style="margin:0">So weit kommst du mit vollem Akku.</p></div>`:''}
    ${bUeber('Fahrten je Tag')}<div class="b-karte bu-liste">${buKurz('tage',T.filter(t=>t.km>=.5).reverse().map(t=>{ const k=buTagKosten(t); return `<div><span><b>${buTag(new Date(t.tag+'T12:00'))}</b><small>${buGut(t)?`${buZ(t.fahrt)} kWh · ${buZ(t.fahrt/t.fk*100)} pro 100 km`:'Verbrauch nicht messbar'}</small></span><strong>${buZ(t.km,0)} km${k!==null&&buGut(t)?`<small>${buEuro(k)}</small>`:''}</strong></div>`; }),7)||'<p class="ga-text" style="margin:0">Noch keine Fahrten in diesem Monat.</p>'}</div>
    ${bUeber('Ladungen')}<div class="b-karte bu-liste">${buKurz('laden',[...L].reverse().map(l=>{ const k=buKosten(l); return `<div><span><b>${buTag(new Date(l.von*1000))}, ${buUhr(l.von)} bis ${buUhr(l.bis)}</b><small>${Math.round(l.s0)} auf ${Math.round(l.s1)} % · ${l.heim?'zu Hause':'unterwegs'}</small></span><strong>${buZ(l.kwh)} kWh${k===null?'':`<small>${buEuro(k)}</small>`}</strong></div>`; }),5)||'<p class="ga-text" style="margin:0">Noch keine Ladung in diesem Monat.</p>'}</div>
    ${buKurve()}
    ${bUeber('Strompreis')}<div class="b-karte at-form"><div class="st-zeiten"><label class="at-feld">Zu Hause, Cent<input id="bu-p1" type="text" inputmode="decimal" value="${p1?String(p1).replace('.',','):''}" placeholder="32"></label><label class="at-feld">Unterwegs, Cent<input id="bu-p2" type="text" inputmode="decimal" value="${p2?String(p2).replace('.',','):''}" placeholder="59"></label></div><button class="btn-primary" style="width:100%" onclick="buPreis()">Speichern</button>
      <p class="ga-text" style="margin:0">Preis pro Kilowattstunde. Beim Laden gehen etwa 10 % verloren, das ist in den Kosten geschätzt enthalten. Ein neuer Preis gilt ab dann, ältere Einträge behalten ihren.</p></div>
    ${bUeber('Aufs Handy melden')}<div class="b-karte st-liste">${thema?zwei('voll','Fertig geladen','Mit dem erreichten Ladestand')+zwei('offen','Nicht abgeschlossen','Etwa vier Minuten nach dem Abstellen')+zwei('warnung','12-Volt-Batterie und Reifendruck','Höchstens alle drei Tage')+'<p class="ga-text" style="margin:0">Die Nachrichten gehen über ntfy.sh und enthalten keinen Standort. Wer dein Thema kennt, kann mitlesen.</p>':'<p class="ga-text" style="margin:0">Leg dafür zuerst unter Automatik, „Meldungen“ ein ntfy-Thema fest.</p>'}</div>
    <p class="ga-text">AutoDash zählt, seit dieser Teil eingerichtet ist. Gespeichert werden Tagessummen und Ladungen, keine Orte von Fahrten.</p>`}</div>`;
}
// Auf der Auto-Seite: Zeile zum Buch, Stand beim Laden, Reifen
const BU_ENDE={CHARGER_STATUS_ABNORMAL:'Die Wallbox meldete eine Störung',CHARGER_PORT_OVER_TEMPERATURE:'Der Ladeanschluss wurde zu heiß',CHARGING_GUN_NOT_PROPERLY_PLUGGED_IN:'Der Stecker saß nicht richtig',CHARGER_VOLTAGE_MISMATCH:'Die Spannung der Wallbox passte nicht'};
const BU_HEIZ={LOW_BATTERY:'Akku zu leer',REACHED_STOP_CONDITION:'Batterie ist warm genug',UNNECESSARY:'war nicht nötig',REACHED_STOP_TIME:'Zeit abgelaufen',HEATING_SYSTEM_FAILURE:'Störung der Heizung'};
const buAlter=k=>{ const t=AU_.d?.Readings?.[k]?.Time; return t?(Date.now()-new Date(t.replace(' ','T')).getTime())/36e5:1e9; };
function buStrom(){ // Leistung im Akku ist beim Laden negativ
  if(!atJa('laedt')) return ''; const p=atZahl('leistung'), a=atZahl('netzstrom'); return [p?`${buZ(Math.abs(p))} kW in den Akku`:'',a>0?`${buZ(a,0)} A vom Netz`:''].filter(Boolean).join(' · ');
}
function buZeilen(){
  if(!BU.da&&!BU.laedt) buLaden().then(atMalen); else if(Date.now()-BU.zeit>6e5&&!BU.laedt) buLaden();
  const l=BU.L.at(-1), e=!atJa('laedt')&&buAlter('ladeende')<12&&BU_ENDE[atR('ladeende')], h=!atJa('batterieheizung')&&buAlter('heizende')<3&&BU_HEIZ[atR('heizende')], k=l?buKosten(l):null, s=buStrom();
  return `${buWarnungen().map(([t,x])=>`<div class="info-box warn"><div><b>${t}</b><br>${x}</div></div>`).join('')}${e?`<div class="info-box warn">${e}, deshalb wurde das Laden abgebrochen.</div>`:''}${h?`<div class="info-box">Batterieheizung aus: ${h}.</div>`:''}
    <button class="b-breit" onclick="buAuf()">${bFleck('ti-chart-bar','regel')}<span><b>Laden und Verbrauch</b><small>${s||(l?`Zuletzt ${buZ(l.kwh)} kWh am ${buTag(new Date(l.von*1000))}${k===null?'':', '+buEuro(k)}`:'Strecke, Ladebuch und Kosten')}</small></span>${bIcon('ti-chevron-right')}</button>`;
}
function buReifenHtml(){ const w=buReifen(); return w?`<div class="b-karte bu-reifen"><small>Reifendruck</small><div>${w.map(x=>`<span class="${x.wenig?'wenig':''}"><small>${x.t}</small><b>${x.p?buZ(x.p)+' bar':'–'}</b></span>`).join('')}</div></div>`:''; }
const buStil=document.createElement('style'); buStil.textContent=`.bu-monat{display:flex;align-items:center;justify-content:space-between;gap:10px}.bu-monat b{font-size:18px;font-weight:500}.bu-platz{width:48px}.bu-zahlen{display:grid;grid-template-columns:1fr 1fr;gap:18px 14px;margin-top:18px}.bu-zahl small,.bu-reifen small,.bu-wahl small,.bu-liste small{display:block;color:var(--t2);font-size:14px;font-weight:400}.bu-zahl b{display:block;font-size:22px;font-weight:500;letter-spacing:-.3px}
.bu-wahl b{display:block;font-size:18px;font-weight:500}.bu-rw{padding-bottom:16px;margin-bottom:16px;border-bottom:1px solid var(--linie)}.bu-balken{display:flex;align-items:flex-end;gap:2px;height:150px;margin-top:14px}.bu-balken button{flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:6px;border:0;background:none;padding:0;color:var(--t2);font:inherit;cursor:pointer}.bu-balken span{flex:1;width:100%;min-height:0;display:flex;align-items:flex-end;justify-content:center}.bu-balken i{display:block;width:100%;max-width:26px;border-radius:4px 4px 0 0;background:var(--prim);opacity:.45}.bu-balken .an i{opacity:1}.bu-balken small{font-size:12px}.bu-balken .an small{color:var(--t1);font-weight:500}
.bu-liste{display:flex;flex-direction:column;gap:14px}.bu-liste>div{display:flex;justify-content:space-between;align-items:center;gap:14px}.bu-liste b{font-weight:500}.bu-liste strong{flex:none;text-align:right;font-weight:500;font-variant-numeric:tabular-nums}.bu-bild{position:relative;height:130px;padding-right:44px}.bu-bild svg{display:block;width:100%;height:100%;overflow:visible}.bu-bild path{fill:none;stroke:var(--prim);stroke-width:2;stroke-linejoin:round;vector-effect:non-scaling-stroke}.bu-bild line{stroke:var(--linie);stroke-width:1;vector-effect:non-scaling-stroke}.bu-bild small{position:absolute;right:0;transform:translateY(-50%);font-size:12px;color:var(--t2)}.bu-tage{position:relative;height:18px;margin:6px 44px 0 0;overflow:hidden}.bu-tage small{position:absolute;font-size:12px;color:var(--t2)}
.bu-reifen{margin-top:12px}.bu-reifen>div{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:10px}.bu-reifen b{font-size:18px;font-weight:500}.bu-reifen .wenig b{color:var(--heiz)}.bu-reifen .wenig b::after{content:" zu wenig";font-size:14px}`; document.head.appendChild(buStil);
Object.assign(window,{BU,buAnlegen,buWeg,buHtml,buAuf,buZu,buMonat,buWahl,buAlle,buPreis,buMelden,buZeilen,buReifenHtml,buWarnungen,bu12});

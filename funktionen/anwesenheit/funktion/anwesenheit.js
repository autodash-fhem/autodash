// Funktion: Anwesenheit über die Fritzbox. FHEM fragt alle 30 Sekunden per TR-064, ob die Handys
// im Heimnetz sind (Hosts:1, GetSpecificHostEntry). AVM verlangt dafür laut Dokumentation keine
// Anmeldung; will eine Fritzbox doch eine, fragt die Seite danach.
//
// FHEM:  Anwesenheit      present/absent für das ganze Haus; Readings anzahl, zuhause, gast, hinweis
//          Attribute: personen "Anwesend.Name~MAC,MAC Anwesend.Name2~MAC", box, wartezeit (Minuten)
//        Anwesend.<Name>  present/absent je Person
//        n.Anwesenheit    der Takt
// Ankunft zählt sofort. Weg ist jemand erst, wenn die Fritzbox das Handy die ganze Wartezeit
// lang als nicht verbunden meldet. Ist die Fritzbox selbst nicht erreichbar, bleibt alles, wie es ist.
const E=escapeHtml, AN='Anwesenheit', AN_VERSION='1', AN_WARTEN=10;
// Zuerst ohne Anmeldung. Verlangt die Fritzbox eine, folgt eine zweite Anfrage mit Digest. HttpUtils
// würde Benutzer und Passwort sonst schon bei der ersten Anfrage im Klartext mitschicken.
const AN_FRAGE=String.raw`my $u=(getKeyValue("autodash_fritz_user"))[1]//"";my $w=(getKeyValue("autodash_fritz_pwd"))[1];
my $frage=sub{my($akt,$dat,$cb)=@_;
my $kopf="SOAPAction: urn:dslforum-org:service:Hosts:1#$akt\r\nContent-Type: text/xml; charset=utf-8";
my %x=(url=>"http://$box/upnp/control/hosts",method=>"POST",timeout=>8,loglevel=>5,header=>$kopf,
data=>"<?xml version=\"1.0\" encoding=\"utf-8\"?><s:Envelope s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\" xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body><u:$akt xmlns:u=\"urn:dslforum-org:service:Hosts:1\">$dat</u:$akt></s:Body></s:Envelope>");
my $aus=sub{my($p,$e,$d)=@_;$d//="";my $f=$d=~/<errorCode>(\d+)</?$1:(($p->{code}//0)==401||($e//"")=~/authentication/)?401:($e||$d!~/Response/)?"weg":"";$cb->($f,$d);};
my %y=%x;
$x{callback}=sub{my($p,$e,$d)=@_;
if(($p->{code}//0)==401&&$w&&($p->{httpheader}//"")=~/^WWW-Authenticate:\s*Digest\s*(.+?)\s*$/mi){my $a=$1;
%y=(%y,user=>$u,pwd=>$w,path=>"/upnp/control/hosts",callback=>$aus);$y{header}=$kopf."\r\n".HttpUtils_DigestHeader(\%y,$a);HttpUtils_NonblockingGet(\%y);return;}
$aus->($p,$e,$d);};
HttpUtils_NonblockingGet(\%x);};`;
const AN_TAKT=String.raw`{
my $n="Anwesenheit";my $h=$defs{$n};
if($h){
require HttpUtils;
my $box=AttrVal($n,"box","fritz.box");$box.=":49000" if($box!~/:\d+$/);
my $warte=60*AttrVal($n,"wartezeit",10);my $D=$data{AutoDash_Anwesenheit}//={};my $t=time();
$D->{weg}={} if($t-($D->{takt}//0)>180);$D->{takt}=$t;
${AN_FRAGE}
my @p=grep{$defs{(split(/~/,$_))[0]}} split(/ /,AttrVal($n,"personen",""));
my %h;my $rest=@p;
my $alles=sub{
my @da=grep{ReadingsVal($_,"state","") eq "present"} map{(split(/~/,$_))[0]} @p;
my $hin=join(" ",map{"$_:$h{$_}"} sort keys %h);
readingsBeginUpdate($h);
readingsBulkUpdateIfChanged($h,"anzahl",scalar(@da));
readingsBulkUpdateIfChanged($h,"zuhause",join(", ",map{AttrVal($_,"alias",$_)} @da));
readingsBulkUpdateIfChanged($h,"hinweis",$hin);
readingsBulkUpdateIfChanged($h,"state",(@da||ReadingsVal($n,"gast",0))?"present":"absent") if(@p);
readingsEndUpdate($h,1);};
$alles->() if(!@p);
foreach my $e (@p){
my($g,$m)=split(/~/,$e,2);my @m=split(/,/,$m//"");my $offen=@m;my($an,$err)=(0,"");
if(!$offen){$rest--;$alles->() if(!$rest);next;}
foreach my $mac (@m){
$frage->("GetSpecificHostEntry","<NewMACAddress>$mac</NewMACAddress>",sub{my($f,$d)=@_;
if(!$f){$an=1 if($d=~/<NewActive>\s*1\s*</);}
elsif($f eq "714"||$f eq "713"){$err||="unbekannt";}
else{$err=$f if($err ne "401");}
return if(--$offen);
my $q=$defs{$g};
if($q){
my $s=ReadingsVal($g,"state","");
if($an){delete $D->{weg}{$g};setReadingsVal($q,"gesehen",$t,FmtDateTime($t));readingsSingleUpdate($q,"state","present",1) if($s ne "present");}
elsif($err&&$err ne "unbekannt"){delete $D->{weg}{$g};}
else{$D->{weg}{$g}//=$t;readingsSingleUpdate($q,"state","absent",1) if($s eq ""||$s eq "???"||($s ne "absent"&&$t-$D->{weg}{$g}>=$warte));}
$h{$g}=$err if($err&&!$an);
}
$alles->() if(!--$rest);
});
}}
}}`.replace('${AN_FRAGE}',()=>AN_FRAGE);
// Alle Geräte, die die Fritzbox kennt. Fünf Abfragen laufen nebeneinander.
const AN_LISTE=String.raw`{
require HttpUtils;my $D=$data{AutoDash_Anwesenheit}//={};$D->{liste}=[];$D->{stand}="laeuft";
my $box=AttrVal("Anwesenheit","box","fritz.box");$box.=":49000" if($box!~/:\d+$/);
${AN_FRAGE}
$frage->("GetHostNumberOfEntries","",sub{my($f,$d)=@_;
if($f){$D->{stand}="fehler $f";return;}
my $z=$d=~/<NewHostNumberOfEntries>(\d+)</?$1:0;$z=600 if($z>600);my $i=0;my $laufend=0;my $los;
$los=sub{while($laufend<5&&$i<$z){my $k=$i++;$laufend++;
$frage->("GetGenericHostEntry","<NewIndex>$k</NewIndex>",sub{my($f,$d)=@_;$laufend--;
if(!$f){my %x;$x{$1}=$2 while($d=~/<New(\w+)>([^<]*)</g);push @{$D->{liste}},{mac=>$x{MACAddress},ip=>$x{IPAddress},name=>$x{HostName},an=>$x{Active},art=>$x{InterfaceType}} if($x{MACAddress});}
elsif($f eq "401"){$D->{stand}="fehler 401";$i=$z;}
$los->();});}
if(!$laufend&&$i>=$z){$D->{stand}="fertig" if($D->{stand} eq "laeuft");$los=undef;}};
$los->();});"";}`.replace('${AN_FRAGE}',()=>AN_FRAGE);

const AW={v:'start',person:null,liste:null,stand:'',suche:'',fehler:'',laden:'',alle:false,ohneMerken:false};
const awDev=n=>S.allDevices.find(d=>d.Internals?.NAME===n), awDa=()=>!!awDev(AN)&&!!awDev('n.'+AN), awLes=(n,r)=>(r==='state'?S.deviceStates[n]?.state:undefined)??awDev(n)?.Readings?.[r]?.Value??'', awAttr=k=>awDev(AN)?.Attributes?.[k]||'';
const awPersonen=()=>awAttr('personen').split(' ').filter(Boolean).map(x=>{ const [g,m]=x.split('~'); return {g,mac:(m||'').split(',').filter(Boolean),name:awDev(g)?.Attributes?.alias||g.replace(/^Anwesend\./,'')}; });
const awIst=g=>awLes(g,'state')==='present', awSeit=g=>awDev(g)?.Readings?.state?.Time||'';
function awZeit(z){ const t=new Date(String(z).replace(' ','T')); if(isNaN(t)) return ''; const h=new Date(), u=t.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}); return t.toDateString()===h.toDateString()?`seit ${u} Uhr`:new Date(h-864e5).toDateString()===t.toDateString()?`seit gestern, ${u} Uhr`:`seit ${t.toLocaleDateString('de-DE',{day:'numeric',month:'long'})}`; }
const awListe=l=>l.length>1?l.slice(0,-1).join(', ')+' und '+l.at(-1):l[0]||'';
function awText(){
  const P=awPersonen(), da=P.filter(p=>awIst(p.g)).map(p=>p.name), gast=awLes(AN,'gast')==='1'; if(!P.length) return '';
  return da.length?`${awListe(da)} ${da.length>1?'sind':'ist'} zuhause`:gast?'Gäste sind zuhause':'Niemand zuhause';
}
async function awLaden(){ await gaNachladen([AN,'n.'+AN]).catch(()=>{}); const P=awPersonen().map(p=>p.g); if(P.length) await gaNachladen(P).catch(()=>{}); P.concat(AN).forEach(n=>{ const s=awDev(n)?.Readings?.state?.Value; if(s) S.deviceStates[n]={...S.deviceStates[n],state:s}; }); }

// ── FHEM einrichten ──────────────────────────────────────
async function awEinrichten(){
  const neu=!awDev(AN);
  if(neu) await gvTu('CommandDefine',AN+' dummy');
  await gaOk(`attr ${AN} userattr personen box wartezeit anwesenheitVersion`);
  if(neu){ await gaOk(`attr ${AN} alias Anwesenheit`); await gaOk(`attr ${AN} room Anwesenheit`); await gaOk(`attr ${AN} wartezeit ${AN_WARTEN}`); }
  await gvTu('CommandDefMod',`n.${AN} at +*00:00:30 ${AN_TAKT.replace(/\n/g,'')}`);
  await gaOk(`attr n.${AN} room Anwesenheit`); await gaOk(`attr ${AN} anwesenheitVersion ${AN_VERSION}`); await fhemPost('save'); await awLaden();
}
const awSetzen=async(k,v)=>{ await gvTu(v?'CommandAttr':'CommandDeleteAttr',v?`${AN} ${k} ${v}`:`${AN} ${k}`); const d=awDev(AN); (d.Attributes??={})[k]=v; };
const awTakt=async()=>{ await fhemPost(`set n.${AN} execNow`); await new Promise(r=>setTimeout(r,1500)); await awLaden(); };
async function awLauf(text,fn){ AW.laden=text; AW.fehler=''; renderAnwesenheit(); try{ await fn(); }catch(e){ AW.fehler=e.message; } AW.laden=''; if(S.screen==='anwesenheit') renderAnwesenheit(); }

// Geräteliste der Fritzbox holen
function awSuchen(){
  return awLauf('Die Fritzbox wird gefragt …',async()=>{
    if(!awDa()||awAttr('anwesenheitVersion')!==AN_VERSION) await awEinrichten();
    AW.liste=null; AW.stand=''; const a=await gaPerl(AN_LISTE.replace(/\n/g,'')); if(a) throw new Error(a.slice(0,200));
    for(let i=0;i<45;i++){
      await new Promise(r=>setTimeout(r,500)); const s=await gaPerl('{$data{AutoDash_Anwesenheit}{stand}//""}');
      if(s==='laeuft') continue; AW.stand=s;
      if(s==='fertig') AW.liste=JSON.parse(await gaPerl('{toJSON($data{AutoDash_Anwesenheit}{liste})}')).map(x=>({...x,name:awKlar(x.name||''),an:String(x.an)==='1'}));
      return;
    }
    AW.stand='fehler weg';
  });
}
const awKlar=s=>{ const t=document.createElement('textarea'); t.innerHTML=s; return t.value; };
// Zweite Ziffer 2, 6, A oder E: vom Handy selbst gewählte "private" Adresse
const awPrivat=m=>/^.[26ae]/i.test(m), awHandy=x=>/iphone|galaxy|pixel|handy|phone|android|redmi|xiaomi|oneplus|huawei|honor|motorola|moto-|nokia|oppo|fairphone|sm-[a-z]\d/i.test(x.name);
function awTreffer(){
  const q=AW.suche.toLowerCase().trim(), vergeben=new Map(awPersonen().filter(p=>p.g!==AW.person?.g).flatMap(p=>p.mac.map(m=>[m,p.name]))), l=(AW.liste||[]).filter(x=>!q||(x.name+' '+x.ip+' '+x.mac).toLowerCase().includes(q));
  const funk=l.filter(x=>AW.alle||q||x.art==='802.11'||awHandy(x)).sort((a,b)=>awHandy(b)-awHandy(a)||b.an-a.an||a.name.localeCompare(b.name,'de'));
  return (funk.length?`<div class="b-karte b-liste">${funk.slice(0,80).map(x=>`<label class="b-zeile"><span class="b-haupt">${bFleck(awHandy(x)?'ti-device-mobile':x.art==='802.11'?'ti-wifi':'ti-network',"sensor")}<span><b>${E(x.name||x.mac)}</b><small>${vergeben.has(x.mac)?'gehört zu '+E(vergeben.get(x.mac)):x.an?'gerade verbunden':'nicht verbunden'}${x.ip?' · '+E(x.ip):''}</small></span></span><input type="checkbox" ${AW.person.mac.includes(x.mac)?'checked':''} ${vergeben.has(x.mac)?'disabled':''} onchange="awMac('${E(x.mac)}',this.checked)" aria-label="${E(x.name||x.mac)}"></label>`).join('')}</div>`:'<p class="ga-text">Kein passendes Gerät gefunden.</p>')
    +(!AW.alle&&!q&&l.length>funk.length?`<button class="b-text" onclick="AW.alle=true;$('aw-l').innerHTML=awTreffer()">Auch Geräte am Kabel zeigen</button>`:'');
}

// ── Seite ────────────────────────────────────────────────
function awFehlerHtml(s){
  if(s.includes('401')) return `<div class="b-karte"><b>Die Fritzbox möchte eine Anmeldung</b><p class="ga-text" style="margin:6px 0 14px">Trag einen Fritzbox-Benutzer ein. Am besten legst du dafür unter „System, FRITZ!Box-Benutzer“ einen eigenen an. FHEM speichert das Passwort auf deinem Server.</p>
    <label class="field-label" for="aw-u">Benutzername</label><input id="aw-u" class="ga-feld" type="text" autocapitalize="none" autocomplete="off"><label class="field-label" for="aw-p">Passwort</label><input id="aw-p" class="ga-feld" type="password" autocomplete="off"><button class="btn-primary" style="width:100%" onclick="awAnmelden()">Anmelden</button></div>`;
  return `<div class="info-box warn">Die Fritzbox antwortet nicht. Prüf zwei Dinge: Unter „Heimnetz, Netzwerk, Netzwerkeinstellungen“ muss „Zugriff für Anwendungen zulassen“ an sein, und die Adresse unten muss stimmen.</div>${awBoxHtml()}<button class="back-btn" onclick="awSuchen()">Erneut versuchen</button>`;
}
const awBoxHtml=()=>`<div><label class="field-label" for="aw-box">Adresse der Fritzbox</label><input id="aw-box" class="ga-feld" type="text" value="${E(awAttr('box')||'fritz.box')}" autocapitalize="none" autocomplete="off" onchange="awBox(this.value)"></div>`;
function renderAnwesenheit(){
  if(S.screen!=='anwesenheit') return;
  const meld=`${AW.laden?`<div class="info-box" role="status">${E(AW.laden)}</div>`:''}${AW.fehler?`<div class="info-box err" role="alert">${E(AW.fehler)}</div>`:''}`;
  if(AW.v==='person'){
    const p=AW.person, privat=p.mac.filter(awPrivat).length;
    app.innerHTML=bKopf(p.g?E(p.alt):'Person hinzufügen',p.g?'Name und Handy':'',{zurueck:'awZurueck()'})+`<div class="b-seite">${meld}
      <div><label class="field-label" for="aw-n">Name</label><input id="aw-n" class="ga-feld" type="text" maxlength="30" value="${E(p.name)}" oninput="AW.person.name=this.value;awOk()" autocomplete="off"></div>
      ${bUeber('Handy')}${AW.stand.startsWith('fehler')?awFehlerHtml(AW.stand):AW.liste?`<input class="ga-feld" style="margin:0" type="search" aria-label="Gerät suchen" placeholder="Name oder Adresse" value="${E(AW.suche)}" oninput="AW.suche=this.value;$('aw-l').innerHTML=awTreffer()" autocomplete="off"><div id="aw-l">${awTreffer()}</div>`:AW.laden?'':`<button class="back-btn" onclick="awSuchen()">Geräte von der Fritzbox holen</button>`}
      ${privat?`<p class="ga-text">Dieses Handy nutzt eine private WLAN-Adresse. Stell sie in den WLAN-Einstellungen des Handys für euer Heimnetz auf „Statisch“ oder „Aus“, bei Android auf die Geräteadresse. Wechselt sie, erkennt AutoDash das Handy nicht mehr.</p>`:''}
      ${p.g?FHEM.run('anwesenheit.person',p)||'':''}
      <button class="go-btn" id="aw-ok" onclick="awSpeichern()">Speichern</button>${p.g?`<button class="b-text rot" onclick="awLoeschen()">${E(p.alt)} entfernen</button>`:''}</div>`; awOk(); return;
  }
  const P=awPersonen(), da=awDa(), jemand=awLes(AN,'state')==='present', hin=awLes(AN,'hinweis'), w=awAttr('wartezeit')||String(AN_WARTEN), box=hin.match(/:(weg|\d{3})\b/)?.[1];
  app.innerHTML=bKopf('Anwesenheit',P.length?'':'Über die Handys im WLAN',{zurueck:"goScreen('automatik')"})+`<div class="b-seite">${meld}
    ${!P.length?`<div class="b-karte"><b>Wer ist zuhause?</b><p class="ga-text" style="margin:6px 0 14px">AutoDash fragt deine Fritzbox, ob eure Handys im WLAN sind. Auf den Handys ist keine App nötig, und es wird kein Standort übertragen.</p><button class="btn-primary" style="width:100%" onclick="awPerson('')">Erste Person hinzufügen</button></div>`
    :`<div class="aw-stand${jemand?' an':''}">${bIcon(jemand?'ti-home-check':'ti-home-off')}<span><b>${E(awText())}</b><small>${E(awZeit(awSeit(AN)))}</small></span></div>
    ${box?awFehlerHtml('fehler '+box):''}
    <div class="b-karte b-liste">${P.map(p=>`<div class="b-zeile"><button class="b-haupt" onclick="awPerson('${E(p.g)}')"><span class="aw-bild${awIst(p.g)?' an':''}">${E(p.name.slice(0,1).toUpperCase())}</span><span><b>${E(p.name)}</b><small>${hin.includes(p.g+':unbekannt')?'Handy der Fritzbox nicht mehr bekannt':`${awIst(p.g)?'Zuhause':awLes(p.g,'state')==='absent'?'Unterwegs':'Wird geprüft'} ${E(awZeit(awSeit(p.g)))}`}</small></span></button>${bIcon('ti-chevron-right')}</div>`).join('')}</div>
    <button class="back-btn" onclick="awPerson('')">Person hinzufügen</button>
    <div class="b-karte b-zwei"><span><b>Gäste im Haus</b><small>Solange das an ist, gilt das Haus als bewohnt</small></span>${bSchalter(awLes(AN,'gast')==='1','Gäste im Haus','awGast(this.checked)')}</div>
    ${bUeber('Was soll dann passieren?')}<div class="b-raster">${bKachel('ti-door-exit','regel','Alle sind weg','Regel anlegen',"awRegel('absent')")}${bKachel('ti-door-enter','regel','Jemand kommt','Regel anlegen',"awRegel('present')")}</div>
    ${FHEM.run('anwesenheit.start')||''}
    ${bUeber('Als abwesend gilt, wer weg ist seit')}${bSeg([['5','5 Min.','',"awWarten('5')"],['10','10 Min.','',"awWarten('10')"],['20','20 Min.','',"awWarten('20')"],['30','30 Min.','',"awWarten('30')"]],w)}
    <p class="ga-text">Handys schlafen und verschwinden dabei kurz aus dem WLAN. Eine zu kurze Zeit meldet euch deshalb fälschlich als weg. Dazu kommt, dass die Fritzbox selbst oft einige Minuten braucht, bis sie ein Handy abmeldet.</p>
    ${box?'':awBoxHtml()}
    <p class="ga-text">Wer Zugang zu AutoDash hat, sieht hier, wer zuhause ist.</p>`}</div>`;
}
function awOk(){ const b=$('aw-ok'); if(b) b.disabled=!!AW.laden||!AW.person.name.trim()||!AW.person.mac.length; }
function awMac(m,an){ const p=AW.person; p.mac=p.mac.filter(x=>x!==m); if(an) p.mac.push(m); if(an&&!p.name.trim()){ const n=(AW.liste.find(x=>x.mac===m)?.name||'').match(/(?:iphone|handy|phone)[-_ ]?(?:von|of)[-_ ]?([a-zäöüß]+)|^([a-zäöüß]+)s?[-_ ]?(?:iphone|handy|phone)/i); if(n) p.name=(n[1]||n[2]).replace(/^./,c=>c.toUpperCase()); } const y=scrollY; renderAnwesenheit(); scrollTo(0,y); }
function awPerson(g){ const p=awPersonen().find(x=>x.g===g); Object.assign(AW,{v:'person',person:p?{...p,mac:[...p.mac],alt:p.name}:{g:'',name:'',mac:[]},suche:'',alle:false,fehler:'',stand:''}); renderAnwesenheit(); scrollTo(0,0); if(!AW.liste||!p) awSuchen(); }
function awZurueck(){ AW.v='start'; AW.fehler=''; renderAnwesenheit(); scrollTo(0,0); }
const awSchreiben=l=>awSetzen('personen',l.map(p=>p.g+'~'+p.mac.join(',')).join(' '));
function awSpeichern(){
  const p=AW.person, name=p.name.trim();
  if(awPersonen().some(x=>x.g!==p.g&&x.name.toLowerCase()===name.toLowerCase())){ AW.fehler='Diesen Namen gibt es schon.'; renderAnwesenheit(); scrollTo(0,0); return; }
  return awLauf('Wird gespeichert …',async()=>{
    if(!awDa()) await awEinrichten(); const l=awPersonen(); let g=p.g;
    if(!g){ const s='Anwesend.'+(name.replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/Ä/g,'Ae').replace(/Ö/g,'Oe').replace(/Ü/g,'Ue').replace(/ß/g,'ss').replace(/[^A-Za-z0-9]+/g,'')||'Person'); g=s; for(let i=2;await gvDa(g);i++) g=s+i; await gvTu('CommandDefine',g+' dummy'); await gaOk(`attr ${g} room Anwesenheit`); l.push({g,mac:p.mac}); }
    else{ const x=l.find(x=>x.g===g); if(String(x.mac)!==String(p.mac)){ x.mac=p.mac; } }
    await gvTu('CommandAttr',`${g} alias ${name}`); await awSchreiben(l); await fhemPost('save'); await gaNachladen([g]); await awTakt(); AW.v='start'; showToast('Gespeichert');
  });
}
function awLoeschen(){
  const p=AW.person; if(!confirm(`${p.alt} entfernen? Regeln, die sich auf ${p.alt} beziehen, laufen dann nicht mehr.`)) return;
  return awLauf('Wird entfernt …',async()=>{ await awSchreiben(awPersonen().filter(x=>x.g!==p.g)); await gaOk('delete '+p.g); await fhemPost('save'); S.allDevices=S.allDevices.filter(d=>d.Internals?.NAME!==p.g); if(awPersonen().length) await awTakt(); AW.v='start'; });
}
function awGast(an){ return awLauf('',async()=>{ await gaOk(`setreading ${AN} gast ${an?1:0}`); await awTakt(); }); }
function awWarten(m){ return awLauf('',async()=>{ await awSetzen('wartezeit',m); await fhemPost('save'); }); }
function awBox(v){ v=v.trim().replace(/^https?:\/\//,'').replace(/\/.*$/,''); if(!/^[A-Za-z0-9.-]+(:\d+)?$/.test(v)){ showToast('Diese Adresse passt nicht. Beispiel: fritz.box',true); return; } return awLauf('',async()=>{ if(!awDa()) await awEinrichten(); await awSetzen('box',v); await fhemPost('save'); AW.liste=null; if(AW.v==='start') await awTakt(); }).then(()=>{ if(AW.v==='person') awSuchen(); }); }
function awAnmelden(){
  const u=$('aw-u').value.trim(), p=$('aw-p').value, x=s=>[...new TextEncoder().encode(s)].map(b=>b.toString(16).padStart(2,'0')).join(''); if(!p) return;
  return awLauf('Anmeldung wird geprüft …',async()=>{ const a=await gaPerl(`{setKeyValue("autodash_fritz_user",pack("H*","${x(u)}"));setKeyValue("autodash_fritz_pwd",pack("H*","${x(p)}"));""}`); if(a) throw new Error(a.slice(0,200)); if(AW.v==='start') await awTakt(); }).then(()=>{ if(AW.v==='person'&&!AW.fehler) return awSuchen(); });
}
function awRegel(w){ if(!window.rgNeu){ gaInstallieren('regeln'); return; } rgNeu(); RE.m.wenn.push({k:'geraet',g:AN,r:'state',w}); RE.von='anwesenheit'; renderRegeln(); }

FHEM.on('start.anwesend',()=>{
  const P=awDa()?awPersonen():[]; if(!P.length) return;
  return `<button class="b-breit aw-start" onclick="goScreen('anwesenheit');scrollTo(0,0)"><span class="aw-reihe">${P.slice(0,5).map(p=>`<span class="aw-bild${awIst(p.g)?' an':''}">${E(p.name.slice(0,1).toUpperCase())}</span>`).join('')}</span><span><b>${E(awText())}</b></span>${bIcon('ti-chevron-right')}</button>`;
});
const awStil=document.createElement('style'); awStil.textContent=`.aw-bild{width:42px;height:42px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:600;background:var(--leise);color:var(--t2)}.aw-bild.an{background:var(--prim);color:var(--auf-prim)}
.aw-stand{display:flex;align-items:center;gap:16px;padding:4px 4px 8px}.aw-stand>i{font-size:46px;color:var(--t2)}.aw-stand.an>i{color:var(--prim)}.aw-stand b{display:block;font-size:23px;font-weight:500;letter-spacing:-.4px;line-height:1.2}.aw-stand small{margin-top:3px}
.aw-reihe{flex:none!important;display:flex}.aw-reihe .aw-bild{width:36px;height:36px;font-size:15px;box-shadow:0 0 0 2.5px var(--s)}.aw-reihe .aw-bild:not(.an){background:color-mix(in oklab,var(--t1) 14%,var(--s))}.aw-reihe .aw-bild+.aw-bild{margin-left:-7px}`;
document.head.appendChild(awStil);
FHEM.registerScreen({id:'anwesenheit',render:()=>{ renderAnwesenheit(); if(AW.v==='start'&&Date.now()-(AW.zeit||0)>15000){ AW.zeit=Date.now(); awLaden().then(()=>{ if(AW.v==='start'&&!AW.laden) renderAnwesenheit(); }); } },
  menu:{where:'automatik',reihe:25,farbe:'sensor',icon:'ti-home-check',label:'Anwesenheit',sub:'Wer ist zuhause?',stand:()=>awText()}});
Object.assign(window,{AW});
[renderAnwesenheit,awOk,awSuchen,awTreffer,awPerson,awZurueck,awMac,awSpeichern,awLoeschen,awGast,awWarten,awBox,awAnmelden,awRegel].forEach(f=>{ window[f.name]=f; });
// Alle 20 Sekunden den Stand holen, solange Start oder diese Seite zu sehen ist
setInterval(async()=>{ if(document.hidden||AW.laden||AW.v!=='start'||!awDa()||!(S.screen==='anwesenheit'||S.screen==='dash'&&S.activeTab==='__home__')) return; const a=awText(); await awLaden().catch(()=>{}); if(a===awText()) return; if(S.screen==='anwesenheit') renderAnwesenheit(); else if(S.screen==='dash'){ const k=app.querySelector('.aw-start'); if(k) k.outerHTML=FHEM.run('start.anwesend')||''; } },20000);

FHEM.registerFunktion('anwesenheit',{
  async ausschalten(){ if(await gvDa('n.'+AN)){ await gaOk(`attr n.${AN} disable 1`); await fhemPost('save'); } },
  async einschalten(){ if(await gvDa('n.'+AN)){ await gaOk(`deleteattr n.${AN} disable`); await fhemPost('save'); } },
  async entfernen(){
    for(const n of ['n.'+AN,...awPersonen().map(p=>p.g),AN]) if(await gvDa(n)) await gaOk('delete '+n);
    await gaPerl('{setKeyValue("autodash_fritz_user",undef);setKeyValue("autodash_fritz_pwd",undef);delete $data{AutoDash_Anwesenheit};""}'); await fhemPost('save');
  }
});
FHEM.on('fest',()=>/^(n\.)?(Anwesenheit|Anwesend)(\.|$)/); // Namen, die sich nicht ändern lassen

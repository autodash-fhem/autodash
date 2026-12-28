// Funktion: Funkgeräte anlernen, ein Weg im Geräte-Assistenten (geraete.js).
//   funk    Systeme mit Rückmeldung: HomeMatic, MAX, EnOcean, Z-Wave. FHEM lauscht
//           60 Sekunden, das Gerät meldet sich, der Assistent übernimmt.
//   somfy   Somfy RTS: sendet nur. AutoDash legt eine eigene "Fernbedienung" an.
//   it      Intertechno und ähnliche Funksteckdosen: ebenfalls nur Senden.
// Ein Stick, den schon Geräte benutzen, wird nie auf ein anderes System umgestellt.
const FK={sys:null,lage:null,bis:0,vorbei:false};
const SD={art:'',io:null,name:'',gesendet:false,weg:'lern',a:'A',n:1};
const E=escapeHtml, n=d=>d.Internals?.NAME;
const FK_SYS={
  hm:{t:'HomeMatic',stick:'einen Stick für 868 MHz, zum Beispiel einen CUL',tun:'Drück am Gerät kurz die Anlerntaste. Bei Schaltern und Rollladen-Aktoren hältst du sie etwa 4 Sekunden, bis die LED blinkt.',alt:'Das Gerät war schon an einer anderen Zentrale? Dann musst du es dort zuerst ablernen oder zurücksetzen.'},
  max:{t:'MAX!',stick:'einen CUL für 868 MHz',tun:'Halte am Thermostat die Boost-Taste gedrückt, bis der Countdown beginnt.',alt:'Das Thermostat war schon am MAX! Cube? Dann setz es zuerst zurück, sonst meldet es sich nur dort.'},
  eno:{t:'EnOcean',stick:'einen EnOcean-Stick, zum Beispiel den USB 300',tun:'Drück am Gerät die Lerntaste. Bei Wandtastern reicht ein normaler Tastendruck.',alt:''},
  zw:{t:'Z-Wave',stick:'einen Z-Wave-Stick',tun:'Drück am Gerät die Taste zum Einbinden, je nach Gerät einmal oder dreimal schnell.',alt:'Das Gerät war schon an einer anderen Zentrale? Dann muss es dort zuerst entfernt werden.'},
  rf:{t:'Sensoren und Sender',stick:'einen Funkstick für 433 oder 868 MHz',sek:180,tun:'Drück am Gerät eine Taste oder leg die Batterie neu ein. Wettersensoren melden sich von selbst, meist etwa jede Minute.',alt:'Zum Beispiel Wettersensoren, Funksteckdosen-Fernbedienungen und Funktaster. Was genau verstanden wird, hängt vom Stick ab.'}
};
const fkBereit=l=>l?Object.keys(FK_SYS).filter(k=>l[k]?.length):[];
// Geräte, die FHEM kennt, die aber gerade nicht erreichbar sind
const fkWeg=l=>l.length?`<p class="ga-text">${l.map(d=>`<b>${E(n(d))}</b> ist in FHEM eingerichtet, ${FK.lage.steckt(d)?'antwortet aber nicht':'steckt aber nicht'}.`).join(' ')}</p>`:'';

// ── Lage erfassen ────────────────────────────────────────
async function fkLesen(){
  const r=(await fhemJson('jsonlist2 TYPE=(CUL|CUL_MAX|TCM|ZWDongle|SIGNALduino|HMUARTLGW|HMLAN),model=CCU-FHEM')).Results||[];
  const typ=t=>r.filter(d=>d.Internals.TYPE===t), z=await gaPerl('{my %h; foreach my $d (keys %defs){ my $i=AttrVal($d,"IODev",""); my $x=InternalVal($d,"IODev",""); $i=$x->{NAME}//"" if($i eq "" && ref($x)); next if($i eq "" || $defs{$d}{TEMPORARY}); $h{"$i alle"}++; $h{"$i sender"}++ if($defs{$d}{TYPE}=~/^(SOMFY|IT)$/); } my $hm=grep{$defs{$_}{TYPE} eq "CUL_HM"} keys %defs; "hm=$hm|".join("|",map{"$_=$h{$_}"} keys %h)}');
  const anz=Object.fromEntries(z.split('|').map(x=>{ const i=x.lastIndexOf('='); return [x.slice(0,i),+x.slice(i+1)]; }));
  const cul=typ('CUL'), modus=d=>d.Attributes?.rfmode||'SlowRF';
  // Ein CUL fürs MAX-System trägt cm als Nutzer; der zählt über das IODev-Attribut mit
  const frei=cul.filter(d=>modus(d)==='SlowRF'&&!anz[n(d)+' alle']);
  const belegt=r.map(d=>d.Internals.DEF||'').join(' '), sticks=r.filter(d=>!/^(CUL_MAX|CUL_HM)$/.test(d.Internals.TYPE));
  // Steckt der Stick? Eingerichtet heißt nicht angeschlossen: Der Anschluss selbst zählt, bei Netzwerkgeräten die Verbindung
  const p=await gaPerl('{join("|",(map{"USB=".$_}glob("/dev/serial/by-id/*")),map{my $p=$defs{$_}{DEF}//"";$p=~m,^(/dev/[^\\@\\s]+),?$_."=".(-e $1?1:0):()}grep{($defs{$_}{TYPE}//"")=~/^(CUL|TCM|ZWDongle|SIGNALduino|HMUARTLGW)$/}sort keys %defs)}');
  const da=Object.fromEntries(p.split('|').filter(x=>x&&!x.startsWith('USB=')).map(x=>{ const i=x.lastIndexOf('='); return [x.slice(0,i),x.slice(i+1)==='1']; }));
  const steckt=d=>da[n(d)]!==false, an=d=>steckt(d)&&!/disconnected|closed/i.test(d.Internals.STATE||'');
  const mhz={}; for(const d of sticks.filter(d=>/^(CUL|SIGNALduino)$/.test(d.Internals.TYPE))){
    const lies=t=>+(/freq:\s*(\d{3})/.exec(t||'')||[])[1]||0; let f=lies(d.Readings?.ccconf?.Value)||lies(d.Readings?.cc1101_config?.Value)||+(/CUL\D{0,3}(433|868)/i.exec(d.Internals.DEF||'')||[])[1]||0;
    if(!f&&an(d)&&d.Internals.TYPE==='CUL'&&modus(d)==='SlowRF') try{ f=lies(await fhemPost(`get ${n(d)} ccconf`)); }catch{} // der Stick weiß es selbst
    mhz[n(d)]=f;
  }
  const alle={hm:[...cul.filter(d=>modus(d)==='HomeMatic'),...typ('HMUARTLGW'),...typ('HMLAN')],max:typ('CUL_MAX'),eno:typ('TCM'),zw:typ('ZWDongle'),
    rf:[...cul.filter(d=>modus(d)==='SlowRF'),...typ('SIGNALduino')].sort((a,b)=>(anz[n(b)+' sender']||0)-(anz[n(a)+' sender']||0))};
  const io=d=>r.find(x=>n(x)===(d.Attributes?.IODev||d.Internals.IODev)), bereit=d=>d.Internals.TYPE==='CUL_MAX'?!io(d)||an(io(d)):an(d);
  const l={anz,frei:frei.filter(an),usb:p.split('|').filter(x=>x.startsWith('USB=')).map(x=>x.slice(4)).filter(x=>!belegt.includes(x)),mhz,steckt,ccu:r.find(d=>d.Attributes?.model==='CCU-FHEM'),weg:{},zeit:Date.now()};
  for(const k in alle){ l[k]=alle[k].filter(bereit); l.weg[k]=alle[k].filter(d=>!bereit(d)).map(d=>d.Internals.TYPE==='CUL_MAX'?io(d):d); }
  const passt433=d=>!mhz[n(d)]||mhz[n(d)]<500; l.sender=l.rf.filter(passt433); l.weg.sender=l.weg.rf.filter(passt433);
  return l;
}
async function fkLaden(){
  FK.lage=null; GA.fehler='';
  try{ FK.lage=await fkLesen(); const b=fkBereit(FK.lage); if(!FK.gezielt&&!b.includes(FK.sys)) FK.sys=b[0]||null; if(!FK.lage.sender.some(d=>n(d)===SD.io)) SD.io=FK.lage.sender[0]?n(FK.lage.sender[0]):null; }
  catch(e){ GA.fehler=e.message; FK.lage={anz:{},frei:[],usb:[],mhz:{},steckt:()=>true,hm:[],max:[],eno:[],zw:[],rf:[],sender:[],weg:{hm:[],max:[],eno:[],zw:[],rf:[],sender:[]}}; }
  if(['funk','somfy','it'].includes(GA.v)) renderGeraete();
}
function gaFunk(sys){ FK.sys=sys||FK.sys; FK.gezielt=!!sys; FK.mehr=false; FK.bis=0; FK.vorbei=false; gaZeige('funk'); fkLaden(); }
function fkSystem(s){ if(FK.bis) return; FK.sys=s; FK.gezielt=true; FK.vorbei=false; GA.fehler=''; renderGeraete(); }
async function fkTun(f){ GA.laden=true; GA.fehler=''; renderGeraete(); try{ await f(); }catch(e){ GA.fehler=e.message; } GA.laden=false; renderGeraete(); }

// ── Sticks ───────────────────────────────────────────────
const fkSuchen=()=>fkTun(async()=>{ await gaPerl('{LoadModule("autocreate")}'); const t=await fhemPost('usb create'); const f=GA.fehler; await fkLaden(); GA.fehler=f; showToast(/create/i.test(t)?'Stick eingerichtet':'Kein neuer Stick gefunden'); });
const zufallHex=l=>[...crypto.getRandomValues(new Uint8Array(l))].map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase();
const fkUmstellen=stick=>fkTun(async()=>{
  if(FK.sys==='hm') await gaOk(`attr ${stick} rfmode HomeMatic`);
  else{
    await gaOk(`attr ${stick} rfmode MAX`);
    await gaOk(`define cm CUL_MAX ${zufallHex(3).toLowerCase()}`); await gaOk(`attr cm IODev ${stick}`);
  }
  await fhemPost('save'); await fkLaden();
});

// ── Anlernen ─────────────────────────────────────────────
// Eine HomeMatic-Zentrale gibt es genau einmal. Ist noch gar kein HomeMatic da, legt
// AutoDash sie an; sonst würde eine neue Kennung vorhandene Geräte verwaisen lassen.
async function fkZentrale(){
  const l=FK.lage; if(l.ccu) return n(l.ccu);
  if(l.anz.hm||l.hm[0].Attributes?.hmId) return n(l.hm[0]);
  const id=zufallHex(3);
  await gaOk(`define VCCU CUL_HM ${id}`); await gaOk('attr VCCU model CCU-FHEM'); await gaOk('attr VCCU subType virtual');
  await gaOk(`attr ${n(l.hm[0])} hmId ${id}`); await gaOk(`attr VCCU IOList ${n(l.hm[0])}`);
  await fhemPost('save'); FK.lage.ccu=(await fhemJson('jsonlist2 VCCU')).Results?.[0]; return 'VCCU';
}
async function fkStart(){
  FK.vorbei=false; GA.fehler='';
  try{
    const sek=FK_SYS[FK.sys].sek||60; await alStart(sek,'funk');
    const g=FK.lage[FK.sys][0];
    if(FK.sys==='hm') await gaOk(`set ${await fkZentrale()} hmPairForSec 60`);
    if(FK.sys==='max') await gaOk(`set ${n(g)} pairmode 60`);
    if(FK.sys==='eno') await gaOk(`set ${n(g)} teach 60`);
    if(FK.sys==='zw') await gaOk(`set ${n(g)} addNode on`);
    FK.bis=Date.now()+sek*1000;
  }catch(e){ GA.fehler='Das Anlernen ließ sich nicht starten: '+e.message; await alZu(); AL.vorbei=false; }
  renderGeraete();
}
async function fkEnde(){
  const lief=FK.bis; FK.bis=0; if(!lief) return;
  try{ // MAX beendet die Bereitschaft nach 60 Sekunden selbst
    if(FK.sys==='zw') await fhemPost(`set ${n(FK.lage.zw[0])} addNode off`);
    if(FK.sys==='eno') await fhemPost(`set ${n(FK.lage.eno[0])} teach 0`);
    if(FK.sys==='hm'&&lief>Date.now()) await fhemPost(`set ${await fkZentrale()} hmPairForSec 1`);
  }catch(e){ console.warn(e); }
}
async function fkStopp(){ await fkEnde(); await alZu(); FK.vorbei=false; renderGeraete(); }
setInterval(()=>{
  if(!FK.bis) return;
  if(S.screen!=='geraete'||GA.v!=='funk'){ fkEnde(); return; }
  const r=Math.ceil((FK.bis-Date.now())/1000);
  if(r<=0){ FK.vorbei=true; fkEnde().then(alZu).then(renderGeraete); }
  else if($('ga-zahl')) $('ga-zahl').textContent=r;
},500);
const fkUsb=l=>l.usb.length?`<div class="dev-card"><h2 class="ga-h2">${l.usb.length===1?'Ein Stick ist':l.usb.length+' Sticks sind'} noch nicht eingerichtet</h2><p class="ga-text">${E(l.usb.map(u=>u.split('/').pop().replace(/^usb-/,'').replace(/-if\d.*$/,'').replace(/_/g,' ')).join(', '))}</p><button class="go-btn" onclick="fkSuchen()">Einrichten</button><p class="ga-text" style="margin:.6rem 0 0">FHEM probiert dabei die USB-Anschlüsse durch und reagiert kurz nicht.</p></div>`:'';
GA.seiten.funk=()=>{
  const l=FK.lage; if(!l||GA.laden) return ['Funkgerät anlernen','','<p class="ga-text">Einen Moment, AutoDash sieht nach, welche Sticks stecken …</p>'];
  const b=fkBereit(l), wahl=Object.keys(FK_SYS).filter(k=>FK.mehr||b.includes(k)||k===FK.sys), s=FK_SYS[FK.sys];
  const mehr=FK.mehr||FK.bis||AL.neu.length?'':'<button class="back-btn" onclick="FK.mehr=true;renderGeraete()">Anderes Funksystem</button>';
  if(!s) return ['Funkgerät anlernen','',(FK.mehr?gaChips(wahl.map(k=>[k,FK_SYS[k].t]),'','fkSystem'):'')+(fkUsb(l)||`<div class="dev-card"><h2 class="ga-h2">Kein Funkstick angeschlossen</h2><p class="ga-text">Funkgeräte brauchen einen Stick am FHEM-Server. Steck ihn ein und lass FHEM danach suchen.</p><button class="go-btn" onclick="fkSuchen()">Nach Sticks suchen</button></div>`)+fkWeg([...new Set(Object.values(l.weg).flat().filter(Boolean))])+mehr];
  const da=l[FK.sys];
  let x=wahl.length>1?gaChips(wahl.map(k=>[k,FK_SYS[k].t]),FK.sys,'fkSystem'):`<div class="field-label">${E(s.t)}</div>`;
  if(FK.bis) x+=`<div class="ga-lauf"><b id="ga-zahl">${Math.ceil((FK.bis-Date.now())/1000)}</b><span>Sekunden, Anlernen läuft</span><p>${s.tun}</p></div>${alListe()}<button class="back-btn" onclick="fkStopp()">Anlernen beenden</button>`;
  else if(AL.neu.length) x+=alListe()+(da.length?'<button class="back-btn" onclick="fkStart()">Mein Gerät fehlt, noch einmal anlernen</button>':'');
  else if(!da.length){
    const um=(FK.sys==='hm'||FK.sys==='max')?l.frei:[];
    x+=`<div class="dev-card"><h2 class="ga-h2">Kein passender Stick angeschlossen</h2><p class="ga-text">${E(s.t)} braucht ${s.stick}.${l.usb.length?' Es steckt ein Stick, den FHEM noch nicht benutzt.':''}</p>${fkWeg(l.weg[FK.sys])}
      ${um.map(d=>`<button class="go-btn" onclick="fkUmstellen('${E(n(d))}')">${E(n(d))} für ${E(s.t)} verwenden</button>`).join('')}${um.length?'<p class="ga-text">Der Stick ist noch frei. Er muss für 868 MHz gebaut sein.</p>':''}
      <button class="${um.length?'back-btn':'go-btn'}" onclick="fkSuchen()">Nach neuen Sticks suchen</button><p class="ga-text" style="margin:.6rem 0 0">FHEM probiert dabei die USB-Anschlüsse durch und reagiert kurz nicht.</p></div>`;
  }else{
    x+=`<div class="dev-card ga-liste"><div class="ga-pruef"><i class="ti ti-check" style="color:#3A7D44" aria-hidden="true"></i><span><b>Stick bereit</b><small>${E(da.map(d=>n(d)+(l.mhz[n(d)]?` (${l.mhz[n(d)]} MHz)`:'')).join(', '))}${FK.sys==='hm'&&l.ccu?', Zentrale '+E(n(l.ccu)):''}</small></span></div></div>`;
    x+=`${FK.vorbei?`<div class="info-box warn"><span>Es hat sich kein neues Gerät gemeldet. Geh näher an den Stick und versuch es noch einmal.${AL.ueberspringt?` FHEM überspringt nach deiner Einstellung „${E(AL.ueberspringt)}“.`:''}</span></div>`:''}<p class="ga-text">Geh mit dem Gerät in die Nähe des Sticks. Nach dem Start hast du ${s.sek?s.sek/60+' Minuten':'60 Sekunden'} Zeit.</p><button class="go-btn" onclick="fkStart()">${FK.vorbei?'Noch einmal versuchen':'Anlernen starten'}</button>`;
    if(s.alt) x+=`<p class="ga-text" style="margin-top:.8rem">${s.alt}</p>`;
  }
  if(!FK.bis&&!AL.neu.length) x+=fkUsb(l)+mehr;
  return ['Funkgerät anlernen','',x+(FK.bis?'':'<button class="back-btn" onclick="gaHilfe()">Hilfe holen</button>')];
};

// ── Nur senden: Somfy und Funksteckdosen ─────────────────
GA.seiten.sender=()=>['Fernbedienung nachbilden','',`<p class="ga-text">Diese Geräte melden sich nicht von selbst. AutoDash wird für sie eine zusätzliche Fernbedienung.</p>
  <div class="dev-card ga-liste">${gaZeile('Somfy','Rollläden und Markisen mit Somfy RTS',"sdZeige('somfy')")}${gaZeile('Funksteckdose','Intertechno, Brennenstuhl und ähnliche',"sdZeige('it')")}</div>`];
function sdZeige(art){ Object.assign(SD,{art,name:'',gesendet:false,weg:'lern'}); gaZeige(art); fkLaden(); }
// Ein Gerät, das niemand bestätigt hat, bleibt nicht in FHEM zurück
async function sdWeg(ziel){ const x=SD.name; SD.name=''; SD.gesendet=false; if(x) try{ await fhemPost('delete '+x); await fhemPost('save'); }catch{} gaZeige(ziel||'sender'); }
function sdStick(){
  const l=FK.lage.sender; if(!l.length) return null;
  return l.length>1?`<div class="field-label">Über welchen Stick?</div>${gaChips(l.map(d=>[n(d),n(d)+(FK.lage.mhz[n(d)]?` (${FK.lage.mhz[n(d)]} MHz)`:'')]),SD.io,'sdIo')}${l.some(d=>!FK.lage.mhz[n(d)])?'<p class="ga-text">Er muss für 433 MHz gebaut sein.</p>':''}`:'';
}
async function sdIo(x){ SD.io=x; if(SD.name) try{ await gaOk(`attr ${SD.name} IODev ${x}`); }catch(e){ GA.fehler=e.message; } renderGeraete(); }
const sdKein=()=>`<div class="dev-card"><h2 class="ga-h2">Kein passender Stick angeschlossen</h2><p class="ga-text">Dafür braucht FHEM einen Funkstick für 433 MHz.</p>${fkWeg(FK.lage.weg.sender)}<button class="go-btn" onclick="fkSuchen()">Nach neuen Sticks suchen</button></div>`;
const sdFrage=t=>`<div class="dev-card"><h2 class="ga-h2">${t}</h2><div class="ga-zwei"><button onclick="gaOeffnen(SD.name)">Ja</button><button onclick="${SD.art==='somfy'?'sdSomfy()':'sdLernen()'}">Nein, nochmal</button></div></div>`;
async function sdSomfy(){
  await fkTun(async()=>{
    if(!SD.name){
      const da=(await gaPerl('{join(" ",map{$defs{$_}{ADDRESS}//""} grep{$defs{$_}{TYPE} eq "SOMFY"} keys %defs)}')).split(' ');
      let a; do{ a=zufallHex(3); }while(da.includes(a)||a.startsWith('00'));
      const x='Rollo_'+a;
      // Hoch/Runter/my: dieselben Namen, die die Rollladen-Karte benutzt
      await gaOk(`define ${x} SOMFY ${a} A0 0001`); SD.name=x;
      for(const c of [`IODev ${SD.io}`,'eventMap go-my:my on:Runter off:Hoch','autoStoreRollingCode 1']) await gaOk(`attr ${x} ${c}`);
    }
    await gaOk(`set ${SD.name} prog`); await fhemPost('save'); SD.gesendet=true;
  });
}
GA.seiten.somfy=()=>{
  const zur="sdWeg()"; if(!FK.lage||GA.laden) return ['Somfy-Rollladen anlegen','','<p class="ga-text">Einen Moment …</p>',zur];
  const st=sdStick(); if(st===null) return ['Somfy-Rollladen anlegen','',sdKein(),zur];
  return ['Somfy-Rollladen anlegen','',`${st}<div class="dev-card"><ol class="ga-schritte">${gaSchritt(1,'Halte an deiner jetzigen Fernbedienung die <b>Prog-Taste</b> gedrückt, bis der Rollladen kurz ruckt. Die Taste sitzt meist auf der Rückseite.')}${gaSchritt(2,'Tippe dann innerhalb von 2 Minuten hier:')}</ol><button class="go-btn" onclick="sdSomfy()">Verbindung senden</button></div>
    ${SD.gesendet?sdFrage('Hat der Rollladen noch einmal geruckt?')+'<p class="ga-text"><b>Nur bei „Nein“ noch einmal senden.</b> Ein zweites Signal nach dem Rucken löscht die Verbindung wieder.</p>':''}
    <p class="ga-text">Deine alte Fernbedienung funktioniert weiter. AutoDash sieht nicht, wenn jemand sie benutzt.</p>`,zur];
};
// Drehschalter-Codes nach Intertechno: Buchstabe und Zahl je vier Stellen
const sdDreh=i=>[0,1,2,3].map(b=>(i>>b)&1?'F':'0').join('');
async function sdLernen(){
  await fkTun(async()=>{
    if(SD.weg==='dreh'){
      const x=`Steckdose_${SD.a}${SD.n}`; if(!SD.name&&/^\S+$/.test(await gaPerl(`{$defs{"${x}"}?"da":""}`))) throw new Error(`Die Steckdose ${SD.a} ${SD.n} gibt es schon.`);
      await gaOk(`defmod ${x} IT ${sdDreh(SD.a.charCodeAt(0)-65)}${sdDreh(SD.n-1)}0F FF F0`); SD.name=x;
    }else if(!SD.name){
      const x='Steckdose_'+zufallHex(2), code=[...crypto.getRandomValues(new Uint8Array(26))].map(v=>v&1).join('');
      await gaOk(`define ${x} IT ${code} 0 0000`); SD.name=x;
    }
    await gaOk(`attr ${SD.name} IODev ${SD.io}`); await gaOk(`set ${SD.name} on`); await fhemPost('save'); SD.gesendet=true;
  });
}
async function sdWegWahl(w){ const x=SD.name; SD.name=''; SD.gesendet=false; SD.weg=w; if(x) await fhemPost('delete '+x); if(AL.an) await alZu(); GA.fehler=''; renderGeraete(); }
async function sdCode(k,v){ const x=SD.name; SD[k]=k==='n'?+v:v; SD.name=''; SD.gesendet=false; if(x) await fhemPost('delete '+x); renderGeraete(); }
GA.seiten.it=()=>{
  const zur="sdWeg()"; if(!FK.lage||GA.laden) return ['Funksteckdose anlegen','','<p class="ga-text">Einen Moment …</p>',zur];
  const st=sdStick(); if(st===null) return ['Funksteckdose anlegen','',sdKein(),zur];
  const opt=(l,a)=>l.map(x=>`<option ${String(x)===String(a)?'selected':''}>${x}</option>`).join('');
  let x=`${st}<div class="field-label">Wie stellt man die Dose ein?</div>${gaChips([['lern','Sie lernt selbst'],['dreh','Drehräder A–P, 1–16'],['fern','Ich habe die Fernbedienung']],SD.weg,'sdWegWahl')}`;
  if(SD.weg==='lern') x+=`<div class="dev-card"><ol class="ga-schritte">${gaSchritt(1,'Steck die Dose ein. Viele lernen in den ersten Sekunden danach. Hat sie eine Lerntaste, halte sie, bis die LED blinkt.')}${gaSchritt(2,'Tippe gleich danach hier:')}</ol><button class="go-btn" onclick="sdLernen()">Lernsignal senden</button></div>`;
  if(SD.weg==='dreh') x+=`<div class="dev-card"><p class="ga-text">Übernimm die Stellung der beiden Räder.</p><div class="ga-zwei"><label>Buchstabe<select class="ga-feld" onchange="sdCode('a',this.value)">${opt([...'ABCDEFGHIJKLMNOP'],SD.a)}</select></label><label>Zahl<select class="ga-feld" onchange="sdCode('n',this.value)">${opt(Array.from({length:16},(_,i)=>i+1),SD.n)}</select></label></div><button class="go-btn" onclick="sdLernen()">Einschalten zum Test</button></div>`;
  if(SD.weg==='fern') x+=`${alBereich(120,'it','Auf die Fernbedienung warten','Drück auf der Fernbedienung mehrmals AN','Zwei Signale innerhalb von 30 Sekunden braucht FHEM mindestens.')}<p class="ga-text" style="margin-top:.8rem">Kommt nichts an, versteht der Stick diese Fernbedienung nicht. Nimm dann einen der anderen Wege.</p>`;
  if(SD.gesendet) x+=sdFrage('Hat die Dose geschaltet?');
  return ['Funksteckdose anlegen','',x,zur];
};

window.SD=SD; window.FK=FK; Object.assign(window,{FK_SYS,fkBereit});
[gaFunk,fkSystem,fkSuchen,fkUmstellen,fkEnde,fkStart,fkStopp,sdZeige,sdWeg,sdIo,sdSomfy,sdLernen,sdWegWahl,sdCode,fkLesen].forEach(f=>{ window[f.name]=f; });

// Funk bietet der Assistent nach den Sticks an, die am FHEM-Server wirklich stecken
let gaFunkLiest=false;
function gaFunkZeilen(){
  const l=FK.lage;
  if((!l||Date.now()-(l.zeit||0)>60000)&&!gaFunkLiest){ gaFunkLiest=true; fkLesen().then(x=>{ FK.lage=x; gaFunkLiest=false; }).catch(e=>{ console.warn('Funksticks:',e); setTimeout(()=>{ gaFunkLiest=false; },15000); }).finally(()=>{ if(GA.v==='start'&&document.activeElement?.id!=='ga-suche') renderGeraete(); }); }
  if(!l) return gaZeile('Funk','AutoDash sieht nach, welche Sticks stecken …','gaFunk()');
  const b=fkBereit(l); return gaZeile('Funk',b.length?b.map(k=>FK_SYS[k].t).join(', '):l.usb.length?'Ein neuer Stick wartet auf die Einrichtung':'Kein Funkstick angeschlossen','gaFunk()')+(l.sender.length?gaZeile('Fernbedienung nachbilden','Somfy, Intertechno',"gaZeige('sender')"):'');
}
const FU=(s,t,x,wiki,weg)=>({s,t,x,wiki,...(['somfy','it'].includes(weg)?{knopf:'Anlegen',js:`sdZeige('${weg}')`}:{knopf:'Anlernen',js:`gaFunk('${weg}')`})});
GA.wege.funk={reihe:20,zeilen:gaFunkZeilen,such:[
  FU('homematic hm-','HomeMatic (Funk)','Braucht einen Funkstick für 868 MHz.','HomeMatic','hm'),
  FU('max eq-3 eq3 cube','MAX!-Heizkörperthermostat','Braucht einen Funkstick für 868 MHz.','MAX','max'),
  FU('enocean eltako','EnOcean','Braucht einen EnOcean-Stick.','EnOcean','eno'),
  FU('z-wave zwave fibaro','Z-Wave','Braucht einen Z-Wave-Stick.','Z-Wave','zw'),
  FU('somfy rts','Somfy RTS','Braucht einen Funkstick für 433 MHz. Die Motoren melden nichts zurück.','Somfy','somfy'),
  FU('intertechno brennenstuhl steckdose funksteckdose','Intertechno und ähnliche Funksteckdosen','Brauchen einen Funkstick für 433 MHz und melden nichts zurück.','Intertechno','it')
]};
FHEM.registerFunktion('funk',{}); // angelernte Geräte und Sticks bleiben beim Entfernen in FHEM

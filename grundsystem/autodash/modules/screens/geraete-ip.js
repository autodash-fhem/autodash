// Geräte-Assistent, Teil Shelly ohne MQTT: AutoDash sucht Shellys im Heimnetz oder nimmt eine
// Adresse entgegen und legt das Gerät mit FHEMs eigenem Modul "Shelly" an. FHEM fragt es danach
// regelmäßig selbst ab, am Shelly muss dafür nichts eingestellt werden.
const IP={liste:null,sucht:false,adresse:'',wahl:null,netz:''};
const E=escapeHtml;
const IP_TAKT=15; // Sekunden zwischen zwei Abfragen, als Absicherung zur Sofort-Meldung
const IP_NAMEN={'SHSW-1':'Shelly 1','SHSW-PM':'Shelly 1PM','SHSW-L':'Shelly 1L','SHSW-21':'Shelly 2','SHSW-25':'Shelly 2.5','SHSW-44':'Shelly 4 Pro','SHPLG-1':'Shelly Plug','SHPLG2-1':'Shelly Plug','SHPLG-S':'Shelly Plug S','SHDM-1':'Shelly Dimmer','SHDM-2':'Shelly Dimmer 2','SHBDUO-1':'Shelly Duo','SHEM':'Shelly EM','SHEM-3':'Shelly 3EM','SHHT-1':'Shelly H&T'};
const ipGueltig=a=>/^(\d{1,3})(\.\d{1,3}){3}$/.test(a)&&a.split('.').every(x=>+x<256);
const ipHex=t=>[...new TextEncoder().encode(t)].map(x=>x.toString(16).padStart(2,'0')).join('');
const ipText=h=>new TextDecoder().decode(new Uint8Array((h.match(/../g)||[]).map(x=>parseInt(x,16))));
const ipWarte=ms=>new Promise(r=>setTimeout(r,ms));
// Antwort auf /shelly: bis Generation 1 mit "type", danach mit "model" und "app"
function ipGeraet(ip,j){
  if(!j||!j.mac||!(j.type||j.model||j.app)) return null;
  const alt=!!j.type&&!j.gen, k=String(alt?j.type:j.app||j.model), id=String(j.id||'');
  const batterie=alt?/^SH(HT|WT|DW|MOS|BTN|TRV|SM)/.test(k):/HT|Smoke|Flood|DW|BLU/i.test(k)&&!/Gateway|GW/i.test(k);
  const mehrfach=alt?/^SHSW-(2|44)|^SHRGB|^SHUNI/.test(k):/2PM|Pro2|Pro3$|4PM|Pro4|RGBW|I4|Uni/i.test(k);
  return {ip,mac:String(j.mac).toUpperCase(),alt,pw:!!(j.auth||j.auth_en),name:j.name||'',batterie,mehrfach,
    titel:IP_NAMEN[k]||(alt?'Shelly '+k:'Shelly '+k.replace(/^Shelly/i,'').replace(/^(Plus|Pro)(?=\w)/,'$1 ').replace(/^S?(\w+?)G(\d)$/,'$1 Gen$2').replace(/^Mini(\d.*)/,'$1 Mini')),kennung:id||k};
}
async function ipFragen(ip){
  const a=await gaPerl(`{require HttpUtils;my ($e,$d)=HttpUtils_BlockingGet({url=>"http://${ip}/shelly",timeout=>4,loglevel=>5});($e?"F":"O").unpack("H*",$e||$d||"")}`), t=ipText(a.slice(1));
  if(a[0]!=='O') throw new Error(`Unter ${ip} antwortet nichts. Ist der Shelly eingeschaltet und im selben Netz wie FHEM?`);
  let j; try{ j=JSON.parse(t); }catch{} const g=ipGeraet(ip,j);
  if(!g) throw new Error(`Unter ${ip} antwortet ein Gerät, aber es ist kein Shelly.`); return g;
}
// Welche Adressen kennt FHEM schon, direkt oder über MQTT?
async function ipBekannt(){
  const m=new Map(); (await gaPerl('{join("\\n",map{$_." ".($defs{$_}{TYPE} eq "Shelly"?$defs{$_}{DEF}:$defs{$_}{PEER}." MQTT")}grep{$defs{$_}{TYPE}&&($defs{$_}{TYPE} eq "Shelly"&&$defs{$_}{DEF}||$defs{$_}{TYPE} eq "MQTT2_SERVER"&&$defs{$_}{cid}&&$defs{$_}{PEER})}sort keys %defs)}')).split('\n').filter(Boolean).forEach(z=>{ const [n,ip,q]=z.split(' '); if(!m.has(ip)||!q) m.set(ip.replace(/:\d+$/,''),q?'':n); }); return m;
}
// FHEM fragt alle Adressen gleichzeitig und im Hintergrund, das Haus läuft dabei weiter
async function ipSuchen(){
  if(IP.sucht) return; IP.sucht=true; GA.fehler=''; ipMalen();
  try{
    const eigen=await gaPerl('{require HttpUtils;my $s=IO::Socket::INET->new(Proto=>"udp",PeerAddr=>"192.0.2.1",PeerPort=>9);my $i=$s?$s->sockhost:"";my $n=$i=~/^(\\d+\\.\\d+\\.\\d+)\\.\\d+$/?$1:"";$data{AutoDashShelly}={};if($n){foreach my $k (1..254){my $ip="$n.$k";next if($ip eq $i);HttpUtils_NonblockingGet({url=>"http://$ip/shelly",timeout=>4,loglevel=>5,adr=>$ip,callback=>sub{my ($p,$e,$d)=@_;$data{AutoDashShelly}{$p->{adr}}=unpack("H*",$d) if(!$e&&$d&&length($d)<2000&&$d=~/"mac"/);}});}}$i}');
    if(!ipGueltig(eigen)) throw new Error('FHEM kennt seine eigene Adresse nicht. Trag die Adresse des Shellys unten ein.');
    IP.netz=eigen.replace(/\d+$/,''); await ipWarte(5500);
    const t=await gaPerl('{join("\\n",map{$_." ".$data{AutoDashShelly}{$_}}sort keys %{$data{AutoDashShelly}})}'), da=await ipBekannt();
    IP.liste=t.split('\n').filter(Boolean).map(z=>{ const [ip,h]=z.split(' '); try{ return ipGeraet(ip,JSON.parse(ipText(h))); }catch{ return null; } }).filter(Boolean).map(g=>({...g,da:da.has(g.ip),fhem:da.get(g.ip)||''})).sort((a,b)=>a.da-b.da||a.ip.localeCompare(b.ip,'de',{numeric:true}));
  }catch(e){ GA.fehler=e.message; }
  try{ await ipOffen(); }catch(e){ IP.offen=[]; }
  IP.sucht=false; ipMalen();
}
function ipMalen(){ const v=$('ip-adresse')?.value; if(v!==undefined) IP.adresse=v; if(S.screen==='geraete'&&GA.v==='ip') renderGeraete(); }
function ipZeige(){ IP.wahl=null; GA.laden=false; gaZeige('ip'); ipSuchen(); }
async function ipAdresse(){
  const a=($('ip-adresse')?.value||'').trim().replace(/^https?:\/\//,'').replace(/\/.*$/,''); IP.adresse=a; GA.fehler='';
  if(!ipGueltig(a)){ GA.fehler='Das ist keine vollständige Adresse. Sie sieht zum Beispiel so aus: 192.168.178.50'; ipMalen(); return; }
  GA.laden=true; ipMalen();
  try{ const g=await ipFragen(a), da=await ipBekannt(); GA.laden=false; if(da.get(a)){ gvOeffnen(da.get(a)); return; } await ipWaehlen(g); }
  catch(e){ GA.laden=false; GA.fehler=e.message; ipMalen(); }
}
async function ipNehmen(i){ const g=IP.liste[i]; if(g.fhem) gvOeffnen(g.fhem); else await ipWaehlen(g); }
async function ipWaehlen(g){ IP.wahl=g; GA.fehler=''; if(!g.pw&&!g.batterie&&!g.mehrfach&&!g.da) return ipAnlegen(); ipMalen(); scrollTo(0,0); }
// ── Sofort-Meldung ───────────────────────────────────────
// Der Shelly ruft beim Schalten eine Adresse in FHEM auf. Sie nimmt keine Befehle an, sondern
// löst nur eine Abfrage genau dieses Shellys aus. Darum braucht sie weder Passwort noch Token.
// Reading autodashMeldung am Gerät: die im Shelly eingetragene Adresse.
const IP_HORCHER='n.AutoDash_Shelly', IP_PFAD='autodash-shelly';
const IP_CODE='{ $data{FWEXT}{"/autodash-shelly"}={FUNC=>sub{ my ($arg)=@_; if($arg=~m,^/autodash-shelly/([0-9a-fA-F]{12})(\\?|$),){ my $m=uc($1); foreach my $n (devspec2array("TYPE=Shelly")){ my $x=uc(ReadingsVal($n,"mac","")); $x=~s/://g; next if($x ne $m); my $k="autodashShelly_$n"; RemoveInternalTimer($k); InternalTimer(gettimeofday()+0.15,sub{ CommandGet(undef,"$n status") if($defs{$n}); },$k); } } return ("text/plain; charset=utf-8","ok"); }}; undef }';
async function ipHorcher(){
  if(!await gvDa(IP_HORCHER)||(await gaPerl(`{unpack("H*",$defs{"${IP_HORCHER}"}{DEF})}`))!==ipHex('global:INITIALIZED '+IP_CODE)){
    await gvTu('CommandDefMod',`${IP_HORCHER} notify global:INITIALIZED ${IP_CODE}`); await gaOk(`attr ${IP_HORCHER} room System`); await gaOk(`attr ${IP_HORCHER} alias Sofort-Meldung der Shellys`);
  }
  await gaPerl(IP_CODE);
}
// Adresse, unter der ein Shelly FHEM erreicht: im Heimnetz offen, ohne Verschlüsselung, ohne Anmeldung
async function ipZiel(){
  const eigen=await gaPerl('{my $s=IO::Socket::INET->new(Proto=>"udp",PeerAddr=>"192.0.2.1",PeerPort=>9);$s?$s->sockhost:""}');
  if(!ipGueltig(eigen)) return '';
  const web=(await gaPerl('{my @a=devspec2array("TYPE=allowed");join("\\n",map{my $w=$_;$defs{$w}{PORT}." ".AttrVal($w,"webname","fhem")}grep{my $w=$_;!$defs{$w}{TEMPORARY}&&($defs{$w}{DEF}//"")=~/\\bglobal\\b/&&!$defs{$w}{SSL}&&!AttrVal($w,"HTTPS",0)&&(!AttrVal($w,"allowfrom","")||"'+eigen+'"=~AttrVal($w,"allowfrom",""))&&!grep{$defs{$_}&&(AttrVal($_,"basicAuth","")||AttrVal($_,"basicAuthMsg",""))&&(",".AttrVal($_,"validFor","").",")=~/,\\Q$w\\E,/}@a}devspec2array("TYPE=FHEMWEB"))}')).split('\n').filter(Boolean);
  if(!web.length) return '';
  const eigenPort=new URL(S.fhemUrl,location.href).port, w=web.find(x=>x.split(' ')[0]===eigenPort)||web[0], [port,name]=w.split(' ');
  return `http://${eigen}:${port}/${name}/${IP_PFAD}/`;
}
// FHEM ruft den Shelly auf und setzt ein gespeichertes Passwort selbst ein
async function ipHolen(n,pfad){
  const a=await gaPerl(`{require HttpUtils;my $n="${n}";my ($q,$pw)=getKeyValue("SHELLY_PASSWORD_$n");my %h=(url=>"http://".$defs{$n}{DEF}.pack("H*","${ipHex(pfad)}"),timeout=>5,loglevel=>5);if($pw){$h{user}=AttrVal($n,"shellyuser","admin");$h{pwd}=$pw;}my ($e,$d)=HttpUtils_BlockingGet(\\%h);my $c=$h{code}//0;($e||$c>=400?"F":"O").unpack("H*",$e||($c>=400?"HTTP $c":$d)||"")}`), t=ipText(a.slice(1));
  if(a[0]!=='O') throw new Error('Der Shelly antwortet nicht richtig: '+t.slice(0,120));
  try{ return JSON.parse(t); }catch{ throw new Error('Der Shelly gibt eine unverständliche Antwort.'); }
}
async function ipMelden(n,ziel){
  const j=await ipHolen(n,'/shelly'), url=ziel+String(j.mac).toUpperCase(), unser=u=>String(u).includes('/'+IP_PFAD+'/'), q=encodeURIComponent; let gut=0;
  if(j.type&&!j.gen){ // ältere Shellys: vorhandene eigene Aktionen bleiben daneben stehen
    const a=(await ipHolen(n,'/settings/actions')).actions||{};
    for(const k of ['out_on_url','out_off_url']){
      const x=a[k]?.[0]; if(!x) continue; const fremd=(x.urls||[]).map(u=>typeof u==='string'?u:u?.url||'').filter(u=>u&&!unser(u));
      if(fremd.length&&!x.enabled||fremd.length>4) continue;
      const nach=await ipHolen(n,`/settings/actions?index=0&name=${k}&enabled=true${[...fremd,url].map(u=>'&urls[]='+q(u)).join('')}`);
      if(JSON.stringify(nach.actions?.[k]||'').replace(/\\\//g,'/').includes(url)) gut++;
    }
  }else{
    const st=await ipHolen(n,'/rpc/Shelly.GetStatus'), art=st['switch:0']?'switch':st['light:0']?'light':''; if(!art) return false;
    const da=(await ipHolen(n,'/rpc/Webhook.List')).hooks||[];
    for(const e of [art+'.on',art+'.off']){
      const alt=da.find(h=>h.event===e&&(h.urls||[]).some(unser)), u='urls='+q(JSON.stringify([url]));
      const nach=await ipHolen(n,alt?`/rpc/Webhook.Update?id=${alt.id}&enable=true&${u}`:`/rpc/Webhook.Create?cid=0&enable=true&event=${q(JSON.stringify(e))}&name=${q('"AutoDash"')}&${u}`); if(nach.id||nach.rev) gut++;
    }
  }
  if(gut<2) return false;
  await gaOk(`setreading ${n} autodashMeldung ${url}`); return true;
}
// Welche direkt eingebundenen Shellys melden noch nicht (oder an eine frühere Adresse von FHEM)?
async function ipOffen(){
  const ziel=await ipZiel(); IP.ziel=ziel; if(!ziel){ IP.offen=[]; return; }
  IP.offen=(await gaPerl('{join("\\n",map{$_." ".ReadingsVal($_,"autodashMeldung","-")}grep{$defs{$_}&&AttrVal($_,"model","")=~/^(shelly1|shelly1pm|shelly1L|shellyplug|shellydimmer|shellybulb|shellyplusplug|shellyplus1|shellyplus1pm|shellypro1|shellypro1pm|shellyplus010v|shellyprodm1pm)$/}devspec2array("TYPE=Shelly"))}')).split('\n').filter(Boolean).map(z=>z.split(' ')).filter(z=>!z[1].startsWith(ziel)).map(z=>z[0]);
}
async function ipAlleMelden(){
  const l=[...IP.offen], schlecht=[]; GA.laden=true; GA.fehler=''; ipMalen();
  try{ await ipHorcher(); for(const n of l) try{ if(!await ipMelden(n,IP.ziel)) schlecht.push(n+' (eigene Aktionen belegen den Platz oder das Modell kann es nicht)'); }catch(e){ schlecht.push(n+' ('+e.message+')'); } await fhemPost('save'); await ipOffen(); }
  catch(e){ schlecht.push(e.message); }
  GA.laden=false; if(schlecht.length) GA.fehler='Nicht eingerichtet: '+schlecht.map(x=>{ const n=x.split(' ')[0], d=gaDev(n); return d?x.replace(n,gaTitel(d)):x; }).join(', ')+'. Dort bleibt es bei der Abfrage.'; else showToast('Meldet jetzt sofort'); ipMalen();
}
async function ipAnlegen(){
  const g=IP.wahl, nutzer=($('ip-nutzer')?.value||'admin').trim(), pw=$('ip-pw')?.value||'';
  if(g.pw&&(!pw||/\s/.test(pw+nutzer)||nutzer.includes(':'))){ GA.fehler='Trag Benutzer und Passwort des Shellys ein, ohne Leerzeichen.'; ipMalen(); return; }
  GA.laden=true; GA.fehler=''; ipMalen(); let n='';
  try{
    const da=(await gaPerl('{join(" ",sort keys %defs)}')).split(' '), b='Shelly_'+g.mac.slice(-6); n=b; for(let i=2;da.includes(n);i++) n=b+'_'+i;
    const f=await gaPerl(`{my $r=CommandDefine(undef,pack("H*","${ipHex(`${n} Shelly ${g.ip}`)}"));$r//""}`); if(f){ const x=f; if(!(await gaPerl(`{defined($defs{"${n}"})?1:0}`)).startsWith('1')) n=''; throw new Error(/Unknown module|Cannot load/i.test(x)?'In deinem FHEM fehlt das Modul Shelly. Bring FHEM auf den neuesten Stand.':x); }
    // Das Modul erkennt das Modell selbst. Erst danach stehen die Schaltbefehle bereit
    let r=null; const warten=async ok=>{ for(let i=0;i<16;i++){ await ipWarte(700); await gaNachladen([n]); r=gaDev(n); if(ok()) return; } }, zustand=()=>r?.Readings?.state?.Value||'';
    if(g.pw){ // Passwort erst danach und einzeln setzen: Beim Anlegen mitgegeben, landet es im FHEM-Protokoll
      await warten(()=>r?.Attributes?.model); if(g.alt) await gaPerl(`{CommandAttr(undef,pack("H*","${ipHex(`${n} shellyuser ${nutzer}`)}"))//""}`);
      await gaPerl(`{CommandSet(undef,pack("H*","${ipHex(`${n} password ${pw}`)}"))//""}`); await ipWarte(1500);
    }
    await warten(()=>r?.Attributes?.model&&/^(on|off|\d|OK|closed|open|stopped)/i.test(zustand()));
    const st=zustand(), fehlt=!r?.Attributes?.model;
    if(fehlt||g.pw&&/error|unauth|401|password/i.test(st)) throw new Error(g.pw?'Der Shelly lehnt die Anmeldung ab. Stimmen Benutzer und Passwort?':'FHEM bekommt vom Shelly keine brauchbare Antwort.'+(st?' Es meldet: '+st:''));
    await gaOk(`attr ${n} interval ${IP_TAKT}`);
    // Klappt das nicht, bleibt es bei der Abfrage. Das ist kein Grund, das Einbinden abzubrechen
    try{ const z=await ipZiel(); if(z){ await ipHorcher(); g.sofort=await ipMelden(n,z); } }catch(e){ console.info('Sofort-Meldung:',e.message); }
    await fhemPost('save');
    GA.laden=false; IP.wahl=null; await gaOeffnen(n); if(g.name&&!GA.name){ GA.name=g.name; renderGeraete(); }
    showToast(g.sofort?'Verbunden, meldet jede Schaltung sofort':`Verbunden, FHEM fragt alle ${IP_TAKT} Sekunden nach`);
  }catch(e){ if(n) try{ await gaOk('delete '+n); S.allDevices=S.allDevices.filter(d=>d.Internals?.NAME!==n); }catch(x){} GA.laden=false; GA.fehler='Nicht eingebunden: '+e.message; ipMalen(); }
}
(GA.seiten=GA.seiten||{}).ip=()=>{
  const g=IP.wahl;
  if(GA.laden) return [g?g.titel:'Shelly ohne MQTT','','<p class="ga-text">Einen Moment, FHEM verbindet sich mit dem Shelly …</p>'];
  if(g){
    const mqtt=(t)=>[g.titel,g.ip,`<div class="info-box warn">${t}</div><button class="go-btn" onclick="gaWlan()">Über MQTT verbinden</button>`,'ipZeige()'];
    if(g.batterie) return mqtt('Dieses Gerät läuft mit Batterie und schläft fast immer. FHEM kann es deshalb nicht abfragen, es muss seine Werte selbst schicken. Das geht nur über MQTT.');
    if(g.da) return [g.titel,g.ip,'<div class="info-box">Dieser Shelly ist schon über MQTT mit FHEM verbunden. Bindest du ihn zusätzlich direkt ein, steht er zweimal in der Liste.</div><button class="go-btn" onclick="gaZeige(\'start\')">Neue Geräte ansehen</button><button class="back-btn" onclick="ipTrotzdem()">Trotzdem direkt einbinden</button>','ipZeige()'];
    if(g.mehrfach) return mqtt('Dieser Shelly hat mehrere Ausgänge. Über MQTT bekommt jeder Ausgang ein eigenes Gerät, direkt über die Adresse kann AutoDash sie noch nicht einzeln schalten.');
    return [g.titel,g.ip,`<p class="ga-text">Dieser Shelly ist mit einem Passwort geschützt.</p>${g.alt?'<label class="field-label" for="ip-nutzer">Benutzer</label><input id="ip-nutzer" class="ga-feld" type="text" value="admin" autocapitalize="none" autocomplete="off" spellcheck="false">':''}<label class="field-label" for="ip-pw">Passwort</label><input id="ip-pw" class="ga-feld" type="password" autocomplete="off"><button class="go-btn" onclick="ipAnlegen()">Verbinden</button>`,'ipZeige()'];
  }
  const l=IP.liste, neu=(l||[]).filter(x=>!x.da).length;
  return ['Shelly ohne MQTT','Direkt über seine Adresse im WLAN',`
    ${IP.sucht?'<div class="ga-warte"><i class="ti ti-wifi" aria-hidden="true"></i><span><b>AutoDash sucht Shellys …</b><small>Das dauert etwa sechs Sekunden.</small></span></div>':l?.length?`<div class="field-label">${neu?'Im WLAN gefunden':'Alle gefundenen sind schon eingebunden'}</div><div class="dev-card ga-liste">${l.map((x,i)=>gaZeile(x.name||x.titel,`${x.name?x.titel+', ':''}${x.ip}${x.fhem?', schon eingebunden':x.da?', über MQTT verbunden':''}`,`ipNehmen(${i})`)).join('')}</div>`:l?`<p class="ga-text">Im Netz ${E(IP.netz)}x hat kein Shelly geantwortet. Batteriegeräte schlafen und tauchen hier nicht auf.</p>`:''}
    <label class="field-label" for="ip-adresse">${l?.length||IP.sucht?'Nicht dabei? Adresse eintragen':'Adresse eintragen'}</label><input id="ip-adresse" class="ga-feld" type="text" inputmode="decimal" placeholder="192.168.178.50" value="${E(IP.adresse)}" autocomplete="off" onkeydown="if(event.key==='Enter')ipAdresse()">
    <button class="go-btn" onclick="ipAdresse()">Verbinden</button>${IP.sucht?'':'<button class="back-btn" onclick="ipSuchen()">Noch einmal suchen</button>'}
    ${IP.offen?.length?`<div class="dev-card" style="margin-top:16px"><h2 class="ga-h2">Schneller Bescheid wissen</h2><p class="ga-text">${E(IP.offen.map(n=>gaDev(n)?gaTitel(gaDev(n)):n).join(', '))} ${IP.offen.length===1?'meldet':'melden'} das Schalten am Wandschalter noch nicht selbst. AutoDash kann ${IP.offen.length===1?'das im Shelly':'das in den Shellys'} eintragen, deine eigenen Einstellungen dort bleiben erhalten.</p><button class="go-btn" onclick="ipAlleMelden()">Sofort-Meldung einschalten</button></div>`:''}
    <p class="ga-text">Gib dem Shelly in der FRITZ!Box oder im Router immer dieselbe Adresse. Schaltest du am Wandschalter, meldet er das sofort. Zur Sicherheit fragt FHEM zusätzlich alle ${IP_TAKT} Sekunden nach.</p>`];
};
function ipTrotzdem(){ IP.wahl={...IP.wahl,da:false}; ipWaehlen(IP.wahl); }
Object.assign(window,{IP,ipZeige,ipSuchen,ipAdresse,ipNehmen,ipAnlegen,ipTrotzdem,ipGeraet,ipAlleMelden});

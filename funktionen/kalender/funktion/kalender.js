// Funktion: Kalender. Familienkalender aus Nextcloud (CalDAV): ansehen, anlegen, ändern, löschen, auch Serien.
// Dazu Google- und andere Kalender über ihre iCal-Adresse, nur zum Lesen: FHEM holt sie alle halbe Stunde nach
// ./log/autodash-kalender-<id>.ics, die Adressen liegen im Schlüsselspeicher. Der Umzug überträgt einen
// Google-Export (ZIP) nach Nextcloud.
// Der Browser darf Nextcloud nicht direkt fragen, deshalb laufen alle Anfragen über FHEM (klRufe), ohne es
// anzuhalten. Angemeldet wird auf der Seite von Nextcloud selbst (Login Flow v2); FHEM bekommt dabei ein
// eigenes App-Kennwort und legt es in seinen Schlüsselspeicher. Weder dieses noch das echte sieht der Browser.
// Serien rechnet Nextcloud aus (expand). Beim Ändern bleiben alle Angaben im Termin stehen, die AutoDash nicht kennt.
const E=escapeHtml, KD='Familienkalender', KL_SP='fhem_kalender', KL_AUS='fhem_kalender_aus', KL_ZU='fhem_kalender_zuletzt', KL_ANS='fhem_kalender_ansicht', KL_KEY='autodash_kalender', KL_IKEY='autodash_ical', KL_FARBEN=['#4A63B8','#2E7D6B','#C4552D','#8A5AA8','#8A7A1F','#B03A5B','#2F7FA8','#5E7D35','#9A6240','#5B6B7A'], TAG_MS=864e5;
const KL={geladen:false,d:null,g:[],nk:[],roh:{},imp:null,kal:[],ev:{},zeit:{},laed:{},fehler:'',ansicht:'monat',tag:null,aus:new Set(),tut:false,meldung:'',flow:null,form:null};
const klLies=(k,s)=>{ try{ return JSON.parse(localStorage.getItem(k))??s; }catch(e){ return s; } }, klMerke=(k,v)=>{ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} };
KL.aus=new Set(klLies(KL_AUS,[])); KL.ansicht=klLies(KL_ANS,'monat');

// ── Datum ────────────────────────────────────────────────
const klT=(d,n=0)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n), klZ=n=>String(n).padStart(2,'0');
const klIso=d=>`${d.getFullYear()}-${klZ(d.getMonth()+1)}-${klZ(d.getDate())}`, klVon=s=>{ const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d); };
const klMo=d=>klT(d,-((d.getDay()+6)%7)), klUhr=d=>klZ(d.getHours())+':'+klZ(d.getMinutes()), klHeute=()=>klT(new Date());
const klKw=d=>{ const x=klT(d,3-(d.getDay()+6)%7), j=new Date(x.getFullYear(),0,4); return 1+Math.round(((x-j)/TAG_MS-3+(j.getDay()+6)%7)/7); };
const klUtc=d=>d.toISOString().replace(/[-:]|\.\d+/g,''), klZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'Europe/Berlin';
const klTagName=(d,lang)=>{ const n=Math.round((klT(d)-klHeute())/TAG_MS); return (n===0?'Heute':n===1?'Morgen':n===-1?'Gestern':'')||d.toLocaleDateString('de-DE',lang?{weekday:'long',day:'numeric',month:'long'}:{weekday:'long'}); };
function klWand(d,tz){ const o={}; new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).forEach(p=>{ o[p.type]=p.value; }); return o; }
function klAusZone(y,m,d,h,mi,s,tz){
  if(!tz) return new Date(y,m-1,d,h,mi,s); const soll=Date.UTC(y,m-1,d,h,mi,s); let t=soll;
  try{ for(let i=0;i<2;i++){ const w=klWand(new Date(t),tz); t+=soll-Date.UTC(w.year,w.month-1,w.day,w.hour,w.minute,w.second); } return new Date(t); }catch(e){ return new Date(y,m-1,d,h,mi,s); } // unbekannte Zone, etwa aus Outlook
}

// ── iCalendar lesen und schreiben ────────────────────────
// Ein Baustein ist {n:Name, z:[Zeilen], k:[Bausteine]}; unbekannte Zeilen bleiben unverändert erhalten.
function icLesen(t){
  const w={n:'',z:[],k:[]}, s=[w];
  for(const z of t.replace(/\r?\n[ \t]/g,'').split(/\r?\n/)){ if(!z) continue; const m=/^(BEGIN|END):(.+)$/i.exec(z); if(!m) s[s.length-1].z.push(z); else if(/^B/i.test(m[1])){ const b={n:m[2].trim().toUpperCase(),z:[],k:[]}; s[s.length-1].k.push(b); s.push(b); } else if(s.length>1) s.pop(); }
  return w.k[0];
}
function icFalten(z){ // höchstens 75 Byte je Zeile, Zeichen nicht zerteilen
  const enc=new TextEncoder(); let aus='', l=0; for(const c of z){ const n=enc.encode(c).length; if(l+n>74){ aus+='\r\n '; l=1; } aus+=c; l+=n; } return aus;
}
const icText=b=>`BEGIN:${b.n}\r\n${b.z.map(z=>icFalten(z)+'\r\n').join('')}${b.k.map(icText).join('')}END:${b.n}\r\n`;
const icName=z=>/^[^:;]+/.exec(z)?.[0].toUpperCase()||'', icZeile=(b,n)=>b.z.find(z=>icName(z)===n)||'';
const icWert=z=>{ let q=false; for(let i=0;i<z.length;i++){ if(z[i]==='"') q=!q; else if(z[i]===':'&&!q) return z.slice(i+1); } return ''; };
const icMitWert=(z,v)=>z.slice(0,z.length-icWert(z).length)+v, icPar=(z,p)=>new RegExp(';'+p+'=("[^"]*"|[^;:]*)','i').exec(z)?.[1].replace(/"/g,'')||'';
const icAuf=s=>s.replace(/\\([\\;,nN])/g,(_,c)=>/n/i.test(c)?'\n':c), icZu=s=>s.replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
const icHol=(b,n)=>icAuf(icWert(icZeile(b,n)));
function icSetz(b,n,zeile){ const i=b.z.findIndex(z=>icName(z)===n); b.z=b.z.filter(z=>icName(z)!==n); if(zeile) b.z.splice(i<0?b.z.length:i,0,zeile); }
function icZeit(z,wert){ // → {d:Date, ganz}
  const v=wert??icWert(z), m=/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/.exec(v); if(!m) return null; const [y,mo,t,h,mi,s]=[1,2,3,4,5,6].map(i=>+(m[i]||0));
  if(!m[4]) return {d:new Date(y,mo-1,t),ganz:true}; return {d:m[7]?new Date(Date.UTC(y,mo-1,t,h,mi,s)):klAusZone(y,mo,t,h,mi,s,icPar(z,'TZID')),ganz:false};
}
// Zeitpunkt in derselben Schreibweise wie eine vorhandene Zeile
function icWie(muster,name,d){
  if(!/T/.test(icWert(muster))) return `${name};VALUE=DATE:${klIso(d).replace(/-/g,'')}`; if(/Z$/.test(icWert(muster))) return `${name}:${klUtc(d)}`;
  const tz=icPar(muster,'TZID'); let w; try{ w=tz&&klWand(d,tz); }catch(e){} const s=w?`${w.year}${w.month}${w.day}T${w.hour}${w.minute}${w.second}`:klIso(d).replace(/-/g,'')+'T'+klUhr(d).replace(':','')+'00'; return `${name}${tz?`;TZID=${/[:;,]/.test(tz)?`"${tz}"`:tz}`:''}:${s}`;
}
const icNeu=(name,d,ganz)=>ganz?`${name};VALUE=DATE:${klIso(d).replace(/-/g,'')}`:icWie(`X;TZID=${klZone()}:0T`,name,d);
function icDauer(v){ const m=/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v); return m?(m[1]==='-'?-1:1)*((+m[2]||0)*604800+(+m[3]||0)*86400+(+m[4]||0)*3600+(+m[5]||0)*60+(+m[6]||0))*1000:null; }
function icSpanne(v){ // Beginn und Ende eines VEVENT; ein Ende nach Tagen zählt nach dem Kalender, nicht nach 24 Stunden
  const a=icZeit(icZeile(v,'DTSTART')); if(!a) return null; const e=icZeile(v,'DTEND'), du=icWert(icZeile(v,'DURATION')); let b=e?icZeit(e).d:null;
  if(!b){ const ms=du?icDauer(du)||0:a.ganz?TAG_MS:0; b=a.ganz?klT(a.d,Math.max(1,Math.round(ms/TAG_MS))):new Date(+a.d+ms); } if(b<a.d) b=a.d; if(a.ganz&&+b===+a.d) b=klT(a.d,1);
  return {von:a.d,bis:b,ganz:a.ganz};
}
// Zeitzone mitliefern, damit auch andere Programme die Sommerzeit richtig rechnen
function icZone(cal){
  const tz=klZone(); if(!/^Europe\//.test(tz)||cal.k.some(x=>x.n==='VTIMEZONE'&&icHol(x,'TZID')===tz)) return;
  const j=new Date().getFullYear(), off=m=>-new Date(j,m,1).getTimezoneOffset(), w=off(0), s=off(6), f=o=>(o<0?'-':'+')+klZ(Math.floor(Math.abs(o)/60))+klZ(Math.abs(o)%60); if(s-w!==60) return; const st=m=>klZ(1+w/60+m);
  cal.k.unshift({n:'VTIMEZONE',z:['TZID:'+tz],k:[{n:'DAYLIGHT',z:['TZOFFSETFROM:'+f(w),'TZOFFSETTO:'+f(s),`DTSTART:19700329T${st(0)}0000`,'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU'],k:[]},{n:'STANDARD',z:['TZOFFSETFROM:'+f(s),'TZOFFSETTO:'+f(w),`DTSTART:19701025T${st(1)}0000`,'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU'],k:[]}]});
}

// ── Anfragen über FHEM ───────────────────────────────────
const klHex=t=>[...new TextEncoder().encode(t)].map(b=>b.toString(16).padStart(2,'0')).join('');
const klUnhex=h=>new TextDecoder().decode(new Uint8Array((h.match(/../g)||[]).map(x=>parseInt(x,16))));
let klNr=0;
// Mehrere Anfragen gleichzeitig: [{m:Methode,p:Pfad,h:{Kopfzeilen},d:Inhalt,offen:ohne Anmeldung,basis,login}]
async function klRufe(L,frist=40){
  const ids=L.map(()=>'k'+Date.now().toString(36)+Math.random().toString(36).slice(2,7)+(klNr++));
  const z=L.map((r,i)=>`$ruf->("${ids[i]}",map{pack("H*",$_)}("${klHex(r.m)}","${klHex(r.basis||KL.d?.adresse||'')}","${klHex(r.p)}","${klHex(Object.entries(r.h||{}).map(([k,v])=>k+': '+v).join('\r\n'))}","${klHex(r.d||'')}","${klHex(r.offen?'0':'1')}","${klHex(r.login?'1':'0')}"));`).join('');
  const a=await gaPerl(String.raw`{my $S=($data{AutoKalender}||={});delete $S->{$_} for(grep{$S->{$_}{t}<time()-300} keys %$S);my ($e,$k)=getKeyValue("${KL_KEY}");
my $ruf=sub{my($id,$m,$b,$p,$h,$d,$auth,$login)=@_;return "" if($p!~m,^/(remote\.php/dav/|index\.php/login/v2|status\.php|ocs/v2\.php/core/apppassword),);
if($auth){return "" if(!$k||$b ne AttrVal("${KD}","adresse",""));$h.=($h?"\r\n":"")."Authorization: Basic $k";}my($host)=$b=~m,^https?://\[?([^/:\]]+),;
HttpUtils_NonblockingGet({url=>$b.$p,method=>$m,header=>$h,($d ne ""?(data=>$d):()),timeout=>30,hideurl=>1,ignoreredirects=>1,loglevel=>5,sslargs=>{SSL_verify_mode=>1,SSL_verifycn_scheme=>"http",SSL_verifycn_name=>$host},callback=>sub{my($q,$err,$x)=@_;$x="" if(!defined($x));
my $et=($q->{httpheader}||"")=~/^ETag:\s*(.+?)\s*$/mi?$1:"";my $lo=($q->{httpheader}||"")=~/^Location:\s*(.+?)\s*$/mi?$1:"";
if($login&&($q->{code}||0)==200){my $j=json2nameValue($x);if($j->{loginName}&&$j->{appPassword}){my $z=$j->{loginName}.":".$j->{appPassword};$z=Encode::encode("UTF-8",$z) if(utf8::is_utf8($z));require MIME::Base64;setKeyValue("${KL_KEY}",MIME::Base64::encode_base64($z,""));$x="ok";}else{$x="";}}
$x=Encode::encode("UTF-8",$x) if(utf8::is_utf8($x));$data{AutoKalender}{$id}={t=>time(),r=>join(" ",$q->{code}||0,unpack("H*",$err||"")||"-",unpack("H*",$et)||"-",unpack("H*",$lo)||"-",do{require MIME::Base64;MIME::Base64::encode_base64($x,"")}||"-")};}});};${z}""}`.replace(/\n/g,' '));
  if(a) throw new Error(a.slice(0,200));
  const erg=Array(L.length).fill(null), bis=Date.now()+frist*1000; let w=120;
  while(erg.includes(null)){
    if(Date.now()>bis) throw new Error('Nextcloud antwortet nicht.'); await new Promise(r=>setTimeout(r,w)); w=Math.min(700,w*1.35);
    const off=ids.filter((_,i)=>!erg[i]), t=await gaPerl(`{join("|",map{my $r=delete $data{AutoKalender}{$_};$r?"$_ ".$r->{r}:()}qw(${off.join(' ')}))}`);
    for(const s of t.split('|').filter(Boolean)){ const [id,c,err,et,lo,b]=s.trim().split(' '), i=ids.indexOf(id); if(i<0) continue; const aus=x=>x==='-'?'':klUnhex(x); erg[i]={code:+c,err:aus(err),etag:aus(et),ort:aus(lo),text:b==='-'?'':new TextDecoder().decode(Uint8Array.from(atob(b),x=>x.charCodeAt(0)))}; }
  }
  return erg;
}
function klPruef(r,was='Das hat nicht geklappt'){
  if(r.err&&!r.code){ if(/ssl|certificate|verify/i.test(r.err)) throw new Error('Die verschlüsselte Verbindung wurde abgelehnt. Das Zertifikat passt nicht zu dieser Adresse oder ist abgelaufen.'); throw new Error('Nextcloud ist nicht erreichbar.'); }
  if(r.code===401) throw new Error('Nextcloud nimmt die Anmeldung nicht mehr an. Verbinde den Kalender neu.'); if(r.code===403) throw new Error('In diesem Kalender darfst du nichts ändern.');
  if(r.code===412) throw new Error('Der Termin wurde inzwischen woanders geändert. Öffne ihn noch einmal.'); if(r.code===503) throw new Error('Nextcloud ist gerade im Wartungsmodus.');
  if(r.code<200||r.code>299) throw new Error(`${was} (Nextcloud meldet ${r.code}).`); return r;
}
const klXml=t=>new DOMParser().parseFromString(t,'application/xml'), klAlle=(x,n)=>[...x.getElementsByTagNameNS('*',n)], klEins=(x,n)=>klAlle(x,n)[0]?.textContent?.trim()||'';
const klPfad=h=>{ try{ h=new URL(h,'http://x').pathname; }catch(e){} const i=h.indexOf('/remote.php/dav/'); return i<0?'':h.slice(i); };
const KL_XML='<?xml version="1.0" encoding="utf-8"?>', KL_NS='xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"', KL_KOPF={'Content-Type':'application/xml; charset=utf-8','X-NC-CalDAV-Webcal-Caching':'On'};

async function klLaden(){
  const d=(await fhemJson('jsonlist2 '+KD)).Results?.[0], a=d?.Attributes; KL.d=a?.adresse&&a?.nutzer?{adresse:a.adresse,nutzer:a.nutzer}:null; let g=[]; try{ g=a?.ical?JSON.parse(klUnhex(a.ical)):[]; }catch(e){}
  KL.g=g.map(x=>({p:'ical:'+x.id,id:x.id,name:x.name,farbe:x.farbe,schreib:false,ical:true})); KL.kal=[...KL.nk,...KL.g]; KL.geladen=true;
}
const klDa=()=>!!KL.d||KL.g.length>0;
async function klKalender(){
  const r=klPruef((await klRufe([{m:'PROPFIND',p:`/remote.php/dav/calendars/${encodeURIComponent(KL.d.nutzer)}/`,h:{...KL_KOPF,Depth:'1'},d:`${KL_XML}<d:propfind ${KL_NS}><d:prop><d:displayname/><a:calendar-color/><a:calendar-order/><d:resourcetype/><c:supported-calendar-component-set/><d:current-user-privilege-set/></d:prop></d:propfind>`}]))[0]);
  KL.nk=klAlle(klXml(r.text),'response').filter(x=>{ const t=klAlle(x,'resourcetype')[0], k=klAlle(x,'comp').map(y=>y.getAttribute('name')); return t&&klAlle(t,'calendar').length&&(!k.length||k.includes('VEVENT')); }).map(x=>{
    const f=/^#[0-9a-f]{6}/i.exec(klEins(x,'calendar-color'))?.[0]||'#5B7C99', p=klAlle(x,'privilege'); return {p:klPfad(klEins(x,'href')),name:klEins(x,'displayname')||'Kalender',farbe:f,nr:+klEins(x,'calendar-order')||0,schreib:p.some(y=>['write','write-content','bind','all'].some(n=>klAlle(y,n).length))}; }).filter(k=>k.p).sort((a,b)=>a.nr-b.nr||a.name.localeCompare(b.name,'de')); KL.kal=[...KL.nk,...KL.g];
}
const klBereich=k=>{ if(k==='liste') return [klHeute(),klT(klHeute(),93)]; const [y,m]=k.split('-').map(Number), a=klMo(new Date(y,m-1,1)); return [a,klT(a,42)]; };
const klMonat=d=>klIso(d).slice(0,7);
function klTermine(text,kal){
  const aus=[]; for(const r of klAlle(klXml(text),'response')){
    const h=klPfad(klEins(r,'href')), et=klEins(r,'getetag'), t=klEins(r,'calendar-data'); if(!t) continue; const c=icLesen(t);
    for(const v of c?.k.filter(x=>x.n==='VEVENT')||[]){ const s=icSpanne(v); if(!s||icWert(icZeile(v,'STATUS'))==='CANCELLED') continue; const ri=icZeile(v,'RECURRENCE-ID'); aus.push({k:kal,h,et,t:icHol(v,'SUMMARY')||'Ohne Titel',o:icHol(v,'LOCATION'),n:icHol(v,'DESCRIPTION'),von:+s.von,bis:+s.bis,ganz:s.ganz,rid:+(ri?icZeit(ri).d:s.von),serie:!!ri}); }
  } return aus;
}
const klWer=()=>(KL.d?KL.d.adresse+KL.d.nutzer:'')+KL.g.map(x=>x.id).join();
async function klHolen(k,sofort){
  if(!KL.geladen) await klLaden(); if(!klDa()||KL.laed[k]||!sofort&&Date.now()-(KL.zeit[k]||0)<3e5) return; KL.laed[k]=true;
  try{
    let kaputt=''; const ev=[]; let gut=0;
    if(KL.d) try{ if(!KL.nk.length||sofort||Date.now()-(KL.zeit.kal||0)>36e5){ await klKalender(); KL.zeit.kal=Date.now(); } }catch(e){ if(!KL.g.length) throw e; kaputt=e.message; }
    const [a,b]=klBereich(k), kal=KL.d&&!kaputt?KL.nk.slice():[], sp=`start="${klUtc(a)}" end="${klUtc(b)}"`;
    const R=!kal.length?[]:await klRufe(kal.map(x=>({m:'REPORT',p:x.p,h:{...KL_KOPF,Depth:'1'},d:`${KL_XML}<c:calendar-query ${KL_NS}><d:prop><d:getetag/><c:calendar-data><c:expand ${sp}/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range ${sp}/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`})));
    R.forEach((r,i)=>{ try{ ev.push(...klTermine(klPruef(r).text,kal[i].p)); gut++; }catch(e){ kaputt=kal[i].name+': '+e.message; } });
    if(KL.g.length) try{ const f=await icalLaden(); if(f) kaputt=f; for(const g of KL.g) if(KL.roh[g.id]){ ev.push(...icalTermine(KL.roh[g.id].cal,g.p,a,b)); gut++; } }catch(e){ kaputt=e.message; }
    if(kaputt&&!gut) throw new Error(kaputt);
    KL.ev[k]=ev.filter(x=>x.bis>+a&&x.von<+b||x.von===x.bis&&x.von>=+a&&x.von<+b).sort((x,y)=>x.von-y.von||y.ganz-x.ganz||y.bis-x.bis); KL.fehler=kaputt; KL.zeit[k]=Date.now();
    if(k==='liste') klMerke(KL_SP,{zeit:Date.now(),adr:klWer(),kal:KL.kal,ev:KL.ev.liste.filter(x=>x.von<+klT(klHeute(),14)).map(x=>({...x,n:''}))});
  }catch(e){ KL.fehler=e.message; KL.zeit[k]=Date.now()-24e4; }
  KL.laed[k]=false; klMalen();
}
const klSicht=k=>(KL.ev[k]||[]).filter(x=>!KL.aus.has(x.k)), klKal=p=>KL.kal.find(x=>x.p===p)||{name:'',farbe:'#5B7C99'};
const klAm=(L,d)=>{ const a=+d, b=+klT(d,1); return L.filter(x=>x.von<b&&(x.bis>a||x.von===x.bis&&x.von>=a)).sort((x,y)=>y.ganz-x.ganz||x.von-y.von); };
const klSchluessel=()=>KL.ansicht==='liste'?'liste':klMonat(KL.ansicht==='woche'?klMo(KL.tag):KL.tag);

// ── Verbinden ────────────────────────────────────────────
function klAdresse(t){
  t=t.trim(); if(!t) throw new Error('Trag die Adresse deiner Nextcloud ein.'); if(!/^https?:\/\//i.test(t)) t='https://'+t; let u; try{ u=new URL(t); }catch(e){ throw new Error('Das ist keine gültige Adresse.'); }
  if(u.protocol==='http:'&&!/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)) u.protocol='https:';
  return u.origin+u.pathname.replace(/\/(index\.php|apps|login|remote\.php|settings|f|s)(\/.*)?$/,'').replace(/\/+$/,'');
}
async function klTun(f){ if(KL.tut) return; KL.tut=true; KL.meldung=''; klMalen(); try{ await f(); }catch(e){ KL.meldung=e.message; } KL.tut=false; klMalen(); }
function klVerbinden(){
  KL.eingabe=$('kl-adr')?.value||'';
  return klTun(async()=>{
    let b=klAdresse(KL.eingabe), ok=false; for(const x of [b,b+'/nextcloud']){ const r=(await klRufe([{m:'GET',basis:x,p:'/status.php',offen:true}]))[0]; if(r.code===200&&/"installed":\s*true/.test(r.text)){ b=x; ok=true; break; } if(!r.code) klPruef(r); }
    if(!ok) throw new Error('Unter dieser Adresse antwortet keine Nextcloud.');
    const r=klPruef((await klRufe([{m:'POST',basis:b,p:'/index.php/login/v2',h:{'User-Agent':'AutoDash','Content-Type':'application/x-www-form-urlencoded'},d:'x=1',offen:true}]))[0]), j=JSON.parse(r.text), seite=new URL(j.login);
    if(!/^https?:$/.test(seite.protocol)) throw new Error('Nextcloud hat unerwartet geantwortet.'); KL.flow={b,token:j.poll.token,seite:seite.href,bis:Date.now()+11e5}; klWarten(KL.flow);
  });
}
async function klWarten(f){
  while(KL.flow===f&&Date.now()<f.bis){
    await new Promise(r=>setTimeout(r,3000)); if(KL.flow!==f||S.screen!=='kalender') continue; let r; try{ r=(await klRufe([{m:'POST',basis:f.b,p:'/index.php/login/v2/poll',h:{'Content-Type':'application/x-www-form-urlencoded'},d:'token='+encodeURIComponent(f.token),offen:true,login:true}]))[0]; }catch(e){ continue; }
    if(KL.flow!==f) return; if(r.code===200&&r.text==='ok'){ KL.flow=null; return klTun(async()=>{
      if(!await gvDa(KD)){ await gaOk(`define ${KD} dummy`); await gaOk(`attr ${KD} room System`); } await gaOk(`attr ${KD} userattr adresse nutzer ical`); await gaOk(`attr ${KD} adresse ${f.b}`); KL.d={adresse:f.b,nutzer:''}; KL.nk=[];
      const p=klPruef((await klRufe([{m:'PROPFIND',p:'/remote.php/dav/',h:{...KL_KOPF,Depth:'0'},d:`${KL_XML}<d:propfind ${KL_NS}><d:prop><d:current-user-principal/></d:prop></d:propfind>`}]))[0]), n=/\/principals\/users\/([^/]+)/.exec(klEins(klXml(p.text),'current-user-principal'))?.[1]; if(!n){ KL.d=null; throw new Error('Nextcloud nennt kein Konto. Ist die Kalender-App dort eingeschaltet?'); }
      await gaOk(`attr ${KD} nutzer ${decodeURIComponent(n)}`); await fhemPost('save'); await klLaden(); KL.ev={}; KL.zeit={}; showToast('Kalender verbunden'); klHolen(klSchluessel(),true);
    }); }
  }
  if(KL.flow===f){ KL.flow=null; KL.meldung='Die Anmeldung hat zu lange gedauert. Fang noch einmal an.'; klMalen(); }
}
function klAbbruch(){ KL.flow=null; KL.meldung=''; klMalen(); }
async function klWeg(){
  try{ await klRufe([{m:'DELETE',p:'/ocs/v2.php/core/apppassword',h:{'OCS-APIRequest':'true'}}],12); }catch(e){} // Kennwort auch in Nextcloud löschen
  await gaPerl(`{setKeyValue("${KL_KEY}",undef);""}`); if(KL.g.length){ await gaOk(`deleteattr ${KD} adresse`); await gaOk(`deleteattr ${KD} nutzer`); }else if(await gvDa(KD)) await gaOk('delete '+KD); await fhemPost('save'); KL.d=null; KL.nk=[]; KL.kal=KL.g.slice(); KL.ev={}; KL.zeit={}; try{ localStorage.removeItem(KL_SP); }catch(e){}
}
function klTrennen(){ if(!confirm('Den Kalender von AutoDash trennen? Die Termine in Nextcloud bleiben.')) return; KL.einst=false; return klTun(klWeg); }

// ── iCal-Adressen: Google und andere, nur lesen ──────────
const ICAL_PERL=String.raw`my $f=sub{"./log/autodash-kalender-$_[0].ics"};my %U=map{split(/ /,$_,2)} grep{/ /} split(/\n/,pack("H*",(getKeyValue("${KL_IKEY}"))[1]//""));my $S=($data{AutoIcal}||={});
my $hol=sub{my($id,$u)=@_;my($host)=$u=~m,^https://([^/:]+),;$S->{$id}={t=>time(),e=>"laedt"};
HttpUtils_NonblockingGet({url=>$u,timeout=>40,hideurl=>1,loglevel=>5,sslargs=>{SSL_verify_mode=>1,SSL_verifycn_scheme=>"http",SSL_verifycn_name=>$host},callback=>sub{my($q,$err,$x)=@_;$x="" if(!defined($x));my $c=$q->{code}||0;
$x=Encode::encode("UTF-8",$x) if(utf8::is_utf8($x));if($err){$S->{$id}{e}="netz";return;}if($c!=200||$x!~/BEGIN:VCALENDAR/){$S->{$id}{e}="antwort".$c;return;}
my $ab=POSIX::strftime("%Y%m%d",localtime(time()-34560000));$x=~s/END:VCALENDAR\s*\z//;my @t=split(/(?=^BEGIN:VEVENT)/m,$x);my $kopf=shift(@t)//"";
@t=grep{my($e)=/^DTEND[^:\n]*:(\d{8})/m;my($a)=/^DTSTART[^:\n]*:(\d{8})/m;/^RECURRENCE-ID/m||(/^RRULE/m?!(/^RRULE[^\n]*UNTIL=(\d{8})/m&&$1<$ab):/^RDATE/m||($e||$a||0)>=$ab)} @t;
my $neu=$f->($id).".neu";my $m=umask(0077);if(open(my $o,">",$neu)){binmode($o);print $o $kopf,@t,"END:VCALENDAR\r\n";close($o);rename($neu,$f->($id));$S->{$id}{e}="";}else{$S->{$id}{e}="datei";}umask($m);}});};`.replace(/\n/g,' ');
const ICAL_FEHLER=e=>/^antwort(404|403|401|410)/.test(e)?'Die Adresse gilt nicht mehr oder ist unvollständig':/^antwort/.test(e)?'Unter der Adresse kommt kein Kalender':e==='datei'?'FHEM kann den Kalender nicht speichern':'Die Adresse ist gerade nicht erreichbar';
// Stößt fällige Abrufe an und lädt, was sich geändert hat. Gibt einen Fehlertext oder '' zurück.
async function icalLaden(sofort){
  const ids=KL.g.map(x=>x.id); let L, bis=Date.now()+45e3;
  const stand=async los=>{ const t=await gaPerl(`{${ICAL_PERL}${los?`for my $i (qw(${ids.join(' ')})){my $a=time()-((stat($f->($i)))[9]||0);$hol->($i,$U{$i}) if($U{$i}&&($S->{$i}{e}//"") ne "laedt"&&($a>${sofort?0:1800})&&time()-($S->{$i}{t}||0)>${sofort?0:600});}`:''}join("|",map{my $e=$S->{$_}{e}//"";$e="netz" if($e eq "laedt"&&time()-$S->{$_}{t}>60);"$_ ".((stat($f->($_)))[9]||0)." $e"} qw(${ids.join(' ')}))}`); return t.split('|').map(x=>{ const [id,z,e]=x.trim().split(' '); return {id,z:+z,e:e||''}; }); };
  L=await stand(true); while(L.some(x=>x.e==='laedt'&&(sofort||!x.z))&&Date.now()<bis){ await new Promise(r=>setTimeout(r,900)); L=await stand(false); }
  let fehler=''; for(const x of L){
    if(x.z&&KL.roh[x.id]?.z!==x.z){ const t=await gaPerl(`{my $x="";if(open(my $d,"<","./log/autodash-kalender-${x.id}.ics")){binmode($d);local $/;$x=<$d>;close($d);}require MIME::Base64;MIME::Base64::encode_base64($x,"")}`); KL.roh[x.id]={z:x.z,cal:icLesen(new TextDecoder().decode(Uint8Array.from(atob(t.trim()),c=>c.charCodeAt(0))))}; }
    if(x.e&&x.e!=='laedt') fehler=(KL.g.find(g=>g.id===x.id)?.name||'Kalender')+': '+ICAL_FEHLER(x.e)+'.';
  } return fehler;
}
// Serien ausrechnen. Gerechnet wird mit der Uhrzeit vor Ort (als UTC-Zahl), damit die Sommerzeit nichts verschiebt.
function icFolge(rr,w0,von,bis){
  const o=Object.fromEntries(rr.toUpperCase().split(';').filter(Boolean).map(x=>x.split('='))), iv=Math.max(1,+(o.INTERVAL||1)), D=864e5, zahl=k=>(o[k]||'').split(',').filter(Boolean).map(Number), M=zahl('BYMONTH'), MD=zahl('BYMONTHDAY'), SP=zahl('BYSETPOS'), T=['SU','MO','TU','WE','TH','FR','SA'];
  const BD=(o.BYDAY||'').split(',').filter(Boolean).map(x=>({n:parseInt(x)||0,t:T.indexOf(x.slice(-2))})), d0=new Date(w0), uhr=w0-Date.UTC(d0.getUTCFullYear(),d0.getUTCMonth(),d0.getUTCDate()), t0=w0-uhr, ws=T.indexOf(o.WKST||'MO'), max=o.COUNT?+o.COUNT:Infinity, aus=[w0]; let n=1;
  const wt=d=>new Date(d).getUTCDay(), mo=d=>new Date(d).getUTCMonth()+1, md=d=>new Date(d).getUTCDate(), lang=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate(); // m ab 1
  const mdOk=d=>{ const x=new Date(d), l=lang(x.getUTCFullYear(),x.getUTCMonth()+1); return MD.some(q=>(q<0?l+1+q:q)===x.getUTCDate()); };
  const imRaum=(a,l)=>{ // Tage nach BYDAY in l Tagen ab a, mit Ordnungszahl
    const r=new Set(); for(const b of BD){ const e=a+((b.t-wt(a)+7)%7)*D, A=[]; for(let d=e;d<a+l*D;d+=7*D) A.push(d); if(!b.n) A.forEach(d=>r.add(d)); else{ const d=b.n>0?A[b.n-1]:A[A.length+b.n]; if(d!==undefined) r.add(d); } } return [...r]; };
  const monat=(y,m)=>{ const a=Date.UTC(y,m-1,1), l=lang(y,m); let r=BD.length?imRaum(a,l):MD.length?Array.from({length:l},(_,i)=>a+i*D):d0.getUTCDate()<=l?[a+(d0.getUTCDate()-1)*D]:[]; return MD.length?r.filter(mdOk):r; };
  const satz=i=>{
    if(o.FREQ==='DAILY'){ const d=t0+i*iv*D; return (!M.length||M.includes(mo(d)))&&(!MD.length||mdOk(d))&&(!BD.length||BD.some(b=>b.t===wt(d)))?[d]:[]; }
    if(o.FREQ==='WEEKLY'){ const a=t0-((wt(t0)-ws+7)%7)*D+i*iv*7*D; return (BD.length?BD.map(b=>b.t):[wt(t0)]).map(t=>a+((t-ws+7)%7)*D).filter(d=>!M.length||M.includes(mo(d))); }
    if(o.FREQ==='MONTHLY'){ const q=d0.getUTCMonth()+i*iv, y=d0.getUTCFullYear()+Math.floor(q/12), m=q%12+1; return M.length&&!M.includes(m)?[]:monat(y,m); }
    if(o.FREQ==='YEARLY'){ const y=d0.getUTCFullYear()+i*iv; if(BD.length&&!M.length&&!MD.length) return imRaum(Date.UTC(y,0,1),(Date.UTC(y+1,0,1)-Date.UTC(y,0,1))/D); return (M.length?M:MD.length?[1,2,3,4,5,6,7,8,9,10,11,12]:[d0.getUTCMonth()+1]).flatMap(m=>monat(y,m)); }
    return null; };
  if(satz(0)===null) return aus; const breite={DAILY:1,WEEKLY:7,MONTHLY:31,YEARLY:366}[o.FREQ]*iv*D, ab=max===Infinity?Math.max(0,Math.floor((von-w0)/breite)-1):0;
  for(let i=ab,k=0;k<30000;i++,k++){
    let S=[...new Set(satz(i))].sort((a,b)=>a-b); if(SP.length) S=S.filter((_,x)=>SP.some(p=>(p<0?S.length+p:p-1)===x));
    for(const d of S){ const w=d+uhr; if(w<=w0) continue; if(++n>max||w>bis) return aus; if(w>=von) aus.push(w); }
    if(w0+(i-1)*breite*(o.FREQ==='MONTHLY'?28/31:o.FREQ==='YEARLY'?365/366:1)>bis) return aus;
  } return aus;
}
function icalTermine(cal,kal,a,b){
  const V=cal?.k.filter(v=>v.n==='VEVENT')||[], aus=[], A=+a, B=+b, weg={}, D=864e5, mach=(v,von,bis,ganz,rid,serie)=>{ if(bis>A&&von<B||von===bis&&von>=A&&von<B) aus.push({k:kal,h:'',et:'',t:icHol(v,'SUMMARY')||'Ohne Titel',o:icHol(v,'LOCATION'),n:icHol(v,'DESCRIPTION'),von,bis,ganz,rid,serie}); };
  const abgesagt=v=>icWert(icZeile(v,'STATUS'))==='CANCELLED';
  for(const v of V){ const r=icZeile(v,'RECURRENCE-ID'); if(!r) continue; const rid=+icZeit(r).d, s=icSpanne(v); (weg[icHol(v,'UID')]=weg[icHol(v,'UID')]||new Set()).add(rid); if(s&&!abgesagt(v)) mach(v,+s.von,+s.bis,s.ganz,rid,true); }
  for(const v of V){
    if(icZeile(v,'RECURRENCE-ID')||abgesagt(v)) continue; const s=icSpanne(v); if(!s) continue; const rr=icWert(icZeile(v,'RRULE')), rd=v.z.filter(z=>icName(z)==='RDATE'); if(!rr&&!rd.length){ mach(v,+s.von,+s.bis,s.ganz,+s.von,false); continue; }
    const z=icZeile(v,'DTSTART'), utc=/Z$/.test(icWert(z)), tz=utc?'UTC':icPar(z,'TZID'), m=/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?)?/.exec(icWert(z)).map(Number), w0=Date.UTC(m[1],m[2]-1,m[3],m[4]||0,m[5]||0,m[6]||0), dauer=s.bis-s.von, tage=Math.round((klT(s.bis)-klT(s.von))/D);
    const auf=w=>{ const d=new Date(w); return s.ganz?new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()):klAusZone(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds(),tz); };
    const u=/UNTIL=(\d{8}(?:T\d{6}Z?)?)/i.exec(rr)?.[1], ende=u?(/T/.test(u)?+icZeit(utc||/Z$/.test(u)?'X:'+u:z,u).d:+klT(icZeit('X:'+u).d,1)-1):Infinity, ex=new Set(v.z.filter(x=>icName(x)==='EXDATE').flatMap(x=>icWert(x).split(',').map(y=>+icZeit(x,y).d))), w=weg[icHol(v,'UID')]||new Set();
    const T=new Set((rr?icFolge(rr,w0,A-dauer-2*D,B+2*D):[w0]).map(x=>+auf(x)).filter(x=>x<=ende||x===+s.von)); rd.forEach(x=>icWert(x).split(',').forEach(y=>{ const q=icZeit(x,y.split('/')[0]); if(q) T.add(+q.d); }));
    for(const t of T) if(!ex.has(t)&&!w.has(t)) mach(v,t,s.ganz?+klT(new Date(t),tage):t+dauer,s.ganz,t,true);
  } return aus;
}
async function icalMerken(g){ await gaOk(`attr ${KD} userattr adresse nutzer ical`); await gaOk(g.length?`attr ${KD} ical ${klHex(JSON.stringify(g.map(({id,name,farbe})=>({id,name,farbe}))))}`:`deleteattr ${KD} ical`); }
const ICAL_SETZ=(id,u)=>`{my($e,$k)=getKeyValue("${KL_IKEY}");my @z=grep{$_ ne ""&&!/^${id} /} split(/\\n/,pack("H*",$k//""));push(@z,pack("H*","${klHex(u?id+' '+u:'')}"));@z=grep{$_ ne ""} @z;setKeyValue("${KL_IKEY}",@z?unpack("H*",join("\\n",@z)):undef);${u?'':`unlink("./log/autodash-kalender-${id}.ics");`}delete $data{AutoIcal}{"${id}"};""}`;
function icalAdressen(t){
  const L=t.split(/\s+/).filter(Boolean).map(x=>x.replace(/^webcals?:/i,'https:')); if(!L.length) throw new Error('Füg mindestens eine Adresse ein.');
  for(const x of L){ let u; try{ u=new URL(x); }catch(e){ throw new Error('Das ist keine gültige Adresse: '+x.slice(0,60)); } if(u.protocol!=='https:') throw new Error('Die Adresse muss mit https:// beginnen.'); if(/["$@\\`]/.test(x)&&!/@/.test(x)) throw new Error('Die Adresse enthält unerlaubte Zeichen.');
    if(/calendar\.google\.com$/.test(u.hostname)&&!/\/ical\/.+\/basic\.ics$/.test(u.pathname)) throw new Error('Das ist nicht die iCal-Adresse. Sie endet auf „basic.ics“.'); } return [...new Set(L)];
}
function icalDazu(){
  KL.iEin=$('kl-ical')?.value||''; return klTun(async()=>{
    const U=icalAdressen(KL.iEin), alt=KL.g.slice(), neu=[]; if(!await gvDa(KD)){ await gaOk(`define ${KD} dummy`); await gaOk(`attr ${KD} room System`); }
    for(const u of U){ let h=5381; for(const c of u) h=(h*33^c.charCodeAt(0))>>>0; const id='i'+h.toString(36); if(alt.some(x=>x.id===id)||neu.some(x=>x.id===id)) continue; neu.push({p:'ical:'+id,id,name:'Kalender',farbe:KL_FARBEN[(alt.length+neu.length)%KL_FARBEN.length],schreib:false,ical:true}); await gaPerl(ICAL_SETZ(id,u)); }
    let schlecht=''; if(neu.length){ KL.g=neu; try{ const f=await icalLaden(true); if(f) schlecht=f.replace(/^Kalender: /,''); }finally{ KL.g=alt; } }
    const gut=[]; for(const g of neu){ const c=KL.roh[g.id]?.cal; if(!c){ await gaPerl(ICAL_SETZ(g.id,'')); continue; } g.name=(icHol(c,'X-WR-CALNAME')||'Kalender').slice(0,60); gut.push(g); }
    if(gut.length){ await icalMerken([...alt,...gut]); await fhemPost('save'); } else if(!alt.length&&!KL.d) await gaOk('delete '+KD);
    if(gut.length||!neu.length) KL.iEin=''; await klLaden(); KL.ev={}; Object.keys(KL.zeit).forEach(k=>{ if(k!=='kal') KL.zeit[k]=0; });
    if(schlecht) throw new Error((gut.length?`${gut.length} von ${neu.length} Kalendern hinzugefügt. Bei den anderen: `:'')+schlecht); showToast(!neu.length?'Diese Kalender gibt es schon':gut.length===1?gut[0].name+' hinzugefügt':gut.length+' Kalender hinzugefügt');
  });
}
function icalWeg(id){ const g=KL.g.find(x=>x.id===id); if(!g||!confirm(`„${g.name}“ nicht mehr anzeigen? Bei Google bleibt der Kalender, wie er ist.`)) return; return klTun(async()=>{ const r=KL.g.filter(x=>x.id!==id); await gaPerl(ICAL_SETZ(id,'')); if(r.length||KL.d) await icalMerken(r); else await gaOk('delete '+KD); await fhemPost('save'); delete KL.roh[id]; await klLaden(); KL.ev={}; Object.keys(KL.zeit).forEach(k=>{ if(k!=='kal') KL.zeit[k]=0; }); }); }
const KL_WO='<details class="kl-hilfe"><summary>Wo finde ich die Adresse?</summary><ol><li>Am Computer <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noopener noreferrer">Google Kalender</a> öffnen, dort die Einstellungen.</li><li>Links den Kalender anklicken, dann „Kalender integrieren“.</li><li>Die „Privatadresse im iCal-Format“ kopieren.</li></ol></details>';
function icalHtml(){
  return `<div class="b-karte kl-form"><b>Google-Kalender anzeigen</b><p class="ga-text" style="margin:0">Nur zum Ansehen, ändern kannst du die Termine weiter bei Google. Neues erscheint nach etwa einer halben Stunde. Andere iCal-Adressen gehen auch, zum Beispiel vom Verein.</p>
    ${KL.g.length?`<div class="kl-quellen">${KL.g.map(x=>`<div style="--k:${x.farbe}"><i></i><span>${E(x.name)}</span><button class="icon-btn" ${KL.tut?'disabled':''} onclick="icalWeg('${x.id}')" aria-label="${E(x.name)} entfernen">${bIcon('ti-trash')}</button></div>`).join('')}</div>`:''}
    ${KL_WO}
    <label class="kl-feld">Adressen, eine je Zeile<textarea id="kl-ical" rows="3" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics">${E(KL.iEin||'')}</textarea></label>
    <p class="ga-text" style="margin:0">Wer so eine Adresse kennt, kann den ganzen Kalender lesen. FHEM speichert sie, ohne FHEM-Passwort kommt jedes Gerät im Heimnetz daran.</p>
    <button class="btn-primary" style="width:100%" ${KL.tut?'disabled':''} onclick="icalDazu()">${KL.tut?'Wird geholt …':'Hinzufügen'}</button></div>`;
}

// ── Umzug: Google-Export nach Nextcloud ──────────────────
const klHash=t=>{ let a=0xdeadbeef, b=0x41c6ce57; for(const c of t){ const n=c.codePointAt(0); a=Math.imul(a^n,2654435761); b=Math.imul(b^n,1597334677); } a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909); b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909); return (b>>>0).toString(36)+(a>>>0).toString(36); };
const klDatei=uid=>/^[\w.@-]{1,120}$/.test(uid)?uid+'.ics':'g'+klHash(uid)+'.ics';
// Ein Kalender aus der Datei → ein Stück je Termin, so wie CalDAV es verlangt
function klZerlegen(text){
  const c=icLesen(text); if(c?.n!=='VCALENDAR') throw new Error('kein Kalender'); const zonen={}; c.k.filter(x=>x.n==='VTIMEZONE').forEach(x=>{ zonen[icHol(x,'TZID')]=x; }); const nach=new Map();
  for(const v of c.k.filter(x=>x.n==='VEVENT')){
    const s=icSpanne(v); if(!s) continue; let uid=icHol(v,'UID'); if(!uid){ uid='autodash-'+klHash(icText(v)); icSetz(v,'UID','UID:'+uid); }
    v.z=v.z.filter(z=>!(icName(z)==='CREATED'&&!/^(19[7-9]|2)/.test(icWert(z)))).map(z=>/^(ATTENDEE|ORGANIZER)[;:]/i.test(z)?z.replace(/;SCHEDULE-(AGENT|STATUS|FORCE-SEND)=("[^"]*"|[^;:]*)/ig,'').replace(/^\w+/,m=>m+';SCHEDULE-AGENT=CLIENT'):z); // Nextcloud soll niemanden neu einladen
    const e=icZeile(v,'DTEND'); if(e&&+icZeit(e).d<+s.von) icSetz(v,'DTEND',''); if(!icZeile(v,'DTSTAMP')) v.z.push('DTSTAMP:'+klUtc(new Date())); if(!nach.has(uid)) nach.set(uid,[]); nach.get(uid).push(v);
  }
  return {name:icHol(c,'X-WR-CALNAME'),stuecke:[...nach].map(([uid,vs])=>{ const tz=new Set(vs.flatMap(v=>v.z.map(z=>icPar(z,'TZID')).filter(Boolean))), t=icHol(vs[0],'SUMMARY')||'Ohne Titel'; return {datei:klDatei(uid),t,d:icText({n:'VCALENDAR',z:['VERSION:2.0','PRODID:-//AutoDash//Umzug//DE','CALSCALE:GREGORIAN'],k:[...[...tz].filter(x=>zonen[x]).map(x=>zonen[x]),...vs]})}; })};
}
function klImpStueck(text,kurz,g){
  const k=klZerlegen(text), uri='google-'+klHash(kurz), name=k.name||kurz.replace(/@.*/,''), da=KL.nk.find(x=>x.schreib&&(x.p.includes('/'+uri+'/')||x.p.includes('/'+uri+'-')))||KL.nk.find(x=>x.schreib&&x.name===name); return {name,uri,g,st:k.stuecke,an:k.stuecke.length>0,ziel:da?da.p:'neu'};
}
// Ohne Export: FHEM holt den Kalender über seine iCal-Adresse vollständig, auch alte Termine
async function klVoll(id,u){
  const a=await gaPerl(String.raw`{my $u=${u?`pack("H*","${klHex(u)}")`:String.raw`(map{/^${id} (.*)$/?$1:()} split(/\n/,pack("H*",(getKeyValue("${KL_IKEY}"))[1]//"")))[0]//""`};my $f="./log/autodash-umzug-${id}.ics";unlink($f);my $S=($data{AutoUmzug}||={});return "Adresse fehlt" if($u eq "");my($host)=$u=~m,^https://([^/:]+),;$S->{"${id}"}="laedt";
HttpUtils_NonblockingGet({url=>$u,timeout=>90,hideurl=>1,loglevel=>5,sslargs=>{SSL_verify_mode=>1,SSL_verifycn_scheme=>"http",SSL_verifycn_name=>$host},callback=>sub{my($q,$err,$x)=@_;$x="" if(!defined($x));my $c=$q->{code}||0;$x=Encode::encode("UTF-8",$x) if(utf8::is_utf8($x));my $e="";
if($err){$e="netz";}elsif($c!=200||$x!~/BEGIN:VCALENDAR/){$e="antwort".$c;}else{my $m=umask(0077);if(open(my $o,">",$f)){binmode($o);print $o $x;close($o);$e="ok";}else{$e="datei";}umask($m);}$S->{"${id}"}=$e;}});""}`.replace(/\n/g,' ')); if(a) throw new Error(a.slice(0,150));
  for(const bis=Date.now()+1e5;Date.now()<bis;){ await new Promise(x=>setTimeout(x,700)); const e=(await gaPerl(`{$data{AutoUmzug}{"${id}"}//""}`)).trim(); if(e==='laedt') continue; if(e!=='ok') throw new Error(ICAL_FEHLER(e)+'.');
    const t=await gaPerl(`{my $n="./log/autodash-umzug-${id}.ics";my $x="";if(open(my $d,"<",$n)){binmode($d);local $/;$x=<$d>;close($d);}unlink($n);delete $data{AutoUmzug}{"${id}"};require MIME::Base64;MIME::Base64::encode_base64($x,"")}`); return new TextDecoder().decode(Uint8Array.from(atob(t.trim()),c=>c.charCodeAt(0))); }
  throw new Error('Google antwortet nicht.');
}
function klImpDirekt(schon){
  KL.uEin=$('kl-uadr')?.value||''; return klTun(async()=>{
    const Q=schon?KL.g.map(x=>({id:x.id,g:x.id,name:x.name})):icalAdressen(KL.uEin).map((u,i)=>({id:'u'+Date.now().toString(36)+i,u,name:`Adresse ${i+1}`,kurz:(()=>{ try{ return decodeURIComponent(/\/ical\/([^/]+)\//.exec(u)?.[1]||''); }catch(e){ return ''; } })()})), K=[], schlecht=[];
    for(const q of Q) try{ const s=klImpStueck(await klVoll(q.id,q.u),q.kurz||q.g||klHash(q.u),q.g); if(K.some(x=>x.uri===s.uri)) continue; K.push(s); }catch(e){ schlecht.push(q.name+': '+e.message); }
    if(!K.length) throw new Error(schlecht.join(' ')); KL.uEin=''; KL.imp={K,lauf:null,erg:null}; if(schlecht.length) KL.meldung=schlecht.join(' ');
  });
}
// Umgezogene Kalender nicht zusätzlich aus Google zeigen
function klImpAus(){ const ids=KL.imp.erg.filter(e=>e.g&&!e.aus&&!e.fehler.length).map(e=>e.g); KL.imp=null; KL.einst=false; return klTun(async()=>{ for(const id of ids){ await gaPerl(ICAL_SETZ(id,'')); delete KL.roh[id]; } await icalMerken(KL.g.filter(x=>!ids.includes(x.id))); await fhemPost('save'); await klLaden(); KL.ev={}; KL.zeit={}; }); }
async function klImpDatei(ein){
  const L=[...ein.files]; if(!L.length) return; KL.meldung=''; const K=[], schlecht=[];
  for(const f of L) try{ const buf=await f.arrayBuffer(), z=new Uint8Array(buf); const D=z[0]===0x50&&z[1]===0x4b?await upUnzip(buf):{[f.name]:z}; for(const [n,b] of Object.entries(D)) if(/\.ics$/i.test(n)) try{ K.push(klImpStueck(new TextDecoder().decode(b),n.split('/').pop().replace(/\.ics$/i,''))); }catch(e){ schlecht.push(n); } }catch(e){ schlecht.push(f.name+': '+e.message); }
  if(!K.length){ KL.meldung='Darin sind keine Kalender. Nimm die ZIP-Datei von Google, so wie sie ist.'; return klMalen(); } if(schlecht.length) KL.meldung='Nicht lesbar: '+schlecht.join(', '); KL.imp={K,lauf:null,erg:null}; klMalen();
}
function klImpUm(i,k,v){ KL.imp.K[i][k]=v; klMalen(); }
async function klImpLos(){
  const I=KL.imp, W=I.K.filter(x=>x.an); if(!W.length||I.lauf) return; const ges=W.reduce((a,x)=>a+x.st.length,0); I.lauf={n:0,ges,kal:''}; I.erg=[]; const zeig=()=>{ const b=$('kl-imp-b'); if(b){ b.style.width=(ges?I.lauf.n/ges*100:0)+'%'; $('kl-imp-t').textContent=`${I.lauf.kal}: ${I.lauf.n.toLocaleString('de-DE')} von ${ges.toLocaleString('de-DE')} Terminen`; } }; klMalen(); const farben=new Set(KL.nk.map(x=>x.farbe.toUpperCase()));
  for(const x of W){
    const e={name:x.name,g:x.g,neu:0,da:0,fehler:[],aus:''}; I.erg.push(e); I.lauf.kal=x.name; zeig(); const start=I.lauf.n;
    try{
      let p=x.ziel; if(p==='neu'){
        const f=KL_FARBEN.find(c=>!farben.has(c))||KL_FARBEN[farben.size%KL_FARBEN.length]; farben.add(f); let r;
        for(const zu of ['','-'+(Date.now()%1e7).toString(36)]){ // 405: die Adresse gibt es schon, aber nur im Papierkorb von Nextcloud. Dann eine andere nehmen
          p=`/remote.php/dav/calendars/${encodeURIComponent(KL.d.nutzer)}/${x.uri+zu}/`; r=(await klRufe([{m:'MKCALENDAR',p,h:KL_KOPF,d:`${KL_XML}<c:mkcalendar ${KL_NS}><d:set><d:prop><d:displayname>${E(x.name)}</d:displayname><a:calendar-color>${f}</a:calendar-color><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set></d:prop></d:set></c:mkcalendar>`}]))[0]; if(r.code!==405) break;
        }
        if(r.code===429) throw new Error('Nextcloud legt höchstens zehn neue Kalender pro Stunde an. Starte den Umzug in einer Stunde noch einmal, dann geht es hier weiter.'); if(r.code===403) throw new Error('Nextcloud erlaubt für dieses Konto keine weiteren Kalender.'); klPruef(r,'Der Kalender ließ sich nicht anlegen'); x.ziel=p;
      }
      const l=klPruef((await klRufe([{m:'PROPFIND',p,h:{...KL_KOPF,Depth:'1'},d:`${KL_XML}<d:propfind ${KL_NS}><d:prop><d:getetag/></d:prop></d:propfind>`}],90))[0]), da=new Set(klAlle(klXml(l.text),'href').map(h=>decodeURIComponent(h.textContent.trim().split('/').pop()))); let offen=x.st.filter(s=>!da.has(s.datei)); e.da=x.st.length-offen.length; I.lauf.n+=e.da; zeig();
      for(let rest=0,breit=4;offen.length;){
        if(I.stopp) throw new Error('Angehalten. Starte den Umzug noch einmal, dann geht es hier weiter.'); const B=[]; let gr=0; while(offen.length&&B.length<breit&&(gr<2e5||!B.length)){ const s=offen.shift(); B.push(s); gr+=s.d.length; }
        let R; try{ R=await klRufe(B.map(s=>({m:'PUT',p:p+encodeURIComponent(s.datei),h:{'Content-Type':'text/calendar; charset=utf-8','If-None-Match':'*'},d:s.d})),90); }catch(q){ R=B.map(()=>({code:0,text:'',err:q.message})); }
        const noch=[]; R.forEach((r,i)=>{ const s=B[i]; if(r.code>=200&&r.code<300) e.neu++; else if(r.code===412||r.code===400&&/already exists/i.test(r.text)) e.da++; else if([0,423,429,500,502,503,504].includes(r.code)&&(s.mal=(s.mal||0)+1)<8){ noch.push(s); return; } else e.fehler.push(s.t); I.lauf.n++; });
        if(noch.length){ offen=[...offen,...noch]; breit=Math.max(1,breit-1); if(noch.length===B.length&&++rest>5) throw new Error('Nextcloud antwortet nicht mehr. Starte den Umzug später noch einmal, dann geht es hier weiter.'); await new Promise(r=>setTimeout(r,1500)); }else rest=0; zeig();
      }
    }catch(q){ e.aus=q.message; I.lauf.n=start+x.st.length; if(I.stopp) break; }
  }
  I.lauf=null; I.stopp=false; KL.zeit={}; KL.ev={}; try{ await klKalender(); }catch(e){} klMalen();
}
function klImpZu(){ if(KL.imp?.lauf){ KL.imp.stopp=true; const t=$('kl-imp-t'); if(t) t.textContent='Wird angehalten …'; return; } KL.imp=null; KL.einst=false; klMalen(); scrollTo(0,0); }
function klImpHtml(){
  const I=KL.imp; if(!I) return `<div class="b-karte kl-form"><b>Von Google nach Nextcloud umziehen</b><p class="ga-text" style="margin:0">Überträgt alle Termine samt Serien einmalig nach Nextcloud, auch alte. Bei Google bleibt alles, wie es ist, und niemand bekommt eine Einladung.</p>${KL.g.length?`<button class="btn-primary" style="width:100%" ${KL.tut?'disabled':''} onclick="klImpDirekt(true)">${KL.tut?'Wird geholt …':KL.g.length===1?'Angezeigten übernehmen':KL.g.length+' angezeigte übernehmen'}</button>`:''}
    <label class="kl-feld">${KL.g.length?'Oder andere iCal-Adressen':'iCal-Adressen von Google'}, eine je Zeile<textarea id="kl-uadr" rows="3" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics">${E(KL.uEin||'')}</textarea></label>${KL_WO}
    <button class="${KL.g.length?'back-btn':'btn-primary'}" style="width:100%;margin:0" ${KL.tut?'disabled':''} onclick="klImpDirekt(false)">${KL.tut?'Wird geholt …':'Kalender holen'}</button>
    <details class="kl-hilfe"><summary>Alle auf einmal mit einer ZIP-Datei</summary><ol><li>Am Computer bei <a href="https://calendar.google.com/calendar/r/settings/export" target="_blank" rel="noopener noreferrer">Google Kalender</a> unter „Importieren &amp; Exportieren“ auf „Exportieren“ klicken.</li><li>Die ZIP-Datei hier auswählen.</li></ol><label class="back-btn kl-knopf" style="margin:12px 0 0">Datei auswählen<input id="kl-imp-f" type="file" accept=".zip,.ics,application/zip,text/calendar" multiple hidden onchange="klImpDatei(this)"></label></details></div>`;
  if(I.lauf) return `<div class="b-karte kl-form"><b>Termine werden übertragen</b><div class="kl-fort" role="progressbar" aria-label="Fortschritt"><i id="kl-imp-b" style="width:${I.lauf.ges?I.lauf.n/I.lauf.ges*100:0}%"></i></div><p class="ga-text" id="kl-imp-t" style="margin:0">${E(I.lauf.kal)}</p><p class="ga-text" style="margin:0">Lass AutoDash offen und den Bildschirm an.</p><button class="back-btn" style="margin:0" onclick="klImpZu()">Anhalten</button></div>`;
  if(I.erg){ const ok=I.erg.every(e=>!e.aus&&!e.fehler.length); return `<div class="b-karte kl-form"><b>${ok?'Umzug fertig':'Umzug nicht ganz fertig'}</b><div class="kl-erg">${I.erg.map(e=>`<div>${bIcon(e.aus||e.fehler.length?'ti-alert-triangle':'ti-check')}<span><b>${E(e.name)}</b><small>${e.neu.toLocaleString('de-DE')} übertragen${e.da?`, ${e.da.toLocaleString('de-DE')} waren schon da`:''}${e.fehler.length?`, ${e.fehler.length} hat Nextcloud abgelehnt: ${E(e.fehler.slice(0,5).join(', '))}${e.fehler.length>5?' …':''}`:''}</small>${e.aus?`<small>${E(e.aus)}</small>`:''}</span></div>`).join('')}</div>${ok?'':'<button class="btn-primary" style="width:100%" onclick="klImpLos()">Noch einmal versuchen</button>'}${I.erg.some(e=>e.g&&!e.aus&&!e.fehler.length)?'<p class="ga-text" style="margin:0">Diese Kalender zeigt AutoDash jetzt doppelt, aus Nextcloud und aus Google.</p><button class="btn-primary" style="width:100%" onclick="klImpAus()">Nur noch aus Nextcloud zeigen</button>':''}<button class="back-btn" style="margin:0" onclick="klImpZu()">Schließen</button></div>`; }
  const n=I.K.filter(x=>x.an).reduce((a,x)=>a+x.st.length,0), Z=KL.nk.filter(x=>x.schreib);
  return `<div class="b-karte kl-form"><b>Was soll umziehen?</b><div class="kl-auswahl">${I.K.map((x,i)=>`<div><label><input type="checkbox" ${x.an?'checked':''} ${x.st.length?'':'disabled'} onchange="klImpUm(${i},'an',this.checked)"><span><b>${E(x.name)}</b><small>${x.st.length===1?'1 Termin':x.st.length?x.st.length.toLocaleString('de-DE')+' Termine':'Leer'}</small></span></label>${x.an?`<label class="kl-feld">Wohin<select onchange="klImpUm(${i},'ziel',this.value)"><option value="neu" ${x.ziel==='neu'?'selected':''}>Neuer Kalender „${E(x.name)}“</option>${Z.map(z=>`<option value="${E(z.p)}" ${z.p===x.ziel?'selected':''}>${E(z.name)}</option>`).join('')}</select></label>`:''}</div>`).join('')}</div>
    <p class="ga-text" style="margin:0">Die Kalender gehören dann dem Konto „${E(KL.d.nutzer)}“. Wiederholst du den Umzug, entstehen keine doppelten Termine.</p><button class="btn-primary" style="width:100%" ${n?'':'disabled'} onclick="klImpLos()">${n===1?'1 Termin':n.toLocaleString('de-DE')+' Termine'} übertragen</button><button class="back-btn" style="margin:0" onclick="klImpZu()">Abbrechen</button></div>`;
}

// ── Ansichten ────────────────────────────────────────────
const klF=x=>`style="--k:${klKal(x.k).farbe}"`;
// Position des Termins in der gerade gezeigten Liste
const klNrVon=x=>`${KL.quelle}',${KL.ev[KL.quelle].indexOf(x)}`;
function klZeitText(x,tag){
  if(x.ganz){ const n=Math.round((x.bis-x.von)/TAG_MS); return n>1?(tag?`Tag ${Math.round((+klT(tag)-x.von)/TAG_MS)+1} von ${n}`:`${n} Tage`):'Ganztägig'; }
  const a=new Date(x.von), b=new Date(x.bis), t=tag||a, heuteA=klIso(a)===klIso(t), heuteB=klIso(b)===klIso(t); return x.von===x.bis?klUhr(a):heuteA&&heuteB?`${klUhr(a)} bis ${klUhr(b)}`:heuteA?`ab ${klUhr(a)}`:heuteB&&klUhr(b)!=='00:00'?`bis ${klUhr(b)}`:'Ganztägig';
}
const klZeile=(x,tag)=>`<button class="kl-termin${x.bis<Date.now()?' vorbei':''}" ${klF(x)} onclick="klOeffnen('${klNrVon(x)})"><i></i><span><b>${E(x.t)}</b><small>${klZeitText(x,tag)}${x.o?`, ${E(x.o)}`:''}</small></span><em>${E(klKal(x.k).name)}</em></button>`;
const klTagListe=(L,d)=>{ const T=klAm(L,d); return T.length?T.map(x=>klZeile(x,d)).join(''):'<p class="kl-leer">Keine Termine</p>'; };
function klMonatHtml(L){
  const a=klMo(new Date(KL.tag.getFullYear(),KL.tag.getMonth(),1)), m=KL.tag.getMonth(), breit=innerWidth>=760, max=3, heute=klIso(new Date()), wahl=klIso(KL.tag); let w='';
  for(let i=0;i<6;i++){
    const s=klT(a,i*7), e=klT(s,7); if(i>3&&s.getMonth()!==m) break; const bahn=[], zuviel=Array(7).fill(0); let b='';
    for(const x of L.filter(x=>x.von<+e&&(x.bis>+s||x.von===x.bis&&x.von>=+s)).sort((x,y)=>klT(new Date(x.von))-klT(new Date(y.von))||(y.bis-y.von>TAG_MS)-(x.bis-x.von>TAG_MS)||y.ganz-x.ganz||x.von-y.von)){
      const letzter=new Date(Math.max(x.von,x.bis-1)), p=Math.max(0,Math.round((klT(new Date(x.von))-s)/TAG_MS)), q=Math.min(6,Math.round((klT(letzter)-s)/TAG_MS)); let z=0; while(bahn[z]?.some(([u,v])=>u<=q&&v>=p)) z++; (bahn[z]=bahn[z]||[]).push([p,q]);
      if(z>=max){ for(let t=p;t<=q;t++) zuviel[t]++; continue; }
      b+=`<i class="kl-balken${x.ganz||q>p?' voll':''}${x.von<+s?' weiter':''}${x.bis>+e?' geht':''}" style="grid-column:${p+1}/${q+2};grid-row:${z+2};--k:${klKal(x.k).farbe}">${breit?`${x.ganz||x.von<+s?'':`<small>${klUhr(new Date(x.von))}</small> `}${E(x.t)}`:''}</i>`;
    }
    w+=`<div class="kl-woche">${[0,1,2,3,4,5,6].map(t=>{ const d=klT(s,t), iso=klIso(d), n=klAm(L,d).length; return `<button class="kl-tag${d.getMonth()===m?'':' fern'}${iso===heute?' heute':''}${iso===wahl?' wahl':''}" style="grid-column:${t+1}" aria-pressed="${iso===wahl}" aria-label="${d.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'})}, ${n===1?'1 Termin':(n||'keine')+' Termine'}" onclick="klTag('${iso}')"><b>${d.getDate()}</b></button>`; }).join('')}${b}${zuviel.map((n,t)=>n?`<small class="kl-mehr" style="grid-column:${t+1};grid-row:${max+2}">+${n}</small>`:'').join('')}</div>`;
  }
  return `<div class="kl-zwei"><div class="b-karte kl-monat" id="kl-wisch"><div class="kl-kopfz">${['Mo','Di','Mi','Do','Fr','Sa','So'].map(x=>`<span>${x}</span>`).join('')}</div>${w}</div><section class="kl-seite"><div class="b-ueber"><h2>${klTagName(KL.tag,true)}</h2></div><div class="b-karte kl-liste">${klTagListe(L,KL.tag)}</div></section></div>`;
}
const klWocheHtml=L=>`<div class="kl-tage" id="kl-wisch">${[0,1,2,3,4,5,6].map(i=>{ const d=klT(klMo(KL.tag),i), h=klIso(d)===klIso(new Date()); return `<section class="b-karte${h?' heute':''}"><header><b>${d.getDate()}</b><span>${d.toLocaleDateString('de-DE',{weekday:'long'})}</span></header><div class="kl-liste">${klTagListe(L,d)}</div></section>`; }).join('')}</div>`;
function klListeHtml(L){
  let h='', mon=''; const a=klHeute(); for(let i=0;i<93;i++){ const d=klT(a,i), T=klAm(L,d).filter(x=>i===0||klIso(new Date(x.von))===klIso(d)); if(!T.length&&i) continue; const m=d.toLocaleDateString('de-DE',{month:'long',year:'numeric'}); if(m!==mon){ h+=bUeber(m); mon=m; }
    h+=`<section class="kl-reihe${i?'':' heute'}"><header><b>${d.getDate()}</b><span>${d.toLocaleDateString('de-DE',{weekday:'short'}).replace('.','')}</span></header><div class="b-karte kl-liste">${klTagListe(T,d)}</div></section>`; } return h+'<p class="ga-text">Die Liste reicht drei Monate weit.</p>';
}
function klVerbindenHtml(){
  if(!S.adminMode) return `<div class="b-karte"><b>Noch nicht verbunden</b><p class="ga-text" style="margin:6px 0 0">Ein Admin kann den Kalender hier mit Nextcloud verbinden.</p></div>`;
  if(KL.flow) return `<div class="b-karte kl-form"><b>Bei Nextcloud anmelden</b><p class="ga-text" style="margin:0">Öffne die Anmeldung und erlaube AutoDash dort den Zugriff. Danach geht es hier von selbst weiter.</p><a class="btn-primary kl-knopf" href="${E(KL.flow.seite)}" target="_blank" rel="noopener noreferrer">Anmeldung öffnen</a><p class="ga-text" role="status" style="margin:0">Wartet auf deine Erlaubnis …</p><button class="back-btn" style="margin:0" onclick="klAbbruch()">Abbrechen</button></div>`;
  return `<div class="b-karte kl-form"><b>Mit Nextcloud verbinden</b><p class="ga-text" style="margin:0">Alle Kalender des Kontos erscheinen hier, auch geteilte. Jeder, der AutoDash öffnen kann, sieht sie und kann Termine ändern.</p>
    <label class="kl-feld">Adresse deiner Nextcloud<input id="kl-adr" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="cloud.beispiel.de" value="${E(KL.eingabe||'')}" onkeydown="if(event.key==='Enter') klVerbinden()"></label>
    <div class="info-box warn" style="margin:0"><div>FHEM speichert dafür ein eigenes Kennwort. Ist FHEM selbst ohne Passwort, kommt jedes Gerät im Heimnetz daran, und es gilt auch für die Dateien des Kontos. Nimm deshalb am besten ein eigenes Nextcloud-Konto, mit dem nur der Familienkalender geteilt ist.</div></div>
    <button class="btn-primary" style="width:100%" ${KL.tut?'disabled':''} onclick="klVerbinden()">${KL.tut?'Wird geprüft …':'Weiter'}</button></div>`;
}
function renderKalender(){
  if(!KL.tag) KL.tag=klHeute(); const k=klSchluessel(), da=klDa(), verw=da&&!!(KL.einst||KL.imp); KL.quelle=k;
  if(!KL.geladen){ klLaden().then(()=>klMalen(),e=>{ KL.fehler=e.message; KL.geladen=true; klMalen(); }); } else if(da) klHolen(k);
  const L=klSicht(k), lad=da&&!KL.ev[k], mo=klMo(KL.tag), so=klT(mo,6), titel=KL.ansicht==='liste'?'Nächste Termine':KL.ansicht==='monat'?KL.tag.toLocaleDateString('de-DE',{month:'long',year:'numeric'}):`${mo.getDate()}.${mo.getMonth()===so.getMonth()?'':' '+mo.toLocaleDateString('de-DE',{month:'short'})} bis ${so.getDate()}. ${so.toLocaleDateString('de-DE',{month:'long'})}`;
  app.innerHTML=bKopf('Kalender','',{zurueck:'goHome()',rechts:da?`${S.adminMode?`<button class="icon-btn" ${KL.imp?.lauf?'disabled':''} onclick="KL.einst=${!verw};KL.imp=null;KL.meldung='';renderKalender();scrollTo(0,0)" aria-label="${verw?'Einstellungen schließen':'Einstellungen'}">${bIcon(verw?'ti-x':'ti-settings')}</button>`:''}`:''})+`<div class="b-seite kl">
    ${KL.meldung||da&&KL.fehler?`<div class="info-box warn" role="alert">${E(KL.meldung||KL.fehler)}</div>`:''}
    ${!KL.geladen?'<p class="ga-text">Wird geladen …</p>':!da?`<div class="kl-einst">${klVerbindenHtml()}${S.adminMode&&!KL.flow?icalHtml():''}</div>`:`
    ${verw?`<div class="kl-einst">${KL.d?klImpHtml():klVerbindenHtml()}${KL.imp?'':icalHtml()}${KL.d&&!KL.imp?`<div class="b-karte kl-form"><b>Verbunden mit ${E(KL.d.adresse.replace(/^https?:\/\//,''))}</b><p class="ga-text" style="margin:0">Konto: ${E(KL.d.nutzer)}. Farben und Freigaben änderst du in Nextcloud.</p><button class="back-btn" style="margin:0" ${KL.tut?'disabled':''} onclick="klTrennen()">Verbindung trennen</button></div>`:''}</div>`:`${bSeg([['monat','Monat','',"klAnsicht('monat')"],['woche','Woche','',"klAnsicht('woche')"],['liste','Liste','',"klAnsicht('liste')"]],KL.ansicht)}
    <div class="kl-leiste"><h2 aria-live="polite">${titel}${KL.ansicht==='woche'?`<small>KW ${klKw(mo)}</small>`:''}</h2>${KL.ansicht==='liste'?'':`${(KL.ansicht==='woche'?klIso(mo)===klIso(klMo(klHeute())):klIso(KL.tag)===klIso(klHeute()))?'':`<button class="kl-heute" onclick="klTag('${klIso(new Date())}')">Heute</button>`}${bRund('ti-chevron-left','Zurück blättern','klBlaettern(-1)')}${bRund('ti-chevron-right','Weiter blättern','klBlaettern(1)')}`}</div>
    ${KL.kal.length>1?`<div class="kl-kal" role="group" aria-label="Kalender">${KL.kal.map((x,i)=>`<button aria-pressed="${!KL.aus.has(x.p)}" style="--k:${x.farbe}" onclick="klUm(${i})"><i></i>${E(x.name)}</button>`).join('')}</div>`:''}
    <div class="${lad?'kl-laedt':''}" ${lad?'aria-busy="true"':''}>${KL.ansicht==='monat'?klMonatHtml(L):KL.ansicht==='woche'?klWocheHtml(L):klListeHtml(L)}</div>`}`}</div>
    ${da&&!verw&&KL.kal.some(x=>x.schreib)?`<button class="kl-neu" onclick="klNeu()" aria-label="Neuer Termin">${bIcon('ti-plus')}<span>Termin</span></button>`:''}`;
  const w=$('kl-wisch'); if(w){ let x0=null,y0=0; w.addEventListener('touchstart',e=>{ x0=e.touches.length===1?e.touches[0].clientX:null; y0=e.touches[0].clientY; },{passive:true}); w.addEventListener('touchend',e=>{ if(x0===null) return; const dx=e.changedTouches[0].clientX-x0, dy=e.changedTouches[0].clientY-y0; if(Math.abs(dx)>60&&Math.abs(dx)>2*Math.abs(dy)) klBlaettern(dx<0?1:-1); }); }
}
function klAnsicht(a){ KL.ansicht=a; klMerke(KL_ANS,a); renderKalender(); }
function klTag(iso){ KL.tag=klVon(iso); const y=scrollY; renderKalender(); scrollTo(0,y); }
function klBlaettern(n){ const d=KL.tag; if(KL.ansicht==='woche') KL.tag=klT(d,7*n); else{ const z=new Date(d.getFullYear(),d.getMonth()+n,1), h=klHeute(); KL.tag=klMonat(z)===klMonat(h)?h:z; } const y=scrollY; renderKalender(); scrollTo(0,y); }
function klUm(i){ const p=KL.kal[i].p; KL.aus.has(p)?KL.aus.delete(p):KL.aus.add(p); klMerke(KL_AUS,[...KL.aus]); const x=app.querySelector('.kl-kal')?.scrollLeft||0, y=scrollY; renderKalender(); scrollTo(0,y); const l=app.querySelector('.kl-kal'); if(l) l.scrollLeft=x; }

// ── Termin ansehen und bearbeiten ────────────────────────
function klBlatt(html,titel){ let b=$('kl-blatt'); if(!b){ b=document.createElement('dialog'); b.id='kl-blatt'; b.addEventListener('click',e=>{ if(e.target===b&&!KL.form) klZu(); }); b.addEventListener('cancel',e=>{ if(KL.sendet) e.preventDefault(); else KL.form=null; }); document.body.appendChild(b); } b.setAttribute('aria-label',titel); b.innerHTML=`<div>${html}</div>`; if(!b.open) b.showModal(); return b; }
function klZu(){ KL.form=null; KL.sendet=false; $('kl-blatt')?.close(); }
function klWann(x){
  const a=new Date(x.von), b=x.ganz?klT(new Date(x.bis),-1):new Date(x.bis), f=d=>d.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long',...(d.getFullYear()===new Date().getFullYear()?{}:{year:'numeric'})});
  return x.ganz?(klIso(a)===klIso(b)?f(a)+', ganztägig':`${f(a)} bis ${f(b)}`):klIso(a)===klIso(b)?`${f(a)}, ${klUhr(a)}${x.von===x.bis?'':' bis '+klUhr(b)} Uhr`:`${f(a)}, ${klUhr(a)} Uhr bis ${f(b)}, ${klUhr(b)} Uhr`;
}
const KL_LINK=t=>E(t).replace(/https?:\/\/[^\s<]+/g,u=>`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
async function klOeffnen(q,i){
  const x=KL.ev[q]?.[i]; if(!x) return; const k=klKal(x.k); KL.wahl={x,cal:null};
  const mal=(unten)=>klBlatt(`<header class="kl-bkopf" ${klF(x)}><i></i><h2>${E(x.t)}</h2>${bRund('ti-x','Schließen','klZu()')}</header><dl class="kl-angaben"><div>${bIcon('ti-clock')}<dd>${klWann(x)}${KL.wahl.regel?`<small>${E(KL.wahl.regel)}</small>`:''}</dd></div>${x.o?`<div>${bIcon('ti-map-pin')}<dd>${KL_LINK(x.o)}</dd></div>`:''}${KL.wahl.n?`<div>${bIcon('ti-align-left')}<dd class="kl-notiz">${KL_LINK(KL.wahl.n)}</dd></div>`:''}<div>${bIcon('ti-calendar')}<dd>${E(k.name)}</dd></div></dl><div id="kl-unten">${unten}</div>`,x.t);
  KL.wahl.n=x.n; if(!k.schreib){ mal('<p class="ga-text">Dieser Kalender lässt sich nur lesen.</p>'); return; } mal('<p class="ga-text">Wird geladen …</p>'); const w=KL.wahl;
  try{
    const r=klPruef((await klRufe([{m:'GET',p:x.h}]))[0]); if(KL.wahl!==w||!$('kl-blatt').open) return; w.cal=icLesen(r.text); w.etag=r.etag; w.master=w.cal.k.find(v=>v.n==='VEVENT'&&!icZeile(v,'RECURRENCE-ID')); const rr=w.master&&icWert(icZeile(w.master,'RRULE')); w.serie=!!(rr||w.master&&icZeile(w.master,'RDATE')); w.regel=rr?klRegelText(rr):w.serie?'Wiederholt sich':'';
    mal(`<div class="kl-knoepfe"><button class="btn-primary" onclick="klBearbeiten()">${bIcon('ti-pencil')} Bearbeiten</button><button class="back-btn" onclick="klLoeschen()">${bIcon('ti-trash')} Löschen</button></div>`);
  }catch(e){ if(KL.wahl===w&&$('kl-blatt').open) mal(`<div class="info-box warn">${E(e.message)}</div>`); }
}
const klFragen=(t,l)=>{ $('kl-unten').innerHTML=`<p class="kl-frage">${t}</p><div class="kl-stapel">${l.map(([n,js,voll])=>`<button class="${voll?'btn-primary':'back-btn'}" onclick="${js}">${n}</button>`).join('')}</div>`; $('kl-unten').querySelector('button')?.focus(); };
function klBearbeiten(art){ if(KL.wahl.serie&&!art) return klFragen('Dieser Termin gehört zu einer Serie. Was willst du ändern?',[['Nur diesen Termin',"klBearbeiten('einer')",1],['Die ganze Serie',"klBearbeiten('alle')"]]); klFormular(art||'alle'); }
function klLoeschen(){ klFragen(KL.wahl.serie?'Dieser Termin gehört zu einer Serie. Was willst du löschen?':'Diesen Termin löschen?',KL.wahl.serie?[['Nur diesen Termin',"klWegDamit('einer')"],['Diesen und alle folgenden',"klWegDamit('folgende')"],['Die ganze Serie',"klWegDamit('alle')"],['Abbrechen','klZu()',1]]:[['Löschen',"klWegDamit('alle')"],['Abbrechen','klZu()',1]]); }

// ── Wiederholung ─────────────────────────────────────────
const KL_TAGE=['MO','TU','WE','TH','FR','SA','SU'], KL_TN=['Mo','Di','Mi','Do','Fr','Sa','So'];
function klRegel(rr){ // → {art, tage, bis} oder art 'eigen', wenn das Formular sie nicht abbilden kann
  if(!rr) return {art:'',tage:[],bis:''}; const o=Object.fromEntries(rr.split(';').filter(Boolean).map(x=>x.toUpperCase().split('='))), iv=+(o.INTERVAL||1), rest=Object.keys(o).filter(k=>!['FREQ','INTERVAL','BYDAY','UNTIL','WKST'].includes(k)), eigen={art:'eigen',tage:[],bis:'',rr};
  const um=o.UNTIL?icZeit('UNTIL:'+o.UNTIL):null, bis=um?klIso(um.d):''; const tage=(o.BYDAY||'').split(',').filter(Boolean); if(rest.length) return eigen;
  if(o.FREQ==='WEEKLY'&&iv<=2&&tage.every(t=>KL_TAGE.includes(t))) return {art:iv===2?'woche2':'woche',tage:tage.map(t=>KL_TAGE.indexOf(t)),bis}; if(iv===1&&!tage.length&&{DAILY:1,MONTHLY:1,YEARLY:1}[o.FREQ]) return {art:{DAILY:'tag',MONTHLY:'monat',YEARLY:'jahr'}[o.FREQ],tage:[],bis}; return eigen;
}
const KL_WDH={'':'Nie',tag:'Jeden Tag',woche:'Jede Woche',woche2:'Alle zwei Wochen',monat:'Jeden Monat',jahr:'Jedes Jahr'};
function klRegelText(rr){ const r=klRegel(rr); return r.art==='eigen'?'Wiederholt sich nach eigener Regel':KL_WDH[r.art]+(r.tage.length>1?' am '+r.tage.slice().sort((a,b)=>a-b).map(t=>KL_TN[t]).join(', '):'')+(r.bis?`, bis ${klVon(r.bis).toLocaleDateString('de-DE')}`:''); }
function klRegelBau(f){ if(!f.wdh) return ''; if(f.wdh==='eigen') return f.rr; const ende=f.wbis?';UNTIL='+(f.ganz?f.wbis.replace(/-/g,''):klUtc(new Date(+klT(klVon(f.wbis),1)-1000))):'';
  return ({tag:'FREQ=DAILY',monat:'FREQ=MONTHLY',jahr:'FREQ=YEARLY'}[f.wdh]||`FREQ=WEEKLY${f.wdh==='woche2'?';INTERVAL=2':''};BYDAY=${(f.tage.length?f.tage:[(klVon(f.d1).getDay()+6)%7]).slice().sort((a,b)=>a-b).map(t=>KL_TAGE[t]).join(',')}`)+ende; }

// ── Formular ─────────────────────────────────────────────
const KL_ALARM=[['','Keine'],['PT0S','Zum Beginn'],['-PT10M','10 Minuten vorher'],['-PT30M','30 Minuten vorher'],['-PT1H','1 Stunde vorher'],['-PT2H','2 Stunden vorher'],['-P1D','1 Tag vorher'],['-P7D','1 Woche vorher']];
function klAlarm(v){ const a=v.k.filter(x=>x.n==='VALARM'); if(!a.length) return ''; const t=icZeile(a[0],'TRIGGER'), w=icDauer(icWert(t)); if(a.length>1||/RELATED=END/i.test(t)||w===null) return 'eigen'; return KL_ALARM.find(([x])=>x&&icDauer(x)===w)?.[0]??'eigen'; }
function klFelder(v,s,x){ return {t:icHol(v,'SUMMARY'),o:icHol(v,'LOCATION'),n:icHol(v,'DESCRIPTION'),ganz:s.ganz,d1:klIso(s.von),z1:klUhr(s.von),d2:klIso(s.ganz?klT(s.bis,-1):s.bis),z2:klUhr(s.bis),alarm:klAlarm(v),k:x}; }
function klNeu(){
  const L=KL.kal.filter(x=>x.schreib), z=klLies(KL_ZU,''), j=new Date(), d=KL.tag&&S.screen==='kalender'&&KL.ansicht!=='liste'?KL.tag:klHeute(), h=klIso(d)===klIso(j)&&j.getHours()<23?j.getHours()+1:klIso(d)===klIso(j)?23:9, a=new Date(d.getFullYear(),d.getMonth(),d.getDate(),h), b=new Date(+a+36e5);
  KL.wahl=null; KL.form={art:'neu',t:'',o:'',n:'',ganz:false,d1:klIso(a),z1:klUhr(a),d2:klIso(b),z2:klUhr(b),alarm:'',k:(L.find(x=>x.p===z)||L[0]).p,wdh:'',tage:[],wbis:''}; klFormMalen(); $('kf-t').focus();
}
function klFormular(art){
  const {x,cal,master}=KL.wahl; let v=master||cal.k.find(y=>y.n==='VEVENT'), s;
  if(art==='einer'){ const u=cal.k.find(y=>y.n==='VEVENT'&&icZeile(y,'RECURRENCE-ID')&&+icZeit(icZeile(y,'RECURRENCE-ID')).d===x.rid); if(u) v=u; s={von:new Date(x.von),bis:new Date(x.bis),ganz:x.ganz}; } else s=icSpanne(v);
  const f=klFelder(v,s,x.k), r=art==='alle'?klRegel(icWert(icZeile(v,'RRULE'))):{art:'',tage:[],bis:''}; KL.form={...f,art,wdh:r.art,tage:r.tage,wbis:r.bis,rr:r.rr,alt:{...f}}; klFormMalen();
}
function klFormMalen(){
  const f=KL.form, L=KL.kal.filter(x=>x.schreib), serie=f.art!=='einer', opt=(l,w)=>l.map(([k,t])=>`<option value="${k}" ${k===w?'selected':''}>${t}</option>`).join('');
  klBlatt(`<form class="kl-form" onsubmit="event.preventDefault();klSpeichern()"><header class="kl-bkopf"><h2>${f.art==='neu'?'Neuer Termin':f.art==='einer'?'Nur diesen Termin ändern':KL.wahl.serie?'Ganze Serie ändern':'Termin ändern'}</h2>${bRund('ti-x','Abbrechen','klZu()').replace('<button','<button type="button"')}</header>
    <label class="kl-feld">Titel<input id="kf-t" value="${E(f.t)}" autocomplete="off" maxlength="300"></label>
    <div class="b-zwei"><span><b>Ganztägig</b></span>${bSchalter(f.ganz,'Ganztägig',"klFormUm('ganz',this.checked)")}</div>
    <div class="kl-paar${f.ganz?' ganz':''}"><label class="kl-feld">Beginn<input id="kf-d1" type="date" value="${f.d1}" onchange="klFormBeginn()"></label>${f.ganz?'':`<label class="kl-feld"><span class="kl-nur">Beginn, Uhrzeit</span><input id="kf-z1" type="time" value="${f.z1}" onchange="klFormBeginn()"></label>`}</div>
    <div class="kl-paar${f.ganz?' ganz':''}"><label class="kl-feld">Ende<input id="kf-d2" type="date" value="${f.d2}"></label>${f.ganz?'':`<label class="kl-feld"><span class="kl-nur">Ende, Uhrzeit</span><input id="kf-z2" type="time" value="${f.z2}"></label>`}</div>
    ${L.length>1&&serie?`<fieldset><legend>Kalender</legend><div class="kl-kal umbruch">${L.map((x,i)=>`<button type="button" aria-pressed="${x.p===f.k}" style="--k:${x.farbe}" onclick="klFormUm('k',${E(JSON.stringify(x.p))})"><i></i>${E(x.name)}</button>`).join('')}</div></fieldset>`:''}
    ${serie?`<label class="kl-feld">Wiederholen<select id="kf-w" onchange="klFormUm('wdh',this.value)">${opt([...Object.entries(KL_WDH),...(f.rr?[['eigen','Eigene Regel, bleibt wie sie ist']]:[])],f.wdh)}</select></label>
      ${/^woche/.test(f.wdh)?`<div class="kl-wt" role="group" aria-label="Wochentage">${KL_TN.map((t,i)=>`<button type="button" aria-pressed="${(f.tage.length?f.tage:[(klVon(f.d1).getDay()+6)%7]).includes(i)}" onclick="klFormTag(${i})">${t}</button>`).join('')}</div>`:''}
      ${f.wdh&&f.wdh!=='eigen'?`<label class="kl-feld">Letzter Tag der Serie (leer: ohne Ende)<input id="kf-wb" type="date" value="${f.wbis}"></label>`:''}`:''}
    <label class="kl-feld">Ort<input id="kf-o" value="${E(f.o)}" autocomplete="off" maxlength="500"></label>
    <label class="kl-feld">Erinnerung auf Handys, die den Kalender nutzen<select id="kf-a">${opt([...KL_ALARM,...(f.alarm==='eigen'?[['eigen','Eigene, bleibt wie sie ist']]:[])],f.alarm)}</select></label>
    <label class="kl-feld">Notiz<textarea id="kf-n" rows="3">${E(f.n)}</textarea></label>
    <div id="kl-fehler" role="alert"></div><button class="btn-primary" id="kf-ok" style="width:100%">Speichern</button></form>`,'Termin bearbeiten');
}
function klFormLesen(){ const f=KL.form, w=(id,k)=>{ const e=$(id); if(e) f[k]=e.value; }; w('kf-t','t'); w('kf-d1','d1'); w('kf-z1','z1'); w('kf-d2','d2'); w('kf-z2','z2'); w('kf-w','wdh'); w('kf-wb','wbis'); w('kf-o','o'); w('kf-a','alarm'); w('kf-n','n'); return f; }
function klFormUm(k,v){ if(!KL.form) return; const f=klFormLesen(); f[k]=v; const b=$('kl-blatt').firstChild, y=b.scrollTop; klFormMalen(); $('kl-blatt').firstChild.scrollTop=y; }
function klFormTag(i){ if(!KL.form) return; const f=klFormLesen(), t=new Set(f.tage.length?f.tage:[(klVon(f.d1).getDay()+6)%7]); t.has(i)&&t.size>1?t.delete(i):t.add(i); klFormUm('tage',[...t]); }
const klPunkt=(d,z)=>{ const x=klVon(d), [h,m]=(z||'00:00').split(':').map(Number); return new Date(x.getFullYear(),x.getMonth(),x.getDate(),h,m); };
function klFormBeginn(){ // das Ende wandert mit
  if(!KL.form) return;
  const f=KL.form, a={...f}; klFormLesen(); if(!f.d1||!f.ganz&&!f.z1) return; const alt=klPunkt(a.d1,f.ganz?'':a.z1), neu=klPunkt(f.d1,f.ganz?'':f.z1), e=klPunkt(f.d2||a.d1,f.ganz?'':f.z2), tage=Math.round((klT(e)-klT(alt))/TAG_MS);
  const n=f.ganz?klT(neu,Math.max(0,tage)):new Date(+neu+Math.max(0,e-alt)); f.d2=klIso(n); if(!f.ganz) f.z2=klUhr(n); $('kf-d2').value=f.d2; if($('kf-z2')) $('kf-z2').value=f.z2; if(/^woche/.test(f.wdh)&&a.d1!==f.d1&&f.tage.length<=1){ f.tage=[]; klFormUm('tage',[]); }
}
function klEintragen(v,f,neu){ // Formular in den Termin schreiben, nur Geändertes
  const a=neu||klPunkt(f.d1,f.ganz?'':f.z1), b=f.ganz?klT(klVon(f.d2),1):klPunkt(f.d2,f.z2), o=f.alt||{}; const setz=(n,k)=>{ if(f[k].trim()!==(o[k]||'').trim()) icSetz(v,n,f[k].trim()?n+':'+icZu(f[k].trim()):''); };
  setz('SUMMARY','t'); setz('LOCATION','o'); setz('DESCRIPTION','n'); if(['LOCATION','DESCRIPTION'].some(n=>f[n==='LOCATION'?'o':'n']!==o[n==='LOCATION'?'o':'n'])) v.z=v.z.filter(z=>!/^X-(APPLE-STRUCTURED-LOCATION|ALT-DESC)/i.test(z)||(/ALT/.test(z)?f.n===o.n:f.o===o.o));
  if(!f.alt||f.art==='einer'||['ganz','d1','z1','d2','z2'].some(k=>f[k]!==o[k])){ icSetz(v,'DTSTART',icNeu('DTSTART',a,f.ganz)); icSetz(v,'DURATION',''); icSetz(v,'DTEND',icNeu('DTEND',b,f.ganz)); }
  if(f.alarm!=='eigen'&&f.alarm!==(o.alarm||'')){ v.k=v.k.filter(x=>x.n!=='VALARM'); if(f.alarm) v.k.push({n:'VALARM',z:['ACTION:DISPLAY','TRIGGER;RELATED=START:'+f.alarm,'DESCRIPTION:'+icZu(f.t.trim()||'Termin')],k:[]}); }
  const j=klUtc(new Date()); icSetz(v,'DTSTAMP','DTSTAMP:'+j); icSetz(v,'LAST-MODIFIED','LAST-MODIFIED:'+j); if(f.alt) icSetz(v,'SEQUENCE','SEQUENCE:'+((+icWert(icZeile(v,'SEQUENCE'))||0)+1));
}
const klUid=()=>crypto.randomUUID?.()||[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,'0')).join('');
const klPut=(p,cal,etag)=>({m:'PUT',p,h:{'Content-Type':'text/calendar; charset=utf-8',...(etag?{'If-Match':etag}:{'If-None-Match':'*'})},d:icText(cal)});
const klKopie=v=>JSON.parse(JSON.stringify(v));
async function klSpeichern(){
  if(KL.sendet||!KL.form) return; const f=klFormLesen(), zeig=t=>{ $('kl-fehler').innerHTML=t?`<div class="info-box warn" style="margin:0">${E(t)}</div>`:''; if(t) $('kl-fehler').scrollIntoView({block:'nearest'}); };
  if(!f.t.trim()) return zeig('Gib dem Termin einen Titel.'); if(!f.d1||!f.d2||!f.ganz&&(!f.z1||!f.z2)) return zeig('Beginn oder Ende fehlt.'); const a=klPunkt(f.d1,f.ganz?'':f.z1), b=klPunkt(f.d2,f.ganz?'':f.z2); if(b<a) return zeig('Das Ende liegt vor dem Beginn.'); if(f.wdh&&f.wbis&&f.wbis<f.d1) return zeig('Die Serie endet vor dem ersten Termin.');
  KL.sendet=true; const ok=$('kf-ok'); ok.disabled=true; ok.textContent='Wird gespeichert …'; zeig('');
  try{
    let R;
    if(f.art==='neu'){
      const uid=klUid(), v={n:'VEVENT',z:['UID:'+uid,'CREATED:'+klUtc(new Date())],k:[]}, cal={n:'VCALENDAR',z:['VERSION:2.0','PRODID:-//AutoDash//Kalender//DE','CALSCALE:GREGORIAN'],k:[v]}; const rr=klRegelBau(f); klEintragen(v,f,klErster(f)); if(rr) icSetz(v,'RRULE','RRULE:'+rr); if(!f.ganz) icZone(cal); R=[klPut(f.k+uid+'.ics',cal)];
    }else{
      const w=KL.wahl, cal=klKopie(w.cal), m=cal.k.find(v=>v.n==='VEVENT'&&!icZeile(v,'RECURRENCE-ID')), z0=m&&icZeile(m,'DTSTART');
      if(f.art==='einer'){
        let u=cal.k.find(v=>v.n==='VEVENT'&&icZeile(v,'RECURRENCE-ID')&&+icZeit(icZeile(v,'RECURRENCE-ID')).d===w.x.rid);
        if(!u){ u=klKopie(m); ['RRULE','EXDATE','RDATE','EXRULE'].forEach(n=>icSetz(u,n,'')); u.z.push(icWie(z0,'RECURRENCE-ID',new Date(w.x.rid))); cal.k.push(u); } klEintragen(u,f);
      }else{
        const v=m||cal.k.find(y=>y.n==='VEVENT'), vor=icZeit(icZeile(v,'DTSTART')), rrAlt=icWert(icZeile(v,'RRULE')); klEintragen(v,f); const r0=klRegel(rrAlt), gleich=f.wdh==='eigen'||f.wdh===r0.art&&f.wbis===r0.bis&&(!/^woche/.test(f.wdh)||[...f.tage].sort()+''===[...r0.tage].sort()+'')&&f.ganz===vor.ganz; if(!gleich||/^woche/.test(f.wdh)&&f.d1!==f.alt.d1&&!f.tage.length) icSetz(v,'RRULE',f.wdh?'RRULE:'+klRegelBau(f):'');
        const zn=icZeile(v,'DTSTART'), neu=icZeit(zn);
        if(!f.wdh){ if(rrAlt){ ['EXDATE','RDATE'].forEach(n=>icSetz(v,n,'')); cal.k=cal.k.filter(y=>y.n!=='VEVENT'||y===v); } }
        else if(zn!==z0){ // Ausnahmen gehören zu einem festen Beginn und wandern mit
          const dt=Math.round((klT(neu.d)-klT(vor.d))/TAG_MS), schieb=d=>neu.ganz?klT(d,dt):new Date(d.getFullYear(),d.getMonth(),d.getDate()+dt,neu.d.getHours(),neu.d.getMinutes());
          v.z=v.z.flatMap(z=>icName(z)==='EXDATE'?icWert(z).split(',').map(x=>icWie(zn,'EXDATE',schieb(icZeit(z,x).d))):[z]); cal.k.forEach(y=>{ const r=y.n==='VEVENT'&&icZeile(y,'RECURRENCE-ID'); if(r) icSetz(y,'RECURRENCE-ID',icWie(zn,'RECURRENCE-ID',schieb(icZeit(r).d))); });
        }
      }
      if(!f.ganz) icZone(cal);
      if(f.art!=='einer'&&f.k!==w.x.k){ klPruef((await klRufe([klPut(f.k+klUid()+'.ics',cal)]))[0]); R=[{m:'DELETE',p:w.x.h,h:{'If-Match':w.etag}}]; } else R=[klPut(w.x.h,cal,w.etag)];
    }
    klPruef((await klRufe(R))[0]); klMerke(KL_ZU,f.k); const d=f.art==='neu'?klVon(f.d1):null; klZu(); if(d&&S.screen==='kalender'){ KL.tag=d; if(KL.aus.delete(f.k)) klMerke(KL_AUS,[...KL.aus]); } showToast('Gespeichert'); await klAuffrischen();
  }catch(e){ KL.sendet=false; if($('kf-ok')){ ok.disabled=false; ok.textContent='Speichern'; zeig(e.message); } else showToast(e.message,true); }
}
// Bei Wochentagen muss die Serie an einem davon beginnen
function klErster(f){ let d=klPunkt(f.d1,f.ganz?'':f.z1); if(!/^woche/.test(f.wdh)||!f.tage.length) return d; for(let i=0;i<7&&!f.tage.includes((d.getDay()+6)%7);i++) d=new Date(d.getFullYear(),d.getMonth(),d.getDate()+1,d.getHours(),d.getMinutes()); const n=Math.round((klT(d)-klVon(f.d1))/TAG_MS); if(n){ f.d2=klIso(klT(klVon(f.d2),n)); f.d1=klIso(d); } return d; }
async function klWegDamit(art){
  if(KL.sendet) return; const w=KL.wahl; KL.sendet=true; $('kl-unten').innerHTML='<p class="ga-text">Wird gelöscht …</p>';
  try{
    let r={m:'DELETE',p:w.x.h,h:{'If-Match':w.etag}};
    if(art!=='alle'){
      const cal=klKopie(w.cal), m=cal.k.find(v=>v.n==='VEVENT'&&!icZeile(v,'RECURRENCE-ID')), z=icZeile(m,'DTSTART'), rid=v=>icZeile(v,'RECURRENCE-ID')?+icZeit(icZeile(v,'RECURRENCE-ID')).d:null;
      if(art==='einer'){ cal.k=cal.k.filter(v=>v.n!=='VEVENT'||rid(v)!==w.x.rid); m.z.push(icWie(z,'EXDATE',new Date(w.x.rid))); r=klPut(w.x.h,cal,w.etag); }
      else if(w.x.rid>+icZeit(z).d){ const rr=icWert(icZeile(m,'RRULE')).split(';').filter(p=>p&&!/^(UNTIL|COUNT)=/i.test(p)), g=!/T/.test(icWert(z)); cal.k=cal.k.filter(v=>v.n!=='VEVENT'||rid(v)===null||rid(v)<w.x.rid); icSetz(m,'RRULE','RRULE:'+[...rr,'UNTIL='+(g?klIso(klT(new Date(w.x.rid),-1)).replace(/-/g,''):klUtc(new Date(w.x.rid-1000)))].join(';')); r=klPut(w.x.h,cal,w.etag); }
      if(r.m==='PUT'){ const j=klUtc(new Date()); icSetz(m,'DTSTAMP','DTSTAMP:'+j); icSetz(m,'LAST-MODIFIED','LAST-MODIFIED:'+j); icSetz(m,'SEQUENCE','SEQUENCE:'+((+icWert(icZeile(m,'SEQUENCE'))||0)+1)); }
    }
    klPruef((await klRufe([r]))[0]); klZu(); showToast('Gelöscht'); await klAuffrischen();
  }catch(e){ KL.sendet=false; if($('kl-unten')) $('kl-unten').innerHTML=`<div class="info-box warn">${E(e.message)}</div>`; }
}
async function klAuffrischen(){ const k=klSchluessel(); Object.keys(KL.zeit).forEach(x=>{ if(x!=='kal') KL.zeit[x]=0; }); await klHolen(k); if(k!=='liste') klHolen('liste'); }

// ── Startseite ───────────────────────────────────────────
FHEM.on('start.kalender',()=>{
  if(!KL.geladen){ klLaden().then(()=>{ if(!klDa()) return; const c=klLies(KL_SP,null); if(c&&!KL.ev.liste&&c.adr===klWer()&&Date.now()-c.zeit<2*TAG_MS){ KL.kal=c.kal; KL.ev.liste=c.ev; } klMalen(); klHolen('liste'); },()=>{}); return; }
  if(!klDa()||!KL.ev.liste) return; klHolen('liste'); const L=klSicht('liste'), j=Date.now(), h=klHeute(), m=klT(h,1), T=klAm(L,h).filter(x=>x.ganz||x.bis>=j), M=klAm(L,m); let l=[...T.map(x=>[x,h]),...M.map(x=>[x,m])], n=l.length; l=l.slice(0,4);
  const spaeter=n?null:L.find(x=>x.von>j), gr=(d,t)=>{ const r=l.filter(x=>x[1]===d); return r.length?`<div class="kl-sg"><h3>${t}</h3>${r.map(([x])=>`<div class="kl-sz" ${klF(x)}><i></i><b>${E(x.t)}</b><small>${x.ganz||x.von<+d?klZeitText(x,d):klUhr(new Date(x.von))}</small></div>`).join('')}</div>`:''; };
  return `<button class="b-karte kl-start" onclick="goScreen('kalender');scrollTo(0,0)" aria-label="Kalender öffnen"><span class="kl-blattl"><small>${h.toLocaleDateString('de-DE',{weekday:'short'}).replace('.','')}</small><b>${h.getDate()}</b></span><span class="kl-sl">${n?gr(h,'Heute')+gr(m,'Morgen'):`<b>Heute und morgen frei</b>${spaeter?`<small>${klTagName(new Date(spaeter.von),true)}: ${E(spaeter.t)}</small>`:''}`}${n>4?`<small>und ${n-4} weitere</small>`:''}</span>${bIcon('ti-chevron-right')}</button>`;
});
function klMalen(){
  if(S.screen==='kalender'){ if(['kl-adr','kl-ical','kl-uadr'].includes(document.activeElement?.id)&&!KL.tut&&!KL.meldung) return; const x=app.querySelector('.kl-kal')?.scrollLeft||0; const y=scrollY; renderKalender(); scrollTo(0,y); const l=app.querySelector('.kl-kal'); if(l) l.scrollLeft=x; }
  else if(S.screen==='dash'&&S.activeTab==='__home__'){ const k=app.querySelector('.kl-start'), h=FHEM.run('start.kalender')||''; if(k) k.outerHTML=h; else if(h) renderDash(); }
}
setInterval(()=>{ if(document.hidden||!klDa()||KL.form||KL.tut||KL.imp) return; if(S.screen==='kalender') klHolen(klSchluessel()); else if(S.screen==='dash'&&S.activeTab==='__home__') klHolen('liste'); },60000);
let klBreit=innerWidth>=760; addEventListener('resize',()=>{ if(klBreit!==(innerWidth>=760)){ klBreit=!klBreit; if(S.screen==='kalender') klMalen(); } });

const klStil=document.createElement('style'); klStil.textContent=`
.kl{padding-bottom:96px!important}.kl-leiste{display:flex;align-items:center;gap:8px;margin:18px 4px 12px}.kl-leiste h2{flex:1;min-width:0;margin:0;font-size:24px;font-weight:500;letter-spacing:-.5px;line-height:1.15}.kl-leiste h2 small{display:block;font-size:14px;font-weight:400;letter-spacing:0;color:var(--t2);margin-top:2px}.kl-leiste .b-rund{width:44px;height:44px;flex:none}.kl-heute{height:44px;padding:0 14px;border:1px solid var(--rand);border-radius:22px;background:none;color:var(--t1);font:500 15px var(--font);cursor:pointer}
.kl-kal{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;margin:0 -20px 14px;padding:2px 20px}.kl-kal::-webkit-scrollbar{display:none}.kl-kal.umbruch{flex-wrap:wrap;margin:0;padding:0}.kl-kal button{display:flex;align-items:center;gap:8px;flex:none;height:40px;padding:0 14px 0 12px;border:1px solid var(--rand);border-radius:20px;background:none;color:var(--t2);font:500 14.5px var(--font);cursor:pointer}.kl-kal button i{width:12px;height:12px;border-radius:50%;box-shadow:inset 0 0 0 2px var(--k)}.kl-kal button[aria-pressed=true]{background:color-mix(in srgb,var(--k) 20%,transparent);border-color:color-mix(in srgb,var(--k) 45%,transparent);color:var(--t1)}.kl-kal button[aria-pressed=true] i{background:var(--k)}
.kl-monat{padding:10px 8px 8px!important;touch-action:pan-y}.kl-kopfz{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center;font-size:13px;color:var(--t2);padding:4px 0 8px}.kl-woche{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:38px repeat(3,6px) 1fr;row-gap:3px;min-height:68px;padding-bottom:5px;border-top:1px solid var(--linie);position:relative}
.kl-tag{grid-row:1/-1;display:flex;justify-content:center;align-items:flex-start;padding:5px 0 0;margin:2px 1px -3px;border:0;border-radius:14px;background:none;color:var(--t1);font:400 16px var(--font);cursor:pointer;font-variant-numeric:tabular-nums}.kl-tag b{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;font-weight:400}.kl-tag.fern b{color:var(--t2);opacity:.6}.kl-tag.wahl{background:var(--cont)}.kl-tag.wahl b{color:var(--auf-cont);opacity:1;font-weight:500}.kl-tag.heute b{background:var(--prim);color:var(--auf-prim);opacity:1;font-weight:500}
.kl-balken{align-self:stretch;margin:0 4px;border-radius:3px;background:var(--k);pointer-events:none;min-width:0;z-index:1}.kl-balken:not(.voll){margin:0 14px}.kl-balken.weiter{margin-left:0;border-top-left-radius:0;border-bottom-left-radius:0}.kl-balken.geht{margin-right:0;border-top-right-radius:0;border-bottom-right-radius:0}.kl-mehr{justify-self:center;align-self:start;font-size:11px;line-height:12px;color:var(--t2);pointer-events:none;z-index:1}
.kl-liste{padding:4px 16px!important}.kl-termin{display:flex;align-items:center;gap:14px;width:100%;min-height:62px;padding:10px 0;border:0;border-top:1px solid var(--linie);background:none;color:var(--t1);font:inherit;text-align:left;cursor:pointer}.kl-termin:first-child{border-top:0}.kl-termin>i{align-self:stretch;width:5px;border-radius:3px;background:var(--k);flex:none}.kl-termin span{flex:1;min-width:0}.kl-termin b{display:block;font-size:16.5px;font-weight:500;line-height:1.3;overflow-wrap:anywhere}.kl-termin small{display:block;margin-top:2px;font-size:14px;color:var(--t2);overflow-wrap:anywhere}.kl-termin em{font-style:normal;font-size:13px;color:var(--t2);max-width:84px;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kl-termin.vorbei b,.kl-termin.vorbei>i{opacity:.6}.kl-leer{margin:0;padding:18px 0;color:var(--t2);font-size:15px}
.kl-tage{display:grid;gap:12px;touch-action:pan-y}.kl-tage .b-karte{padding:0!important}.kl-tage header{display:flex;align-items:baseline;gap:10px;padding:14px 16px 0}.kl-tage header b{font-size:22px;font-weight:500;letter-spacing:-.4px}.kl-tage header span{color:var(--t2);font-size:15px}.kl-tage .heute header b,.kl-tage .heute header span{color:var(--prim)}.kl-tage .kl-leer{padding:8px 0 14px}
.kl-reihe{display:grid;grid-template-columns:44px minmax(0,1fr);gap:10px;margin-bottom:12px}.kl-reihe header{text-align:center;padding-top:14px}.kl-reihe header b{display:block;font-size:22px;font-weight:500;line-height:1}.kl-reihe header span{font-size:13px;color:var(--t2)}.kl-reihe.heute header b,.kl-reihe.heute header span{color:var(--prim)}
.kl-neu{position:fixed;right:max(20px,calc(50vw - 520px));bottom:calc(96px + env(safe-area-inset-bottom));z-index:30;display:flex;align-items:center;gap:8px;height:56px;padding:0 22px 0 18px;border:0;border-radius:18px;background:var(--prim);color:var(--auf-prim);font:500 16px var(--font);box-shadow:0 6px 20px rgba(0,0,0,.22);cursor:pointer}.kl-neu i{font-size:24px}.kl-laedt{opacity:.55;transition:opacity .2s}
#kl-blatt{width:min(560px,100%);max-width:none;max-height:none;margin:auto auto 0;padding:0;border:0;background:none;color:var(--t1);overflow:visible}#kl-blatt::backdrop{background:rgba(0,0,0,.42)}#kl-blatt>div{max-height:88dvh;overflow-y:auto;overscroll-behavior:contain;padding:20px 20px calc(20px + env(safe-area-inset-bottom));border-radius:28px 28px 0 0;background:var(--kl-grund);box-sizing:border-box}#kl-blatt{--kl-grund:#FBF8F4}html.mode-dark #kl-blatt{--kl-grund:#26211C}
.kl-bkopf{display:flex;align-items:flex-start;gap:14px;margin-bottom:16px}.kl-bkopf>i{width:6px;align-self:stretch;min-height:30px;border-radius:3px;background:var(--k)}.kl-bkopf h2{flex:1;margin:6px 0 0;font-size:23px;font-weight:500;letter-spacing:-.4px;line-height:1.25;overflow-wrap:anywhere}.kl-bkopf .b-rund{width:44px;height:44px;flex:none}.kl-angaben{margin:0 0 20px;display:grid;gap:14px}.kl-angaben>div{display:flex;gap:14px}.kl-angaben i{font-size:22px;color:var(--t2);flex:none}.kl-angaben dd{margin:0;font-size:16px;line-height:1.4;overflow-wrap:anywhere;min-width:0}.kl-angaben small{display:block;color:var(--t2);font-size:14.5px}.kl-angaben a{color:var(--prim)}.kl-notiz{white-space:pre-wrap}
.kl-knoepfe{display:grid;grid-template-columns:1fr 1fr;gap:10px}.kl-knoepfe button,.kl-stapel button{margin:0!important;width:100%;display:flex;align-items:center;justify-content:center;gap:8px}.kl-stapel{display:grid;gap:10px}.kl-frage{margin:0 0 14px;font-size:16px}
.kl-form{display:flex;flex-direction:column;gap:16px}.kl-form .kl-bkopf{margin:0}.kl-form fieldset{border:0;margin:0;padding:0;min-width:0}.kl-form legend,.kl-feld{font-size:14px;color:var(--t2);padding:0}.kl-form legend{margin-bottom:8px}.kl-feld{display:block;min-width:0}.kl-feld input,.kl-feld select,.kl-feld textarea{display:block;width:100%;min-width:0;height:50px;margin-top:6px;padding:0 14px;border:1px solid var(--rand);border-radius:16px;background:var(--leise);color:var(--t1);font:400 16px var(--font);box-sizing:border-box;-webkit-appearance:none;appearance:none}.kl-feld textarea{height:auto;padding:12px 14px;resize:vertical}.kl-feld select{-webkit-appearance:auto;appearance:auto}html.mode-dark .kl-feld input,html.mode-dark .kl-feld select{color-scheme:dark}html.mode-dark .kl-feld option{background:#26211C;color:#fff}.kl-paar{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:10px}.kl-paar.ganz{grid-template-columns:1fr}.kl-nur{color:transparent;white-space:nowrap;overflow:hidden;display:block}
.kl-wt{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}.kl-wt button{height:44px;padding:0;border:1px solid var(--rand);border-radius:14px;background:none;color:var(--t1);font:500 15px var(--font);cursor:pointer}.kl-wt button[aria-pressed=true]{background:var(--prim);color:var(--auf-prim);border-color:transparent}.kl-knopf{display:flex!important;align-items:center;justify-content:center;text-decoration:none;width:100%;box-sizing:border-box}
.kl-einst{display:grid;gap:14px;margin-bottom:16px}.kl-hilfe{font-size:15px}.kl-hilfe summary{color:var(--prim);cursor:pointer;padding:4px 0}.kl-hilfe ol,.kl-schritte{margin:6px 0 0;padding-left:20px;font-size:15px;line-height:1.45}.kl-hilfe li+li,.kl-schritte li+li{margin-top:6px}.kl-hilfe a,.kl-schritte a{color:var(--prim)}.kl-schritte{margin:0}.kl-knopf{cursor:pointer}
.kl-quellen>div{display:flex;align-items:center;gap:12px;min-height:50px;border-top:1px solid var(--linie)}.kl-quellen>div:first-child{border-top:0}.kl-quellen>div>i{width:12px;height:12px;border-radius:50%;background:var(--k);flex:none}.kl-quellen span{flex:1;min-width:0;overflow-wrap:anywhere;font-size:16px}.kl-fort{height:10px;border-radius:5px;background:var(--leise);overflow:hidden}.kl-fort i{display:block;height:100%;border-radius:5px;background:var(--prim);transition:width .3s}
.kl-auswahl>div{padding:14px 0;border-top:1px solid var(--linie)}.kl-auswahl>div:first-child{border-top:0;padding-top:0}.kl-auswahl label:not(.kl-feld){display:flex;align-items:center;gap:14px;min-height:44px;cursor:pointer}.kl-auswahl input{width:22px;height:22px;accent-color:var(--prim);flex:none}.kl-auswahl b,.kl-erg b{display:block;font-size:16px;font-weight:500;overflow-wrap:anywhere}.kl-auswahl small,.kl-erg small{display:block;font-size:14px;color:var(--t2);line-height:1.4}.kl-auswahl .kl-feld{margin:8px 0 0 36px}.kl-erg{display:grid;gap:14px}.kl-erg>div{display:flex;gap:12px}.kl-erg i{font-size:22px;color:var(--prim);flex:none}
.kl-start{display:flex!important;align-items:center;gap:16px;width:100%;color:var(--t1);font:inherit;text-align:left;cursor:pointer;margin-bottom:var(--kl-ab,16px)}.kl-blattl{align-self:flex-start;flex:none;width:52px;padding:7px 0 8px;border-radius:16px;background:var(--cont);color:var(--auf-cont);text-align:center}.kl-blattl small{display:block;font-size:13px}.kl-blattl b{display:block;font-size:25px;font-weight:500;line-height:1.1;letter-spacing:-.5px}.kl-sl{flex:1;min-width:0;display:grid;gap:12px}.kl-sl>b{font-weight:500;font-size:16.5px}.kl-sl>small{color:var(--t2);font-size:14px;margin-top:-6px}.kl-sg{display:grid;gap:7px}.kl-sg h3{margin:0;font-size:13.5px;font-weight:500;color:var(--t2)}.kl-sz{display:flex;align-items:baseline;gap:9px;min-width:0}.kl-sz i{width:9px;height:9px;border-radius:50%;background:var(--k);flex:none}.kl-sz b{flex:1;min-width:0;font-weight:500;font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kl-sz small{color:var(--t2);font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums}
@media(max-width:759px){.kl-neu span{display:none}.kl-neu{width:56px;padding:0;justify-content:center}.kl-leiste h2{font-size:22px}}
#kl-blatt .kl-kal button,#kl-blatt .kl-wt button{border-color:color-mix(in srgb,var(--t2) 35%,transparent)}#kl-blatt .kl-kal button[aria-pressed=true]{border-color:var(--k)}#kl-blatt .kl-wt button[aria-pressed=true]{border-color:transparent}.kl .b-ueber{margin-bottom:12px}
@media(min-width:760px){#kl-blatt{margin:auto}#kl-blatt>div{border-radius:28px}.kl-woche{grid-template-rows:36px repeat(3,22px) 1fr;min-height:112px;row-gap:2px}.kl-tag{justify-content:flex-start;padding:4px 0 0 5px}.kl-balken,.kl-balken:not(.voll){margin:0 5px;padding:0 7px;font:500 12.5px/22px var(--font);font-style:normal;color:var(--t1);background:color-mix(in srgb,var(--k) 30%,transparent);border-radius:7px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kl-balken:not(.voll){background:none;box-shadow:inset 3px 0 0 var(--k);border-radius:2px;padding-left:9px}.kl-balken small{display:inline;font-size:12px;font-weight:400;color:var(--t2)}.kl-kopfz{text-align:left}.kl-kopfz span{padding-left:14px}.kl-mehr{justify-self:start;padding-left:12px;font-size:12px;line-height:18px}.kl-tage{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}}
@media(min-width:1000px){.kl-zwei{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:20px;align-items:start}.kl-seite .b-ueber{margin-top:0}}`;
document.head.appendChild(klStil);
FHEM.registerScreen({id:'kalender',render:renderKalender,menu:{where:'settings',icon:'ti-calendar',farbe:'licht',label:'Kalender',sub:'Termine der Familie, Nextcloud und Google'}});
[renderKalender,klVerbinden,klAbbruch,klTrennen,klAnsicht,klTag,klBlaettern,klUm,klOeffnen,klZu,klBearbeiten,klLoeschen,klWegDamit,klNeu,klSpeichern,klFormUm,klFormTag,klFormBeginn,icalDazu,icalWeg,klImpDatei,klImpDirekt,klImpAus,klImpUm,klImpLos,klImpZu].forEach(f=>{ window[f.name]=f; }); window.KL=KL; window.icalTermine=icalTermine; window.icLesen=icLesen;
FHEM.registerFunktion('kalender',{ async entfernen(){ await klLaden(); for(const g of KL.g) await gaPerl(ICAL_SETZ(g.id,'')); KL.g=[]; if(KL.d) await klWeg(); else if(await gvDa(KD)){ await gaOk('delete '+KD); await fhemPost('save'); } } });
FHEM.on('fest',()=>/^(n\.)?(Familienkalender)(\.|$)/); // Namen, die sich nicht ändern lassen

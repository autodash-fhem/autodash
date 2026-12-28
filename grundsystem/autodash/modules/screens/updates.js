// Screen-Modul: Updates (Admin). Spielt Grundsystem, einzelne Funktionen,
// fhem.cfg, FHEM-Befehle und FHEM-Updates ein.
//
// Paket = .zip mit paket.json und je nach Art:
//   {"art":"funktion","id":"ferienplaner","version":"1","braucht":58,"titel":…,"hinweise":[…]}
//       funktion/…        Dateien der Funktion, landen in erweiterungen/<id>/
//   {"art":"grundsystem","version":"v58",…}
//       autodash/…        Dateien des Grundsystems, ohne erweiterungen/
//   beide optional: fhem-befehle.txt (ein Befehl pro Zeile, # = Kommentar), fhem.cfg
// Funktionen und Grundsystem fassen sich gegenseitig nicht an. Alle Dateien
// landen zuerst in einem Zwischenordner und werden geprüft; schlägt der Tausch
// fehl, wird der alte Stand sofort wiederhergestellt.

const UP={}; // Zustand dieses Screens
const upQ=s=>"'"+String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'";
async function upPerl(code){
  return (await fhemPost(code.replace(/\n/g,' ').replace(/;/g,';;'))).trim();
}
async function upOk(code,was){
  const r=await upPerl(code);
  if(!/^OK\b/.test(r)) throw new Error(was+': '+(r||'keine Antwort').slice(0,250));
  return r.slice(3).trim();
}
function upStempel(){ const d=new Date(), z=n=>String(n).padStart(2,'0'); return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; }
const upAnzahl=n=>n===1?'1 Datei':n+' Dateien';
function upKurz(v){ const m=/v\d+$/.exec(v||''); return m?m[0]:(v||'?'); }

// ── ZIP lesen (ohne Zusatzbibliothek) ────────────────────
let _upCrc=null;
function upCrc32(b){
  if(!_upCrc) _upCrc=Array.from({length:256},(_,n)=>{ for(let k=0;k<8;k++) n=n&1?0xEDB88320^(n>>>1):n>>>1; return n>>>0; });
  let c=0xFFFFFFFF; for(let i=0;i<b.length;i++) c=_upCrc[(c^b[i])&255]^(c>>>8);
  return (c^0xFFFFFFFF)>>>0;
}
async function upUnzip(buf){
  const b=new Uint8Array(buf), v=new DataView(buf), out={};
  let e=b.length-22; while(e>=0&&v.getUint32(e,true)!==0x06054b50) e--;
  if(e<0) throw new Error('Das ist keine gültige ZIP-Datei');
  let p=v.getUint32(e+16,true); const n=v.getUint16(e+10,true);
  for(let i=0;i<n;i++){
    if(v.getUint32(p,true)!==0x02014b50) throw new Error('ZIP-Datei ist beschädigt');
    const art=v.getUint16(p+10,true), crc=v.getUint32(p+16,true), len=v.getUint32(p+20,true), nl=v.getUint16(p+28,true), xl=v.getUint16(p+30,true), kl=v.getUint16(p+32,true), pos=v.getUint32(p+42,true);
    const name=new TextDecoder().decode(b.subarray(p+46,p+46+nl)); p+=46+nl+xl+kl;
    if(name.endsWith('/')) continue;
    const start=pos+30+v.getUint16(pos+26,true)+v.getUint16(pos+28,true), roh=b.slice(start,start+len);
    let d;
    if(art===0) d=roh;
    else if(art===8){
      if(typeof DecompressionStream==='undefined') throw new Error('Dieser Browser kann gepackte ZIP-Dateien nicht lesen. Bitte einen aktuellen Browser verwenden.');
      d=new Uint8Array(await new Response(new Blob([roh]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    }else throw new Error('Unbekannte ZIP-Kompression bei '+name);
    if(upCrc32(d)!==crc) throw new Error('Prüfsumme falsch: '+name+'. Bitte die Datei neu herunterladen.');
    out[name]=d;
  }
  return out;
}
function upB64(b){ let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s); }

// ── Wo liegt AutoDash auf dem Server? ────────────────────
async function upOrdner(){
  const web=new URL(S.fhemUrl,location.href).pathname.replace(/\/+$/,'');
  let rest=decodeURIComponent(new URL('.',document.baseURI).pathname).replace(/\/+$/,'');
  rest=rest.startsWith(web+'/')?rest.slice(web.length+1):'';
  const r=await upPerl(`{
    my $ver=${upQ(BUILD_VERSION)}; my $rest=${upQ(rest)}; my @k;
    if($rest ne ""){
      my ($a,$b)=split("/",$rest,2); $b="" if(!defined($b));
      foreach my $l ("/$a","/$a/"){ my $n=$data{FWEXT}{$l}{deviceName}; push @k,$defs{$n}{fhem}{directory}."/$b" if($n&&$defs{$n}&&$defs{$n}{fhem}{directory}); }
      push @k,AttrVal("global","modpath",".")."/www/$rest";
    }
    my $passt=sub{ my ($d)=@_; my $f="$d/core.js"; return 0 if(!-f $f); my $c=""; if(open(my $h,"<",$f)){ read($h,$c,4000); close($h); } return index($c,$ver)>=0; };
    my ($ord)=grep{$passt->($_)} @k;
    if(!$ord){ my @s=(AttrVal("global","modpath",".")."/www"); my $z=0;
      while(@s&&$z++<3000&&!$ord){ my $d=shift @s; if($passt->($d)){$ord=$d;last;} next if($d=~/sicherung|\\.update/); if(opendir(my $h,$d)){ push @s,grep{-d $_&&!-l $_} map{"$d/$_"} grep{!/^\\./} readdir($h); closedir($h); } } }
    if(!$ord){"FEHLT";} else { $ord=~s,/+$,,; my $u=(getpwuid($>))[0]; my $g=(getgrgid($)+0))[0]; my @x;
      my @s=($ord); while(@s){ my $d=shift @s; push @x,$d if(!-w $d); if(opendir(my $h,$d)){ foreach my $e (grep{!/^\\.\\.?$/} readdir($h)){ my $q="$d/$e"; if(-d $q){push @s,$q if($e ne ".sicherung");}elsif(!-w $q){push @x,$q;} } closedir($h); } }
      require Cwd; "OK ".join("|",Cwd::abs_path($ord),$u,$g,scalar(@x)); }
  }`);
  if(!r.startsWith('OK ')) return {fehlt:true,text:r};
  const [pfad,user,gruppe,gesperrt]=r.slice(3).split('|');
  return {pfad,user,gruppe,gesperrt:+gesperrt};
}

// ── Pakete prüfen ────────────────────────────────────────
async function upPaketLesen(file){
  const z=await upUnzip(await file.arrayBuffer()), t=n=>z[n]?new TextDecoder().decode(z[n]).replace(/^\uFEFF/,''):'';
  let info={}; if(z['paket.json']) info=JSON.parse(t('paket.json'));
  const p={name:file.name,info,art:info.art||'',titel:info.titel||file.name,dateien:{},cfg:null,befehle:[],an:true,sperre:''};
  const vorn=p.art==='funktion'?'funktion/':'autodash/';
  for(const n of Object.keys(z)){
    if(['paket.json','fhem.cfg','fhem-befehle.txt'].includes(n)) continue;
    if(!n.startsWith(vorn)){ if(p.art==='funktion') throw new Error('Unerwartete Datei im Paket: '+n); continue; }
    const q=n.slice(vorn.length);
    if(!/^[\w\-.\/]+$/.test(q)||q.split('/').some(x=>x===''||x.startsWith('.'))) throw new Error('Unzulässiger Dateiname im Paket: '+n);
    if(p.art!=='funktion'&&q.startsWith('erweiterungen/')) continue; // gehört den Funktionen
    p.dateien[q]=z[n];
  }
  const da=Object.keys(p.dateien).length;
  if(p.art==='funktion'){
    if(!/^[a-z][a-z0-9-]{1,30}$/.test(info.id||'')||!info.version) throw new Error('Kennung oder Version der Funktion fehlt');
    if(!Object.keys(p.dateien).some(n=>n.endsWith('.js'))) throw new Error('Die Funktion enthält kein Programm');
    p.neu=String(info.version); p.alt=(UP.funktionen||[]).find(f=>f.id===info.id)?.version;
  }else if(da){
    if(p.art!=='grundsystem') throw new Error('Das ist ein altes Gesamtpaket. Es würde Funktionen durcheinanderbringen, bitte die neuen Einzelpakete verwenden.');
    for(const q of ['index.html','core.js','loader.js','boot.js','functions/manifest.json','modules/screens/manifest.json','modules/screens/updates.js']) if(!p.dateien[q]) throw new Error('Im Paket fehlt autodash/'+q);
    const v=(/BUILD_VERSION='([^']+)'/.exec(t('autodash/core.js'))||[])[1];
    if(!v||!t('autodash/index.html').includes(v)) throw new Error('Versionsangaben in index.html und core.js passen nicht zusammen');
    p.neu=upKurz(v); p.alt=upKurz(BUILD_VERSION); p.nr=Number((/v(\d+)$/.exec(v)||[])[1]||0);
  }
  if(z['fhem.cfg']) p.cfg=await upCfgPruefen(z['fhem.cfg']);
  p.befehle=t('fhem-befehle.txt').split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'));
  if(!da&&!p.cfg&&!p.befehle.length) throw new Error('Das Paket enthält nichts zum Einspielen');
  if(p.cfg?.sperre) p.sperre=p.cfg.sperre;
  return p;
}
// Voraussetzungen hängen davon ab, was sonst noch ausgewählt ist
function upSperre(p){
  if(p.sperre) return p.sperre;
  if(p.art==='funktion'){
    const g=UP.pakete.find(q=>q.art==='grundsystem'&&q.an), nr=g?g.nr:FHEM.grundsystem;
    if(p.info.braucht>nr) return `Braucht mindestens Grundsystem v${p.info.braucht}, installiert ist v${nr}.`;
    for(const id of p.info.brauchtModule||[]){ const q=UP.pakete.find(x=>x.info.id===id); if(q?!q.an:!(UP.funktionen||[]).some(f=>f.id===id&&f.an!==false)) return `Braucht das Modul „${q?.titel||id}“.`; }
  }
  return '';
}
// Das Grundsystem bringt alle Funktionen mit. Neuere Versionen sind gleich angehakt,
// noch nicht installierte stehen zur Wahl. Einzeln ausgewählte Pakete bleiben unberührt.
async function upBeilagen(g){
  const roh=g.dateien['angebote/index.json']; if(!roh) return;
  const typen=new Set(S.allDevices.filter(d=>S.selectedIds.has(d.Internals?.NAME)).map(d=>detectNaturalType(d).type)), da=await readFunktionen(); UP.funktionen=da;
  for(const a of JSON.parse(new TextDecoder().decode(roh))){
    const f=da.find(x=>x.id===a.id), z=g.dateien['angebote/'+a.datei]; if(!z||UP.pakete.some(q=>q.info.id===a.id)) continue;
    if(f?Number(a.version)<=Number(f.version):a.geraete.length&&!a.geraete.some(t=>typen.has(t))) continue;
    try{ const p=await upPaketLesen(new File([z],a.datei)); p.an=!!f; UP.pakete.push(p); }catch(e){ UP.fehler.push(a.titel+': '+e.message); }
  }
}
// Module und Grundsystem aus der Quelle holen und zur Auswahl stellen
async function upHolen(ids){
  if(UP.holt||UP.laeuft||!ids.length) return;
  if(!ids.includes('grundsystem')&&(UP.angebote||[]).some(a=>ids.includes(a.id)&&a.mitGrund)&&quNeuesGrundsystem(QU.katalog)) ids=['grundsystem',...ids]; UP.holt=true; UP.fehler=[]; renderUpdatesScreen();
  const F=[], fehler=[]; if(!UP.funktionen) UP.funktionen=await readFunktionen().catch(()=>[]);
  await Promise.all(ids.map(async id=>{ try{ F.push(await quPaket(id)); }catch(e){ fehler.push(e.message); } }));
  UP.holt=false; await upPaketeGewaehlt(F); if(fehler.length){ UP.fehler=[...(UP.fehler||[]),...new Set(fehler)]; renderUpdatesScreen(); }
}
// Alles, was es neu gibt, in einem Durchgang: laden, nachfragen, einspielen
const upNeuere=()=>[...(quNeuesGrundsystem(QU.katalog)?[{...QU.katalog.grundsystem,id:'grundsystem',titel:'Grundsystem',alt:upKurz(BUILD_VERSION)}]:[]),...(UP.angebote||[]).filter(a=>a.neuer&&!a.zuNeu).map(a=>({...a,alt:(UP.funktionen||[]).find(f=>f.id===a.id)?.version||''}))];
async function upAktualisieren(){
  UP.pakete=[]; await upHolen(upNeuere().map(a=>a.id)); if(!UP.pakete.length||UP.fehler?.length||UP.pakete.some(upSperre)) return;
  await upEinspielen(); // fragt vorher nach
  if(!UP.schritte){ UP.pakete=[]; renderUpdatesScreen(); }
}
async function upAlleAngebote(){
  const l=(UP.angebote=await gaAngebote()).filter(a=>(a.neuer||!a.da&&a.passt&&!a.nurAufWunsch)&&!a.zuNeu), g=quNeuesGrundsystem(QU.katalog);
  await upHolen([...(g?['grundsystem']:[]),...l.map(a=>a.id)]); scrollTo(0,0);
}
async function upSuchen(){
  if(UP.sucht) return; UP.sucht=true; renderUpdatesScreen(); UP.angebote=await gaAngebote(true); UP.sucht=false; renderUpdatesScreen();
  const n=(quNeuesGrundsystem(QU.katalog)?1:0)+UP.angebote.filter(a=>a.neuer).length; showToast(QU.fehler?'Nicht erreichbar: '+QU.fehler:n?n===1?'Eine neue Version gefunden':n+' neue Versionen gefunden':'Alles ist aktuell',!!QU.fehler);
}
// Braucht ein Modul ein anderes, kommt es gleich mit
async function upAbhaengige(){
  for(let runde=0;runde<4;runde++){
    UP.pakete.filter(p=>p.an).flatMap(p=>p.info.brauchtModule||[]).forEach(id=>{ const q=UP.pakete.find(x=>x.info.id===id&&!x.an); if(q&&!(UP.funktionen||[]).some(f=>f.id===id&&f.an!==false)) q.an=true; });
    const fehlt=[...new Set(UP.pakete.filter(p=>p.an).flatMap(p=>(p.info.brauchtModule||[]).filter(id=>!(UP.funktionen||[]).some(f=>f.id===id&&f.an!==false)&&!UP.pakete.some(q=>q.info.id===id))))]; if(!fehlt.length) return;
    for(const id of fehlt) try{ const p=await upPaketLesen(await quPaket(id)); p.fuer=UP.pakete.find(q=>(q.info.brauchtModule||[]).includes(id))?.titel; UP.pakete.push(p); }catch(e){ UP.fehler.push(e.message); return; }
  }
}
async function upPaketeGewaehlt(files){
  files=[...files]; if(!files.length) return;
  UP.schritte=null; UP.fertig=null; UP.fehler=[]; UP.pakete=UP.pakete||[];
  for(const f of files){
    try{
      const p=await upPaketLesen(f), id=x=>x.art==='funktion'?'f:'+x.info.id:x.art==='grundsystem'?'g':x.cfg?'cfg':'n:'+x.name;
      if(p.cfg&&UP.pakete.some(q=>q.cfg&&id(q)!==id(p))) throw new Error('Es ist schon eine andere fhem.cfg ausgewählt');
      UP.pakete=[...UP.pakete.filter(q=>id(q)!==id(p)),p];
      if(p.art==='grundsystem') await upBeilagen(p);
    }catch(e){ UP.fehler.push(f.name+': '+e.message); }
  }
  await upAbhaengige();
  UP.pakete.sort((a,b)=>(a.art==='grundsystem'?0:1)-(b.art==='grundsystem'?0:1));
  renderUpdatesScreen();
}
// Vergleicht eine neue fhem.cfg mit den laufenden Geräten
async function upCfgPruefen(bytes){
  const txt=new TextDecoder().decode(bytes), namen=new Set(), web=[];
  for(const m of txt.matchAll(/^\s*define\s+(\S+)\s+(\S+)[ \t]*(.*)$/gm)){ namen.add(m[1]); if(m[2]==='FHEMWEB') web.push(m[3]); }
  const da=((await fhemJson('jsonlist2')).Results||[]).filter(d=>!d.Internals?.TEMPORARY&&d.Name!=='global'), alt=new Set(da.map(d=>d.Name));
  // Ohne den jetzigen FHEMWEB-Port wäre das Dashboard nach dem Neustart weg
  const ports=da.filter(d=>d.Internals?.TYPE==='FHEMWEB').map(d=>(/\d+/.exec(d.Internals.DEF||'')||[])[0]).filter(Boolean);
  const url=new URL(S.fhemUrl,location.href), port=ports.includes(url.port)?url.port:null;
  let sperre='';
  if(!/^\s*attr\s+global\s+/m.test(txt)||!namen.size) sperre='Das sieht nicht nach einer fhem.cfg aus.';
  else if(!web.length||(port&&!web.some(w=>new RegExp('\\b'+port+'\\b').test(w)))) sperre='Der Zugang zu dieser Oberfläche'+(port?` (Port ${port})`:'')+' fehlt in der Datei. Du würdest dich aussperren.';
  return {bytes,anzahl:namen.size,sperre,weg:[...alt].filter(n=>!namen.has(n)).sort(),neu:[...namen].filter(n=>!alt.has(n)).sort()};
}
async function upCfgGewaehlt(file){
  if(!file) return;
  UP.schritte=null; UP.fertig=null; UP.fehler=[];
  try{
    const cfg=await upCfgPruefen(new Uint8Array(await file.arrayBuffer()));
    UP.pakete=[...(UP.pakete||[]).filter(p=>!p.cfg),{name:file.name,info:{},art:'',titel:file.name,dateien:{},cfg,befehle:[],an:true,sperre:cfg.sperre}];
  }catch(e){ UP.fehler=[e.message]; }
  renderUpdatesScreen();
}

// ── Einzelne Schritte ────────────────────────────────────
async function upCfgSichern(){
  return upOk(`{ require File::Copy; my $f=AttrVal("global","configfile","fhem.cfg"); my $z="$f.sicherung-${upStempel()}"; File::Copy::copy($f,$z)?"OK $z":"FEHLER $!"; }`,'Sicherung der fhem.cfg');
}
async function upCfgSchreiben(bytes){
  const teile=[]; for(let i=0;i<bytes.length;i+=240000) teile.push(bytes.subarray(i,i+240000));
  const f='AttrVal("global","configfile","fhem.cfg").".neu"';
  for(let i=0;i<teile.length;i++) await upOk(`{ require MIME::Base64; my $f=${f}; if(open(my $h,"${i?'>>':'>'}",$f)){ binmode($h); print $h MIME::Base64::decode_base64('${upB64(teile[i])}'); close($h); "OK"; } else {"FEHLER $!";} }`,'fhem.cfg schreiben');
  // Berechtigungen übernehmen, Größe prüfen, dann erst ersetzen
  await upOk(`{ my $c=AttrVal("global","configfile","fhem.cfg"); my $f=${f}; if((-s $f)!=${bytes.length}){"FEHLER Größe stimmt nicht";} else { chmod((stat($c))[2]&07777,$f); rename($f,$c)?"OK":"FEHLER $!"; } }`,'fhem.cfg ersetzen');
}
async function upDateienSenden(ordner,dateien,melde){
  const namen=Object.keys(dateien); let i=0;
  await upOk(`{ require File::Path; File::Path::remove_tree(${upQ(ordner+'/.update')}); mkdir(${upQ(ordner+'/.update')})?"OK":"FEHLER $!"; }`,'Zwischenordner anlegen');
  for(const n of namen){
    const b=dateien[n], ziel=upQ(ordner+'/.update/'+n);
    for(let o=0;o===0||o<b.length;o+=240000)
      await upOk(`{ require File::Path; require File::Basename; require MIME::Base64; my $f=${ziel}; File::Path::make_path(File::Basename::dirname($f)); if(open(my $h,"${o?'>>':'>'}",$f)){ binmode($h); print $h MIME::Base64::decode_base64('${upB64(b.subarray(o,o+240000))}'); close($h); "OK"; } else {"FEHLER $!";} }`,n);
    melde(`${++i} von ${namen.length} Dateien`);
  }
}
// bleibt=true: Sicherung aufheben (Grundsystem). Bei Funktionen dient sie nur
// dem Zurückrollen, wenn der Tausch misslingt.
async function upTauschen(ordner,dateien,bleibt){
  const namen=Object.keys(dateien);
  return upOk(`{ require File::Path; require File::Copy; require File::Basename; require Digest::MD5;
    my $o=${upQ(ordner)}; my $s="$o/.sicherung/${upStempel()}_${bleibt?upKurz(BUILD_VERSION).replace(/[^\w-]/g,''):'zwischen'}"; my %g=(${namen.map(n=>upQ(n)+'=>'+dateien[n].length).join(',')});
    my $err=""; my (@neu,@alt);
    foreach my $n (sort keys %g){ $err="$n unvollständig übertragen" if((-s "$o/.update/$n"//-1)!=$g{$n}); }
    if(!$err){ foreach my $n (sort keys %g){ next if(!-e "$o/$n"); File::Path::make_path(File::Basename::dirname("$s/$n")); if(!File::Copy::copy("$o/$n","$s/$n")){$err="Sicherung $n: $!";last;} } }
    if(!$err){ foreach my $n (sort keys %g){ File::Path::make_path(File::Basename::dirname("$o/$n")); my $da=-e "$o/$n"; if(rename("$o/.update/$n","$o/$n")){ if($da){push @alt,$n;}else{push @neu,$n;} } else {$err="Ersetzen $n: $!";last;} }
      if($err){ File::Copy::copy("$s/$_","$o/$_") foreach (@alt); unlink("$o/$_") foreach (@neu); $err.=" (alter Stand wiederhergestellt)"; }
      elsif(open(my $h,">","$s/.neue-dateien")){ print $h join("\\n",@neu); close($h); } }
    File::Path::remove_tree("$o/.update");
    ${bleibt?'if(!$err){ my @a=sort glob("$o/.sicherung/*"); while(@a>5){File::Path::remove_tree(shift @a);} }':'File::Path::remove_tree($s);'}
    $err?"FEHLER $err":"OK ".scalar(keys %g); }`,'AutoDash ersetzen');
}
async function upBefehle(liste){
  const fehler=[];
  for(const c of liste){
    const r=(await fhemPost(c)).trim();
    if(r&&!/^Wrote configuration|^OK\b/i.test(r)) fehler.push(c.slice(0,60)+' → '+r.slice(0,140));
  }
  await fhemPost('save');
  if(fehler.length) throw new Error(`${fehler.length} von ${liste.length} Befehlen meldeten etwas: `+fehler.slice(0,4).join(' | '));
}
async function upFhemUpdate(melde){
  const pos=+(await upPerl('{ -s $currlogfile }'))||0;
  const start=(await fhemPost('update')).trim();
  if(!/background/i.test(start)&&/error|can't|cannot|already running/i.test(start)) throw new Error(start.slice(0,200));
  let log=start, fehler=false;
  for(let i=0;i<240;i++){ // höchstens 20 Minuten
    await new Promise(r=>setTimeout(r,5000));
    if(/background/i.test(start)) log=await upPerl(`{ my $c=""; if(open(my $h,"<",$currlogfile)){ seek($h,${pos},0); read($h,$c,400000); close($h); } join("\\n",grep{/ 1: /} split("\\n",$c)); }`);
    const n=(log.match(/ (UPD|CRE) /g)||[]).length; melde(n?upAnzahl(n)+' geladen':'läuft …');
    if(/update finished|nothing to do/i.test(log)) return n;
    // Nur echte Fehlerzeilen zählen (das Änderungsprotokoll enthält auch Wörter wie
    // „failed"), und erst, wenn sie beim nächsten Nachsehen noch das Ende sind
    const f=log.split('\n').filter(z=>/ 1: (can't open|cannot parse|suspicious line|aborting|update was canceled|something went wrong|.*(empty file received|failed:))/i.test(z));
    if(f.length&&fehler) throw new Error(f[0].slice(0,200));
    fehler=f.length>0;
  }
  throw new Error('Keine Rückmeldung nach 20 Minuten. Bitte im FHEM-Log nachsehen.');
}
async function upNeustart(melde){
  const alt=await upPerl('{ $fhem_started }');
  try{ await fhemPost('shutdown restart'); }catch{} // Verbindungsabbruch ist hier normal
  for(let i=0;i<60;i++){
    await new Promise(r=>setTimeout(r,3000)); melde(`warte seit ${(i+1)*3} Sekunden`);
    try{ await fetchCsrfToken(); const t=await upPerl('{ $init_done?$fhem_started:"" }'); if(t&&t!==alt) return; }catch{}
  }
  throw new Error('FHEM meldet sich nicht zurück. Bitte am Server nachsehen.');
}

// ── Funktionen ───────────────────────────────────────────
const upText=s=>new TextEncoder().encode(s);
// Liste immer frisch lesen, damit zwei Geräte sich nicht überschreiben
async function upListeAendern(fn,dateien,melde){
  const liste=fn(await readFunktionen());
  const alle={...(dateien||{}),'erweiterungen/manifest.json':upText(JSON.stringify(liste,null,1))};
  await upDateienSenden(UP.ordner.pfad,alle,melde||(()=>{}));
  await upTauschen(UP.ordner.pfad,alle,false);
  UP.funktionen=liste;
}
async function upFunktionenSchreiben(l,melde){
  const dat={}; l.forEach(p=>Object.keys(p.dateien).forEach(n=>{ dat[`erweiterungen/${p.info.id}/${n}`]=p.dateien[n]; }));
  await upListeAendern(liste=>l.reduce((a,p)=>{
    const id=p.info.id, alt=a.find(f=>f.id===id), neu={id,titel:p.titel,version:p.neu,stand:upStempel(),dateien:Object.keys(p.dateien),an:alt?alt.an!==false:true,braucht:Number(p.info.braucht)||0,brauchtModule:p.info.brauchtModule||[],gruppe:p.info.gruppe||''};
    return alt?a.map(f=>f.id===id?neu:f):[...a,neu];
  },liste),dat,melde);
}
const upFunktionInstallieren=(p,melde)=>upFunktionenSchreiben([p],melde);
// Welche eingeschalteten Funktionen würden ohne diese nicht mehr laufen?
const upGebraucht=id=>UP.funktionen.filter(f=>f.id!==id&&f.an!==false&&(f.brauchtModule||(UP.angebote||[]).find(a=>a.id===f.id)?.brauchtModule||[]).includes(id)).map(f=>f.titel);
async function upHandgriff(id,art){
  const h=FHEM.funktionen[id]?.[art]; if(h) await h();
}
const upBereit=()=>{ if(UP.laeuft||UP.schaltet) return false; if(!UP.ordner||UP.ordner.fehlt||UP.ordner.gesperrt){ showToast('FHEM darf nicht in den AutoDash-Ordner schreiben',true); return false; } return true; };
async function upFunktionSchalten(id,an){
  const f=UP.funktionen.find(x=>x.id===id); if(!f||!upBereit()){ renderUpdatesScreen(); return; }
  const fuer=an?[]:upGebraucht(id); if(fuer.length){ showToast(`„${f.titel}“ wird noch gebraucht: ${fuer.join(', ')}`,true); renderUpdatesScreen(); return; }
  UP.schaltet=id; renderUpdatesScreen();
  try{
    if(!an) await upHandgriff(id,'ausschalten');
    else{ if(!FHEM.funktionen[id]) await loadFunktion(f); await upHandgriff(id,'einschalten'); }
    await upListeAendern(l=>l.map(x=>x.id===id?{...x,an}:x));
    UP.neuLaden=true; showToast(`${f.titel} ${an?'eingeschaltet':'ausgeschaltet'}`);
  }catch(e){ showToast('Nicht geändert: '+e.message,true); }
  UP.schaltet=null; renderUpdatesScreen();
}
async function upFunktionEntfernen(id){
  const f=UP.funktionen.find(x=>x.id===id); if(!f||!upBereit()) return;
  const fuer=upGebraucht(id); if(fuer.length){ showToast(`„${f.titel}“ wird noch gebraucht: ${fuer.join(', ')}`,true); return; }
  if(!confirm(`„${f.titel}" entfernen? Dazu gehört auch, was die Funktion selbst in FHEM angelegt hat.`)) return;
  UP.schaltet=id; renderUpdatesScreen();
  try{
    if(!FHEM.funktionen[id]) await loadFunktion(f).catch(e=>console.warn(e)); // ausgeschaltet: nur zum Aufräumen laden
    await upHandgriff(id,'entfernen');
    await upListeAendern(l=>l.filter(x=>x.id!==id));
    await upOk(`{ require File::Path; File::Path::remove_tree(${upQ(UP.ordner.pfad+'/erweiterungen/'+id)}); "OK"; }`,'Ordner löschen');
    UP.neuLaden=true; showToast(f.titel+' entfernt');
  }catch(e){ showToast('Nicht entfernt: '+e.message,true); }
  UP.schaltet=null; renderUpdatesScreen();
}

// Eingestellte Funktionen samt allem entfernen, was sie in FHEM angelegt haben, auch Zugangsdaten.
// Nur ein Gerät räumt auf; die übrigen laden danach von selbst neu (neue-version.js).
async function upRuhende(){
  const l=(S.funktionsListe||[]).filter(f=>FUNKTIONEN_RUHEN.includes(f.id)); if(!l.length||UP.laeuft||UP.schaltet) return;
  if((await upPerl('{ my $d=time()-($data{AutoDashRuhe}||0); $data{AutoDashRuhe}=time() if($d>120); $d>120?"ja":"" }')).trim()!=='ja') return;
  UP.ordner=UP.ordner||await upOrdner(); if(!upBereit()) return;
  for(const f of l){
    if(!FHEM.funktionen[f.id]) await loadFunktion(f); await upHandgriff(f.id,'entfernen'); await upListeAendern(x=>x.filter(y=>y.id!==f.id));
    await upOk(`{ require File::Path; File::Path::remove_tree(${upQ(UP.ordner.pfad+'/erweiterungen/'+f.id)}); "OK"; }`,'Ordner löschen');
  }
  if(nvFrei()) nvNeuLaden(); else nvPruefen();
}
setTimeout(()=>upRuhende().catch(e=>console.warn('Aufräumen:',e)),6000);

// ── Ablauf ───────────────────────────────────────────────
async function upLauf(schritte,titel){
  if(UP.laeuft) return false;
  UP.laeuft=true; UP.fertig=null; UP.titel=titel; UP.schritte=schritte.map(s=>({t:s.t,stand:'offen',info:''})); renderUpdatesScreen();
  let ok=true;
  for(let i=0;i<schritte.length;i++){
    const z=UP.schritte[i]; z.stand='laeuft'; renderUpdatesScreen();
    try{ const r=await schritte[i].tue(x=>{ z.info=x; renderUpdatesScreen(); }); z.stand='ok'; if(typeof r==='string') z.info=r; }
    catch(e){ z.stand='fehler'; z.info=e.message; if(!schritte[i].weiter){ ok=false; break; } }
    renderUpdatesScreen();
  }
  UP.laeuft=false; UP.fertig=!ok?'fehler':UP.schritte.some(z=>z.stand==='fehler')?'teils':'ok'; renderUpdatesScreen();
  return ok;
}
async function upEinspielen(){
  if(UP.laeuft) return;
  const l=(UP.pakete||[]).filter(p=>p.an&&!upSperre(p)), fhem=!!UP.mitFhem; if(!l.length) return;
  const cfg=l.find(p=>p.cfg)?.cfg, bef=l.flatMap(p=>p.befehle);
  if(cfg&&cfg.weg.length&&!confirm(`Mit dieser fhem.cfg verschwinden ${cfg.weg.length} Geräte aus FHEM. Wirklich ersetzen?`)) return;
  if(!confirm('Jetzt einspielen: '+l.map(p=>p.titel).join(', ')+(fhem?', FHEM-Update':'')+'?'+(cfg||fhem?' FHEM startet dabei neu.':''))) return;
  if(l.some(p=>Object.keys(p.dateien).length)&&!upBereit()) return;
  const s=[];
  if(bef.length||cfg||fhem) s.push({t:'fhem.cfg sichern',tue:async()=>{ await fhemPost('save'); return upCfgSichern(); }});
  for(const p of l){
    if(p.art==='grundsystem') s.push({t:p.titel,tue:async m=>{ await upDateienSenden(UP.ordner.pfad,p.dateien,m); return upAnzahl(+await upTauschen(UP.ordner.pfad,p.dateien,true)); }});
    // Eine fehlerhafte Funktion hält die übrigen nicht auf
    if(p.art==='funktion') s.push({t:p.titel,weiter:true,tue:async m=>{ await upFunktionInstallieren(p,m); return 'Version '+p.neu; }});
  }
  const b={t:'FHEM-Befehle ausführen',weiter:true,tue:async()=>{ await upBefehle(bef); return bef.length+(bef.length===1?' Befehl':' Befehle'); }};
  if(bef.length&&!cfg) s.push(b);
  if(fhem) s.push({t:'FHEM aktualisieren',tue:async m=>upAnzahl(await upFhemUpdate(m))});
  if(cfg) s.push({t:'fhem.cfg ersetzen',tue:()=>upCfgSchreiben(cfg.bytes)});
  if(cfg||fhem) s.push({t:'FHEM neu starten',tue:async m=>{ await upNeustart(m); return 'läuft wieder'; }});
  if(bef.length&&cfg) s.push(b); // sonst würde die neue fhem.cfg sie überschreiben
  UP.neuLaden=true;
  if(await upLauf(s,'Einspielen')){ UP.pakete=[]; upGesehen(UP.angebote||[]); }
  UP.mitFhem=false; renderUpdatesScreen();
  // Hat alles geklappt, lädt die App von selbst neu; bei Fehlern bleibt die Meldung stehen
  if(UP.fertig==='ok'&&l.some(p=>Object.keys(p.dateien).length)) setTimeout(()=>{ if(S.screen==='updates'&&!UP.laeuft&&!UP.pakete.length) upSeiteNeu(); },2500);
}
async function upFhemPruefen(){
  UP.fhem={laeuft:true}; renderUpdatesScreen();
  try{
    const t=(await fhemPost('update check')).trim();
    UP.fhem={text:t,anzahl:(t.match(/^\s*(UPD|CRE) /gm)||[]).length,aktuell:/nothing to do/i.test(t)};
    if(!UP.fhem.anzahl&&!UP.fhem.aktuell) UP.fhem.fehler=true;
  }catch(e){ UP.fhem={text:e.message,fehler:true}; }
  renderUpdatesScreen();
}
async function upNurFhem(){
  if(UP.laeuft||!confirm('FHEM jetzt aktualisieren und danach neu starten?')) return;
  UP.neuLaden=true;
  await upLauf([{t:'fhem.cfg sichern',tue:async()=>{ await fhemPost('save'); return upCfgSichern(); }},
    {t:'FHEM aktualisieren',tue:async m=>upAnzahl(await upFhemUpdate(m))},{t:'FHEM neu starten',tue:async m=>{ await upNeustart(m); return 'läuft wieder'; }}],'FHEM-Update');
  UP.fhem=null; renderUpdatesScreen();
}

// ── Sicherungen ──────────────────────────────────────────
async function upSicherungen(){
  const o=UP.ordner?.pfad;
  const r=await upPerl(`{ my $c=AttrVal("global","configfile","fhem.cfg"); my @a=${o?`map{(split("/",$_))[-1]} grep{-f "$_/core.js"} glob(${upQ(o.replace(/([\s\\*?{}\[\]~])/g,'\\$1')+'/.sicherung/*')})`:'()'}; my @c=map{(split("/",$_))[-1]} glob("$c.sicherung-*"); join(",",reverse sort @a)."|".join(",",reverse sort @c); }`);
  const [a,c]=r.split('|').map(x=>x.split(',').filter(Boolean));
  UP.sich={a:a||[],c:(c||[]).slice(0,5)};
}
async function upZurueckAutodash(i){
  const n=UP.sich.a[i]; if(!n||UP.laeuft||!confirm('Grundsystem auf den Stand '+n+' zurücksetzen?')) return;
  UP.neuLaden=true;
  await upLauf([{t:'Alten Stand zurückholen',tue:()=>upOk(`{ require File::Copy; require File::Find; my $o=${upQ(UP.ordner.pfad)}; my $s="$o/.sicherung/${n.replace(/[^\w-]/g,'')}"; my ($k,$err)=(0,"");
    if(!-f "$s/core.js"){$err="Sicherung ist unvollständig";} else {
      my @n; if(open(my $h,"<","$s/.neue-dateien")){ @n=<$h>; close($h); chomp(@n); }
      File::Find::find({no_chdir=>1,wanted=>sub{ return if(!-f $_||/\\.neue-dateien$/); my $z=$_; $z=~s/^\\Q$s\\E/$o/; if(File::Copy::copy($_,$z)){$k++;}else{$err="$z: $!";} }},$s);
      if(!$err){ foreach my $x (grep{$_ ne ""} @n){unlink("$o/$x");} } }
    $err?"FEHLER $err":"OK $k Dateien"; }`,'Zurücksetzen')}],'Grundsystem zurücksetzen');
}
async function upZurueckCfg(i){
  const n=UP.sich.c[i]; if(!n||UP.laeuft||!confirm('fhem.cfg '+n+' zurückholen? FHEM startet danach neu.')) return;
  UP.neuLaden=true;
  await upLauf([{t:'Jetzige fhem.cfg sichern',tue:async()=>{ await fhemPost('save'); return upCfgSichern(); }},
    {t:'Sicherung zurückholen',tue:async()=>{ await upOk(`{ require File::Copy; my $c=AttrVal("global","configfile","fhem.cfg"); my $d=$c=~m,^(.*/),?$1:""; my $q=$d.${upQ(n.replace(/[^\w.\-]/g,''))}; File::Copy::copy($q,$c)?"OK":"FEHLER $!"; }`,'Zurückholen'); return n; }},
    {t:'FHEM neu starten',tue:async m=>{ await upNeustart(m); return 'läuft wieder'; }}],'fhem.cfg zurückholen');
}

// ── Oberfläche ───────────────────────────────────────────
async function upLaden(){
  UP.geladen=true;
  try{ UP.funktionen=await readFunktionen(); }catch(e){ UP.funktionen=[]; showToast(e.message,true); }
  UP.angebote=await gaAngebote();
  try{ UP.ordner=await upOrdner(); await upSicherungen(); }catch(e){ UP.ordner={fehlt:true,text:e.message}; }
  try{ UP.fhemVersion=(/Featurelevel:\s*(\S+)/i.exec(await fhemPost('{ "Featurelevel: ".$featurelevel }'))||[])[1]; }catch{}
  if(S.screen==='updates') renderUpdatesScreen();
}
function upWahl(i,an){ if(i==='fhem') UP.mitFhem=an; else UP.pakete[i].an=an; renderUpdatesScreen(); }
function upVerwerfen(){ UP.pakete=[]; UP.fehler=[]; UP.mitFhem=false; renderUpdatesScreen(); }
function upSeiteNeu(){ nvNeuLaden(); }
function renderUpdatesScreen(){
  if(S.screen!=='updates') return;
  if(!UP.geladen) upLaden();
  const o=UP.ordner, l=UP.pakete||[], E=escapeHtml, klein='font-size:13px;color:var(--t2);line-height:1.5';
  const datei=(id,text,accept,fn,haupt,mehrere)=>`<label class="${haupt?'go-btn':'back-btn'}" style="display:block;text-align:center;margin:.8rem 0 0;cursor:pointer;box-sizing:border-box">${text}<input id="${id}" type="file" ${mehrere?'multiple':''} accept="${accept}" style="position:absolute;opacity:0;width:1px;height:1px" onchange="${fn}(${mehrere?'[...this.files]':'this.files[0]'});this.value=''"></label>`;
  const karte=(t,i,h)=>`<div class="dev-card" style="margin:0 0 1rem"><div class="card-name"><i class="ti ${i}" aria-hidden="true"></i>${t}</div>${h}</div>`;
  const liste=(titel,l)=>l.length?`<details style="${klein};margin-top:.35rem"><summary style="cursor:pointer">${titel}: ${l.length}</summary><div style="overflow-wrap:anywhere;padding:.3rem 0">${l.map(E).join(', ')}</div></details>`:'';
  const schalter=(an,fn,titel,aus)=>`<label class="toggle"><input type="checkbox" aria-label="${E(titel)}" ${an?'checked':''} ${aus?'disabled':''} onchange="${fn}"><span class="toggle-slider"></span></label>`;
  const zeile=(t,s,rechts,mehr)=>`<div style="border-top:0.5px solid var(--br);padding:.8rem 0"><div class="toggle-wrap" style="gap:12px"><div style="min-width:0"><div style="font-size:14px;font-weight:500">${t}</div>${s?`<div style="${klein}">${s}</div>`:''}</div><div style="display:flex;align-items:center;gap:10px;flex-shrink:0">${rechts||''}</div></div>${mehr||''}</div>`;
  const art=(t,i)=>`<h2 style="font-size:13px;font-weight:600;color:var(--t2);margin:${i?'1.1rem':'.3rem'} 0 .5rem">${E(t)}</h2>`;
  const gruppen=(l,f,von)=>quNachArt(l,von).map(([t,x],i)=>art(t,i)+x.map(f).join('')).join('');
  let body='';
  if(UP.schritte){
    const icon={ok:'ti-circle-check',fehler:'ti-alert-triangle',laeuft:'ti-loader',offen:'ti-circle'}, wort={ok:'fertig',fehler:'Fehler',laeuft:'läuft',offen:'wartet'};
    body+=karte(E(UP.titel),'ti-download',UP.schritte.map(z=>`<div style="display:flex;gap:10px;padding:.6rem 0;border-top:0.5px solid var(--br);margin-top:.3rem;opacity:${z.stand==='offen'?.6:1}"><i class="ti ${icon[z.stand]}" style="font-size:18px;color:${z.stand==='fehler'?'#C0392B':'var(--a)'}" aria-hidden="true"></i><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:8px;font-size:14px"><span>${E(z.t)}</span><span style="color:var(--t2);font-size:12.5px">${wort[z.stand]}</span></div>${z.info?`<div style="${klein};overflow-wrap:anywhere">${E(z.info)}</div>`:''}</div></div>`).join('')
      +(UP.fertig?`<div class="info-box ${UP.fertig==='ok'?'ok':UP.fertig==='teils'?'warn':'err'}" style="margin:.8rem 0 0">${UP.fertig==='ok'?UP.neuLaden?'Fertig. Die App lädt gleich neu.':'Fertig.':UP.fertig==='teils'?'Fertig, aber nicht alles hat geklappt.':'Abgebrochen. Die folgenden Schritte wurden nicht ausgeführt.'}</div>${UP.neuLaden?'<button class="go-btn" style="margin:.8rem 0 0" onclick="upSeiteNeu()">Seite neu laden</button>':''}`:`<div style="${klein};margin-top:.6rem">Bitte diese Seite geöffnet lassen.</div>`));
  }
  const online=!!QU.basis;
  if(!UP.laeuft){
    if(UP.holt) body+=karte('Wird geladen','ti-download',`<div style="${klein};margin-top:.4rem">Einen Moment, AutoDash holt die Dateien …</div>`);
    const neuL=online&&!UP.holt&&!l.length?upNeuere():[];
    if(neuL.length) body+=karte(neuL.length===1?'Ein Update':neuL.length+' Updates','ti-sparkles',`<div style="height:.6rem"></div>${neuL.map(a=>zeile(E(a.titel),`${E(a.alt)} → ${E(a.version)}${a.groesse?', '+quGroesse(a.groesse):''}`,'',(a.id==='grundsystem'?a.hinweise||[]:[a.neu||'']).filter(Boolean).length?`<ul style="${klein};margin:.4rem 0 0;padding-left:1.1rem">${(a.id==='grundsystem'?a.hinweise.slice(0,3):[a.neu]).map(h=>`<li>${E(h)}</li>`).join('')}</ul>`:'')).join('')}<button class="go-btn" style="margin:.8rem 0 0" onclick="upAktualisieren()">${neuL.length===1?'Aktualisieren':'Alle aktualisieren'}</button>${neuL.length>1?`<button class="back-btn" style="margin:.5rem 0 0" onclick="upHolen(${E(JSON.stringify(neuL.map(a=>a.id)))})">Einzeln auswählen</button>`:''}`);
    if(l.length){
      const bereit=l.filter(p=>p.an&&!upSperre(p)).length;
      body+=karte('Ausgewählt','ti-package',`<div style="height:.6rem"></div>${l.map((p,i)=>{
        const sp=upSperre(p), hin=Array.isArray(p.info.hinweise)?p.info.hinweise:[];
        const v=p.neu?(p.alt===undefined?`Neu, Version ${E(p.neu)}`:p.alt===p.neu?`Version ${E(p.neu)} ist schon installiert`:`${E(p.alt)} → ${E(p.neu)}`):p.cfg?`${p.cfg.anzahl} Geräte in der Datei`:'';
        return zeile(E(p.titel),v+(p.fuer?`, gehört zu ${E(p.fuer)}`:''),schalter(p.an&&!sp,`upWahl(${i},this.checked)`,p.titel,!!sp),`${sp?`<div class="info-box err" style="margin:.5rem 0 0">${E(sp)}</div>`:''}
          ${hin.length?`<ul style="${klein};margin:.4rem 0 0;padding-left:1.1rem">${hin.map(h=>`<li>${E(h)}</li>`).join('')}</ul>`:''}${p.cfg&&!p.cfg.sperre?liste('Verschwinden',p.cfg.weg)+liste('Kommen dazu',p.cfg.neu):''}${liste('FHEM-Befehle',p.befehle)}`);
      }).join('')}
        ${zeile('FHEM gleich mit aktualisieren','Lädt die neuesten FHEM-Module aus dem Internet.',schalter(!!UP.mitFhem,"upWahl('fhem',this.checked)",'FHEM gleich mit aktualisieren'))}
        <button class="go-btn" style="margin:.4rem 0 .5rem" ${bereit?'':'disabled'} onclick="upEinspielen()">Einspielen</button><button class="back-btn" onclick="upVerwerfen()">Verwerfen</button>`);
    }
    if(UP.fehler?.length) body+=UP.fehler.map(f=>`<div class="info-box err" style="overflow-wrap:anywhere">${E(f)}</div>`).join('');
    const recht=!o?`<div style="${klein};margin-top:.5rem">Prüfe Schreibrechte …</div>`
      :o.fehlt?`<div class="info-box err" style="margin:.7rem 0 0">Der AutoDash-Ordner wurde auf dem FHEM-Server nicht gefunden. ${E(o.text&&o.text!=='FEHLT'?o.text.slice(0,200):'')}</div>`
      :o.gesperrt?`<div class="info-box warn" style="margin:.7rem 0 0">FHEM darf hier noch nicht schreiben. Einmal auf dem Server ausführen:</div><pre class="cfg-editor" style="min-height:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px">sudo chown -R ${E(o.user)}:${E(o.gruppe)} ${E(/^[\w\-.\/]+$/.test(o.pfad)?o.pfad:"'"+o.pfad+"'")}</pre><button class="back-btn" onclick="upNeuPruefen()">Erneut prüfen</button>`
      :`<div style="${klein};margin-top:.4rem;overflow-wrap:anywhere">Ordner: ${E(o.pfad)}</div>`;
    body+=online?karte('Neue Versionen','ti-refresh',`<div style="${klein};margin-top:.4rem">${QU.fehler?'Die Quelle im Internet ist gerade nicht erreichbar: '+E(QU.fehler)+'.':'AutoDash sieht regelmäßig im Internet nach. Eingespielt wird nur, was du antippst.'}</div>${recht}<button class="${l.length?'back-btn':'go-btn'}" style="margin:.8rem 0 0" ${UP.sucht?'disabled':''} onclick="upSuchen()">${UP.sucht?'Sucht …':'Jetzt suchen'}</button><details style="${klein};margin-top:.8rem"><summary style="cursor:pointer">Aus einer Datei einspielen</summary>${datei('up-paket','ZIP-Datei auswählen','.zip,application/zip','upPaketeGewaehlt',false,true)}</details>`)
      :karte('Pakete einspielen','ti-package',`<div style="${klein};margin-top:.4rem">Eine ZIP-Datei genügt: Das Grundsystem bringt alle Module mit. Einzelne Module gehen auch.</div>${recht}${datei('up-paket',l.length?'Weitere auswählen':'Pakete auswählen','.zip,application/zip','upPaketeGewaehlt',!l.length,true)}`);
    if(UP.neuLaden&&!UP.schritte) body+=`<div class="info-box warn">Änderungen wirken nach dem Neuladen.</div><button class="go-btn" style="margin:0 0 1rem" onclick="upSeiteNeu()">Seite neu laden</button>`;
    const fk=UP.funktionen;
    body+=karte('Installiert','ti-apps',`<div style="height:.6rem"></div>${zeile('Grundsystem',E(upKurz(BUILD_VERSION)))}${!fk?`<div style="${klein}">Lade …</div>`:fk.length?gruppen(fk,x=>{ const fe=S.funktionsFehler?.[x.id], tut=UP.schaltet===x.id;
      return zeile(E(x.titel),'Version '+E(x.version)+(tut?', bitte warten …':x.an===false?', ausgeschaltet':''),`<span class="card-config-btn" role="button" tabindex="0" aria-label="${E(x.titel)} entfernen" title="Entfernen" onclick="upFunktionEntfernen('${E(x.id)}')"><i class="ti ti-trash" aria-hidden="true"></i></span>${schalter(x.an!==false,`upFunktionSchalten('${E(x.id)}',this.checked)`,x.titel,!!UP.schaltet)}`,fe?`<div class="info-box err" style="margin:.5rem 0 0">Nicht geladen: ${E(fe)}</div>`:''); },x=>(UP.angebote||[]).find(a=>a.id===x.id)?.gruppe||x.gruppe):`<div style="border-top:0.5px solid var(--br);padding:.8rem 0;${klein}">Noch keine Funktionen installiert.</div>`}`);
    const an=(UP.angebote||[]).filter(a=>(!a.da||a.neuer&&a.zuNeu)&&!l.some(p=>p.info.id===a.id)), ger={shutter:'Rollläden',thermostat:'Heizung',light:'Licht',switch:'Schalter',sensor:'Sensoren'};
    if(an.length) body+=karte('Weitere Module','ti-sparkles',`<div style="height:.6rem"></div>${an.filter(a=>(a.passt||a.neuer)&&!a.zuNeu).length>1?'<button class="go-btn" style="margin:0 0 .6rem" onclick="upAlleAngebote()">Alle auswählen</button>':''}${gruppen(an,a=>zeile(E(a.titel),a.zuNeu?`Braucht zuerst AutoDash v${E(a.braucht)}`:a.passt?E(a.text)+(a.groesse?` (${quGroesse(a.groesse)})`:''):'Braucht '+a.geraete.map(g=>ger[g]||g).join(' oder '),a.passt&&!a.zuNeu?`<button class="back-btn" style="width:auto;padding:0 14px;height:40px;margin:0" onclick="gaInstallieren('${E(a.id)}')">${a.neuer?'Aktualisieren':'Auswählen'}</button>`:''))}`);
    const f=UP.fhem;
    body+=karte('FHEM','ti-server-2',`${f&&!f.laeuft?`<div class="info-box ${f.fehler?'err':f.aktuell&&!f.anzahl?'ok':'warn'}" style="margin:.7rem 0 0">${f.fehler?'Prüfung fehlgeschlagen':f.anzahl?`${upAnzahl(f.anzahl)} ${f.anzahl===1?'kann':'können'} aktualisiert werden`:'FHEM ist aktuell'}</div>${f.text?`<details style="${klein};margin-top:.4rem"><summary style="cursor:pointer">Meldung von FHEM</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:11.5px;max-height:220px;overflow-y:auto">${E(f.text)}</pre></details>`:''}`:''}
      <button class="back-btn" style="margin-top:.8rem" ${f?.laeuft?'disabled':''} onclick="upFhemPruefen()">${f?.laeuft?'Prüfe …':'Nach Updates suchen'}</button>${f?.anzahl?'<button class="go-btn" style="margin:.5rem 0 0" onclick="upNurFhem()">FHEM aktualisieren</button>':''}`);
    body+=karte('fhem.cfg','ti-file-text',`<div style="${klein};margin-top:.4rem">Vor dem Ersetzen siehst du, welche Geräte verschwinden oder dazukommen.</div>${datei('up-cfg','Neue fhem.cfg auswählen','.cfg,.txt,text/plain','upCfgGewaehlt')}`);
    const s=UP.sich;
    if(s&&(s.a.length||s.c.length)) body+=karte('Sicherungen','ti-history',[...s.a.map((n,i)=>[`Grundsystem ${n.split('_').pop()}`,n,`upZurueckAutodash(${i})`]),...s.c.map((n,i)=>['fhem.cfg',n.replace(/^.*sicherung-/,''),`upZurueckCfg(${i})`])].map(([t,n,a])=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;border-top:0.5px solid var(--br);padding:.6rem 0;margin-top:.3rem"><div style="min-width:0"><div style="font-size:14px">${E(t)}</div><div style="font-size:12px;color:var(--t2)">${E(n.replace(/^(\d{4}-\d\d-\d\d)_(\d\d)(\d\d)\d\d.*/,'$1, $2:$3 Uhr'))}</div></div><button class="back-btn" style="width:auto;padding:.5rem .8rem" onclick="${a}">Zurückholen</button></div>`).join(''));
  }
  app.innerHTML=`<div class="dash-header" style="padding-bottom:.5rem"><div><h1 style="font-size:20px">Updates</h1><div class="sub">Grundsystem, Module und FHEM</div></div>
    ${UP.laeuft?'':`<div class="icon-btn" onclick="goScreen('admin')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>`}</div><div class="room-editor">${body}</div>`;
}
function upNeuPruefen(){ UP.ordner=null; UP.geladen=false; renderUpdatesScreen(); }

FHEM.registerScreen({id:'updates',render:renderUpdatesScreen});
// Auf der Startseite einmal auf neue Versionen und passende Module hinweisen
const UH={l:null,g:null}, upKenn=a=>a.id+'@'+a.version;
const upSchon=()=>{ try{ return JSON.parse(localStorage.getItem('autodash_gesehen')||'[]'); }catch{ return []; } };
function upGesehen(l){ try{ localStorage.setItem('autodash_gesehen',JSON.stringify([...new Set([...upSchon(),...l.map(upKenn)])].slice(-80))); }catch{} UH.l=[]; UH.g=null; }
function upHinweisWeg(){ upGesehen([...(UH.l||[]),...(UH.g?[{id:'grundsystem',version:UH.g.version}]:[])]); }
FHEM.on('start.hinweis',()=>{
  if(!S.adminMode) return;
  if(!UH.l){ UH.l=[]; gaAngebote().then(l=>{ const s=upSchon(), g=quNeuesGrundsystem(QU.katalog); UH.g=g&&!s.includes('grundsystem@'+g.version)?g:null; UH.l=l.filter(a=>(a.neuer||!a.da&&a.passt&&!a.nurAufWunsch)&&!a.zuNeu&&!s.includes(upKenn(a))&&!(a.da?false:gaAbgelehnt().includes(a.id))); if((UH.l.length||UH.g)&&S.screen==='dash') renderDash(); }); return; }
  const n=UH.l.filter(a=>a.neuer).length, m=UH.l.length-n; if(!UH.l.length&&!UH.g) return;
  const T=[n?`${n} ${n===1?'Modul hat':'Module haben'} ein Update`:'',m?`${m} ${m===1?'Modul passt':'Module passen'} zu deinem Haus`:''].filter(Boolean).join(', ');
  return `<div class="ga-hinweis"><div><b>${UH.g?`AutoDash ${escapeHtml(UH.g.version)} ist da`:n?'Neue Versionen':'Mehr für dein Haus'}</b><span>${UH.g&&!T?escapeHtml(UH.g.hinweise?.[0]||'Neue Version')+'.':T+'.'}</span></div>
    <div class="ga-reihe"><button class="ga-hell" onclick="upHinweisWeg();goScreen('updates')">Ansehen</button><button class="ga-leer" onclick="upHinweisWeg();renderDash()">Später</button></div></div>`;
});

Object.assign(window,{UP,upPaketLesen,upFunktionenSchreiben});
[upHolen,upAktualisieren,upSuchen,upUnzip,upBeilagen,upAlleAngebote,upHinweisWeg,upOrdner,upCfgSichern,upPaketeGewaehlt,upFunktionSchalten,upFunktionEntfernen,upCfgGewaehlt,upEinspielen,upFhemPruefen,upNurFhem,upZurueckAutodash,upZurueckCfg,upWahl,upVerwerfen,upSeiteNeu,upNeuPruefen,renderUpdatesScreen].forEach(fn=>{ window[fn.name]=fn; });

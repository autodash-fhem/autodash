// Woher kommen Module und neue Versionen? quelle.json nennt die Adresse eines öffentlichen
// Ordners; dort liegt katalog.json mit allen verfügbaren Paketen. Beim Bauen auf GitHub wird die
// Adresse eingesetzt. Ist sie leer oder gerade nicht erreichbar, gelten die Pakete, die dem
// Grundsystem beiliegen (Ordner angebote, falls vorhanden).
//   katalog.json: {format:1, grundsystem:{version,titel,datei,groesse,hinweise}, module:[{id,titel,
//     version,text,geraete,braucht,brauchtModule,datei,groesse}]}
// Geladen wird nur, was jemand antippt. Übertragen wird nichts über das Haus.
const QU={basis:null,katalog:null,zeit:0,fehler:''}, QU_ALT=6*3600e3;
const quDatei=/^[\w][\w.-]*\.zip$/;
async function quBasis(){
  if(QU.basis!==null) return QU.basis;
  try{ const r=await fetch('quelle.json?v='+encodeURIComponent(BUILD_VERSION),{cache:'no-store'}), b=r.ok?(await r.json()).basis:''; QU.basis=/^https?:\/\/\S+\/$/.test(b||'')?b:''; }catch{ QU.basis=''; }
  return QU.basis;
}
function quPruefen(k){
  if(k?.format!==1||!Array.isArray(k.module)) throw new Error('Der Katalog passt nicht zu dieser Version von AutoDash');
  k.module=k.module.filter(m=>/^[a-z][a-z0-9-]{1,30}$/.test(m.id||'')&&m.titel&&m.version&&quDatei.test(m.datei||'')&&Array.isArray(m.geraete));
  if(k.grundsystem&&!(quDatei.test(k.grundsystem.datei||'')&&/^v\d+$/.test(k.grundsystem.version||''))) k.grundsystem=null;
  return k;
}
async function quHolen(url,ms=20000){
  const a=new AbortController(), t=setTimeout(()=>a.abort(),ms);
  try{ const r=await fetch(url,{signal:a.signal,cache:'no-store'}); if(!r.ok) throw new Error('HTTP '+r.status); return await r.blob(); }
  catch(e){ throw new Error(e.name==='AbortError'?'Zeitüberschreitung':/^HTTP/.test(e.message)?e.message:'keine Verbindung zum Internet'); }
  finally{ clearTimeout(t); }
}
// neu=true fragt sofort nach, sonst höchstens alle sechs Stunden
async function quKatalog(neu){
  const b=await quBasis(); if(!b) return null;
  if(!QU.katalog) try{ const x=JSON.parse(localStorage.getItem('autodash_katalog')||'null'); if(x?.b===b){ QU.katalog=quPruefen(x.k); QU.zeit=x.z; } }catch{}
  if(QU.katalog&&!neu&&Date.now()-QU.zeit<QU_ALT) return QU.katalog;
  try{ const k=quPruefen(JSON.parse(await (await quHolen(b+'katalog.json?t='+Math.floor(Date.now()/60000))).text())); QU.katalog=k; QU.zeit=Date.now(); QU.fehler=''; try{ localStorage.setItem('autodash_katalog',JSON.stringify({b,k,z:QU.zeit})); }catch{} }
  catch(e){ QU.fehler=e.message; QU.zeit=Date.now()-QU_ALT+600e3; } // in zehn Minuten wieder versuchen
  return QU.katalog;
}
// Ein Paket holen; art ist die Kennung eines Moduls oder "grundsystem"
async function quPaket(art){
  const eintrag=k=>art==='grundsystem'?k?.grundsystem:k?.module.find(m=>m.id===art);
  let k=await quKatalog(), e=eintrag(k);
  if(!e){
    if(art==='grundsystem') throw new Error('Keine neue Version gefunden');
    const m=(await quBeilage()).find(x=>x.id===art); if(!m) throw new Error('Das Modul ist gerade nicht erreichbar'+(QU.fehler?': '+QU.fehler:''));
    return new File([await quHolen('angebote/'+m.datei)],m.datei);
  }
  let b; try{ b=await quHolen(QU.basis+e.datei,120000); }
  catch(f){ if(f.message!=='HTTP 404') throw new Error(`„${e.titel}“ ließ sich nicht laden: ${f.message}`); k=await quKatalog(true); e=eintrag(k); if(!e) throw new Error('Das Modul gibt es nicht mehr'); b=await quHolen(QU.basis+e.datei,120000); } // inzwischen gibt es eine neuere Fassung
  if(e.groesse&&b.size!==e.groesse) throw new Error(`„${e.titel}“ kam unvollständig an. Versuch es noch einmal.`);
  return new File([b],e.datei);
}
async function quBeilage(){
  try{ const r=await fetch('angebote/index.json?v='+encodeURIComponent(BUILD_VERSION),{cache:'no-store'}); return r.ok?await r.json():[]; }catch{ return []; }
}
// Neuere Fassung des Grundsystems, sonst null
const quNeuesGrundsystem=k=>k?.grundsystem&&+k.grundsystem.version.slice(1)>FHEM.grundsystem?k.grundsystem:null;
const quGroesse=n=>!n?'':n<1e6?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1).replace('.',',')+' MB';
// Module nach Art ordnen: [[Art, [Modul, …]], …]. Die Art steht als "gruppe" in paket.json; hier steht nur die Reihenfolge
// Erst, was sofort geht (2), dann, was andere Module braucht (1), zuletzt, was hier nichts nützt (0)
const quGeht=a=>a.da?2:a.zuNeu||a.passt===false?0:a.fehlt?.length?1:2;
const QU_ARTEN=['Heizung','Automatik','Geräte verbinden','Information','System','Beispiele'], QU_REST='Weitere';
function quNachArt(l,art=m=>m.gruppe){
  const o={}, nr=a=>a===QU_REST?99:QU_ARTEN.includes(a)?QU_ARTEN.indexOf(a):50;
  l.forEach(m=>(o[art(m)||QU_REST]??=[]).push(m));
  return Object.entries(o).sort(([a],[b])=>nr(a)-nr(b)||a.localeCompare(b,'de')).map(([a,x])=>[a,x.sort((p,q)=>quGeht(q)-quGeht(p)||p.titel.localeCompare(q.titel,'de'))]);
}
Object.assign(window,{quNachArt,quGeht,QU,quKatalog,quPaket,quBeilage,quNeuesGrundsystem,quGroesse});

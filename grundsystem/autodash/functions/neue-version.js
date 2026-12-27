// ── Neue Version bemerken ────────────────────────────────
// Handy und Wandtablet lassen AutoDash oft tagelang offen und merken von einem Update nichts.
// Alle drei Minuten, und jedes Mal wenn die App wieder nach vorn kommt, wird nachgesehen, ob auf
// dem Server eine andere Version oder andere Funktionen liegen. Gilt das bei zwei Blicken
// hintereinander (sonst läuft das Einspielen vielleicht noch), dann:
//   - lädt die App von selbst neu, wenn gerade niemand etwas tut und nichts verloren gehen kann,
//   - sonst erscheint unten ein Knopf.
const NV={da:null,kandidat:'',weg:'',laeuft:false,zuletzt:Date.now(),hintenSeit:0};
const NV_RUHIG=['dash','settings','automatik','wetter','verlauf'];
const nvFunktionen=l=>JSON.stringify((l||[]).filter(f=>f.an!==false).map(f=>[f.id,f.version,f.stand||'']));
async function nvServer(){
  const h=await fetch('index.html?t='+Date.now(),{cache:'no-store'}); if(!h.ok) throw new Error('HTTP '+h.status);
  const v=/core\.js\?v=([\w.-]+)/.exec(await h.text())?.[1]; if(!v) throw new Error('keine Versionsangabe'); // z. B. die Anmeldeseite von unterwegs
  return v+' '+nvFunktionen(await readFunktionen());
}
const nvHier=()=>BUILD_VERSION+' '+nvFunktionen(S.funktionsListe);
// Offenes Fenster, Eingabefeld oder eine Seite, auf der man etwas bearbeitet: nicht stören
const nvFrei=()=>NV_RUHIG.includes(S.screen)&&!document.querySelector('[id$="-overlay"],dialog[open]')&&!/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'');
async function nvPruefen(){
  if(NV.laeuft||S.screen==='loading'||S.screen==='setup'||!S.funktionsListe) return; NV.laeuft=true;
  try{
    const s=await nvServer();
    if(s===nvHier()){ NV.da=null; NV.kandidat=''; }
    else if(NV.kandidat===s) NV.da=s;
    else{ NV.kandidat=s; setTimeout(nvPruefen,20000); }
  }catch(e){ /* Server gerade nicht erreichbar: beim nächsten Mal */ }
  NV.laeuft=false; nvHandeln();
}
function nvHandeln(){
  let versucht=''; try{ versucht=sessionStorage.getItem('autodash_neu_geladen'); }catch{}
  // Je Version nur ein selbsttätiger Versuch, damit nie eine Endlosschleife entsteht
  if(NV.da&&NV.da!==versucht&&nvFrei()&&(document.hidden||Date.now()-NV.zuletzt>60000)){ nvNeuLaden(); return; }
  let k=document.getElementById('nv-knopf'); const zeigen=NV.da&&NV.da!==NV.weg&&S.screen!=='updates';
  if(!zeigen){ k?.remove(); return; } if(k) return;
  k=document.createElement('div'); k.id='nv-knopf'; k.setAttribute('role','status'); const v=NV.da.split(' ')[0].match(/v\d+$/)?.[0], neu=v&&!BUILD_VERSION.endsWith('-'+v);
  k.innerHTML=`${bIcon('ti-refresh')}<span>${neu?`AutoDash ${v} ist da`:'Neue Funktionen sind da'}</span><button onclick="nvNeuLaden()">Neu laden</button><button class="zu" aria-label="Später" onclick="NV.weg=NV.da;nvHandeln()">${bIcon('ti-x')}</button>`; document.body.appendChild(k);
}
// Erst die Startdatei frisch holen, sonst käme bei manchen Browsern noch einmal die alte
async function nvNeuLaden(){
  try{ sessionStorage.setItem('autodash_neu_geladen',NV.da||''); }catch{}
  try{ await Promise.race([fetch(location.href.split('#')[0],{cache:'reload'}),new Promise(r=>setTimeout(r,3000))]); }catch{}
  location.reload();
}
for(const e of ['pointerdown','keydown','wheel','touchmove']) addEventListener(e,()=>{ NV.zuletzt=Date.now(); },{passive:true,capture:true});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){ NV.hintenSeit=Date.now(); return; }
  if(Date.now()-NV.hintenSeit>60000){ NV.zuletzt=0; nvPruefen().then(()=>{ if(NV.kandidat&&!NV.da) setTimeout(nvPruefen,2500); }); }
});
setInterval(()=>{ if(!document.hidden) nvPruefen(); },180000);
setInterval(()=>{ if(NV.da&&!document.hidden) nvHandeln(); },5000);
// Nach dem Neuladen kurz sagen, dass es die neue ist
setTimeout(()=>{ const v=BUILD_VERSION.match(/v\d+$/)?.[0]||''; try{ const alt=localStorage.getItem('autodash_version'); localStorage.setItem('autodash_version',v); if(alt&&alt!==v) showToast(`AutoDash ist jetzt auf ${v}`); }catch{} },4000);

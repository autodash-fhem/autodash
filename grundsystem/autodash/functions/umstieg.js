// ── Umstieg auf Module ───────────────────────────────────
// Bis v108 steckten Zeitpläne, Regeln, Geräte-Assistenten und anderes im Grundsystem. Seitdem sind
// es Module. Wer AutoDash schon eingerichtet hatte, soll davon nichts merken: Beim ersten Start holt
// AutoDash nach, was vorher dabei war und zum Haus passt. Im Katalog steht das am Modul:
//   bisher:{bis:108, wenn:'Muster'}   Muster passt auf "Name:Typ" eines FHEM-Eintrags oder auf
//                                     "AutoDash_Config <Reading>", leer = immer
// Das Reading "basis" an AutoDash_Config merkt sich, für welche Fassung das erledigt ist.
const UB_STAND=109, UB={laeuft:false,fehler:'',text:'',spaeter:false};
async function ubErledigt(){ await ensureConfigDevice(); await gaOk(`setreading ${CFG_DEVICE} basis ${UB_STAND}`); await fhemPost('save'); }
// Neue Installation: Es gibt nichts nachzuholen, Module werden vorgeschlagen
const ubNeu=()=>ubErledigt().catch(e=>console.warn('Umstieg:',e));
function ubAnzeige(){
  let k=$('ub-lauf'); if(!UB.laeuft){ k?.remove(); return; }
  if(!k){ k=document.createElement('div'); k.id='ub-lauf'; k.className='nv-band'; k.setAttribute('role','status'); document.body.appendChild(k); }
  k.innerHTML=`${bIcon('ti-refresh')}<span>AutoDash richtet deine Module ein. ${escapeHtml(UB.text)}</span>`;
}
async function ubAuswahl(kat,liste,r){
  const da=(await gaPerl('{join("\\n",map{$_.":".$defs{$_}{TYPE}} grep{!$defs{$_}{TEMPORARY}&&$defs{$_}{TYPE}} sort keys %defs)}')).split('\n').concat(Object.keys(r).map(x=>CFG_DEVICE+' '+x));
  const weg=new Set(), nimm=id=>{ const m=kat.find(x=>x.id===id); if(!m) throw new Error(`Das Modul „${id}“ fehlt im Katalog`); if(weg.has(id)) return; weg.add(id); (m.brauchtModule||[]).filter(x=>!liste.some(f=>f.id===x)).forEach(nimm); };
  for(const m of kat){
    const f=liste.find(x=>x.id===m.id);
    if(f?Number(m.version)>Number(f.version):m.bisher&&(!m.bisher.wenn||da.some(x=>new RegExp(m.bisher.wenn).test(x)))) nimm(m.id);
  }
  return [...weg];
}
async function ubLauf(){
  if(UB.laeuft||!S.selectedIds.size||!S.fhemUrl) return;
  // Über eine langsame Verbindung ist AutoDash hier noch nicht fertig geladen
  if(!window.UP||!S.pollTimer){ clearTimeout(UB.warten); UB.warten=setTimeout(ubNochmal,3000); return; }
  if(UP.laeuft) return;
  const r=(await fhemJson('jsonlist2 '+CFG_DEVICE)).Results?.[0]?.Readings; if(!r) return;
  if(+r.basis?.Value>=UB_STAND){ if(UB.fehler){ UB.fehler=''; if(S.screen==='dash') renderDash(); } return; }
  // Nur ein Gerät arbeitet; die übrigen bekommen das Ergebnis über neue-version.js mit
  if(await gaPerl('{ my $d=time()-($data{AutoDashBasis}||0); $data{AutoDashBasis}=time() if($d>180); $d>180?"ja":"" }')!=='ja') return;
  UB.laeuft=true; UB.fehler=''; UB.text=''; ubAnzeige(); if(S.screen==='dash') renderDash(); let fertig=false;
  try{
    UP.ordner=await upOrdner(); if(UP.ordner.fehlt) throw new Error('Der Ordner von AutoDash wurde auf dem Server nicht gefunden.'); if(UP.ordner.gesperrt) throw new Error('FHEM darf nicht in den Ordner von AutoDash schreiben.');
    const k=await quKatalog(true), kat=k?k.module:await quBeilage(); if(!kat.length) throw new Error(QU.fehler?'Die Module sind nicht erreichbar, '+QU.fehler+'.':'Es sind keine Module verfügbar.');
    // Ein älterer Katalog kennt die neuen Module noch nicht
    if(!kat.some(m=>m.bisher)) throw new Error('Die Module sind noch nicht veröffentlicht. Das dauert nach einem Update manchmal einige Minuten.');
    const liste=await readFunktionen(), ids=await ubAuswahl(kat,liste,r); UP.funktionen=liste;
    if(ids.length){
      const p=[]; for(const id of ids){ UB.text=`Geladen: ${p.length} von ${ids.length}.`; ubAnzeige(); p.push(await upPaketLesen(await quPaket(id))); }
      const zuNeu=p.find(x=>x.info.braucht>FHEM.grundsystem); if(zuNeu) throw new Error(`„${zuNeu.titel}“ braucht AutoDash v${zuNeu.info.braucht}.`);
      // Alles in einem Schritt: entweder sind danach alle Module da oder keins
      await upFunktionenSchreiben(p,x=>{ UB.text=x+'.'; ubAnzeige(); });
    }
    await ubErledigt(); fertig=ids.length>0;
  }catch(e){ UB.fehler=e.message.replace(/[.\s]*$/,'.'); console.warn('Umstieg:',e); await gaPerl('{$data{AutoDashBasis}=0;""}').catch(()=>{}); }
  UB.laeuft=false; ubAnzeige();
  if(fertig){ if(nvFrei()) nvNeuLaden(); else nvPruefen(); } else if(S.screen==='dash') renderDash();
}
const ubNochmal=()=>ubLauf().catch(e=>{ console.warn('Umstieg:',e); clearTimeout(UB.warten); UB.warten=setTimeout(ubNochmal,60000); }); // FHEM war nicht erreichbar
FHEM.on('start.hinweis',()=>UB.fehler&&!UB.laeuft?`<div class="ga-hinweis"><div><b>Einige Bereiche fehlen noch</b><span>Zeitpläne, Regeln und andere Teile sind jetzt Module und ließen sich nicht laden. ${escapeHtml(UB.fehler)} Alles, was in FHEM eingerichtet ist, läuft weiter.</span></div><div class="ga-reihe"><button class="ga-hell" onclick="ubNochmal()">Erneut versuchen</button></div></div>`:undefined);
setTimeout(ubNochmal,2500);
setInterval(()=>{ if(UB.fehler&&!document.hidden) ubNochmal(); },300000);

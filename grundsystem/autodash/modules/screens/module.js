// Screen-Modul: zwei Seiten rund um Module.
//   store   alles, was sich herunterladen lässt: Empfehlungen, Suche, nach Art geordnet, Aktualisieren
//   module  was hier installiert ist: öffnen, ein- und ausschalten, entfernen
// Beide öffnen dieselbe Einzelseite je Modul (MO.id).
// Die Angaben kommen aus dem Katalog (functions/quelle.js), das Einspielen aus updates.js.
const E=escapeHtml, MO={l:null,holt:false,art:'',q:'',id:'',laedt:'',text:'',fehler:'',oben:0,wo:'',sprung:false,sucht:false};
const moHier=()=>S.screen==='module'||S.screen==='store';
const MO_GER={shutter:'Rollläden',thermostat:'Heizung',light:'Licht',switch:'Schalter',sensor:'Sensoren'};
const moTitel=id=>MO.l.find(x=>x.id===id)?.titel||id, moGer=a=>a.geraete.map(g=>MO_GER[g]||g).join(' oder ');
// Warum geht es noch nicht? [Symbol, Text] oder null
const moHuerde=a=>a.da?null:a.zuNeu?['ti-lock',`Braucht zuerst AutoDash v${a.braucht}`]:!a.passt?['ti-lock',`Braucht ${moGer(a)}, das hast du noch nicht`]:a.fehlt?.length?['ti-link',`Braucht noch: ${a.fehlt.map(moTitel).join(', ')}`]:null;
const moStand=a=>(UP.funktionen||[]).find(f=>f.id===a.id);
async function moHolen(neu){
  if(MO.holt) return; MO.holt=true;
  try{
    UP.funktionen=await readFunktionen(); const l=await gaAngebote(neu); UP.angebote=l;
    // Auch zeigen, was installiert ist, aber nicht (mehr) im Katalog steht
    MO.l=[...l,...UP.funktionen.filter(f=>!l.some(a=>a.id===f.id)).map(f=>({...f,text:'',geraete:[],da:true,passt:true,fremd:true}))];
  }catch(e){ MO.fehler=e.message; MO.l=MO.l||[]; }
  MO.holt=false; if(moHier()&&document.activeElement?.id!=='mo-suche') renderModule();
  if(!UP.ordner) try{ UP.ordner=await upOrdner(); if(moHier()&&(UP.ordner.fehlt||UP.ordner.gesperrt)) renderModule(); }catch(e){ UP.ordner={fehlt:true,text:e.message}; }
}
const moKnopf=a=>{
  if(MO.laedt===a.id) return `<span class="mo-tun leer" role="status">Lädt …</span>`;
  const js=(f,t,k='')=>`<button class="mo-tun ${k}" ${MO.laedt?'disabled':''} aria-label="${E(a.titel)}: ${t}" onclick="event.stopPropagation();${f}('${E(a.id)}')">${t}</button>`;
  if(a.da) return a.neuer&&!a.zuNeu?js('moUpdate','Update','voll'):S.screen==='store'?'<span class="mo-tun leer">Installiert</span>':moStand(a)?.an===false?'<span class="mo-tun leer">Aus</span>':a.seite&&screenRegistry[a.seite]?js('moStarten','Öffnen'):`<span class="mo-tun leer">${bIcon('ti-check')}</span>`;
  return moHuerde(a)?js('moOeffnen','Ansehen'):js('moLaden','Laden','voll');
};
const moZeile=(a,warum)=>{ const h=moHuerde(a); return `<div class="mo-zeile${h?' zu':''}" onclick="moOeffnen('${E(a.id)}')">${bFleck(a.icon||'ti-puzzle',a.farbe||'grau')}<button class="mo-name" aria-label="${E(a.titel)}, Einzelheiten"><b>${E(a.titel)}</b><small>${E(warum===true?a.vorschlag:a.text||'')}</small>${h?`<em class="mo-huerde">${bIcon(h[0])}${E(h[1])}</em>`:''}</button>${moKnopf(a)}</div>`; };
const moVorschlaege=()=>MO.l.filter(a=>a.vorschlag&&!a.zuNeu);
const moAlleVorschlaege=()=>moLaden(moVorschlaege().map(a=>a.id));
const moKarte=(x,vor)=>`<div class="b-karte mo-karte">${x.map(a=>moZeile(a,vor)).join('')}</div>`;
const moGruppen=l=>quNachArt(l).map(([t,x])=>bUeber(E(t))+moKarte(x)).join('');
// Store: erst Empfehlungen, dann alles andere; was schon da ist, steht am Ende seiner Gruppe
function moListe(){
  const q=MO.q.trim().toLowerCase(), l=MO.l.filter(a=>!a.fremd&&(!MO.art||(a.gruppe||'Weitere')===MO.art)&&(!q||[a.titel,a.text,a.gruppe,...(a.kann||[]),...(a.suche||[]).map(x=>x.s+' '+x.t)].join(' ').toLowerCase().includes(q)));
  if(!l.length) return `<p class="ga-text">${MO.l.some(a=>!a.fremd)?q?`Nichts gefunden zu „${E(MO.q)}“.`:'Hier ist noch nichts.':'Der Store ist gerade nicht erreichbar.'}</p>`;
  const vor=!q&&!MO.art?moVorschlaege():[];
  return (vor.length?bUeber('Für dein Haus empfohlen')+moKarte(vor,true)+(vor.length>1?`<button class="btn-primary" ${MO.laedt?'disabled':''} onclick="moAlleVorschlaege()">${MO.laedt==='*'?E(MO.text):`Alle ${vor.length} laden`}</button>`:''):'')
    +quNachArt(l.filter(a=>!vor.includes(a))).map(([t,x])=>bUeber(E(t))+moKarte([...x.filter(a=>!a.da),...x.filter(a=>a.da)])).join('');
}
function moStore(){
  const arten=quNachArt(MO.l.filter(a=>!a.fremd)).map(([t])=>t), z=QU.zeit&&!QU.fehler?new Date(QU.zeit).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}):'';
  return `<div class="mo-stand"><span role="status">${MO.sucht?'Sieht nach …':QU.fehler?`Nicht erreichbar: ${E(QU.fehler)}. Du siehst den letzten bekannten Stand.`:z?`Stand ${z} Uhr`:''}</span><button class="mo-tun" ${MO.sucht||MO.laedt?'disabled':''} onclick="moFrisch()">${bIcon('ti-refresh')}Aktualisieren</button></div>
    <input id="mo-suche" class="ga-feld" type="search" placeholder="Store durchsuchen" aria-label="Store durchsuchen" value="${E(MO.q)}" oninput="moSuche(this.value)" autocomplete="off">
    <div class="mo-arten">${['',...arten].map(t=>`<button class="${t===MO.art?'an':''}" aria-pressed="${t===MO.art}" onclick="moArt('${E(t)}')">${E(t||'Alle')}</button>`).join('')}</div>
    <div id="mo-liste">${moListe()}</div>`;
}
function moMeine(neu){
  const l=MO.l.filter(a=>a.da), empf=moVorschlaege().length, wahl=MO.l.filter(a=>!a.da).length;
  return `<button class="b-breit" onclick="goScreen('store')">${bFleck('ti-download','regel')}<span><b>Store</b><small>${empf?`${viele(empf,'Modul','Module')} für dein Haus empfohlen`:wahl?`${viele(wahl,'weiteres Modul','weitere Module')} zum Herunterladen`:'Module herunterladen'}</small></span>${bIcon('ti-chevron-right')}</button>
    ${neu?`<button class="b-breit" onclick="moAlleUpdates()">${bFleck('ti-refresh','sensor')}<span><b>${viele(neu,'Update','Updates')}</b><small>In einem Schritt einspielen</small></span>${bIcon('ti-chevron-right')}</button>`:''}
    <div id="mo-liste">${l.length?moGruppen(l):'<p class="ga-text">Noch keine Module installiert. Im Store findest du alles, was sich dazuholen lässt.</p>'}</div>`;
}
const moAlleUpdates=()=>{ goScreen('updates'); scrollTo(0,0); };
// Katalog neu holen. leise=beim Öffnen des Stores, wenn der letzte Stand älter als zehn Minuten ist
async function moFrisch(leise){
  if(MO.sucht||leise&&Date.now()-QU.zeit<600000) return;
  const vorher=new Map((MO.l||[]).map(a=>[a.id,a.version])); MO.sucht=true; if(!leise) renderModule();
  while(MO.holt) await new Promise(r=>setTimeout(r,100));
  await moHolen(true); MO.sucht=false; GA.module=null; if(moHier()&&document.activeElement?.id!=='mo-suche') renderModule();
  if(leise) return; if(QU.fehler){ showToast('Der Store ist gerade nicht erreichbar',true); return; }
  const n=MO.l.filter(a=>!a.fremd&&vorher.get(a.id)!==a.version).length; showToast(n?`${viele(n,'Neuerung','Neuerungen')} im Store`:'Der Store ist aktuell');
}
function moSeite(a){
  const f=moStand(a), n=a.da?[]:(a.brauchtModule||[]).length||a.fehlt?.length?[...new Set([...(a.brauchtModule||[]),...a.fehlt])]:[], fuer=a.da?upGebraucht(a.id):[], fehler=S.funktionsFehler?.[a.id], an=f?.an!==false;
  const haupt=MO.laedt===a.id?`<div class="info-box" role="status">${E(MO.text||'Lädt …')}</div>`
    :!a.da?a.zuNeu?`<div class="info-box warn">Braucht zuerst AutoDash v${E(a.braucht)}.</div><button class="btn-primary" onclick="goScreen('updates')">Updates ansehen</button>`:`<button class="btn-primary" onclick="moLaden('${E(a.id)}')">${a.fehlt?.length?`Alle ${a.fehlt.length+1} zusammen laden`:`Laden${a.groesse?`, ${quGroesse(a.groesse)}`:''}`}</button>`
    :a.neuer&&!a.zuNeu?`<button class="btn-primary" onclick="moUpdate('${E(a.id)}')">Auf Version ${E(a.version)} aktualisieren</button>`
    :an&&a.seite&&screenRegistry[a.seite]?`<button class="btn-primary" onclick="moStarten('${E(a.id)}')">Öffnen</button>`:'';
  return `<div class="mo-kopf">${bFleck(a.icon||'ti-puzzle',a.farbe||'grau')}<span><b>${E(a.titel)}</b><small>${E([a.gruppe,'Version '+(f?.version||a.version)].filter(Boolean).join(', '))}</small></span></div>
    ${a.vorschlag?`<div class="info-box ok">Empfohlen: ${E(a.vorschlag)}</div>`:''}${haupt}${fehler?`<div class="info-box err">Nicht geladen: ${E(fehler)}</div>`:''}
    ${a.text?`<div class="b-karte"><p class="mo-text">${E(a.text)}.</p>${(a.kann||[]).length?`<ul class="mo-kann">${a.kann.map(x=>`<li>${bIcon('ti-check')}<span>${E(x)}</span></li>`).join('')}</ul>`:''}</div>`:''}
    ${n.length?`<div class="b-karte"><b>Braucht ${n.length===1?'dieses Modul':'diese Module'}</b><ul class="mo-kann">${n.map(id=>`<li>${bIcon(a.fehlt.includes(id)?'ti-link':'ti-check')}<span>${E(moTitel(id))}<small>${a.fehlt.includes(id)?(UP.funktionen||[]).some(f=>f.id===id)?'Ist ausgeschaltet, schalte es zuerst ein':'Fehlt noch, wird mitgeladen':'Ist schon da'}</small></span></li>`).join('')}</ul></div>`:''}
    ${!a.passt?`<div class="b-karte"><b>Noch kein passendes Gerät</b><p class="ga-text" style="margin:6px 0 0">Dieses Modul ist für ${E(moGer(a))} gedacht.</p></div>`:''}
    ${a.neu&&(a.neuer||a.da)?`<div class="b-karte"><b>Neu in Version ${E(a.version)}</b><p class="ga-text" style="margin:6px 0 0">${E(a.neu)}</p></div>`:''}
    ${a.da?`<div class="b-karte"><div class="b-zwei"><span><b>Eingeschaltet</b><small>${fuer.length?`Wird gebraucht von: ${E(fuer.join(', '))}`:'Aus heißt: Es ruht, deine Einstellungen bleiben'}</small></span>${UP.schaltet===a.id?'<small>Moment …</small>':bSchalter(an,a.titel+' eingeschaltet',`upFunktionSchalten('${E(a.id)}',this.checked)`)}</div></div>
      ${fuer.length?'':`<button class="b-text" style="color:var(--rot,#C0392B)" ${UP.schaltet?'disabled':''} onclick="upFunktionEntfernen('${E(a.id)}')">Modul entfernen</button>`}`:''}`;
}
function renderModule(){
  if(!moHier()) return;
  const store=S.screen==='store';
  if(MO.wo!==S.screen){ if(MO.wo&&!MO.sprung){ MO.id=''; MO.fehler=''; } MO.wo=S.screen; if(store) moFrisch(true); } MO.sprung=false;
  if(!MO.l&&!MO.holt) moHolen(); const a=MO.id&&MO.l?.find(x=>x.id===MO.id), o=UP.ordner;
  const sperre=o&&(o.fehlt||o.gesperrt)?`<div class="info-box warn">FHEM darf nicht in den Ordner von AutoDash schreiben, deshalb lässt sich nichts laden. <button class="b-text" onclick="goScreen('updates')">So behebst du es</button></div>`:'';
  const fehler=MO.fehler?`<div class="info-box err" role="alert">${E(MO.fehler)}</div>`:'', neu=(MO.l||[]).filter(x=>x.neuer&&!x.zuNeu).length+(quNeuesGrundsystem(QU.katalog)?1:0);
  let h;
  if(!MO.l) h='<p class="ga-text">Der Katalog wird geladen …</p>';
  else if(a) h=moSeite(a);
  else h=store?moStore():moMeine(neu);
  const n=(UP.funktionen||[]).length;
  app.innerHTML=bKopf(a?'Modul':store?'Store':'Module',a||!MO.l?'':store?'Module herunterladen':n?`${n} installiert`:'',{zurueck:a?'moZurueck()':"goScreen('settings')"})+`<div class="b-seite">${sperre}${fehler}${h}</div>`;
}
function moSuche(q){ MO.q=q; $('mo-liste').innerHTML=moListe(); }
function moArt(t){ MO.art=t; const x=document.querySelector('.mo-arten')?.scrollLeft||0; renderModule(); const k=document.querySelector('.mo-arten'); if(k) k.scrollLeft=x; }
function moOeffnen(id){ if(moHier()&&!MO.id) MO.oben=scrollY; MO.id=id; MO.fehler=''; if(moHier()) renderModule(); else{ MO.sprung=true; goScreen('store'); } scrollTo(0,0); }
function moZurueck(){ MO.id=''; MO.fehler=''; renderModule(); scrollTo(0,MO.oben); }
function moStarten(id){ const a=MO.l.find(x=>x.id===id); S.zurueckZu=''; if(a.seite==='geraete') gaZeige('start'); goScreen(a.seite); scrollTo(0,0); }
// Nach dem Neuladen wieder hier landen
function moNeuLaden(){ try{ sessionStorage.setItem('autodash_module',(S.screen==='store'?'store':'module')+':'+MO.id); }catch{} nvNeuLaden(); }
const moUpdate=async id=>{ goScreen('updates'); scrollTo(0,0); await upHolen([id]); };
async function moLaden(was){
  const viel=Array.isArray(was), wahl=viel?was:[was], a=viel&&wahl.length>1?{titel:wahl.map(moTitel).join(', ')}:MO.l.find(x=>x.id===wahl[0]); if(!a||MO.laedt) return;
  if(MO.l.some(x=>wahl.includes(x.id)&&x.mitGrund)){ goScreen('updates'); scrollTo(0,0); await upHolen(wahl); return; } // braucht ein neueres Grundsystem: geht nur zusammen
  const zeig=t=>{ MO.text=t; if(moHier()) renderModule(); }; MO.laedt=viel?'*':was; MO.fehler=''; zeig('Wird geholt …'); let neuLaden=false;
  try{
    if(!UP.ordner) UP.ordner=await upOrdner(); if(!upBereit()) throw new Error('FHEM darf nicht in den Ordner von AutoDash schreiben');
    UP.funktionen=await readFunktionen(); const ids=[], nimm=x=>{ if(ids.includes(x)||UP.funktionen.some(f=>f.id===x&&f.an!==false)) return; (MO.l.find(y=>y.id===x)?.brauchtModule||[]).forEach(nimm); ids.push(x); }; wahl.forEach(nimm);
    const aus=UP.funktionen.filter(f=>ids.includes(f.id)).map(f=>f.titel); if(aus.length) throw new Error(`Schalte zuerst ${aus.join(' und ')} wieder ein`);
    const p=[]; for(const x of ids) p.push(await upPaketLesen(await quPaket(x)));
    const zuNeu=p.find(x=>x.info.braucht>FHEM.grundsystem); if(zuNeu) throw new Error(`„${zuNeu.titel}“ braucht AutoDash v${zuNeu.info.braucht}`);
    await upFunktionenSchreiben(p,t=>zeig(`Wird eingespielt: ${t}`));
    // Neue Module laufen sofort. War eins in dieser Sitzung schon geladen, hilft nur ein Neustart der App
    if(ids.some(x=>FHEM.funktionen[x])) neuLaden=true;
    else{ for(const x of ids) await loadFunktion(UP.funktionen.find(f=>f.id===x)); S.funktionsListe=UP.funktionen; }
    showToast(viel&&wahl.length>1?`${wahl.length} Module sind da`:`${a.titel} ist da`);
  }catch(e){ MO.fehler=`„${a.titel}“ ließ sich nicht laden: ${e.message}`; }
  MO.laedt=''; if(neuLaden){ moNeuLaden(); return; }
  GA.module=null; await moHolen(); if(moHier()) renderModule();
}
// updates.js meldet, wenn sich beim Schalten oder Entfernen etwas getan hat
function moGeaendert(fertig){ if(!moHier()) return; if(fertig){ UP.neuLaden=false; if(!UP.funktionen.some(f=>f.id===MO.id)) MO.id=''; moNeuLaden(); } else renderModule(); }
const _moStart=setInterval(()=>{ if(['loading','setup'].includes(S.screen)) return; clearInterval(_moStart); let z=''; try{ z=sessionStorage.getItem('autodash_module')||''; sessionStorage.removeItem('autodash_module'); }catch{} if(z){ const [wo,id]=z.split(':'); MO.id=id||''; MO.sprung=true; goScreen(wo==='store'?'store':'module'); } },200);

const moStil=document.createElement('style'); moStil.textContent=`.mo-karte{padding:4px 16px}.mo-zeile{display:flex;align-items:center;gap:12px;padding:14px 0;cursor:pointer}.mo-zeile+.mo-zeile{border-top:1px solid var(--br)}.mo-name{flex:1;min-width:0;padding:0;border:0;background:none;color:var(--t1);font:inherit;text-align:left;cursor:pointer}.mo-name b,.mo-kopf b{display:block;font-size:15px;overflow-wrap:anywhere}.mo-name small,.mo-kopf small{display:block;color:var(--t2);font-size:13px;line-height:1.35;margin-top:2px}.mo-huerde{display:flex;gap:5px;margin-top:5px;font-style:normal;font-size:13px;line-height:1.35;font-weight:600;color:var(--t1)}.mo-huerde i{flex:none;font-size:16px;line-height:18px}.mo-zeile.zu>.b-fleck{opacity:.45}.mo-kann small{display:block;font-size:13px;color:var(--t2)}.mo-stand{display:flex;align-items:center;justify-content:space-between;gap:12px;color:var(--t2);font-size:14px}.mo-stand .mo-tun{gap:8px}.mo-stand i{font-size:18px}.mo-tun{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:72px;height:44px;padding:0 14px;box-sizing:border-box;border:0;border-radius:22px;background:var(--leise);color:var(--t1);font:inherit;font-size:14px;font-weight:600;cursor:pointer}.mo-tun.voll{background:var(--prim);color:var(--auf-prim)}.mo-tun.leer{background:none;color:var(--t2);font-weight:400;cursor:inherit}.mo-tun:disabled{opacity:.5}.mo-arten{display:flex;gap:8px;overflow-x:auto;margin:0 -20px;padding:2px 20px;scrollbar-width:none}.mo-arten::-webkit-scrollbar{display:none}.mo-arten button{flex:none;height:44px;padding:0 16px;border:0;border-radius:22px;background:var(--leise);color:var(--t1);font:inherit;font-size:14px;cursor:pointer}.mo-arten button.an{background:var(--prim);color:var(--auf-prim);font-weight:600}.mo-kopf{display:flex;align-items:center;gap:16px}.mo-kopf>.b-fleck{width:64px;height:64px;border-radius:20px;font-size:32px}.mo-kopf>.b-fleck i{font-size:32px}#mo-suche{margin:0}.mo-kopf b{font-size:21px}.mo-kopf small{font-size:14px}.mo-text{margin:0 0 4px;font-size:15px;line-height:1.45}.mo-kann{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:10px}.mo-kann li{display:flex;gap:10px;font-size:15px;line-height:1.4}.mo-kann i{flex:none;font-size:20px;line-height:21px;color:var(--a2)}#mo-liste{display:grid;gap:12px}`; document.head.appendChild(moStil);
FHEM.registerScreen({id:'module',render:renderModule});
FHEM.registerScreen({id:'store',render:renderModule});
Object.assign(window,{renderModule,moSuche,moArt,moOeffnen,moZurueck,moStarten,moUpdate,moAlleUpdates,moFrisch,moLaden,moAlleVorschlaege,moGeaendert,moHolen,MO});

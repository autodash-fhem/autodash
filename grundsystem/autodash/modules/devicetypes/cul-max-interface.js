// Geräteklasse für den CUL_MAX-Interface-Controller (TYPE=CUL_MAX) — die
// Funkbrücke zwischen einem CUL/nanoCUL-Stick und den eigentlichen MAX!-
// Thermostaten (die selbst TYPE=MAX haben und schon als Thermostat erkannt
// werden). Befehle gibt es auf der Geräteseite unter Technik.

// ── Sendekonto und Warteschlange ─────────────────────────
// Der Stick führt Buch über die Sendezeit: Je Sekunde kommt ein Punkt (10 ms) dazu, voll sind
// 900. Eine Nachricht kostet 1 s Wecksignal und den Inhalt, so rechnet auch 14_CUL_MAX.pm.
const CM={}, CM_LIEST=new Set();
const CM_VOLL=900, CM_KOSTEN=b=>b==='ConfigWeekProfile'?121:110;
const CM_NAME={SetTemperature:['Temperatur','Temperaturen'],ConfigWeekProfile:['Plantag','Plantage'],TimeInformation:['Uhrzeit','Uhrzeiten'],ConfigTemperatures:['Einstellung','Einstellungen'],ConfigValve:['Einstellung','Einstellungen']};
const cmKonto=c=>Math.max(c.punkte,Math.min(CM_VOLL,c.punkte+Math.floor((Date.now()-c.zeit)/1000)));
const cmDauer=s=>s<60?`${Math.max(1,Math.ceil(s))} Sekunden`:s<5400?`${Math.ceil(s/60)} Minuten`:`${(s/3600).toFixed(1).replace('.',',')} Stunden`;
function cmFunkHtml(n){
  const c=CM[n]; if(!c) return '<p class="hint" style="margin:.6rem 0">Sendekonto wird gelesen …</p>';
  if(c.fehler) return `<p class="ga-text gv-rot" style="margin:.6rem 0">${escapeHtml(c.fehler)}</p>`;
  const L=c.liste, kennt=c.punkte!==null, p=kennt?cmKonto(c):0, erste=L.length?CM_KOSTEN(L[0].b):110, alle=L.reduce((a,x)=>a+CM_KOSTEN(x.b),0), ziele={};
  L.forEach(x=>{ const z=ziele[x.z]??={}; z[x.b]=(z[x.b]||0)+1; });
  const konto=!kennt?'<p class="ga-text">Der Stick nennt gerade kein Sendekonto.</p>':`<div class="cm-zeile"><b>Sendekonto</b><b>${p} von ${Math.max(CM_VOLL,p)}</b></div>
    <div class="cm-balken" role="img" aria-label="Sendekonto ${p} von ${CM_VOLL}"><i style="width:${Math.min(100,p/CM_VOLL*100).toFixed(1)}%" class="${p<erste?'leer':''}"></i></div>
    <p class="cm-text">${p>=erste?`Reicht für ${Math.floor(p/110)===1?'eine Nachricht':Math.floor(p/110)+' Nachrichten'}.`:`Nächste Nachricht in ${cmDauer(erste-p)}.`}${p<CM_VOLL&&!L.length?` Voll in ${cmDauer(CM_VOLL-p)}.`:''}</p>`;
  const reihe=L.length?`<div class="cm-zeile"><b>Warteschlange</b><b>${L.length===1?'1 Nachricht':L.length+' Nachrichten'}</b></div>
    ${Object.entries(ziele).map(([z,b])=>`<div class="cm-ziel"><span>${escapeHtml(cmTitel(z))}</span><span>${Object.entries(b).map(([k,a])=>`${a} ${escapeHtml(CM_NAME[k]?.[a===1?0:1]||k)}`).join(', ')}</span></div>`).join('')}
    ${kennt&&alle>p?`<p class="cm-text">Alles gesendet in etwa ${cmDauer(alle-p)}, wenn jedes Ventil gleich antwortet.</p>`:''}`
    :'<div class="cm-zeile"><b>Warteschlange</b><b>leer</b></div>';
  return `<div class="cm-funk">${konto}${reihe}</div>`;
}
const cmTitel=z=>{ const d=S.allDevices.find(x=>x.Internals?.NAME===z); return d?.Attributes?.alias||z; };
async function cmLesen(n){
  if(CM_LIEST.has(n)) return; CM_LIEST.add(n);
  try{
    const d=S.allDevices.find(x=>x.Internals?.NAME===n), q=await fhemGet(`get ${n} showSendQueue`);
    const liste=q.split('\n').map(z=>z.split('|').map(x=>x.trim())).filter(z=>/^\d{4}-\d\d-\d\d /.test(z[0])&&z[2]).map(z=>({z:z[1],b:z[2]}));
    let io=(await fhemJson(`jsonlist2 ${n} IODev`).catch(()=>({}))).Results?.[0]?.Internals?.IODev||d?.Internals?.IODev||d?.Attributes?.IODev||'', punkte=null;
    if(io){ const m=/=>\s*(\d+)/.exec(await fhemGet(`get ${io} credit10ms`)); if(m) punkte=+m[1]; }
    CM[n]={liste,punkte,zeit:Date.now()};
  }catch(e){ CM[n]={fehler:'Sendekonto nicht lesbar: '+e.message,zeit:Date.now(),liste:[]}; }
  CM_LIEST.delete(n);
}
async function cmLeeren(n){
  if(!confirm('Alle wartenden Nachrichten verwerfen? Noch nicht gesendete Pläne und Temperaturen kommen dann nicht an. Das Sendekonto füllt sich dadurch nicht schneller.')) return;
  try{ await fhemPost(`set ${n} deleteSendQueue`); await cmLesen(n); cmMalen(); showToast('Warteschlange ist leer'); }catch(e){ showToast(e.message,true); }
}
const cmMalen=()=>document.querySelectorAll('[data-cmfunk]').forEach(x=>{ const h=cmFunkHtml(x.dataset.cmfunk); if(x._h!==h){ x._h=h; x.innerHTML=h; } });
window.cmLeeren=cmLeeren;
// Nur solange die Karte zu sehen ist: jede Sekunde weiterzählen, alle 10 Sekunden nachlesen
setInterval(()=>{
  if(document.hidden) return;
  document.querySelectorAll('[data-cmfunk]').forEach(x=>{ const n=x.dataset.cmfunk; if(!CM[n]||Date.now()-CM[n].zeit>10000) cmLesen(n).then(cmMalen); });
  cmMalen();
},1000);

FHEM.registerDeviceType({
  type: 'cul_max_interface',
  label: 'MAX!-Funkbrücke (CUL_MAX)',
  icon: 'ti-antenna',
  order: 81,
  match(hay) {
    return /^CUL_MAX(\s|$)/i.test(hay);
  },
  renderCard(dev, ctx) {
    const { name, alias, icon, st } = ctx;
    const stateVal = st.state || dev.Internals?.STATE || '–';
    const stateOk = /ok|connected/i.test(stateVal) && !/disconnect|error|fehler/i.test(stateVal);
    const packetsLost = st.packetsLost;

    return `<div class="dev-card">
      <div class="card-head">
        <div class="card-name">
          <i class="ti ${icon}" aria-hidden="true"></i>${alias}${aliasEditBtn(name)}
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          ${adminConfigBtn(name)}
          <div class="card-val" style="font-size:13px;color:${stateOk?'var(--a)':'#C0392B'}">${escapeHtml(stateVal)}</div>
        </div>
      </div>
      <div data-cmfunk="${escapeHtml(name)}">${cmFunkHtml(name)}</div>
      <p class="cm-text" style="margin:.8rem 0 0">MAX! darf nur 1 % der Zeit funken. Jede Nachricht kostet rund 110 Punkte, pro Sekunde kommt einer dazu. Ein voller Wochenplan sind 7 Nachrichten je Ventil.</p>
      <div class="cm-fuss">${packetsLost!==undefined?`<span>Verlorene Pakete insgesamt: ${escapeHtml(packetsLost)}</span>`:''}${S.adminMode?`<button class="gv-knopf" onclick="cmLeeren('${name}')">Warteschlange leeren</button>`:''}</div>
    </div>`;
  }
});

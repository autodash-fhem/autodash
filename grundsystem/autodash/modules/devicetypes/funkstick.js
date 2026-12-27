// Geräteklasse für die übrigen Funk-Sticks und Funkbrücken: EnOcean (TCM), SIGNALduino, Z-Wave,
// HomeMatic. CUL und CUL_MAX haben eigene Dateien. Reine Anzeige: Läuft der Stick, welche Geräte
// hängen daran, und wann kam zuletzt etwas an? Befehle gibt es auf der Geräteseite unter Technik.
const FS={}, FS_LIEST=new Set();
const FS_ART={TCM:['EnOcean','eno'],ZWDongle:['Z-Wave','zw'],SIGNALduino:['433 MHz',''],HMUARTLGW:['HomeMatic','hm'],HMLAN:['HomeMatic','hm']};
const fsStand=x=>/disconnect|closed|error|fehler|\?\?\?/i.test(x)?['Nicht verbunden',false]:/init|open|connected|active|^ok$/i.test(x)?['Verbunden',true]:[x||'Unbekannt',false];
function fsWann(t){
  if(!t) return 'Noch nichts empfangen'; const d=new Date(t.replace(' ','T')), m=(Date.now()-d)/60000;
  return m<1?'Gerade eben':m<60?`Vor ${Math.floor(m)} ${Math.floor(m)===1?'Minute':'Minuten'}`:d.toDateString()===new Date().toDateString()?`Heute, ${t.slice(11,16)} Uhr`:d.toLocaleDateString('de-DE',{day:'numeric',month:'short',year:m>5e5?'numeric':undefined})+`, ${t.slice(11,16)} Uhr`;
}
const fsTitel=n=>S.allDevices.find(x=>x.Internals?.NAME===n)?.Attributes?.alias||n;
function fsHtml(n){
  const c=FS[n]; if(!c) return '<p class="cm-text">Wird gelesen …</p>'; if(c.fehler) return `<p class="ga-text gv-rot">${escapeHtml(c.fehler)}</p>`;
  if(!c.liste.length) return '<p class="cm-text">Noch kein Gerät nutzt diesen Stick.</p>';
  const zeige=c.liste.slice(0,6);
  return `<div class="cm-zeile"><b>Zuletzt empfangen</b><b>${c.liste.length===1?'1 Gerät':c.liste.length+' Geräte'}</b></div>${zeige.map(x=>`<div class="cm-ziel"><span>${escapeHtml(fsTitel(x.n))}</span><span>${fsWann(x.t)}</span></div>`).join('')}${c.liste.length>6?`<p class="cm-text">und ${c.liste.length-6} weitere</p>`:''}`;
}
async function fsLesen(n){
  if(FS_LIEST.has(n)) return; FS_LIEST.add(n);
  try{
    const t=(await fhemPost(`{my $i="${n}";;join("|",map{$_."~".InternalVal($_,$i."_TIME","")} grep{my $x=$defs{$_}{IODev};;ref($x) eq "HASH"&&($x->{NAME}//"") eq $i} sort keys %defs)}`)).trim();
    FS[n]={zeit:Date.now(),liste:t.split('|').filter(x=>x.includes('~')).map(x=>{ const [g,z]=x.split('~'); return {n:g,t:z}; }).sort((a,b)=>b.t.localeCompare(a.t))};
  }catch(e){ FS[n]={fehler:'Nicht lesbar: '+e.message,zeit:Date.now(),liste:[]}; }
  FS_LIEST.delete(n);
}
const fsMalen=()=>document.querySelectorAll('[data-funkstick]').forEach(x=>{ const h=fsHtml(x.dataset.funkstick); if(x._h!==h){ x._h=h; x.innerHTML=h; } });
// Nur solange die Karte zu sehen ist
setInterval(()=>{ if(document.hidden) return; document.querySelectorAll('[data-funkstick]').forEach(x=>{ const n=x.dataset.funkstick; if(!FS[n]||Date.now()-FS[n].zeit>20000) fsLesen(n).then(fsMalen); }); },1000);
window.fsStand=fsStand;

FHEM.registerDeviceType({
  type: 'funkstick_interface',
  label: 'Funk-Sticks',
  icon: 'ti-antenna',
  order: 82,
  match(hay) {
    return /^(TCM|SIGNALduino|ZWDongle|HMUARTLGW|HMLAN)(\s|$)/i.test(hay);
  },
  renderCard(dev, ctx) {
    const { name, alias, icon, st } = ctx;
    const [text, ok] = fsStand(String(st.state || dev.Internals?.STATE || '')), [art, sys] = FS_ART[dev.Internals?.TYPE] || ['', ''];
    return `<div class="dev-card">
      <div class="card-head">
        <div class="card-name"><i class="ti ${icon}" aria-hidden="true"></i>${alias}${aliasEditBtn(name)}</div>
        <div style="display:flex;align-items:center;gap:6px">${adminConfigBtn(name)}<div class="card-val" style="font-size:14px;color:${ok ? 'var(--a)' : '#C0392B'}">${escapeHtml(text)}</div></div>
      </div>
      <p class="cm-text" style="margin:.35rem 0 .7rem">Funk-Stick für ${art}${ok ? '' : '. Prüf, ob er fest im USB-Anschluss steckt, und starte FHEM danach neu'}.</p>
      <div data-funkstick="${escapeHtml(name)}">${fsHtml(name)}</div>
      ${ok && sys && S.adminMode ? `<div class="cm-fuss"><button class="gv-knopf" onclick="goScreen('geraete');gaFunk('${sys}')">${art}-Gerät anlernen</button></div>` : ''}
    </div>`;
  }
});

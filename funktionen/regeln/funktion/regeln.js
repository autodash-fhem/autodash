// Screen-Modul: Regeln ("Wenn … nur wenn … dann …"). Baukasten für neue Regeln und
// Übersicht über alle vorhandenen. Die Übersetzung nach FHEM macht regeln-logik.js.
// Das Modell einer Regel steht als Attribut autodashRegel an der Regel selbst.
const RE={v:'liste',weg:[],n:'',m:null,titel:'',teil:null,suche:'',fehler:'',laden:''};
const E=escapeHtml;
const RG_EIGEN={test:n=>!FHEM.alle('regel.zeigen',n).length&&(/^(n\.)?(Push|DWD)\b/.test(n)||FHEM.alle('fest',n.replace(/^n\./,'')).some(x=>x===true||x instanceof RegExp&&x.test(n.replace(/^n\./,''))))}; // gehören anderen Funktionen
const rgLeer=()=>({v:1,wenn:[],nur:[],dann:[],sonst:[],pause:0});
const rgKopie=x=>JSON.parse(JSON.stringify(x));
const RG_KANN={wenn:[['geraet','Ein Gerät meldet etwas','Taster gedrückt, Fenster geöffnet, Lampe an'],['wert','Ein Wert ist erreicht','Wärmer als 25 °C, Fenster länger als 10 Minuten offen'],['uhr','Uhrzeit','Um 7:00 Uhr, an bestimmten Tagen'],['sonne','Sonnenaufgang oder -untergang','Auch mit Abstand davor oder danach'],['intervall','Regelmäßig','Alle 15 Minuten'],['doppelt','Zweimal hintereinander','Taster doppelt gedrückt'],['funkstille','Gerät bleibt stumm','Seit 6 Stunden keine Meldung'],['start','FHEM startet','Nach einem Neustart']],
  nur:[['geraet','Zustand eines Geräts','Nur wenn die Heizung aus ist'],['zeit','Uhrzeit','Nur zwischen 22 und 6 Uhr'],['tage','Wochentage','Nur am Wochenende'],['hell','Hell oder dunkel','Nach dem Sonnenstand']],
  dann:[['set','Gerät schalten','Licht an, Rollladen hoch, Heizung auf 20 °C'],['push','Nachricht aufs Handy','Über die App ntfy'],['warten','Warten','Danach geht es mit der nächsten Aktion weiter'],['befehl','FHEM-Befehl','Für alles andere']]};
RG_KANN.sonst=RG_KANN.dann;
const RG_MISCH=['geraet','uhr','sonne'];

// ── Speichern ────────────────────────────────────────────
function rgNeuerName(titel){
  const s=titel.replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/Ä/g,'Ae').replace(/Ö/g,'Oe').replace(/Ü/g,'Ue').replace(/ß/g,'ss').normalize('NFD').replace(/[^\w ]/g,'').trim().split(/\s+/).map(w=>w[0]?w[0].toUpperCase()+w.slice(1):'').join('').slice(0,40)||'Neu';
  let n='Regel.'+s,i=2; while(gvZeile(n)) n=`Regel.${s}_${i++}`; return n;
}
// Schreibt die Regel nach FHEM. Bleibt die Art gleich, wird sie geändert, sonst neu angelegt.
async function rgSchreiben(m,name,titel,ohneSave){
  await gvBestand(true); const da=name?gvZeile(name):undefined, n=name||rgNeuerName(titel), b=rlBau(m,n);
  if([...m.dann,...m.sonst].some(x=>x.k==='push')) await rgPushGeraete();
  await gvAttrErlauben(); const alt=da?(await gvSichern([n]))[0]:null;
  const helfer=n+'.Folge', hAlt=gvZeile(helfer);
  try{
    for(const h of b.hilf) await gvTu(hAlt?'CommandModify':'CommandDefine',hAlt?`${h.name} ${h.def}`:`${h.name} ${h.typ} ${h.def}`);
    if(da&&da.t===b.typ){ if(da.def!==b.def) await gvTu('CommandModify',`${n} ${b.def}`); }
    else{ if(da) await gvTu('CommandDelete',n); await gvTu('CommandDefine',`${n} ${b.typ} ${b.def}`);
      for(const [k,v] of Object.entries(da?.attr||{})) if(!RL_ATTR.includes(k)&&k!=='autodashRegel') try{ await gvTu('CommandAttr',`${n} ${k} ${v}`); }catch{} }
    for(const k of RL_ATTR){ if(b.attr[k]!==undefined) await gvTu('CommandAttr',`${n} ${k} ${b.attr[k]}`); else if(da?.t===b.typ&&da.attr[k]!==undefined) await gvTu('CommandDeleteAttr',`${n} ${k}`); }
    if(titel&&titel!==da?.attr.alias) await gvTu('CommandAttr',`${n} alias ${titel}`); if(!da) await gvTu('CommandAttr',`${n} room Regeln`);
    await gvTu('CommandAttr',`${n} autodashRegel ${JSON.stringify(m)}`);
    if(hAlt&&!b.hilf.length) await gvTu('CommandDelete',helfer);
  }catch(e){
    try{ if(await gvDa(n)) await gvTu('CommandDelete',n); if(b.hilf.length&&!hAlt) await gvTu('CommandDelete',helfer); if(alt) await gvAnlegen(alt,n); }catch{}
    await gvBestand(true); throw new Error('FHEM nimmt die Regel so nicht an: '+e.message);
  }
  if(!ohneSave) await fhemPost('save');
  await gvBestand(true); return n;
}
// Nachrichten gehen an einen Schalter in FHEM, der sie an ntfy weiterreicht
async function rgPushGeraete(){
  await gvBestand(); const da=n=>gvZeile(n), neu=[];
  for(const [n,a] of [['Benachrichtigungen','Push-Benachrichtigungen'],['Benachrichtigungen.Topic','ntfy-Themenname (Topic)'],[RL_PUSH,'Nachricht aus einer Regel']]) if(!da(n)){ await gvTu('CommandDefine',`${n} dummy`); await gvTu('CommandAttr',`${n} alias ${a}`); neu.push(n); }
  if(neu.includes('Benachrichtigungen')) await gvTu('CommandSet','Benachrichtigungen on');
  if(!da('n.Push.Nachricht')) await gvTu('CommandDefine','n.Push.Nachricht notify '+RL_PUSH+':.* {my $t=ReadingsVal("Benachrichtigungen.Topic","state","");if(ReadingsVal("Benachrichtigungen","state","off") eq "on" && $t ne ""){HttpUtils_NonblockingGet({url=>"https://ntfy.sh/".$t,method=>"POST",data=>$EVENT,header=>"Title: Zuhause",timeout=>10,callback=>sub{}});}}');
  if(RE.thema!==undefined&&RE.thema.trim()) await gvTu('CommandSet','Benachrichtigungen.Topic '+RE.thema.trim());
  if(neu.length) await gvNeuLaden();
}
const rgThema=()=>{ const s=S.allDevices.find(d=>d.Internals?.NAME==='Benachrichtigungen.Topic')?.Internals?.STATE||''; return /^(\?\?\?|defined)?$/.test(s)?'':s; };

// ── Seitenwechsel ────────────────────────────────────────
function rgZeige(v,extra){ if(S.screen!=='regeln'){ RE.von=S.screen; RE.weg=[]; } else RE.weg.push(RE.v); RE.v=v; RE.fehler=''; Object.assign(RE,extra||{}); if(S.screen!=='regeln') goScreen('regeln'); else renderRegeln(); scrollTo(0,0); }
function rgZurueck(){ RE.fehler=''; if(RE.weg.length){ RE.v=RE.weg.pop(); renderRegeln(); return; } if(RE.von==='verwaltung'){ RE.von=''; RE.v='liste'; goScreen('verwaltung'); return; } if(RE.v!=='liste'){ RE.v='liste'; renderRegeln(); return; } goScreen('settings'); }
async function rgLauf(text,fn){ RE.laden=text; RE.fehler=''; renderRegeln(); try{ await fn(); }catch(e){ RE.fehler=e.message; } RE.laden=''; if(S.screen==='regeln') renderRegeln(); if(RE.fehler) scrollTo(0,0); }
function rgOeffnen(n){ rgZeige('regel',{n}); }
function rgNeu(g){ const d=g&&gvDev(g), m=rgLeer(); rgZeige('bau',{n:'',m,titel:'',geaendert:false}); if(d) RE.start=g; else RE.start=''; }
function renderRegeln(){
  if(S.screen!=='regeln') return;
  if(!GV.bestand){ gvBestand().then(renderRegeln).catch(e=>{ RE.fehler=e.message; GV.bestand=[]; renderRegeln(); }); }
  const [h,sub,inhalt]=GV.bestand?({liste:rgListeHtml,regel:rgRegelHtml,bau:rgBauHtml,art:rgArtHtml,teil:rgTeilHtml,geraet:rgGeraetHtml,code:rgCodeHtml}[RE.v])():['Regeln','','<p class="ga-text">Regeln werden gelesen …</p>'];
  app.innerHTML=`<div class="dash-header" style="padding-bottom:.5rem"><div><h1 style="font-size:20px">${E(h)}</h1>${sub?`<div class="sub">${E(sub)}</div>`:''}</div><div class="gv-oben">${RE.v==='liste'?'<button class="icon-btn" aria-label="Neue Regel" onclick="rgNeu()"><i class="ti ti-plus" aria-hidden="true"></i></button>':''}<button class="icon-btn" aria-label="Zurück" onclick="rgZurueck()"><i class="ti ti-arrow-left" aria-hidden="true"></i></button></div></div>
  <div class="room-editor ga gv">${RE.laden?`<div class="info-box ok" role="status">${E(RE.laden)}</div>`:''}${RE.fehler?`<div class="info-box err" role="alert">${E(RE.fehler)}</div>`:''}<fieldset ${RE.laden?'disabled':''}>${inhalt}</fieldset></div>`;
}

// ── Liste und einzelne Regel ─────────────────────────────
const rgAlle=()=>GV.bestand.filter(x=>RL_TYPEN.test(x.t)&&!/\.Folge$/.test(x.n));
const rgTitel=x=>x.attr.alias||x.n;
function rgSatz(x){ const t=rlText(x.t,x.def,x.attr,x.n); return t?`Wenn ${t.wenn.join(' oder ')}: ${t.dann.map(a=>a.t).join(', ')}`:'Enthält eigenen Code'; }
function rgListeHtml(){
  return ['Regeln','Was von selbst passiert',`<button class="go-btn" onclick="rgNeu()">Neue Regel</button>
    <input class="ga-feld" type="search" aria-label="Regeln suchen" placeholder="Name oder Gerät" value="${E(RE.suche)}" oninput="RE.suche=this.value;$('rg-l').innerHTML=rgListeInnen()" autocomplete="off"><div id="rg-l">${rgListeInnen()}</div>`];
}
function rgListeInnen(){
  const q=RE.suche.toLowerCase().trim().split(/\s+/).filter(Boolean), l=rgAlle().map(x=>({x,s:rgSatz(x)})).filter(o=>q.every(w=>(rgTitel(o.x)+' '+o.x.n+' '+o.s).toLowerCase().includes(w)));
  const g=[['Mit AutoDash erstellt',l.filter(o=>o.x.attr.autodashRegel)],['In FHEM angelegt',l.filter(o=>!o.x.attr.autodashRegel&&!RG_EIGEN.test(o.x.n))],['Von AutoDash verwaltet',l.filter(o=>!o.x.attr.autodashRegel&&RG_EIGEN.test(o.x.n))]];
  return g.filter(([,a])=>a.length).map(([t,a])=>gvUeber(`${t} (${a.length})`)+gvListe(a.sort((b,c)=>rgTitel(b.x).localeCompare(rgTitel(c.x),'de')).map(({x,s})=>`<button class="ga-zeile" onclick="rgOeffnen('${x.n}')"><span><b>${E(rgTitel(x))}</b><small class="gv-kurz">${E(s)}</small></span>${x.attr.disable==='1'?'<em>Pausiert</em>':'<i class="ti ti-chevron-right" aria-hidden="true"></i>'}</button>`).join(''))).join('')||`<p class="ga-text">${q.length?'Nichts gefunden.':'Noch keine Regeln.'}</p>`;
}
const rgModell=x=>rlModell(x.attr,x.t,x.def,x.n)||rlLesen(x.t,x.def);
function rgRegelHtml(){
  const x=gvZeile(RE.n); if(!x) return ['Regel','','<p class="ga-text">Diese Regel gibt es nicht mehr.</p>'];
  const m=rgModell(x), aus=x.attr.disable==='1', eigen=RG_EIGEN.test(x.n);
  return [rgTitel(x),aus?'Pausiert':'',`${gvRegelBild(x)}
    ${eigen?'<p class="ga-text">Diese Regel verwaltet AutoDash selbst. Ändere sie dort, wo du die Funktion einstellst.</p>':''}
    ${m&&!eigen?`<button class="go-btn" onclick="rgBearbeiten()">Bearbeiten</button><button class="back-btn" onclick="rgJetzt()">Aktionen jetzt ausführen</button>`:!eigen?`<p class="ga-text">Diese Regel kann mehr als der Baukasten. ${S.adminMode?'Du kannst sie als FHEM-Code ändern.':'Im Admin-Modus kannst du sie als FHEM-Code ändern.'}</p>`:''}
    ${x.t!=='sequence'||aus?`<button class="back-btn" onclick="rgPause(${!aus})">${aus?'Fortsetzen':'Pausieren'}</button>`:''}
    ${S.adminMode?`<button class="back-btn" onclick="rgCode('${x.n}')">FHEM-Code ansehen und ändern</button>`:''}
    ${eigen&&!S.adminMode?'':'<button class="back-btn gv-rot" onclick="rgLoeschen()">Regel löschen</button>'}`];
}
function rgBearbeiten(){ const x=gvZeile(RE.n); rgZeige('bau',{m:rgKopie(rgModell(x)),titel:x.attr.alias||'',geaendert:false,start:''}); }
function rgPause(an){ rgLauf(an?'Wird pausiert …':'Wird fortgesetzt …',async()=>{ await gvTu(an?'CommandAttr':'CommandDeleteAttr',`${RE.n} disable${an?' 1':''}`); await fhemPost('save'); await gvBestand(true); showToast(an?'Pausiert':'Läuft wieder'); }); }
async function rgTun(l){ const a=(await fhemPost(l.map(x=>rlBefehl(x)).join('; '))).trim(); if(a) throw new Error('FHEM meldet: '+a.replace(/<[^>]+>/g,' ').slice(0,200)); }
function rgJetzt(){ rgLauf('Wird ausgeführt …',async()=>{ const m=rgModell(gvZeile(RE.n)); if(m.dann.some(x=>x.k==='push')) await rgPushGeraete(); await rgTun(m.dann); showToast('Aktionen ausgeführt'); }); }
function rgLoeschen(){
  const x=gvZeile(RE.n); if(!confirm(`Regel „${rgTitel(x)}“ löschen? Im Papierkorb der Geräte bleibt sie 30 Tage erhalten.`)) return;
  rgLauf('Wird gelöscht …',async()=>{
    const l=[x.n,...(gvZeile(x.n+'.Folge')?[x.n+'.Folge']:[])], e={id:Date.now().toString(36),zeit:Date.now(),titel:'Regel: '+rgTitel(x),namen:[],geraete:(await gvSichern(l)).map(g=>({...g,regel:true})),regeln:[],attrs:[],dash:{}};
    await gvKorbSchreiben([e,...await gvKorbLesen()]); for(const n of l) await gvTu('CommandDelete',n); await fhemPost('save'); await gvBestand(true); RE.v=RE.weg.pop()||'liste'; showToast('Regel gelöscht');
  });
}

// ── Baukasten ────────────────────────────────────────────
const rgKannMehr=m=>!m.wenn.length||m.wenn.every(x=>RG_MISCH.includes(x.k));
const rgHatSonst=m=>m.wenn[0]&&(m.wenn[0].k==='wert'||m.nur.length>0);
function rgBauHtml(){
  const m=RE.m, zeile=(l,i,t)=>`<button class="ga-zeile" onclick="rgTeil('${l}',${i})"><span><b>${E(t)}</b></span><i class="ti ti-chevron-right" aria-hidden="true"></i></button>`;
  const block=(l,text,plus,verb)=>`${m[l].length?gvListe(m[l].map((x,i)=>zeile(l,i,(i&&verb?verb+' ':'')+text(x))).join('')):''}${plus?`<button class="back-btn rg-plus" onclick="rgTeil('${l}',-1)"><i class="ti ti-plus" aria-hidden="true"></i> ${plus}</button>`:''}`;
  const fertig=m.wenn.length&&(m.dann.length||m.sonst.length); let code=''; if(fertig&&S.adminMode){ const b=rlBau(m,RE.n||'Regel.Name'); code=`<details class="gv-auf"><summary>So steht sie in FHEM</summary><pre class="ga-pre">${E([...b.hilf.map(h=>`define ${h.name} ${h.typ} ${h.def}`),`define ${RE.n||'Regel.Name'} ${b.typ} ${b.def}`,...Object.entries(b.attr).map(([k,v])=>`attr ${RE.n||'Regel.Name'} ${k} ${v}`)].join('\n'))}</pre></details>`; }
  return [RE.n?'Regel bearbeiten':'Neue Regel','',`
    <h2 class="rg-h">Wenn</h2>${block('wenn',rlWennText,!m.wenn.length?'Auslöser wählen':rgKannMehr(m)?'Oder ein weiterer Auslöser':'','oder')}
    ${m.wenn.length?`<h2 class="rg-h">Nur wenn <small>muss nicht sein</small></h2>${block('nur',rlNurText,'Bedingung hinzufügen','und')}
    <h2 class="rg-h">Dann</h2>${block('dann',rlDannText,m.dann.length?'Weitere Aktion':'Aktion wählen','')}
    ${rgHatSonst(m)?`<h2 class="rg-h">${m.wenn[0].k==='wert'?'Wenn es vorbei ist':'Sonst'} <small>muss nicht sein</small></h2>${block('sonst',rlDannText,'Aktion hinzufügen','')}`:''}`:''}
    ${fertig&&rlPauseGeht(m)?`<h2 class="rg-h">Pause danach <small>damit sie nicht ständig auslöst</small></h2>${gaChips([['0','Keine'],['1','1 Min.'],['5','5 Min.'],['30','30 Min.'],['120','2 Std.']],String(m.pause||0),'rgPauseSetzen')}`:''}
    ${fertig?`<label class="rg-h" for="rg-titel">Name der Regel</label><input id="rg-titel" class="ga-feld" type="text" value="${E(RE.titel)}" placeholder="${E(rgTitelVorschlag(m))}" oninput="RE.titel=this.value">${code}
    <button class="go-btn" onclick="rgSpeichern()">Speichern</button><button class="back-btn" onclick="rgProbe()">Aktionen ausprobieren</button>`:''}
    ${!RE.n&&S.adminMode&&!m.wenn.length?`<button class="back-btn" onclick="rgCode('')">Selbst als FHEM-Code schreiben</button>`:''}`];
}
const rgTitelVorschlag=m=>{ const t=(m.dann[0]||m.sonst[0]); if(!t) return ''; const s=rlDannText(t).replace(/^Nachricht aufs Handy: /,'Nachricht: '); return s.length>48?s.slice(0,47)+'…':s; };
function rgPauseSetzen(p){ RE.m.pause=+p; const y=scrollY; renderRegeln(); scrollTo(0,y); }
function rgProbe(){ rgLauf('Wird ausgeführt …',async()=>{ const l=RE.m.dann.length?RE.m.dann:RE.m.sonst; if(l.some(x=>x.k==='push')) await rgPushGeraete(); await rgTun(l); showToast('Aktionen ausgeführt'); }); }
function rgSpeichern(){
  const m=rgKopie(RE.m); if(!rgHatSonst(m)) m.sonst=[]; if(!rlPauseGeht(m)) m.pause=0;
  const titel=(RE.titel.replace(/\s+/g,' ').trim()||(RE.n?gvZeile(RE.n)?.attr.alias:'')||rgTitelVorschlag(m)).replace('…','');
  rgLauf('Wird gespeichert …',async()=>{ const war=RE.n; if(war&&!gvZeile(war)?.attr.autodashRegel) await upCfgSichern(); RE.n=await rgSchreiben(m,war,titel); if(war) RE.v=RE.weg.pop()||'liste'; else RE.v='regel'; showToast('Regel gespeichert, sie läuft ab jetzt'); });
}

// ── Ein Baustein ─────────────────────────────────────────
function rgTeil(l,i){
  if(i<0){ rgZeige('art',{teil:{l,i,x:null}}); return; }
  rgZeige('teil',{teil:{l,i,x:rgKopie(RE.m[l][i])}});
}
function rgArtHtml(){
  const l=RE.teil.l, mehr=l==='wenn'&&RE.m.wenn.length, kann=RG_KANN[l].filter(([k])=>(!mehr||RG_MISCH.includes(k))&&(k!=='befehl'||S.adminMode));
  return [{wenn:'Wann soll es passieren?',nur:'Welche Bedingung?',dann:'Was soll passieren?',sonst:'Was soll dann passieren?'}[l],'',gvListe(kann.map(([k,t,s])=>gaZeile(t,s,`rgArt('${k}')`)).join(''))];
}
function rgArt(k){
  const T='0123456', l=RE.teil.l, s=RE.start, d=s&&gvDev(s), g=d&&(l==='wenn'?!RE.m.wenn.length:l==='dann'&&!RE.m.dann.length&&!RE.m.wenn.some(w=>w.g===s)&&!/^(sensor|button)$/.test(detectNaturalType(d).type))?s:'', x={k,...({geraet:RE.teil.l==='nur'?{g:'',r:'state',op:'ist',w:''}:{g,r:'state',w:''},wert:{g,r:'',op:'>',w:'',min:0},uhr:{zeit:'07:00',tage:T},sonne:{auf:false,min:0,tage:T,frueh:'',spaet:''},intervall:{min:15},funkstille:{g,min:360},doppelt:{g,r:'state',w:'on',sek:1},start:{},zeit:{von:'22:00',bis:'06:00'},tage:{tage:'12345'},hell:{hell:false},set:{g:RE.teil.l==='dann'?g:'',b:''},push:{text:''},warten:{sek:60},befehl:{b:''}}[k])};
  RE.teil.x=x; if(k==='start'){ rgTeilFertig(); return; }
  RE.v='teil'; if(x.g) rgGeraetVorbelegen(x); if('g' in x&&!x.g){ RE.weg.push('teil'); RE.v='geraet'; RE.gsuche=''; } renderRegeln(); scrollTo(0,0);
}
const rgWerte=d=>{ const k=Object.keys(d.Readings||{}).filter(r=>!/^(\.|weekprofile|weekProfile|error$|lastcmd|R-|RegL|associatedWith|IODev|manuellUebersteuerung|config|attrTemplateVersion)/.test(r)); return [...new Set(['state',...k])]; };
const rgJetztWert=(g,r)=>S.deviceStates[g]?.[r==='STATE'?'state':r]??gvDev(g)?.Readings?.[r]?.Value??(r==='STATE'?gvDev(g)?.Internals?.STATE:undefined);
const rgIstZahl=v=>/^\s*-?\d+([.,]\d+)?\s*(°C|C|%|W|V|A|lx|hPa|dBm)?\s*$/.test(v??'');
function rgGeraetVorbelegen(x){
  const d=gvDev(x.g), r=rgWerte(d), wert=k=>rgJetztWert(x.g,k), nur=RE.teil.l==='nur', z=r.filter(k=>rgIstZahl(wert(k))), best=['IST','temperature','measuredTemperature','measured-temp','params_temperature_0_tC','tC','humidity','power','brightness','pct'].find(k=>z.includes(k));
  if(x.k==='wert'||(nur&&best&&/sensor|thermostat/.test(detectNaturalType(d).type))){ x.r=best||z.find(k=>k!=='state')||'state'; x.op=rgIstZahl(wert(x.r))?'>':'ist'; x.w=''; }
  else if('r' in x&&!nur&&rgTaster(d)){ x.r='druck'; x.w='kurz'; }
  else if('r' in x){ x.r='state'; if(!d.Readings?.state&&nur) x.r='STATE'; if('op' in x) x.op='ist'; if(x.k!=='doppelt') x.w=''; }
  if(x.k==='set'){ x.b=''; delete x.sr; }
}
function rgFeld(k,v,neu){ RE.teil.x[k]=v; if(neu){ const y=scrollY; renderRegeln(); scrollTo(0,y); } else rgSatzZeigen(); }
function rgSatzZeigen(){ const z=$('rg-satz'); if(z) z.innerHTML=rgSatzHtml(); const b=$('rg-ok'); if(b) b.disabled=!!rgFehlt(); }
const rgTeilText=()=>{ const {l,x}=RE.teil; return l==='wenn'?'Wenn '+rlWennText(x):l==='nur'?'Nur wenn '+rlNurText(x):rlDannText(x); };
const rgSatzHtml=()=>rgFehlt()?`<span>${rgFehlt()}</span>`:E(rgTeilText());
function rgFehlt(){
  const {x}=RE.teil, z=v=>v!==''&&!isNaN(parseFloat(String(v).replace(',','.')));
  if('g' in x&&!x.g) return 'Wähle ein Gerät.';
  if(x.k==='wert'||(x.k==='geraet'&&RE.teil.l==='nur')){ if(String(x.w).trim()==='') return 'Gib einen Wert an.'; if(/[<>]/.test(x.op)&&!z(x.w)) return 'Hier wird eine Zahl gebraucht.'; }
  if(x.k==='doppelt'&&!x.w) return 'Wähle, was das Gerät meldet.';
  if(x.k==='set'&&(!x.b.trim()||/#/.test(x.b))) return 'Wähle, was das Gerät tun soll.';
  if(x.k==='push'&&!rlPushText(x.text)) return 'Schreibe einen Text.'; if(x.k==='push'&&!rgThema()&&!(RE.thema||'').trim()) return 'Gib das ntfy-Thema an.';
  if(x.k==='befehl'&&!x.b.trim()) return 'Gib einen Befehl ein.';
  if(['intervall','funkstille'].includes(x.k)&&!(x.min>0)) return 'Gib eine Dauer an.'; if(x.k==='intervall'&&x.min>=1440) return 'Höchstens 23 Stunden.';
  if(x.k==='warten'&&!(x.sek>0)) return 'Gib eine Dauer an.'; if('tage' in x&&!x.tage) return 'Wähle mindestens einen Tag.';
  if((x.k==='uhr'&&!x.zeit)||(x.k==='zeit'&&(!x.von||!x.bis||x.von===x.bis))) return 'Gib die Uhrzeit an.';
  if(x.k==='sonne'&&(!!x.frueh!==!!x.spaet||(x.frueh&&x.frueh>=x.spaet))) return 'Gib beide Grenzen an, die frühere zuerst.'; return '';
}
const rgZahl=(id,l,v,fn,ein)=>`<label class="field-label" for="${id}">${l}</label><div class="rg-zahl"><input id="${id}" class="ga-feld" type="text" inputmode="decimal" value="${E(v)}" oninput="${fn}">${ein?`<span>${ein}</span>`:''}</div>`;
const rgZeitFeld=(k,l,v)=>`<label class="rg-zeit"><span>${l}</span><input class="ga-feld" type="time" value="${E(v)}" oninput="rgFeld('${k}',this.value)"></label>`;
const rgDauerChips=(l,v,fn)=>gaChips([...l,...(l.some(([a])=>+a===+v)?[]:[[String(v),rlDauer(v*(fn==='rgSek'?1:60))]]),['+','Andere']],String(v),fn);
function rgDauerFrage(einheit){ const v=prompt(`Dauer in ${einheit}:`,''); const z=parseFloat((v||'').replace(',','.')); return z>0?z:0; }
function rgMin(v){ if(v==='+'){ v=rgDauerFrage('Minuten'); if(!v) return; } rgFeld('min',+v,true); }
function rgSek(v){ if(v==='+'){ v=rgDauerFrage('Sekunden'); if(!v) return; } rgFeld('sek',+v,true); }
function rgTage(t){ const s=new Set(RE.teil.x.tage); s.has(t)?s.delete(t):s.add(t); rgFeld('tage',[...s].sort().join(''),true); }
const rgTageHtml=x=>gvUeber('Tage')+`<div class="ga-chips rg-tage">${[1,2,3,4,5,6,0].map(d=>`<button class="${x.tage.includes(d)?'an':''}" aria-pressed="${x.tage.includes(d)}" onclick="rgTage('${d}')">${['So','Mo','Di','Mi','Do','Fr','Sa'][d]}</button>`).join('')}</div>`;
const rgGeraetKnopf=x=>gvUeber('Gerät')+gvListe(gaZeile(x.g?x.g.split(',').map(gvTitel).join(', '):'Gerät wählen',x.g&&gvDev(x.g)?`${gvTyp(gvDev(x.g))}${gvRaum(x.g)?', '+gvRaum(x.g).name:''}`:'',"rgZeige('geraet',{gsuche:''})"));
const rgWahl=(id,l,opt,an,fn)=>`<label class="field-label" for="${id}">${l}</label><select id="${id}" class="ga-feld gv-eng" onchange="${fn}">${opt.map(([v,t])=>`<option value="${E(v)}" ${v===an?'selected':''}>${E(t)}</option>`).join('')}</select>`;
// Was ein Gerät meldet: aus dem jetzigen Wert, seinen Befehlen und dem, was üblich ist
const RG_ALT={on:'An',off:'Aus',open:'Offen',closed:'Zu',Hoch:'Hoch',Runter:'Runter',my:'my',motion:'Bewegung',noMotion:'Keine Bewegung',present:'Anwesend',absent:'Abwesend',single_push:'Kurz gedrückt',double_push:'Doppelt gedrückt',triple_push:'Dreifach gedrückt',long_push:'Lang gedrückt',low:'Fast leer',ok:'In Ordnung'};
function rgMeldungen(g,r){
  const d=gvDev(g); if(!d) return []; const jetzt=String(rgJetztWert(g,r)??''), l=[];
  if(/^(state|STATE)$/.test(r)){ const w=(d.PossibleSets||'').split(' ').map(x=>x.split(':')[0]).concat((d.Attributes?.webCmd||'').split(':')); ['on','off','Hoch','Runter','my','open','closed'].forEach(x=>{ if(w.includes(x)) l.push(x); }); if(/^(open|closed)$/.test(jetzt)) l.push('open','closed'); if(/^(on|off)$/i.test(jetzt)) l.push('on','off'); if(detectNaturalType(d).type==='sensor'&&/contact|kontakt|fenster|tür|window|door/i.test(d.Internals.TYPE+g+(d.Attributes?.subType||''))) l.push('open','closed'); }
  if(d.Attributes?.autodashBlu&&detectNaturalType(d).type==='button'&&/^(state|STATE|button)$/.test(r)) return ['single_push','double_push','triple_push','long_push'];
  if(/^(present|absent)$/.test(jetzt)) l.push('present','absent'); if(/battery/i.test(r)) l.push('low','ok'); if(/motion/i.test(r)&&/^(on|off|true|false|0|1)$/.test(jetzt)) l.push(...({true:['true','false'],false:['true','false'],0:['1','0'],1:['1','0']}[jetzt]||['on','off']));
  if(jetzt&&jetzt.length<25&&!/^(\?\?\?|defined|Initialized|set_.*)$/.test(jetzt)) l.push(jetzt); return [...new Set(l)];
}
function rgWertWahl(x,alles){
  const m=rgMeldungen(x.g,x.r);
  return `${gvUeber('Meldet')}${gaChips([...(alles?[['','Irgendetwas']]:[]),...m.map(v=>[v,RG_ALT[v]&&RG_ALT[v]!==v?`${RG_ALT[v]} (${v})`:v])],x.w,'rgMeldet')}<input class="ga-feld" type="text" aria-label="Anderer Wert" placeholder="Oder einen anderen Wert eingeben" value="${E(m.includes(x.w)?'':x.w)}" oninput="rgFeld('w',this.value)" autocapitalize="off">`;
}
function rgMeldet(v){ rgFeld('w',v,true); }
function rgReadingWahl(x){ const d=gvDev(x.g), r=rgWerte(d); if(r.length<2&&x.r!=='STATE') return ''; return rgWahl('rg-r','Welcher Wert?',[...new Set([x.r,...r])].map(k=>[k,`${rlRead(k)||'Zustand'}${(v=>v!==undefined&&v!==''?` (jetzt ${String(v).slice(0,25)})`:'')(rgJetztWert(x.g,k))}`]),x.r,"rgReading(this.value)"); }
function rgReading(r){ const x=RE.teil.x; x.r=r; x.w=''; if('op' in x) x.op=rgIstZahl(rgJetztWert(x.g,r))?'>':'ist'; renderRegeln(); }
// Einzelne Taste eines HomeMatic-Tasters oder einer Fernbedienung
const rgTaster=d=>d?.Internals?.TYPE==='CUL_HM'&&hmTyp(d)==='button'&&(d.Internals.DEF||'').trim().length===8;
const rgDruckWahl=x=>gvUeber('Wie gedrückt?')+gaChips([['kurz','Kurz'],['lang','Lang']],x.w,'rgMeldet');
const rgOpHtml=x=>gaChips([['>','Über'],['<','Unter'],['ist','Ist genau'],['nicht','Ist nicht']],x.op,'rgOp');
function rgOp(o){ rgFeld('op',o,true); }
// Befehle eines Geräts: [Befehl, Beschriftung]; # steht für eine Zahl
function rgBefehle(g){
  const d=gvDev(g), t=detectNaturalType(d).type, w=new Set((d.PossibleSets||'').split(' ').map(x=>x.split(':')[0]).concat((d.Attributes?.webCmd||'').split(':')).filter(Boolean)), hat=x=>w.has(x);
  if(t==='shutter'){ if(isSomfy(g)) return [['Hoch','Hoch'],['my','my'],['Runter','Runter'],...(hat('stop')?[['stop','Anhalten']]:[])]; return [['pct 100','Hoch'],['pct 0','Runter'],['pct #','Auf … %'],...(hat('stop')?[['stop','Anhalten']]:[])]; }
  if(t==='thermostat'||isThermostatLikeType(t)) return isVirtualValveDevice(d)?[['SOLL #','Auf … °C']]:[[`${hat('desiredTemperature')?'desiredTemperature':'desired-temp'} #`,'Auf … °C'],...(hat('controlMode')?[['controlMode auto','Wochenplan'],['controlMode manual #','Von Hand auf … °C']]:hat('desiredTemperature')?[['desiredTemperature auto','Wochenplan']]:[])];
  const l=[]; if(hat('on')||t==='switch'||t==='light'||!w.size) l.push(['on','An'],['off','Aus']); if(hat('toggle')) l.push(['toggle','Wechseln']); if(hat('on-for-timer')||hat('on')) l.push(['on-for-timer #','An für … Sekunden']); if(hat('pct')) l.push(['pct #','Auf … %']);
  return l;
}
const rgVorlage=(x,b)=>b.find(([c])=>c===x.b||(c.includes('#')&&new RegExp('^'+c.replace(/[-]/g,'\\-').replace('#','(#|-?[\\d.,]*)')+'$').test(x.b)));
function rgBef(c){ const x=RE.teil.x; if(/^SOLL /.test(c)) x.sr=true; else delete x.sr; x.frei=c==='+'; if(c!=='+') x.b=c; else x.b=''; rgFeld('b',x.b,true); if(/#/.test(c)) $('rg-n')?.focus(); }
function rgBefZahl(v){ const x=RE.teil.x, t=rgVorlage(x,rgBefehle(x.g)); if(t) rgFeld('b',t[0].replace('#',v.trim().replace(',','.')||'#')); }
function rgSetHtml(x){
  const ein=x.g.split(',')[0], b=rgBefehle(ein), t=x.frei?null:rgVorlage(x,b), frei=x.frei||(x.b&&!t), d=gvDev(ein), alle=(d?.PossibleSets||'').split(' ').map(s=>s.split(':')[0]).filter(Boolean);
  const zahl=t&&t[0].includes('#')?x.b.slice(t[0].indexOf('#')).replace('#',''):null;
  return `${gvUeber('Was soll es tun?')}${gaChips([...b,['+','Anderer Befehl']],t?t[0]:frei?'+':'','rgBef')}
    ${zahl!==null?rgZahl('rg-n',/%/.test(t[1])?'Prozent':/°C/.test(t[1])?'Temperatur':'Sekunden',zahl.replace('.',','),"rgBefZahl(this.value)",/%/.test(t[1])?'%':/°C/.test(t[1])?'°C':'s'):''}
    ${frei?`<label class="field-label" for="rg-b">Befehl</label><input id="rg-b" class="ga-feld gv-code" type="text" list="rg-bl" value="${E(x.b)}" oninput="rgFeld('b',this.value)" autocapitalize="off" autocorrect="off" placeholder="z. B. pct 30"><datalist id="rg-bl">${alle.map(s=>`<option value="${E(s)}">`).join('')}</datalist>`:''}`;
}
function rgTeilHtml(){
  const {l,i,x}=RE.teil, M=[['5','5 Min.'],['10','10 Min.'],['30','30 Min.'],['60','1 Std.']]; let f='';
  if('g' in x) f+=rgGeraetKnopf(x);
  if(x.g||!('g' in x)) switch(x.k){
    case 'geraet': f+=x.r==='druck'?rgDruckWahl(x):rgReadingWahl(x)+(l==='nur'?rgOpHtml(x)+(/[<>]/.test(x.op)?rgZahl('rg-w','Grenze',String(x.w),"rgFeld('w',this.value)",''):rgWertWahl(x)):rgWertWahl(x,true)); break;
    case 'wert': f+=rgReadingWahl(x)+rgOpHtml(x)+(/[<>]/.test(x.op)?rgZahl('rg-w','Grenze',String(x.w),"rgFeld('w',this.value)",/temp|IST|SOLL/i.test(x.r)?'°C':/hum|pct|percent/i.test(x.r)?'%':/power/i.test(x.r)?'W':''):rgWertWahl(x))+gvUeber('Wie lange muss das so sein?')+rgDauerChips([['0','Sofort'],...M],x.min,'rgMin'); break;
    case 'doppelt': f+=(x.r==='druck'?rgDruckWahl(x):rgReadingWahl(x)+rgWertWahl(x))+gvUeber('Innerhalb von')+rgDauerChips([['0.5','0,5 Sekunden'],['1','1 Sekunde'],['2','2 Sekunden'],['5','5 Sekunden']],x.sek,'rgSek'); break;
    case 'funkstille': f+=gvUeber('Seit wann keine Meldung?')+rgDauerChips([['60','1 Std.'],['360','6 Std.'],['720','12 Std.']],x.min,'rgMin')+'<p class="ga-text">Gezählt wird ab der letzten Meldung. Wie oft ein Gerät sendet, ist sehr verschieden.</p>'; break;
    case 'uhr': f+=`<div class="rg-zeiten">${rgZeitFeld('zeit','Uhrzeit',x.zeit)}</div>`+rgTageHtml(x); break;
    case 'sonne': f+=gaChips([['auf','Sonnenaufgang'],['unter','Sonnenuntergang']],x.auf?'auf':'unter','rgSonne')+gvUeber('Abstand')+rgDauerChipsSonne(x)+gvUeber('Aber nicht außerhalb von (muss nicht sein)')+`<div class="rg-zeiten">${rgZeitFeld('frueh','Frühestens',x.frueh)}${rgZeitFeld('spaet','Spätestens',x.spaet)}</div>`+rgTageHtml(x)+rgOrtHinweis(); break;
    case 'intervall': f+=gvUeber('Alle')+rgDauerChips([['1','1 Min.'],['5','5 Min.'],['15','15 Min.'],['60','1 Std.']],x.min,'rgMin'); break;
    case 'zeit': f+=`<div class="rg-zeiten">${rgZeitFeld('von','Von',x.von)}${rgZeitFeld('bis','Bis',x.bis)}</div>`; break;
    case 'tage': f+=rgTageHtml(x); break;
    case 'hell': f+=gaChips([['hell','Es ist hell'],['dunkel','Es ist dunkel']],x.hell?'hell':'dunkel','rgHell')+rgOrtHinweis(); break;
    case 'set': f+=rgSetHtml(x); break;
    case 'warten': f+=gvUeber('Wie lange?')+rgDauerChips([['10','10 Sek.'],['60','1 Min.'],['300','5 Min.'],['600','10 Min.'],['3600','1 Std.']],x.sek,'rgSek')+'<p class="ga-text">Startet FHEM in dieser Zeit neu, entfallen die Aktionen danach.</p>'; break;
    case 'push': f+=`<label class="field-label" for="rg-t">Text</label><textarea id="rg-t" class="ga-feld" rows="3" oninput="rgFeld('text',this.value)">${E(x.text)}</textarea><button class="back-btn" onclick="rgZeige('geraet',{gsuche:'',einfuegen:true})">Messwert einfügen</button>${rgThema()?'':`<label class="field-label" for="rg-th">ntfy-Thema</label><input id="rg-th" class="ga-feld" type="text" value="${E(RE.thema||'')}" placeholder="z. B. zuhause-9f3k2x" autocapitalize="off" oninput="RE.thema=this.value.replace(/[^\\w-]/g,'');rgSatzZeigen()"><p class="ga-text">Die Nachricht kommt über die kostenlose App ntfy. Abonniere dort dasselbe Thema. Wer den Namen kennt, kann mitlesen, also wähle etwas Zufälliges.</p>`}`; break;
    case 'befehl': f+=`<label class="field-label" for="rg-b">FHEM-Befehl</label><textarea id="rg-b" class="ga-feld gv-code" rows="3" autocapitalize="off" oninput="rgFeld('b',this.value)">${E(x.b)}</textarea><p class="ga-text">Ein Befehl wie in der FHEM-Befehlszeile oder Perl-Code in geschweiften Klammern.</p>`; break;
  }
  const n=RG_KANN[l].find(([k])=>k===x.k)[1], bewegen=i>=0&&/dann|sonst/.test(l)&&RE.m[l].length>1;
  return [n,'',`${f}<div id="rg-satz" class="rg-satz" aria-live="polite">${rgSatzHtml()}</div><button id="rg-ok" class="go-btn" ${rgFehlt()?'disabled':''} onclick="rgTeilFertig()">Übernehmen</button>
    ${bewegen?`<div class="ga-zwei">${i>0?'<button onclick="rgSchieben(-1)">Früher ausführen</button>':''}${i<RE.m[l].length-1?'<button onclick="rgSchieben(1)">Später ausführen</button>':''}</div>`:''}
    ${i>=0?'<button class="back-btn gv-rot" onclick="rgTeilWeg()">Entfernen</button>':''}`];
}
const rgDauerChipsSonne=x=>gaChips([...[-60,-30,0,30,60].map(v=>[String(v),v?`${Math.abs(v)} Min. ${v<0?'davor':'danach'}`:'Genau dann']),...([-60,-30,0,30,60].includes(+x.min)?[]:[[String(x.min),`${Math.abs(x.min)} Min. ${x.min<0?'davor':'danach'}`]])],String(x.min||0),'rgSonneMin');
function rgSonneMin(v){ rgFeld('min',+v,true); } function rgSonne(v){ rgFeld('auf',v==='auf',true); } function rgHell(v){ rgFeld('hell',v==='hell',true); }
const rgOrtHinweis=()=>{ const a=gvZeile('global')?.attr||{}; return a.latitude&&a.longitude?'':'<div class="info-box warn">In FHEM ist noch kein Standort eingetragen. Bis dahin rechnet es mit Frankfurt.</div>'; };
function rgTeilFertig(){
  const {l,i,x}=RE.teil; delete x.frei; if(rgFehlt()) return; if('w' in x) x.w=String(x.w).trim(); if('b' in x) x.b=x.b.trim(); if(x.k==='push') x.text=rlPushText(x.text);
  if(i<0) RE.m[l].push(x); else RE.m[l][i]=x; rgZumBau();
}
function rgZumBau(){ while(RE.weg.length&&RE.v!=='bau') RE.v=RE.weg.pop(); RE.v='bau'; renderRegeln(); }
function rgTeilWeg(){ const {l,i}=RE.teil; RE.m[l].splice(i,1); rgZumBau(); }
function rgSchieben(r){ const {l,i}=RE.teil, a=RE.m[l]; [a[i],a[i+r]]=[a[i+r],a[i]]; rgZumBau(); }

// Gerät wählen
function rgGeraetHtml(){ return [RE.einfuegen?'Messwert von':'Gerät wählen','',`<input class="ga-feld" type="search" aria-label="Geräte suchen" placeholder="Name, Raum oder Typ" value="${E(RE.gsuche||'')}" oninput="RE.gsuche=this.value;$('rg-g').innerHTML=rgGeraetListe()" autocomplete="off"><div id="rg-g">${rgGeraetListe()}</div>`]; }
function rgGeraetListe(){
  const q=(RE.gsuche||'').toLowerCase().split(/\s+/).filter(Boolean), haupt=gvGeraete(), alle=q.length||S.adminMode?S.allDevices.filter(d=>!RL_TYPEN.test(d.Internals.TYPE)):haupt, txt=d=>(gvTitel(d.Internals.NAME)+' '+d.Internals.NAME+' '+(gvRaum(d.Internals.NAME)?.name||'')+' '+gvTyp(d)).toLowerCase();
  const l=alle.filter(d=>q.every(w=>txt(d).includes(w))), art=RE.teil.l==='dann'||RE.teil.l==='sonst'?!RE.einfuegen:false, zeig=l.filter(d=>haupt.includes(d)&&(!art||q.length||!/^(sensor|button)$/.test(detectNaturalType(d).type))), rest=q.length?l.filter(d=>!zeig.includes(d)):[];
  const gr=new Map(); S.rooms.forEach(r=>gr.set(r.name,[])); zeig.forEach(d=>{ const r=gvRaum(d.Internals.NAME)?.name||'Ohne Raum'; if(!gr.has(r)) gr.set(r,[]); gr.get(r).push(d); }); if(rest.length) gr.set('Weitere FHEM-Einträge',rest.slice(0,30));
  return [...gr].filter(([,x])=>x.length).map(([r,x])=>gvUeber(r)+gvListe(x.sort((a,b)=>gvTitel(a.Internals.NAME).localeCompare(gvTitel(b.Internals.NAME),'de')).map(d=>`<button class="ga-zeile" onclick="rgGeraet('${d.Internals.NAME}')"><span><b>${E(gvTitel(d.Internals.NAME))}</b><small>${E(gvTyp(d))}</small></span><em>${E(gvStand(d.Internals.NAME,d))}</em></button>`).join(''))).join('')||'<p class="ga-text">Nichts gefunden.</p>';
}
function rgGeraet(n){
  const x=RE.teil.x; RE.v=RE.weg.pop()||'teil';
  if(RE.einfuegen){ RE.einfuegen=false; const t={wert:0,k:'wert',g:n}; rgGeraetVorbelegen(t); x.text=(x.text+` [${n}:${t.r==='STATE'?'state':t.r}]`).trim(); renderRegeln(); return; }
  if(x.g!==n){ x.g=n; rgGeraetVorbelegen(x); } renderRegeln(); scrollTo(0,0);
  // Werte auffrischen: Geräte außerhalb des Dashboards werden sonst nicht abgefragt
  gaNachladen([n]).then(()=>{ if(RE.v==='teil'&&RE.teil.x===x&&x.g===n&&!x.w&&!x.b&&!/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'')) renderRegeln(); }).catch(()=>{});
}

// ── Für Admins: Regel als FHEM-Code ──────────────────────
const RG_CODE=[['notify','notify: wenn ein Ereignis kommt'],['DOIF','DOIF: wenn ein Zustand erreicht ist'],['at','at: zu einer Zeit oder regelmäßig'],['watchdog','watchdog: wenn etwas ausbleibt'],['sequence','sequence: mehrere Ereignisse in Folge']];
const RG_BSP={notify:'Taster:on set Licht on',DOIF:'([Sensor:temperature:d] > 25) (set Rollo Runter) DOELSE (set Rollo Hoch)',at:'*22:00:00 IF ([Licht] eq "on") (set Licht off)',watchdog:'Fenster:open 00:10:00 Fenster:closed set Benachrichtigungen.Nachricht Fenster ist noch offen',sequence:'Taster:on 1 Taster:on'};
function rgCode(n){ const x=n&&gvZeile(n); rgZeige('code',{cn:n,ct:x?.t||'notify',cd:x?.def||'',cname:n}); }
function rgCodeHtml(){
  const g=RE.cd.trim()?rlText(RE.ct,RE.cd.trim(),{},RE.cn):null;
  return [RE.cn?'FHEM-Code':'Regel als FHEM-Code',RE.cn||'',`${RE.cn?'':`<label class="field-label" for="rg-cn">Technischer Name</label><input id="rg-cn" class="ga-feld gv-code" type="text" value="${E(RE.cname||'')}" placeholder="Regel.Flurlicht" autocapitalize="off" oninput="RE.cname=this.value">${rgWahl('rg-ct','Baustein',RG_CODE,RE.ct,"RE.ct=this.value;renderRegeln()")}`}
    <label class="field-label" for="rg-cd">Definition${RE.cn?' ('+RE.ct+')':''}</label><textarea id="rg-cd" class="ga-feld gv-code" rows="8" autocapitalize="off" spellcheck="false" placeholder="${E(RG_BSP[RE.ct]||'')}" oninput="RE.cd=this.value">${E(RE.cd)}</textarea>
    <p class="ga-text">Strichpunkte einfach schreiben. AutoDash sichert vorher die fhem.cfg.${g?'':RE.cd?' Diese Regel kann AutoDash nur als Code anzeigen.':''}</p><button class="go-btn" onclick="rgCodeSpeichern()">Speichern</button><a class="back-btn ga-link" href="https://wiki.fhem.de/wiki/${RE.ct==='notify'?'Notify':RE.ct==='at'?'At':RE.ct}" target="_blank" rel="noopener">${RE.ct} im FHEM-Wiki</a>`];
}
function rgCodeSpeichern(){
  const n=(RE.cn||RE.cname||'').trim(), d=RE.cd.trim();
  rgLauf('Wird gespeichert …',async()=>{
    if(!/^[A-Za-z0-9_.]+$/.test(n)) throw new Error('Der Name darf nur Buchstaben ohne Umlaute, Ziffern, Punkt und Unterstrich enthalten.'); if(!d) throw new Error('Die Definition fehlt.');
    await gvBestand(true); if(!RE.cn&&gvZeile(n)) throw new Error(`„${n}“ gibt es schon.`);
    if(RE.ct==='DOIF'&&!/^\s*\{/.test(d)&&!rlDoif(d)) throw new Error('Die Klammern passen nicht. DOIF braucht (Bedingung) (Befehle).');
    await upCfgSichern(); const alt=gvZeile(n); await gvTu(alt?'CommandModify':'CommandDefine',alt?`${n} ${d}`:`${n} ${RE.ct} ${d}`); if(!alt) await gvTu('CommandAttr',`${n} room Regeln`);
    await fhemPost('save'); await gvBestand(true); RE.n=n; if(alt) RE.v=RE.weg.pop()||'liste'; else{ RE.weg=[]; RE.v='regel'; } showToast('Regel gespeichert');
  });
}

window.RE=RE;
FHEM.registerScreen({id:'regeln',render:renderRegeln,menu:{where:'automatik',reihe:40,farbe:'regel',icon:'ti-git-branch',label:'Regeln',sub:'Wenn … dann …'}});
[rgSchreiben,rgZeige,rgZurueck,rgOeffnen,rgNeu,renderRegeln,rgListeInnen,rgBearbeiten,rgPause,rgJetzt,rgLoeschen,rgPauseSetzen,rgProbe,rgSpeichern,rgTeil,rgArt,rgFeld,rgSatzZeigen,rgMin,rgSek,rgTage,rgMeldet,rgReading,rgOp,rgBef,rgBefZahl,rgSonne,rgSonneMin,rgHell,rgTeilFertig,rgTeilWeg,rgSchieben,rgGeraet,rgGeraetListe,rgCode,rgCodeSpeichern].forEach(f=>{ window[f.name]=f; });
FHEM.registerFunktion('regeln',{});

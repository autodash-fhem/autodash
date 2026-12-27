// Regeln verstehen und erzeugen, ohne Oberfläche und ohne Zugriff auf FHEM.
//   rlBau      Baukasten-Regel -> FHEM-Definition (notify, at, DOIF, watchdog, sequence)
//   rlLesen    einfache vorhandene Regel -> Baukasten-Regel (nur wenn es verlustfrei geht)
//   rlText     Regel in normalen Worten
//   rlPruefen  was passiert mit einer Regel, wenn Geräte wegfallen
//   rlTauschen Gerätename in Definitionen und Attributen ersetzen
const RL_TYPEN=/^(notify|at|DOIF|watchdog|sequence)$/;
const RL_PUSH='Benachrichtigungen.Nachricht';
const rlDev=n=>S.allDevices.find(d=>d.Internals?.NAME===n);
const rlName=n=>rlDev(n)?.Attributes?.alias||n;

// ── Namen in FHEM-Text finden ────────────────────────────
// Gerätenamen bestehen aus Buchstaben, Ziffern, Punkt und Unterstrich. "Rollo.EG" darf
// nicht in "Rollo.EG.Bad" gefunden werden und nicht im Dateinamen einer Protokolldatei.
function rlRe(n,pfad){
  return new RegExp('(^|[^\\w.$@'+(pfad?'/':'')+'])('+n.replace(/\./g,'\\\\?\\.')+')(?!\\w|\\\\?\\.[\\w*+])','g');
}
const rlHat=(text,n,pfad)=>rlRe(n,pfad).test(text||'');
const rlEins=(text,namen)=>[...namen].some(n=>rlHat(text,n));
function rlTauschen(text,alt,neu,pfad){
  return text.replace(rlRe(alt,pfad),(m,vor,n)=>vor+(/\\\./.test(n)?neu.replace(/\./g,'\\.'):neu));
}
// Einfache Wörter wie "Licht" können in eigenem Code auch etwas anderes bedeuten.
// Sicher ist ein Treffer nur dort, wo FHEM einen Gerätenamen erwartet.
function rlSicher(text,n){
  if(/[._\d]/.test(n)) return true;
  const alle=[...text.matchAll(rlRe(n))];
  return alle.every(m=>{
    const i=m.index+m[1].length, vor=text.slice(0,i), nach=text.slice(i+n.length);
    return i===0||/(?:set|get|attr|trigger|setreading|setstate|deletereading)\s+$/i.test(vor)||/\[\??$/.test(vor)||/(?:Val|Num|Timestamp|Age|Value)\s*\(\s*["']$/.test(vor)||(/[|,=!(]$/.test(vor)&&/^[:|,=)]/.test(nach))||(/[|\s]$/.test(vor)&&/^:/.test(nach));
  });
}
// Muster wie "RolladenTimer1.*" oder "Rollo\..*:on", die ein Gerät treffen, ohne es zu nennen
function rlMuster(text,n){
  return [...new Set((text||'').match(/[\w.\\]*\.[*+][\w.*+\\]*/g)||[])].filter(x=>/\w/.test(x)&&(()=>{ try{ return new RegExp('^(?:'+x+')$').test(n); }catch{ return false; } })());
}

// ── Text zerlegen ────────────────────────────────────────
// Teilt an Trennzeichen, die nicht in Klammern oder Anführungszeichen stehen
function rlTeilen(s,sep){
  const out=[]; let tief=0,q='',a=0;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(q){ if(c==='\\') i++; else if(c===q) q=''; continue; }
    if(c==='"') q=c;
    else if('([{'.includes(c)) tief++;
    else if(')]}'.includes(c)) tief--;
    else if(c===sep&&tief===0){ out.push(s.slice(a,i)); a=i+1; }
  }
  if(tief||q) return null;
  out.push(s.slice(a)); return out;
}
// Klammerblöcke einer DOIF-Regel; die Teile ergeben zusammen wieder genau die Definition
function rlDoif(def){
  if(/^\s*[{#]/.test(def)||/##/.test(def)) return null;
  const teile=[]; let i=0, erwartet='bed', rest='';
  while(i<def.length){
    if(def[i]==='('){
      let tief=0,q='',j=i;
      for(;j<def.length;j++){ const c=def[j]; if(q){ if(c==='\\') j++; else if(c===q) q=''; continue; } if(c==='"') q=c; else if(c==='(') tief++; else if(c===')'&&!--tief) break; }
      if(tief) return null;
      if(rest) teile.push({art:'text',s:rest}); rest='';
      teile.push({art:erwartet,s:def.slice(i+1,j)}); erwartet='tun'; i=j+1;
    }else{
      rest+=def[i++];
      const w=/(DOELSEIF|DOELSE)\s*$/.exec(rest); if(w&&/[\s(]|$/.test(def[i]||'')&&!(w[1]==='DOELSE'&&def.startsWith('IF',i))) erwartet=w[1]==='DOELSE'?'tun':'bed';
      if(!/^\s*(D(O(E(L(S(E(I(F)?)?)?)?)?)?)?)?\s*$/.test(rest)) return null;
    }
  }
  if(rest) teile.push({art:'text',s:rest});
  return teile.some(t=>t.art==='bed')?teile:null;
}
const rlDoifText=t=>t.map(x=>x.art==='text'?x.s:'('+x.s+')').join('');
// notify und at: Auslöser und Befehl trennen
function rlZerlegen(typ,def){
  if(typ==='notify'){ const m=/^(\S+)(\s+)([\s\S]*)$/.exec(def); return m&&{aus:m[1],zw:m[2],bef:m[3]}; }
  if(typ==='at'){
    let tief=0,i=0; for(;i<def.length;i++){ const c=def[i]; if(c==='{') tief++; else if(c==='}') tief--; else if(!tief&&/\s/.test(c)) break; }
    const zw=/^\s+/.exec(def.slice(i)); return zw&&{aus:def.slice(0,i),zw:zw[0],bef:def.slice(i+zw[0].length)};
  }
  return null;
}

// ── Geräte aus einer Regel herausnehmen ──────────────────
const RL_BEF=/^(\s*(?:set|setreading|attr|get|trigger|deletereading|setstate)\s+)(\S+)([\s\S]*)$/i;
// Befehlsliste ohne die Geräte. {neu, leer} oder null, wenn es nicht sicher geht
function rlBefehleOhne(bef,namen,sep){
  if(!rlEins(bef,namen)) return {neu:bef,leer:false};
  if(/^\s*[{"]/.test(bef)) return null;
  const teile=rlTeilen(bef,sep); if(!teile) return null;
  const neu=[];
  for(let i=0;i<teile.length;i++){
    const t=teile[i];
    if(!rlEins(t,namen)){ neu.push(t); continue; }
    const m=RL_BEF.exec(t);
    if(!m||rlEins(m[3],namen)||(sep===','&&(/;/.test(t)||(i+1<teile.length&&teile[i+1].trim()&&!RL_BEF.test(teile[i+1])&&!/^\s*(sleep|IF|\{)/.test(teile[i+1]))))) return null;
    const ziele=m[2].split(','), bleibt=ziele.filter(z=>!namen.has(z));
    if(bleibt.length===ziele.length||bleibt.some(z=>rlEins(z,namen))) return null;
    if(bleibt.length) neu.push(m[1]+bleibt.join(',')+m[3]);
  }
  const echt=neu.filter(t=>t.trim()&&!/^\s*sleep\b/i.test(t));
  return {neu:(neu.length?neu:['']).join(sep).trim(),leer:!echt.length};
}
// Auslöser wie "A:on|B:on" ohne die Geräte
function rlAusloeserOhne(aus,namen){
  if(!rlEins(aus,namen)) return {neu:aus,leer:false};
  const teile=/[()]/.test(aus)?null:aus.split('|');
  if(!teile||(teile.length>1&&teile.some(t=>!t.includes(':')&&!rlDev(t)))) return null;
  const bleibt=teile.filter(t=>!namen.has(t.split(':')[0]));
  return bleibt.some(t=>rlEins(t,namen))?null:{neu:bleibt.join('|'),leer:!bleibt.length};
}
// Ergebnis: {art:'raus',neu,modell?} sicherer Vorschlag · {art:'weg'} Regel hätte keinen Sinn mehr
//   {art:'schwer',grund} selbst entscheiden · {art:'dazu'} gehört nur zu diesen Geräten
//   {art:'anzeige'} zeigt nur Werte an
function rlPruefen(typ,def,namen,attr){
  namen=new Set(namen);
  const m=rlModell(attr,typ,def);
  if(m){
    const g=x=>!!x.g&&namen.has(x.g)||(x.k==='befehl'&&rlEins(x.b,namen));
    if(m.nur.some(g)) return {art:'schwer',grund:'bedingung'};
    const ohne=l=>l.filter(x=>!g(x)).map(x=>x.k==='push'?{...x,text:x.text.replace(/\[([\w.]+):[\w.-]+\]/g,(t,n)=>namen.has(n)?'':t).replace(/ +/g,' ').trim()||'Meldung'}:x);
    const wenn=m.wenn.filter(x=>!g(x)), dann=ohne(m.dann), sonst=ohne(m.sonst);
    if([...m.dann,...m.sonst].some(x=>x.k==='befehl'&&g(x))) return {art:'schwer',grund:'code'};
    if(!wenn.length||!dann.concat(sonst).some(x=>x.k!=='warten')) return {art:'weg',grund:wenn.length?'aktion':'ausloeser'};
    const neu={...m,wenn,dann,sonst}; return {art:'raus',modell:neu,neu:rlBau(neu,'').def};
  }
  if(typ==='notify'||typ==='at'){
    const z=rlZerlegen(typ,def); if(!z) return {art:'schwer',grund:'code'};
    const a=typ==='at'?(rlEins(z.aus,namen)?null:{neu:z.aus}):rlAusloeserOhne(z.aus,namen); if(!a) return {art:'schwer',grund:'ausloeser'};
    if(a.leer) return {art:'weg',grund:'ausloeser'};
    const b=rlBefehleOhne(z.bef,namen,';'); if(!b) return {art:'schwer',grund:/^\s*IF\s*\(/.test(z.bef)?'bedingung':'code'};
    return b.leer?{art:'weg',grund:'aktion'}:{art:'raus',neu:a.neu+z.zw+b.neu};
  }
  if(typ==='DOIF'){
    const t=rlDoif(def); if(!t) return {art:'schwer',grund:'code'};
    if(t.some(x=>x.art==='bed'&&rlEins(x.s,namen))) return {art:'schwer',grund:'bedingung'};
    let ok=true, etwas=false;
    const neu=t.map(x=>{ if(x.art!=='tun') return x; const b=rlBefehleOhne(x.s,namen,','); if(!b){ ok=false; return x; } if(!b.leer) etwas=true; return {...x,s:b.leer?'':b.neu}; });
    return !ok?{art:'schwer',grund:'code'}:etwas?{art:'raus',neu:rlDoifText(neu)}:{art:'weg',grund:'aktion'};
  }
  if(typ==='sequence') return {art:'weg',grund:'ausloeser'};
  if(typ==='structure'){
    const w=def.split(/\s+/), neu=w.filter((x,i)=>i===0||!namen.has(x));
    return neu.length>1?{art:'raus',neu:neu.join(' ')}:{art:'weg',grund:'aktion'};
  }
  if(typ==='FileLog'){
    const f=/^(\S+\s+)(\S+)([\s\S]*)$/.exec(def), a=f&&rlAusloeserOhne(f[2],namen);
    return !a?{art:'anzeige'}:a.leer?{art:'dazu'}:{art:'raus',neu:f[1]+a.neu+f[3]};
  }
  if(typ==='WeekdayTimer'||typ==='weekprofile'||typ==='RandomTimer'||typ==='Heating_Control') return namen.has(def.split(/\s+/)[typ==='RandomTimer'?1:0])?{art:'dazu'}:{art:'schwer',grund:'code'};
  if(typ==='watchdog') return {art:'schwer',grund:'ausloeser'};
  return /^(readingsGroup|SVG|weblink|logProxy|readingsProxy|statistics|average|dummy|cmdalias|monitoring)$/.test(typ)?{art:'anzeige'}:{art:'schwer',grund:'code'};
}

// ── Baukasten: Modell -> FHEM ────────────────────────────
// wenn:  geraet{g,r,w} wert{g,r,op,w,min} uhr{zeit,tage} sonne{auf,min,tage,frueh,spaet}
//        intervall{min} funkstille{g,min} doppelt{g,r,w,sek} start
// nur:   geraet{g,r,op,w} zeit{von,bis} tage{tage} hell{hell}
// dann/sonst: set{g,b} warten{sek} push{text} befehl{b}
const rlZeit=s=>{ s=Math.max(0,Math.round(s)); const z=n=>String(n).padStart(2,'0'); return `${z(Math.floor(s/3600))}:${z(Math.floor(s/60)%60)}:${z(s%60)}`; };
const rlRegex=w=>String(w).trim().replace(/[.*+?^${}()|[\]\\\/]/g,'\\$&').replace(/[\s:;"]/g,'.');
const rlWert=w=>String(w).trim().replace(/["\\]/g,'');
const rlZahl=w=>String(w).trim().replace(',','.');
const RL_ZUSTAND=r=>r==='state'||r==='STATE';
// Tastendruck an HomeMatic: "Short 1_12 (to vccu)", "LongRelease 4_12 …"
const RL_DRUCK={kurz:'Short',lang:'LongRelease'};
const rlEreignis=x=>x.g+':'+(x.r==='druck'?RL_DRUCK[x.w]+'.*':RL_ZUSTAND(x.r)?(x.w===''?'.*':rlRegex(x.w)):x.r+':.'+(x.w===''?'*':rlRegex(x.w)));
const rlLese=(x,q,zahl)=>`[${q}${x.g}${x.r==='STATE'?(zahl?':&STATE':''):':'+x.r}${zahl?':d':''}]`;
const rlTageCode=t=>`index("${t}",$wday)>=0`;
function rlBedingung(x,doif){
  if(x.k==='zeit') return x.von<=x.bis?`($hms ge "${x.von}" and $hms lt "${x.bis}")`:`($hms ge "${x.von}" or $hms lt "${x.bis}")`;
  if(x.k==='tage') return rlTageCode(x.tage);
  if(x.k==='hell') return x.hell?'isday()':'!isday()';
  const z=/[<>]/.test(x.op);
  return `${rlLese(x,doif?'?':'',z)} ${z?`${x.op} ${rlZahl(x.w)}`:`${x.op==='nicht'?'ne':'eq'} "${rlWert(x.w)}"`}`;
}
const rlPushText=t=>String(t).replace(/[;{}()"\n]/g,' ').replace(/\s+/g,' ').trim();
const rlBefehl=x=>x.k==='set'?`${x.sr?'setreading':'set'} ${x.g} ${x.b}`:x.k==='warten'?`sleep ${x.sek}`:x.k==='push'?`set ${RL_PUSH} ${rlPushText(x.text)}`:x.b.trim();
const rlKette=l=>l.map(rlBefehl).join('; ');
const rlKlammer=l=>{ const k=rlKette(l); return /,/.test(k)?`((${k}))`:`(${k})`; };
function rlWennDann(m){
  const zusatz=[]; const t=m.wenn.length===1&&m.wenn[0].tage; if(t&&t.length<7) zusatz.push(rlTageCode(t));
  const c=[...zusatz,...m.nur.map(x=>rlBedingung(x,false))];
  if(!c.length) return rlKette(m.dann);
  // IF trennt Befehle mit Kommas; ein Befehl, der selbst eines enthält, steht in Klammern
  const l=x=>`(${x.map(rlBefehl).map(b=>/,/.test(b)&&!/^\{/.test(b)?`(${b})`:b).join(', ')})`.replace(/;/g,';;');
  return `IF (${c.join(' and ')}) ${l(m.dann)}${m.sonst.length?' ELSE '+l(m.sonst):''}`;
}
const rlSonne=(x,f)=>`{${x.auf?'sunrise':'sunset'}(${Math.round(x.min||0)*60}${x.frueh||x.spaet?`,"${x.frueh||'00:00'}","${x.spaet||'23:59'}"`:''})}`;
function rlBau(m,name){
  const w=m.wenn, e=w[0], attr={}, hilf=[]; let typ,def;
  const pause=m.pause>0;
  if(e.k==='wert'){
    typ='DOIF'; const z=/[<>]/.test(e.op), b=z?`${rlLese(e,'',true)} ${e.op} ${rlZahl(e.w)}`:`${rlLese(e,'')} ${e.op==='nicht'?'ne':'eq'} "${rlWert(e.w)}"`;
    def=`(${[b,...m.nur.map(x=>rlBedingung(x,true))].join(' and ')}) ${rlKlammer(m.dann)}${m.sonst.length?` DOELSEIF (not (${b})) ${rlKlammer(m.sonst)}`:''}`;
    if(e.min>0) attr.wait=`${Math.round(e.min*60)}${m.sonst.length?':0':''}`;
  }else if(w.length>1&&!w.every(x=>x.k==='geraet')){
    typ='DOIF'; attr.do='always';
    const a=w.map(x=>x.k==='geraet'?`["^${x.g.replace(/\./g,'\\.')}$:^${x.r==='druck'?RL_DRUCK[x.w]:RL_ZUSTAND(x.r)?'':x.r+': '}${x.w===''||x.r==='druck'?'':rlRegex(x.w)+'$'}"]`:`[${x.k==='uhr'?x.zeit:rlSonne(x)}${x.tage&&x.tage.length<7?'|'+x.tage:''}]`), o=a.length>1?`(${a.join(' or ')})`:a[0];
    const n=m.nur.map(x=>rlBedingung(x,true));
    def=`(${[o,...n].join(' and ')}) ${rlKlammer(m.dann)}${m.sonst.length&&n.length?` DOELSEIF (${a.join(' or ')}) ${rlKlammer(m.sonst)}`:''}`;
  }else if(e.k==='geraet'){ typ='notify'; def=w.map(rlEreignis).join('|')+' '+rlWennDann(m); }
  else if(e.k==='start'){ typ='notify'; def='global:INITIALIZED '+rlWennDann(m); }
  else if(e.k==='uhr'){ typ='at'; def=`*${e.zeit}:00 ${rlWennDann(m)}`; }
  else if(e.k==='sonne'){ typ='at'; def=`*${rlSonne(e)} ${rlWennDann(m)}`; }
  else if(e.k==='intervall'){ typ='at'; def=`+*${rlZeit(e.min*60)} ${rlWennDann(m)}`; }
  else if(e.k==='funkstille'){ typ='watchdog'; def=`${e.g}:.* ${rlZeit(e.min*60)} SAME ${rlWennDann(m)}`; attr.autoRestart='1'; attr.activateOnStart='1'; }
  else if(e.k==='doppelt'){ const f=name+'.Folge', r=rlEreignis(e); hilf.push({name:f,typ:'sequence',def:`${r} ${e.sek||1} ${r}`}); typ='notify'; def=`${f}:trigger ${rlWennDann(m)}`; }
  if(pause){ if(typ==='DOIF') attr.cmdpause=`${m.pause*60}`; else if(typ==='notify') attr.disabledAfterTrigger=`${m.pause*60}`; }
  return {typ,def,attr,hilf};
}
const RL_ATTR=['wait','do','cmdpause','disabledAfterTrigger','autoRestart','activateOnStart'];
const rlPauseGeht=m=>m.wenn[0]&&['geraet','wert','doppelt'].includes(m.wenn[0].k);
// Das gespeicherte Modell gilt nur, solange niemand die Regel in FHEM von Hand geändert hat
function rlModell(attr,typ,def,name){
  try{
    const m=JSON.parse(attr?.autodashRegel||''); if(!m||!m.wenn) return null;
    const b=rlBau(m,name||(/^(\S+)\.Folge:trigger /.exec(def)||[])[1]||''); return b.typ===typ&&b.def===def?m:null;
  }catch{ return null; }
}
// Einfache Regeln übernehmen, die nicht mit dem Baukasten entstanden sind
function rlLesen(typ,def){
  const z=rlZerlegen(typ,def); if(!z||/^\s*[{"]/.test(z.bef)) return null;
  const teile=rlTeilen(z.bef,';'); if(!teile) return null;
  const dann=[]; for(const t of teile.map(x=>x.trim()).filter(Boolean)){
    const s=/^set\s+([\w.]+)\s+([^;{}"$]+)$/.exec(t), w=/^sleep\s+(\d+(?:\.\d+)?)$/.exec(t);
    if(s) dann.push({k:'set',g:s[1],b:s[2].trim()}); else if(w) dann.push({k:'warten',sek:+w[1]}); else return null;
  }
  let wenn=[];
  if(typ==='notify') for(const t of z.aus.split('|')){ const e=/^([\w.]+):(?:([\w.-]+):\.)?([\w.-]+)$/.exec(t); if(!e||!rlDev(e[1])) return null; wenn.push({k:'geraet',g:e[1],r:e[2]||'state',w:e[3]}); }
  else{ const u=/^\*(\d\d:\d\d)(?::00)?$/.exec(z.aus), s=/^\*\{(sunset|sunrise)\((-?\d*)(?:,"(\d\d:\d\d)(?::00)?","(\d\d:\d\d)(?::00)?")?\)\}$/.exec(z.aus);
    if(u) wenn=[{k:'uhr',zeit:u[1],tage:'0123456'}]; else if(s&&(+s[2]||0)%60===0) wenn=[{k:'sonne',auf:s[1]==='sunrise',min:(+s[2]||0)/60,tage:'0123456',frueh:s[3]||'',spaet:s[4]||''}]; else return null; }
  if(!dann.length||!wenn.length) return null;
  const m={v:1,wenn,nur:[],dann,sonst:[],pause:0}, n=x=>x.replace(/\\/g,'').replace(/\s+/g,' ').replace(/ ?; ?/g,';').replace(/^\*(\d\d:\d\d) /,'*$1:00 ').replace(/\(0\)/,'()').replace(/"(\d\d:\d\d):00"/g,'"$1"').trim();
  return n(rlBau(m,'').def)===n(def.replace(/;\s*$/,''))?m:null;
}

// ── In normalen Worten ───────────────────────────────────
const RL_WT=['So','Mo','Di','Mi','Do','Fr','Sa'];
function rlTage(t){ if(!t||t.length>=7) return 'täglich'; const s=[...t].sort().join(''); return s==='12345'?'Montag bis Freitag':s==='06'?'am Wochenende':[1,2,3,4,5,6,0].filter(d=>s.includes(d)).map(d=>RL_WT[d]).join(', '); }
const rlDauer=s=>s%3600===0&&s?`${s/3600} ${s===3600?'Stunde':'Stunden'}`:s%60===0&&s?`${s/60} ${s===60?'Minute':'Minuten'}`:`${String(s).replace('.',',')} ${s==1?'Sekunde':'Sekunden'}`;
const RL_R={state:'',STATE:'',temperature:'Temperatur',measuredTemperature:'Temperatur',tC:'Temperatur',params_temperature_0_tC:'Temperatur',rh:'Luftfeuchte',params_humidity_0_rh:'Luftfeuchte',battery_percent:'Batterie',params_devicepower_0_battery_percent:'Batterie','measured-temp':'Temperatur',humidity:'Luftfeuchte',battery:'Batterie',batteryPercent:'Batterie',power:'Leistung',pct:'Stellung',brightness:'Helligkeit',motion:'Bewegung',presence:'Anwesenheit',contact:'Kontakt',valveposition:'Ventil',desiredTemperature:'Zieltemperatur','desired-temp':'Zieltemperatur',SOLL:'Zieltemperatur',IST:'Temperatur'};
const rlRead=r=>r in RL_R?RL_R[r]:r.replace(/_/g,' ');
function rlArt(n){ const d=rlDev(n); return d?detectNaturalType(d).type:''; }
function rlSetText(g,b){
  const n=g.split(',').map(rlName).join(' und '), art=rlArt(g.split(',')[0]), somfy=rlDev(g)?.Internals?.TYPE==='SOMFY'; let m; b=b.trim();
  if(m=/^(?:desired-temp|desiredTemperature|SOLL)\s+([\d.]+)$/.exec(b)) return `${n} wird auf ${m[1].replace('.',',')} °C gestellt`;
  if(art==='shutter'){
    if(/^(Hoch|up|open|pct 100)$/i.test(b)||(b==='on'&&!somfy)||(b==='off'&&somfy)) return `${n} fährt hoch`;
    if(/^(Runter|down|closed?|pct 0)$/i.test(b)||(b==='off'&&!somfy)||(b==='on'&&somfy)) return `${n} fährt herunter`;
    if(m=/^(?:pct|position)\s+(\d+)$/.exec(b)) return `${n} fährt auf ${m[1]} %`;
    if(/^(my|go-my)$/i.test(b)) return `${n} fährt auf die my-Stellung`; if(b==='stop') return `${n} hält an`;
  }
  if(m=/^(on|off) (\d)$/.exec(b)) return `${n}, Kanal ${m[2]} geht ${m[1]==='on'?'an':'aus'}`;
  if(b==='on') return `${n} geht an`; if(b==='off') return `${n} geht aus`; if(b==='toggle') return `${n} wechselt an/aus`;
  if(m=/^on-for-timer\s+(\d+)$/.exec(b)) return `${n} geht für ${rlDauer(+m[1])} an`;
  if(m=/^(?:pct|dim|brightness)\s+(\d+)$/.exec(b)) return `${n} geht auf ${m[1]} %`;
  return `${n}: ${b}`;
}
function rlMeldet(g,r,w){
  const n=rlName(g), l=rlRead(r);
  if(r==='druck') return `${n} ${w} gedrückt wird`;
  // Funktion Anwesenheit: das ganze Haus oder eine Person
  if(!l&&/^(present|absent)$/.test(w)&&/^(Anwesenheit$|Anwesend\.)/.test(g)) return g==='Anwesenheit'?(w==='absent'?'alle weg sind':'jemand nach Hause kommt'):`${n} ${w==='absent'?'das Haus verlassen hat':'nach Hause kommt'}`;
  if(w==='') return `${n} ${l?l+' ändert':'etwas meldet'}`;
  const t=!l&&{single_push:'kurz',double_push:'doppelt',triple_push:'dreifach',long_push:'lang'}[w]; if(t) return `${n} ${t} gedrückt wird`;
  if(!l&&rlArt(g)==='shutter'){ if(/^(Hoch|up)$/i.test(w)) return `${n} hochfahren soll`; if(/^(Runter|down)$/i.test(w)) return `${n} herunterfahren soll`; if(w==='my') return `${n} auf die my-Stellung fahren soll`; }
  if(!l){ if(/^on$/i.test(w)&&rlArt(g)!=='shutter') return `${n} angeht`; if(/^off$/i.test(w)&&rlArt(g)!=='shutter') return `${n} ausgeht`; if(/^open$/i.test(w)) return `${n} geöffnet wird`; if(/^closed$/i.test(w)) return `${n} geschlossen wird`; return `${n} „${w}“ meldet`; }
  return `${n} ${l} „${w}“ meldet`;
}
const rlOp={'>':'über','<':'unter','ist':'','nicht':'nicht'};
function rlWennText(x){
  switch(x.k){
    case 'geraet': return rlMeldet(x.g,x.r,x.w);
    case 'wert': if(/^(Anwesenheit$|Anwesend\.)/.test(x.g)&&/^(present|absent)$/.test(x.w)&&!/[<>]/.test(x.op)){ const da=(x.w==='present')!==(x.op==='nicht'); return x.g==='Anwesenheit'?(da?'jemand zuhause ist':'niemand zuhause ist'):`${rlName(x.g)} ${da?'zuhause':'unterwegs'} ist`; } return `${rlName(x.g)}${rlRead(x.r)?', '+rlRead(x.r):''} ${/[<>]/.test(x.op)?`${rlOp[x.op]} ${String(x.w).replace('.',',')}`:`${x.op==='nicht'?'nicht ':''}„${x.w}“`} ${x.min>0?`länger als ${rlDauer(x.min*60)} `:''}ist`;
    case 'uhr': return `es ${x.zeit} Uhr ist, ${rlTage(x.tage)}`;
    case 'sonne': return `${x.min?`${rlDauer(Math.abs(x.min)*60)} ${x.min<0?'vor':'nach'} `:'die Sonne '}${x.min?(x.auf?'Sonnenaufgang':'Sonnenuntergang')+' ist':x.auf?'aufgeht':'untergeht'}${x.frueh||x.spaet?`, zwischen ${x.frueh||'0:00'} und ${x.spaet||'23:59'} Uhr`:''}, ${rlTage(x.tage)}`;
    case 'intervall': return `wieder ${rlDauer(x.min*60)} um ${/^1 /.test(rlDauer(x.min*60))?'ist':'sind'}`;
    case 'funkstille': return `${rlName(x.g)} ${rlDauer(x.min*60)} lang nichts meldet`;
    case 'doppelt': return `${rlMeldet(x.g,x.r,x.w)}, zweimal innerhalb von ${rlDauer(x.sek||1)}`;
    case 'start': return 'FHEM startet';
  } return '';
}
function rlNurText(x){
  if(x.k==='zeit') return `es zwischen ${x.von} und ${x.bis} Uhr ist`;
  if(x.k==='tage') return `der Tag passt: ${rlTage(x.tage)}`;
  if(x.k==='hell') return x.hell?'es draußen hell ist':'es draußen dunkel ist';
  return rlWennText({...x,k:'wert'});
}
const rlDannText=x=>x.k==='set'?rlSetText(x.g,x.b):x.k==='warten'?`${rlDauer(x.sek)} warten`:x.k==='push'?`Nachricht aufs Handy: ${x.text.replace(/\[([\w.]+):([\w.-]+)\]/g,(m,g,r)=>`‹${rlName(g)}${rlRead(r)?' '+rlRead(r):''}›`)}`:`FHEM-Befehl: ${x.b}`;
// {wenn:[…], nur:[…], dann:[{t,g:[Namen]}], sonst:[…]} oder null, wenn die Regel eigenen Code enthält
function rlText(typ,def,attr,name){
  const m=rlModell(attr,typ,def,name)||rlLesen(typ,def), tat=l=>l.map(x=>({t:rlDannText(x),g:(x.g||'').split(',')}));
  if(m) return {modell:m,wenn:m.wenn.map(rlWennText),nur:m.nur.map(rlNurText),dann:tat(m.dann),sonst:tat(m.sonst)};
  const befehle=(b,sep)=>{ if(/^\s*[{"]/.test(b)) return null; const t=rlTeilen(b,sep); if(!t||t.some(x=>/^\s*(IF|\{)/.test(x))) return null; return t.map(x=>x.trim()).filter(Boolean).map(x=>{ const s=/^set\s+(\S+)\s+([\s\S]+)$/.exec(x), w=/^sleep\s+([\d.]+)/.exec(x), r=/^setreading\s+(\S+)\s+(\S+)\s+([\s\S]+)$/.exec(x); return {t:r?`${rlName(r[1])}: ${rlRead(r[2])||'Zustand'} wird „${r[3]}“`:s?rlSetText(s[1],s[2]):w?`${rlDauer(+w[1])} warten`:x,g:s?s[1].split(','):r?[r[1]]:[]}; }); };
  if(typ==='DOIF'){
    const t=rlDoif(def); if(!t) return null; const faelle=[];
    for(const x of t){ if(x.art==='bed') faelle.push({wenn:[rlBedText(x.s)],nur:[],dann:[],sonst:[]}); else if(x.art==='tun'){ const b=befehle(x.s,','); if(!b) return null; const f=faelle[faelle.length-1]; if(/DOELSE\s*$/.test(t[t.indexOf(x)-1]?.s||'')) f.sonst.push(...b); else f.dann.push(...b); } }
    return {...faelle[0],mehr:faelle.slice(1)};
  }
  if(typ==='sequence'){ const q=/^([\w.]+):(\S+)\s+([\d.]+)\s+([\w.]+):(\S+)$/.exec(def.trim()); return q?{wenn:[q[1]===q[4]&&q[2]===q[5]?`${rlMeldet(q[1],'state',q[2])}, zweimal innerhalb von ${rlDauer(+q[3])}`:`${rlMeldet(q[1],'state',q[2])} und innerhalb von ${rlDauer(+q[3])} ${rlMeldet(q[4],'state',q[5])}`],nur:[],dann:[{t:`„${name||'Folge'}“ löst aus`,g:[]}],sonst:[]}:null; }
  const takt=typ==='at'&&/^\+\*(\d+):(\d+)(?::(\d+))?\s/.exec(def);
  const z=rlZerlegen(typ,def), b=z&&befehle(z.bef,';'); if(!b) return null;
  const e=/^([\w.]+):([\s\S]*)$/.exec(z.aus);
  return {wenn:[takt?rlWennText({k:'intervall',min:takt[1]*60+ +takt[2]+(takt[3]||0)/60}):typ==='at'?`die Uhr „${z.aus.replace(/^[+*]+/,'')}“ erreicht`:e&&!/\|/.test(z.aus)?rlMeldet(e[1],'state',e[2]==='.*'?'':e[2]):`„${z.aus}“ gemeldet wird`],nur:[],dann:b,sonst:[]};
}
// Bedingungen von DOIF lesbarer machen, ohne sie zu deuten
function rlBedText(s){
  return s.trim().replace(/\[\??([\w.]+)(?::([\w.&-]+))?(?::d\d?)?\]/g,(m,g,r)=>rlName(g)+(r&&rlRead(r)?' '+rlRead(r):'')).replace(/\[(\d\d:\d\d)(?::\d\d)?-(\d\d:\d\d)(?::\d\d)?\]/g,'zwischen $1 und $2 Uhr').replace(/\[(\d\d:\d\d)(?::\d\d)?\]/g,'$1 Uhr')
    .replace(/\s+eq\s+"([^"]*)"/g,' „$1“ ist').replace(/\s+ne\s+"([^"]*)"/g,' nicht „$1“ ist').replace(/\s+(?:and|&&)\s+/g,' und ').replace(/\s+(?:or|\|\|)\s+/g,' oder ').replace(/\s+/g,' ');
}
[rlHat,rlEins,rlTauschen,rlSicher,rlMuster,rlTeilen,rlDoif,rlZerlegen,rlPruefen,rlBau,rlModell,rlLesen,rlText,rlArt,rlTage,rlWennText,rlNurText].forEach(f=>{ window[f.name]=f; });
Object.assign(window,{rlBefehl,rlDannText,rlPauseGeht,rlPushText,rlDoifText,RL_TYPEN,RL_PUSH,RL_ATTR,rlDauer,rlDev,rlName,rlRead,rlZahl});

// Screen-Modul: Geräteverwaltung. Alle Geräte ansehen, umbenennen, einordnen,
// ersetzen und löschen. Was am Gerät hängt, findet regeln-logik.js.
//
// Gelöschtes liegt 30 Tage im Reading "papierkorb" von AutoDash_Config. Jeder Eintrag
// enthält Definition, Attribute und Werte der Geräte und den alten Stand geänderter Regeln.
const GV={v:'liste',weg:[],dev:'',suche:'',filter:'alle',an:new Set(),bestand:null,korb:null,wahl:{},fehler:'',laden:''};
const E=escapeHtml, KORB_TAGE=30;
const gvAttrEgal=/^(alias|comment|room|group|label|icon|sortby|webCmd|webCmdLabel|devStateIcon|devStateStyle|setList|readingList|userattr|widgetOverride|autodashRegel|autodashBlu|structexclude|verbose)$/;
// Diese Namen stehen fest im Programm (Sonnenschutz, Zeitsteuerung, Ferien, Nachrichten)
const GV_FEST=/^(Sonnenschutz|Benachrichtigungen|Ferienplaner|Anwesenheit|Anwesend|Heizabsenkung|Heizkomfort|Verlauf|Wetterbericht|AutoStand|Familienkalender|Heizungslernen)(\.|$)|^(Sommermodus|Tageszeit|Astro|Sonnen(auf|unter)gang\.Check|Rolladen\.Zeitsteuerung.*|RolladenTimer.*|AutoDash_Config|Dashboard_Modules)$/;
const gvIstRegel=t=>RL_TYPEN.test(t);

// ── Zugriff auf FHEM ─────────────────────────────────────
// Texte gehen hexadezimal hin und zurück. So müssen Strichpunkte, Umbrüche und
// Anführungszeichen in fremden Regeln nirgends umgeschrieben werden.
const gvHex=s=>[...new TextEncoder().encode(s)].map(x=>x.toString(16).padStart(2,'0')).join('');
const gvAus=h=>new TextDecoder().decode(new Uint8Array((h||'').match(/../g)?.map(x=>parseInt(x,16))||[]));
const GV_H='my $h=sub{my $x=shift//"";$x=Encode::encode("UTF-8",$x) if(utf8::is_utf8($x));unpack("H*",$x)};';
const gvFest=n=>GV_FEST.test(n)||Object.values(ssQuellen()).includes(n);
async function gvTu(fn,text){
  const a=await gaPerl(`{my $x=pack("H*","${gvHex(text)}");$x=Encode::decode("UTF-8",$x) if($main::unicodeEncoding);my $r=${fn}(undef,$x);defined($r)?$r:""}`);
  if(a) throw new Error(a.replace(/<[^>]+>/g,' ').slice(0,300));
}
// Gibt es den Eintrag? Module lassen beim Umbenennen manchmal leere Reste zurück, die FHEM
// selbst als Fehler meldet; sie würden den Namen blockieren und kommen weg.
const gvDa=async n=>await gaPerl(`{my $d=$defs{"${n}"};if($d&&!$d->{TYPE}){delete $defs{"${n}"};$d=0;}$d?1:0}`)==='1';
async function gvBestand(neu){
  if(GV.bestand&&!neu) return GV.bestand;
  const r=await gaPerl(`{${GV_H}join("\\n",map{my $d=$_;my $a=$attr{$d}||{};join(" ",map{$h->($_)."."}("$d","$defs{$d}{TYPE}",$defs{$d}{DEF}//"",map{($_,$a->{$_})}grep{!/^(devStateIcon|setList|readingList|widgetOverride)$/}sort keys %$a))}grep{$defs{$_}{TYPE}&&!$defs{$_}{TEMPORARY}}sort keys %defs)}`);
  GV.bestand=r.split('\n').filter(Boolean).map(z=>{ const f=z.split(' ').map(x=>gvAus(x.replace(/\.$/,''))), attr={}; for(let i=3;i<f.length;i+=2) attr[f[i]]=f[i+1]; return {n:f[0],t:f[1],def:f[2],attr}; });
  return GV.bestand;
}
const gvZeile=n=>GV.bestand?.find(x=>x.n===n);
async function gvNeuLaden(){
  const d=await fhemJson('jsonlist2'); S.allDevices=(d.Results||[]).filter(x=>!EXCLUDED_TYPES.includes(x.Internals?.TYPE||'')); S.filtered=S.allDevices;
  S.allDevices.forEach(x=>{ const o={}; Object.entries(x.Readings||{}).forEach(([k,v])=>{ o[k]=v.Value; }); if(x.Internals?.STATE) o.state=x.Internals.STATE; S.deviceStates[x.Internals.NAME]=o; });
  await gvBestand(true);
}
// Vollständiger Stand von Geräten und Regeln, in der gegebenen Reihenfolge
async function gvSichern(namen){
  if(!namen.length) return [];
  const r=await gaPerl(`{${GV_H}join("\\n",map{my $d=$_;my $a=$attr{$d}||{};my $r=$defs{$d}{READINGS}||{};(join(" ","D",map{$h->($_)."."}($d,$defs{$d}{TYPE},$defs{$d}{DEF})),(map{join(" ","A",$h->($_).".",$h->($a->{$_}).".")}sort keys %$a),(map{join(" ","R",$h->($_).".",$h->($r->{$_}{VAL}).".",$h->($r->{$_}{TIME}).".")}sort keys %$r))}grep{$defs{$_}}(${namen.map(n=>`"${n}"`).join(',')}))}`);
  const out=[]; for(const z of r.split('\n')){ const [k,...f]=z.split(' ').map((x,i)=>i?gvAus(x.replace(/\.$/,'')):x);
    if(k==='D') out.push({n:f[0],t:f[1],def:f[2],attr:{},werte:[]}); else if(k==='A') out[out.length-1].attr[f[0]]=f[1]; else if(k==='R') out[out.length-1].werte.push(f); }
  return out;
}
async function gvAnlegen(g,ziel){
  await gvTu('CommandDefine',`${ziel} ${g.t}${g.def?' '+g.def:''}`);
  const nicht=[], a=Object.entries(g.attr).sort(([x],[y])=>(y==='userattr')-(x==='userattr'));
  if(g.attr.autodashTyp||g.attr.autodashRegel) await gvAttrErlauben();
  for(const [k,v] of a) try{ await gvTu('CommandAttr',`${ziel} ${k} ${v}`); }catch{ if(gvAus(await gaPerl(`{${GV_H}$h->(AttrVal("${ziel}","${k}",""))}`))!==v) nicht.push(k); }
  if(g.werte?.length) await gaPerl(`{my $d=$defs{"${ziel}"};for my $z (qw(${g.werte.map(w=>w.map(gvHex).join('.')).join(' ')})){my ($r,$v,$t)=map{my $x=pack("H*",$_//"");$x=Encode::decode("UTF-8",$x) if($main::unicodeEncoding);$x}split(/\\./,$z);setReadingsVal($d,$r,$v,$t);}""}`);
  return nicht;
}
const gvAttrErlauben=()=>gaPerl('{addToAttrList("autodashTyp");addToAttrList("autodashRegel");""}');

// ── Papierkorb ───────────────────────────────────────────
async function gvKorbLesen(){
  let l=[]; try{ l=JSON.parse(gvAus(await gaPerl(`{${GV_H}$h->(ReadingsVal("${CFG_DEVICE}","papierkorb",""))}`))||'[]'); }catch(e){ throw new Error('Der Papierkorb ist nicht lesbar: '+e.message); }
  GV.korb=l.filter(x=>Date.now()-x.zeit<KORB_TAGE*864e5); return GV.korb;
}
async function gvKorbSchreiben(l){ GV.korb=l; await ensureConfigDevice();
  // nicht mit setreading: FHEM würde darin "[Gerät:Wert]" durch den Wert ersetzen
  await gaPerl(`{my $x=pack("H*","${gvHex(JSON.stringify(l))}");$x=Encode::decode("UTF-8",$x) if($main::unicodeEncoding);readingsSingleUpdate($defs{"${CFG_DEVICE}"},"papierkorb",$x,0);""}`); }

// ── Was hängt an einem Gerät? ────────────────────────────
// Bei HomeMatic besteht ein Gerät aus mehreren FHEM-Einträgen, die nur zusammen gelöscht werden
function gvEinheit(n){
  const d=gvZeile(n); if(!d||d.t!=='CUL_HM') return [n];
  const id=d.def.trim().slice(0,6); if(!/^[0-9A-F]{6}$/i.test(id)) return [n];
  return GV.bestand.filter(x=>x.t==='CUL_HM'&&x.def.trim().slice(0,6)===id).sort((a,b)=>a.def.length-b.def.length||a.def.localeCompare(b.def)).map(x=>x.n);
}
// "A,!B,C=D" ohne die genannten Geräte
const gvListeOhne=(v,namen)=>v.split(',').filter(x=>!x.replace(/^!/,'').split('=').some(y=>namen.has(y.trim()))).join(',');
const GV_LISTEN=/^(mitglieder|raumZuordnung|heizung)$/;
function gvBetroffen(liste){
  const namen=new Set(liste), out={dazu:[],regeln:[],helfer:[],attrs:[],zeigt:[],dash:[]}, fertig=new Set();
  for(let runde=0;runde<3;runde++) for(const x of GV.bestand){
    if(namen.has(x.n)&&!out.regeln.some(r=>r.n===x.n)||fertig.has(x.n)) continue;
    const log=x.t==='FileLog', modell=x.attr.autodashRegel||'';
    if(rlEins(log?x.def.replace(/^\S+/,''):x.def,namen)||rlEins(modell,namen)){
      // Doppel-Auslöser aus dem Baukasten: gehört zur Regel und folgt ihrer Entscheidung
      if(/\.Folge$/.test(x.n)&&gvZeile(x.n.slice(0,-6))?.attr.autodashRegel){ out.helfer.push(x); fertig.add(x.n); continue; }
      const p=rlPruefen(x.t,x.def,namen,x.attr); fertig.add(x.n);
      if(p.art==='dazu'){ out.dazu.push(x.n); namen.add(x.n); }
      else if(x.t==='SVG'&&out.dazu.some(n=>rlHat(x.def.split(':')[0],n))) out.dazu.push(x.n);
      else if(p.art==='anzeige') out.zeigt.push(x.n);
      else{ out.regeln.push({...x,p}); if(x.t==='sequence') namen.add(x.n); }
    }
    if(runde===0) for(const [a,v] of Object.entries(x.attr)){
      if(gvAttrEgal.test(a)||!rlEins(v,namen)) continue;
      if(GV_LISTEN.test(a)) out.attrs.push({n:x.n,a,vor:v,nach:gvListeOhne(v,namen)}); else if(!out.zeigt.includes(x.n)) out.zeigt.push(x.n);
    }
  }
  return out;
}
// Einstellungen von AutoDash zu einem Gerät: neu=null entfernt sie und gibt sie zurück
const GV_MAPS=['humidityMap','weekprofileMap','weekdayTimerMap','deviceConfig','deviceCategoryOverride','sensorTabOverride','heatingTabOverride'];
const GV_LIST=['homePinnedDevices','adminPinnedDevices','sensorTabOrder','heatingTabOrder'], GV_SETS=['selectedIds','sensorDuplicates'];
function gvDash(alt,neu){
  const b={sets:[],listen:[],maps:{},wert:[],raeume:[]}, t=(l,id,x)=>{ const i=l.indexOf(id); if(i<0) return -1; const da=x&&l.includes(x); l.splice(i,1,...(x&&!da?[x]:[])); return i; };
  GV_SETS.forEach(k=>{ if(S[k]?.delete(alt)){ b.sets.push(k); if(neu) S[k].add(neu); } });
  GV_LIST.forEach(k=>{ const i=t(S[k]||[],alt,neu); if(i>=0) b.listen.push([k,i]); });
  GV_MAPS.forEach(k=>{ const m=S[k]||{}; if(alt in m){ b.maps[k]=m[alt]; if(neu) m[neu]=m[alt]; delete m[alt]; } if(/Map$/.test(k)) Object.entries(m).forEach(([a,v])=>{ if(v===alt){ b.wert.push([k,a]); if(neu) m[a]=neu; else delete m[a]; } }); });
  S.rooms.forEach(r=>['','sensor:'].forEach(v=>{ const i=t(r.deviceIds,v+alt,neu&&v+neu); if(i>=0) b.raeume.push([r.id,v,i,r.name]); }));
  if(S.deviceStates[alt]&&neu){ S.deviceStates[neu]=S.deviceStates[alt]; } delete S.deviceStates[alt];
  return b;
}
function gvDashZurueck(n,b){
  b.sets.forEach(k=>S[k].add(n)); b.listen.forEach(([k,i])=>{ if(!S[k].includes(n)) S[k].splice(i,0,n); });
  Object.entries(b.maps).forEach(([k,v])=>{ S[k][n]=v; }); b.wert.forEach(([k,a])=>{ S[k][a]=n; });
  b.raeume.forEach(([id,v,i,name])=>{ let r=S.rooms.find(x=>x.id===id); if(!r){ r={id,name,deviceIds:[]}; S.rooms.push(r); } if(!r.deviceIds.includes(v+n)) r.deviceIds.splice(i,0,v+n); });
}

// ── Löschen und zurückholen ──────────────────────────────
// Vorschlag für eine Regel; '' heißt: erst entscheiden
const gvVorschlag=r=>({raus:'raus',weg:'weg'}[r.p.art]||'');
const gvWahl=r=>GV.wahl[r.n]||{was:gvVorschlag(r)};
const gvOffen=()=>GV.betroffen.regeln.filter(r=>{ const w=gvWahl(r); return !w.was||(w.was==='tausch'&&!w.ziel); });
async function gvRegelAendern(r,w,namen){
  if(w.was==='raus'){
    if(r.p.modell&&rlBau(r.p.modell,r.n).typ!==r.t) await rgSchreiben(r.p.modell,r.n,r.attr.alias||'',true);
    else{ await gvTu('CommandModify',`${r.n} ${r.p.neu}`); if(r.p.modell) await gvTu('CommandAttr',`${r.n} autodashRegel ${JSON.stringify(r.p.modell)}`); }
  }else if(w.was==='tausch'){
    let def=r.def, modell=r.attr.autodashRegel; for(const n of namen){ def=rlTauschen(def,n,w.ziel); if(modell) modell=rlTauschen(modell,n,w.ziel); }
    if(modell) await gvTu('CommandAttr',`${r.n} autodashRegel ${modell}`); if(def!==r.def) await gvTu('CommandModify',`${r.n} ${def}`);
  }else if(w.was==='aus') await gvTu('CommandAttr',`${r.n} disable 1`);
}
async function gvEntfernen(namen,titel,opt={}){
  const b=GV.betroffen=gvBetroffen(namen), alle=[...namen,...b.dazu], aendern=b.regeln.filter(r=>['raus','tausch','aus'].includes(gvWahl(r).was)), weg=b.regeln.filter(r=>gvWahl(r).was==='weg').map(r=>r.n);
  for(const h of b.helfer){ const r=b.regeln.find(x=>x.n===h.n.slice(0,-6)), w=r&&gvWahl(r).was; if(w==='weg') weg.push(h.n); else if(w==='tausch') aendern.push({...h,wahl:gvWahl(r)}); }
  await upCfgSichern();
  const e={id:Date.now().toString(36),zeit:Date.now(),titel,namen,geraete:await gvSichern([...alle,...weg]),regeln:await gvSichern(aendern.map(r=>r.n)),attrs:b.attrs,dash:{},ausgetauscht:!!opt.ersatz};
  e.geraete.forEach(g=>{ if(weg.includes(g.n)) g.regel=true; });
  // Erst in den Papierkorb, dann ändern: Bricht etwas ab, lässt sich alles zurückholen
  const korb=await gvKorbLesen(); await gvKorbSchreiben([e,...korb]);
  try{
    for(const r of aendern){ await gvRegelAendern(r,r.wahl||gvWahl(r),namen); }
    for(const a of b.attrs) await gvTu(a.nach?'CommandAttr':'CommandDeleteAttr',a.nach?`${a.n} ${a.a} ${a.nach}`:`${a.n} ${a.a}`);
    // Bei HomeMatic nimmt das Löschen des Geräts seine Kanäle mit
    for(const n of [...weg,...b.dazu.slice().reverse(),...namen]) if(await gvDa(n)) await gvTu('CommandDelete',n);
    if(opt.protokolleWeg) for(const g of e.geraete.filter(x=>x.t==='FileLog')){ const p=g.def.split(/\s+/)[0]; if(namen.some(n=>p.split('/').pop().includes(n))) await gaPerl(`{my $p=pack("H*","${gvHex(p)}");$p=~s/%L/AttrVal("global","logdir","./log")/ge;$p=~s/%./*/g;unlink(glob($p));""}`); }
  }catch(f){
    let mehr=''; try{ await gvZurueck(e.id,true); }catch(g){ mehr=' Das Zurückstellen klappte nicht ganz: '+g.message+' Der Eintrag liegt im Papierkorb.'; }
    throw new Error(`${f.message.replace(/\.?$/,'.')} Es wurde nichts gelöscht.${mehr}`);
  }
  namen.forEach(n=>{ e.dash[n]=gvDash(n,null); });
  const nach=await gvSichern(aendern.map(r=>r.n)); e.nach=Object.fromEntries(nach.map(x=>[x.n,x.def]));
  await gvKorbSchreiben([e,...korb]); await saveConfig(); await fhemPost('save'); await gvNeuLaden();
  return e;
}
async function gvZurueck(id,still){
  const korb=await gvKorbLesen(), e=korb.find(x=>x.id===id); if(!e) throw new Error('Den Eintrag gibt es nicht mehr.');
  await gvBestand(true); const hinweis=[], neu={};
  // Rückweg einer Umstellung: Das neue Gerät trägt denselben Namen und macht Platz
  for(const n of e.statt||[]) if(await gvDa(n)) await gvTu('CommandDelete',n);
  if(e.statt) await gvBestand(true);
  // Hat sich das Gerät inzwischen selbst wieder angemeldet, gäbe es dieselbe Adresse doppelt
  for(const g of e.geraete){ const z=/^(CUL_HM|MAX|SOMFY|IT|EnOcean|ZWave)$/.test(g.t)&&GV.bestand.find(x=>x.t===g.t&&x.def.trim()===g.def.trim()&&x.def.trim()); if(z&&!still) throw new Error(`„${rlName(g.n)}“ hat sich inzwischen neu angemeldet und heißt jetzt „${z.attr.alias||z.n}“. Lösche zuerst diesen Eintrag, dann klappt das Zurückholen.`); }
  for(const g of e.geraete){
    if(gvZeile(g.n)&&still) continue;
    let ziel=g.n; while(gvZeile(ziel)) ziel+='_alt'; if(ziel!==g.n){ hinweis.push(`${g.attr.alias||g.n} heißt in FHEM jetzt ${ziel}`); neu[g.n]=ziel; }
    const x={...g}; for(const [a,b] of Object.entries(neu)) if(a!==g.n) x.def=rlTauschen(x.def,a,b,true);
    // Manche Module legen beim Anlegen des Geräts sofort selbst ein Protokoll an
    if(await gvDa(ziel)) await gvTu('CommandDelete',ziel);
    const nicht=(await gvAnlegen(x,ziel)).filter(k=>!k.startsWith('.')); if(nicht.length) hinweis.push(`${g.attr.alias||g.n}: ${nicht.join(', ')} nicht übernommen`);
  }
  for(const r of e.regeln){
    const z=gvZeile(r.n); if(!z){ await gvAnlegen(r,r.n); continue; }
    if(!still&&e.nach&&z.def!==e.nach[r.n]){ hinweis.push(`Regel ${r.attr.alias||r.n} wurde inzwischen geändert und bleibt so`); continue; }
    if(z.t!==r.t){ await gvTu('CommandDelete',r.n); await gvAnlegen(r,r.n); continue; }
    if(z.def!==r.def) await gvTu('CommandModify',`${r.n} ${r.def}`);
    for(const a of ['disable','autodashRegel']) if((z.attr[a]||'')!==(r.attr[a]||'')) await gvTu(r.attr[a]?'CommandAttr':'CommandDeleteAttr',`${r.n} ${a}${r.attr[a]?' '+r.attr[a]:''}`);
  }
  for(const a of e.attrs){ const z=gvZeile(a.n); if(!z||z.attr[a.a]===a.vor) continue;
    if((z.attr[a.a]||'')===a.nach) await gvTu('CommandAttr',`${a.n} ${a.a} ${a.vor}`);
    else{ const da=(z.attr[a.a]||'').split(',').filter(Boolean), fehlt=a.vor.split(',').filter(x=>!a.nach.split(',').includes(x)&&!da.includes(x)); await gvTu('CommandAttr',`${a.n} ${a.a} ${[...da,...fehlt].join(',')}`); } }
  Object.entries(e.dash||{}).forEach(([n,b])=>gvDashZurueck(neu[n]||n,b));
  try{ await gaMerken(e.geraete.filter(g=>!g.regel).map(g=>neu[g.n]||g.n)); }catch{}
  await gvKorbSchreiben((await gvKorbLesen()).filter(x=>x.id!==id)); await saveConfig(); await fhemPost('save'); await gvNeuLaden();
  return hinweis;
}

// ── Umbenennen und ersetzen ──────────────────────────────
function gvStellen(alt,neu){
  const l=[]; for(const x of GV.bestand){
    if(x.n===alt) continue; const log=x.t==='FileLog';
    if(rlHat(log?x.def.replace(/^\S+/,''):x.def,alt)) l.push({n:x.n,t:x.t,feld:'DEF',vor:x.def,nach:rlTauschen(x.def,alt,neu,log),sicher:rlSicher(x.def,alt)});
    for(const [a,v] of Object.entries(x.attr)) if((!gvAttrEgal.test(a)||a==='autodashRegel')&&rlHat(v,alt)) l.push({n:x.n,t:x.t,feld:a,vor:v,nach:rlTauschen(v,alt,neu),sicher:rlSicher(v,alt)});
  } return l;
}
const gvMuster=(alt,neu)=>GV.bestand.filter(x=>rlMuster(x.def,alt).some(m=>!rlMuster(m,neu).length));
// Eigene Perl-Dateien kann AutoDash nur melden, nicht ändern
async function gvEigenerCode(n){
  const r=await gaPerl(`{my $n=quotemeta("${n}");my @f;for my $f (glob(AttrVal("global","modpath",".")."/FHEM/99_*.pm")){next if($f=~/99_(SUNRISE_EL|Utils)\\.pm$/);if(open(my $h,"<",$f)){local $/;my $t=<$h>;close($h);push @f,(split("/",$f))[-1] if($t=~/(?<![\\w.])$n(?![\\w]|\\.\\w)/);}}join(" ",@f)}`); return r?r.split(' '):[];
}
async function gvStellenAendern(l){
  const fertig=[];
  try{ for(const s of l){ await gvTu(s.feld==='DEF'?'CommandModify':'CommandAttr',s.feld==='DEF'?`${s.n} ${s.nach}`:`${s.n} ${s.feld} ${s.nach}`); fertig.push(s); } }
  catch(e){ for(const s of fertig.reverse()) try{ await gvTu(s.feld==='DEF'?'CommandModify':'CommandAttr',s.feld==='DEF'?`${s.n} ${s.vor}`:`${s.n} ${s.feld} ${s.vor}`); }catch{} throw new Error(`${l[fertig.length]?.n||''}: ${e.message}`); }
}
async function gvUmbenennen(alt,neu,ohne=new Set()){
  if(!/^[A-Za-z0-9_.]+$/.test(neu)) throw new Error('Im technischen Namen sind nur Buchstaben ohne Umlaute, Ziffern, Punkt und Unterstrich erlaubt.');
  if(gvFest(alt)) throw new Error('AutoDash braucht dieses Gerät unter seinem jetzigen technischen Namen.');
  await gvBestand(true); if(await gvDa(neu)) throw new Error(`„${neu}“ gibt es in FHEM schon.`);
  await upCfgSichern(); const zahl=gvStellen(alt,neu).length;
  await gvTu('CommandRename',`${alt} ${neu}`);
  // autocreate benennt das zugehörige Protokoll sofort selbst um, deshalb erst jetzt nachsehen
  await gvBestand(true); const l=gvStellen(alt,neu).filter(s=>!ohne.has(s.n+'|'+s.feld));
  try{ await gvStellenAendern(l); }catch(e){ await gvTu('CommandRename',`${neu} ${alt}`); throw new Error('Nicht umbenannt. '+e.message); }
  gvDash(alt,neu); try{ await gaMerken([neu]); }catch{}
  await saveConfig(); await fhemPost('save'); await gvNeuLaden(); return Math.max(l.length,zahl-ohne.size);
}
async function gvErsetzen(alt,neu){
  const a=gvZeile(alt), n=gvZeile(neu), gleich=a.t===n.t; GV.wahl={};
  // Regeln bleiben unangetastet: Gleich trägt das neue Gerät den alten Namen
  const dazuAlt=gvEinheit(alt); if(dazuAlt.includes(neu)) throw new Error('Das ist dasselbe Gerät.');
  await upCfgSichern();
  const e={id:Date.now().toString(36),zeit:Date.now(),titel:a.attr.alias||alt,namen:dazuAlt,geraete:await gvSichern(dazuAlt),regeln:[],attrs:[],dash:{},ausgetauscht:true};
  await gvKorbSchreiben([e,...await gvKorbLesen()]);
  let umbenannt=false;
  try{
    for(const x of dazuAlt) if(await gvDa(x)) await gvTu('CommandDelete',x);
    await gvTu('CommandRename',`${neu} ${alt}`); umbenannt=true; await gvBestand(true); await gvStellenAendern(gvStellen(neu,alt).filter(s=>s.n!==alt));
  }catch(f){
    if(umbenannt) try{ await gvTu('CommandRename',`${alt} ${neu}`); }catch{}
    try{ await gvZurueck(e.id,true); }catch(g){ throw new Error(`${f.message} Das alte Gerät liegt im Papierkorb.`); } throw new Error(f.message.replace(/\.?$/,'.')+' Es bleibt alles, wie es war.');
  }
  const dash=gvDash(alt,null); gvDash(neu,null); dazuAlt.forEach(x=>gvDash(x,null)); gvDashZurueck(alt,dash);
  for(const k of ['alias','room','group','icon','sortby','autodashTyp',...(gleich?['eventMap','webCmd']:[])]) if(a.attr[k]) try{ await gvTu('CommandAttr',`${alt} ${k} ${a.attr[k]}`); }catch{}
  try{ await gaMerken([alt]); }catch{}
  await saveConfig(); await fhemPost('save'); await gvNeuLaden();
}

// ── Anzeige-Hilfen ───────────────────────────────────────
const GV_SYS={CUL_HM:'HomeMatic',MAX:'MAX!',IT:'Intertechno',SOMFY:'Somfy',EnOcean:'EnOcean',MQTT2_DEVICE:'WLAN',Shelly:'Shelly',ZWave:'Z-Wave',dummy:'virtuell',structure:'Gruppe',HUEDevice:'Hue',CUL_TCM97001:'433 MHz'};
const gvSys=d=>d.Attributes?.autodashBlu?'Bluetooth':GV_SYS[d.Internals.TYPE]||d.Internals.TYPE;
const gvDev=n=>S.allDevices.find(d=>d.Internals?.NAME===n);
const gvTitel=n=>{ const d=gvDev(n); return d?(d.Attributes?.alias||gaTitel(d)):n; };
const gvRaum=n=>S.rooms.find(r=>r.deviceIds.includes(n));
const gvTyp=d=>{ const t=detectNaturalType(d); return {thermostat:'Heizung',shutter:'Rollladen',generic:'Gerät'}[t.type]||t.label; };
// WLAN-Geräte mit Batterie schlafen zwischen den Messungen und melden sich dafür jedes
// Mal ab. "offline" ist bei ihnen normal; gestört sind sie erst, wenn lange nichts kommt.
const GV_SCHLAF=/shelly(plus)?(ht|flood|smoke|dw|motion|trv|button)/i;
// EnOcean-Fühler funken von selbst regelmäßig, auch sie gelten nach einem Tag Stille als gestört.
const gvSchlaeft=d=>d.Internals?.TYPE==='EnOcean'?/sensor|roomCtrl/i.test(d.Attributes?.subType||''):/^(MQTT2?_DEVICE|Shelly)$/.test(d.Internals?.TYPE||'')&&(GV_SCHLAF.test([d.Internals.NAME,d.Internals.DEF,d.Attributes?.readingList].join(' '))||Object.keys(d.Readings||{}).some(k=>/^(params_devicepower_0_)?battery(Percent|_percent|_V)?$/.test(k)));
const gvStumm=d=>{ const t=Math.max(0,...Object.values(d.Readings||{}).map(r=>Date.parse(String(r.Time||'').replace(' ','T'))||0)); return t?(Date.now()-t)/36e5:0; };
function gvProblem(d){
  const r=d.Readings||{}, w=k=>String(r[k]?.Value??''), b=parseFloat(w('batteryPercent')||w('params_devicepower_0_battery_percent')||w('battery_percent')||'NaN');
  const a=messAlter(d); if(a?.alt) return stilleText(a.h); // functions/aktuell.js
  if(gvSchlaeft(d)){ const h=gvStumm(d); if(!a&&h>24) return stilleText(h); }
  else if(/dead/.test(w('Activity'))||/^(unreachable|offline|disconnected|dead|missing ack)/i.test(d.Internals?.STATE||'')||/^(offline|unreachable)$/i.test(w('presence')+w('LWT')+w('online').replace(/^false$/,'offline'))) return 'Nicht erreichbar';
  if(/^(low|critical|empty|nok)/i.test(w('battery')+w('batteryState'))||b<15) return 'Batterie fast leer';
  return '';
}
function gvStand(n,d){
  const s=S.deviceStates[n]||{}, t=detectNaturalType(d).type, z=x=>isNaN(parseFloat(x))?'':parseFloat(x).toFixed(1).replace('.',',')+' °C';
  if(t==='thermostat'||t==='sensor'){ const x=z(s.IST??s.temperature??s.measuredTemperature??s['measured-temp']??s.params_temperature_0_tC??s.tC); if(x) return x; }
  if(t==='button') return tasterDruck(d,s).art;
  if(t==='shutter'&&s.pct!==undefined) return s.pct+' %';
  const x=String(s.state??'').replace(/^set_/,''); return {on:'An',off:'Aus',open:'Offen',closed:'Zu'}[x]||(x.length>14||/^(\?\?\?|defined|Initialized)$/i.test(x)?'':x);
}
const gvGeraete=()=>S.allDevices.filter(d=>d.Internals?.NAME!==CFG_DEVICE&&(S.selectedIds.has(d.Internals?.NAME)||gaRelevant(d)));
const gvSonst=()=>S.allDevices.filter(d=>!gvGeraete().includes(d)&&!gvIstRegel(d.Internals.TYPE));
const gvSchalter=(t,s,an,fn)=>`<label class="gv-schalter"><span><b>${E(t)}</b>${s?`<small>${E(s)}</small>`:''}</span><input type="checkbox" ${an?'checked':''} onchange="${fn}"></label>`;
const gvRadio=(t,s,an,fn,name)=>`<label class="gv-wahl${an?' an':''}"><input type="radio" name="${name}" ${an?'checked':''} onchange="${fn}"><span><b>${E(t)}</b>${s?`<small>${E(s)}</small>`:''}</span></label>`;
const gvUeber=t=>`<div class="field-label">${E(t)}</div>`;
const gvListe=x=>`<div class="dev-card ga-liste">${x}</div>`;

// ── Seiten ───────────────────────────────────────────────
function gvZeige(v,extra){ if(S.screen!=='verwaltung'){ GV.weg=[]; GV.von=S.screen; }else GV.weg.push([GV.v,GV.dev]); GV.v=v; GV.fehler=''; Object.assign(GV,extra||{}); if(S.screen!=='verwaltung') goScreen('verwaltung'); else renderVerwaltung(); scrollTo(0,0); }
// Das Dashboard kann tagelang offen sein, deshalb beim Öffnen den Stand auffrischen
function gvHeim(){ gvNeuLaden().then(()=>{ if(S.screen==='verwaltung'&&GV.v==='liste'&&!GV.modus&&document.activeElement?.id!=='gv-suche') renderVerwaltung(); }).catch(()=>{}); GV.weg=[]; GV.von=''; GV.v='liste'; GV.fehler=''; GV.modus=false; GV.an.clear(); if(S.screen!=='verwaltung') goScreen('verwaltung'); else renderVerwaltung(); scrollTo(0,0); }
function gvWegZurueck(){ const x=GV.weg.pop(); GV.fehler=''; if(!x&&GV.von==='dash'){ GV.von=''; GV.v='liste'; goScreen('dash'); return; } if(!x){ if(GV.v==='liste'){ if(S.selectedIds.size) goGeraete(); else goScreen('setup'); return; } if(screenRegistry[GV.von]&&!['verwaltung','settings'].includes(GV.von)){ const z=GV.von; GV.von=''; GV.v='liste'; goScreen(z); return; } [GV.v]=['liste']; } else [GV.v,GV.dev]=x; renderVerwaltung(); }
function gvOeffnen(n){ gvZeige('geraet',{dev:n}); Promise.all([gvBestand(),gaNachladen([n])]).then(()=>{ if(S.screen==='verwaltung'&&GV.v==='geraet') renderVerwaltung(); }).catch(e=>showToast(e.message,true)); }
async function gvLauf(text,fn){
  GV.laden=text; GV.fehler=''; renderVerwaltung();
  try{ await fn(); }catch(e){ GV.fehler=e.message; }
  GV.laden=''; if(S.screen==='verwaltung') renderVerwaltung();
}
function renderVerwaltung(){
  if(S.screen!=='verwaltung') return;
  const [h,sub,inhalt,rechts,fuss]=({liste:gvListeHtml,geraet:gvGeraetHtml,namen:gvNamenHtml,stellen:gvStellenHtml,anzeige:gvAnzeigeHtml,symbol:gvSymbolHtml,benutzt:gvBenutztHtml,loeschen:gvLoeschenHtml,regeln:gvRegelnHtml,regel:gvRegelHtml,korb:gvKorbHtml,ersetzen:gvErsetzenHtml,technik:gvTechnikHtml,mehrere:gvRaumWahlHtml}[GV.v])();
  app.innerHTML=`<div class="dash-header" style="padding-bottom:.5rem"><div><h1 style="font-size:20px">${E(h)}</h1>${sub?`<div class="sub">${E(sub)}</div>`:''}</div><div class="gv-oben">${rechts||''}<button class="icon-btn" aria-label="Zurück" onclick="gvWegZurueck()"><i class="ti ti-arrow-left" aria-hidden="true"></i></button></div></div>
  <div class="room-editor ga gv">${GV.laden?`<div class="info-box ok" role="status">${E(GV.laden)}</div>`:''}${GV.fehler?`<div class="info-box err" role="alert">${E(GV.fehler)}</div>`:''}<fieldset ${GV.laden?'disabled':''}>${inhalt}</fieldset></div>${fuss||''}`;
  if(GV.v==='namen') gvTechHinweis();
}

// 1 Alle Geräte
function gvListeHtml(){
  if(!GV.korb) gvKorbLesen().then(()=>{ if(S.screen==='verwaltung'&&GV.v==='liste') renderVerwaltung(); }).catch(()=>{ GV.korb=[]; });
  const alle=gvGeraete(), P=alle.filter(gvProblem), O=alle.filter(d=>S.selectedIds.has(d.Internals.NAME)&&!gvRaum(d.Internals.NAME)), A=alle.filter(d=>!S.selectedIds.has(d.Internals.NAME));
  const f=[['alle',`Alle ${alle.length}`],...(P.length||GV.filter==='probleme'?[['probleme',`Probleme ${P.length}`]]:[]),...(O.length||GV.filter==='ohne'?[['ohne',`Ohne Raum ${O.length}`]]:[]),...(A.length||GV.filter==='aus'?[['aus',`Ausgeblendet ${A.length}`]]:[]),['typ','Nach Typ'],...(S.adminMode?[['sonst','Weitere FHEM-Einträge']]:[])];
  const n=GV.an.size;
  return [GV.modus?`${n} ausgewählt`:'Geräte','',`
    <input id="gv-suche" class="ga-feld" type="search" aria-label="Geräte suchen" placeholder="Name, Raum oder Typ" value="${E(GV.suche)}" oninput="GV.suche=this.value;$('gv-l').innerHTML=gvListeInnen()" autocomplete="off">
    ${gaChips(f,GV.filter,'gvFilter')}<div id="gv-l">${gvListeInnen()}</div>
    ${GV.modus?'':gvListe(gaZeile('Papierkorb',GV.korb?.length?`${GV.korb.length} ${GV.korb.length===1?'Eintrag':'Einträge'}`:'Leer',"gvZeige('korb')")+gaZeile('Eigene Kategorien','Anlegen, benennen, sortieren',"goScreen('devicecategories')"))}`,
    `<button class="gv-knopf" onclick="gvModus()">${GV.modus?'Fertig':'Auswählen'}</button>${GV.modus?'':`<button class="icon-btn" aria-label="Gerät hinzufügen" onclick="gaZeige('start')"><i class="ti ti-plus" aria-hidden="true"></i></button>`}`,
    GV.modus?`<div class="gv-fuss"><button ${n?'':'disabled'} onclick="gvZeige('mehrere')">In Raum</button><button ${n?'':'disabled'} onclick="gvAusblenden()">${GV.filter==='aus'?'Einblenden':'Ausblenden'}</button><button class="rot" ${n?'':'disabled'} onclick="gvLoeschenStart([...GV.an])">Löschen</button></div>`:''];
}
function gvListeInnen(){
  const q=GV.suche.toLowerCase().trim().split(/\s+/).filter(Boolean), f=GV.filter;
  // Die Suche findet auch Empfänger, die sonst nicht in der Liste stehen
  let l=(f==='sonst'?gvSonst():q.length?[...new Set([...gvGeraete(),...S.allDevices.filter(d=>detectNaturalType(d).type==='gateway')])]:gvGeraete()).filter(d=>{ const n=d.Internals.NAME; return f==='probleme'?gvProblem(d):f==='ohne'?S.selectedIds.has(n)&&!gvRaum(n):f==='aus'?!S.selectedIds.has(n):f==='alle'&&!q.length?S.selectedIds.has(n):true; });
  if(q.length) l=l.filter(d=>{ const h=(gvTitel(d.Internals.NAME)+' '+d.Internals.NAME+' '+(gvRaum(d.Internals.NAME)?.name||'')+' '+gvTyp(d)+' '+(GV_SYS[d.Internals.TYPE]||d.Internals.TYPE)).toLowerCase(); return q.every(x=>h.includes(x)); });
  if(!l.length) return `<p class="ga-text">${q.length?'Nichts gefunden.':f==='alle'?'Noch keine Geräte im Dashboard.':'Hier ist nichts.'}</p>`;
  const gr=new Map(), zu=(k,d)=>{ if(!gr.has(k)) gr.set(k,[]); gr.get(k).push(d); };
  if(f==='alle'||f==='probleme'||f==='aus') S.rooms.forEach(r=>gr.set(r.name,[]));
  l.forEach(d=>zu(f==='typ'?gvTyp(d):f==='sonst'?d.Internals.TYPE:gvRaum(d.Internals.NAME)?.name||'Ohne Raum',d));
  return [...gr].filter(([,x])=>x.length).map(([k,x])=>gvUeber(k)+gvListe(x.sort((a,b)=>gvTitel(a.Internals.NAME).localeCompare(gvTitel(b.Internals.NAME),'de')).map(d=>{
    const n=d.Internals.NAME, p=gvProblem(d), t=`<b>${E(gvTitel(n))}</b><small class="${p?'gv-rot':''}">${E(p||`${gvTyp(d)}, ${gvSys(d)}`)}</small>`;
    return GV.modus?`<label class="ga-zeile gv-ausw"><input type="checkbox" ${GV.an.has(n)?'checked':''} onchange="gvAn('${n}',this.checked)"><span>${t}</span></label>`:`<button class="ga-zeile" onclick="gvOeffnen('${n}')"><span>${t}</span><em>${E(gvStand(n,d))}</em></button>`;
  }).join(''))).join('');
}
function gvFilter(f){ GV.filter=f; renderVerwaltung(); }
function gvModus(){ GV.modus=!GV.modus; GV.an.clear(); renderVerwaltung(); }
function gvAn(n,an){ GV.an[an?'add':'delete'](n); const y=scrollY; renderVerwaltung(); scrollTo(0,y); }
function gvAusblenden(){ const ein=GV.filter==='aus', n=GV.an.size; GV.an.forEach(x=>S.selectedIds[ein?'add':'delete'](x)); saveConfig(); GV.modus=false; GV.an.clear(); renderVerwaltung(); showToast(`${n} ${n===1?'Gerät':'Geräte'} ${ein?'eingeblendet':'ausgeblendet'}`); }
const gvRaumChips=(an,fn)=>gaChips([...S.rooms.map(r=>[r.id,r.name]),['+','+ Neuer Raum']],an,fn);
function gvRaumId(id){
  if(id!=='+') return id; const n=(prompt('Name des Raums:','')||'').trim(); if(!n) return '';
  const da=S.rooms.find(r=>r.name.trim().toLowerCase()===n.toLowerCase()); if(da) return da.id;
  const neu='r'+Date.now(); S.rooms.push({id:neu,name:n,deviceIds:[]}); return neu;
}
function gvRaumSetzen(n,id){ S.rooms.forEach(r=>{ if(r.id!==id) r.deviceIds=r.deviceIds.filter(x=>x!==n); else if(!r.deviceIds.includes(n)) r.deviceIds.push(n); }); }
function gvRaumWahlHtml(){ return [`${GV.an.size} ${GV.an.size===1?'Gerät':'Geräte'} einordnen`,[...GV.an].slice(0,4).map(gvTitel).join(', ')+(GV.an.size>4?' …':''),gvUeber('Raum')+gvRaumChips('','gvMehrereRaum')]; }
function gvMehrereRaum(id){ id=gvRaumId(id); if(!id) return; const n=GV.an.size; GV.an.forEach(x=>gvRaumSetzen(x,id)); saveConfig(); GV.modus=false; GV.an.clear(); gvWegZurueck(); showToast(`${n} ${n===1?'Gerät liegt':'Geräte liegen'} jetzt in „${S.rooms.find(r=>r.id===id).name}“`); }

// 2 Ein Gerät
function gvGeraetHtml(){
  const n=GV.dev, d=gvDev(n); if(!d) return ['Gerät','',`<p class="ga-text">Dieses Gerät gibt es in FHEM nicht mehr.</p>`];
  const typ=detectNaturalType(d), b=GV.bestand?gvBetroffen([n]):null, p=gvProblem(d);
  const cfg=S.deviceConfig?.[n]||{}, an=(S.homePinnedDevices||[]).includes(n);
  if(/^(Shelly|MQTT2_DEVICE)$/.test(d.Internals.TYPE)) blZuordnen().then(neu=>{ if(neu&&S.screen==='verwaltung'&&GV.v==='geraet'&&GV.dev===n) renderVerwaltung(); }).catch(()=>{});
  const mehr=blZeilen(d);
  return [gvTitel(n),[gvRaum(n)?.name||'Ohne Raum',gvSys(d)].join(', '),`
    ${p?`<div class="info-box warn">${E(p)}</div>`:''}
    ${gpBedienung(n,typ.type,d)}${FHEM.alle('geraet.seite',n,typ.type,d).join('')}${gpKarte(n,typ.type)}${FHEM.run('geraet.verlauf',n)||''}
    <div class="b-raster vier">${bMini('ti-pencil','rollo','Name, Raum','gvNamen()')}${bMini('ti-palette','regel','Anzeige',"gvZeige('anzeige')")}${typ.type==='shutter'&&sonnenschutzDevice()?bMini('ti-sun','licht','Sonnen&shy;schutz',"goScreen('sonnenschutz')"):''}${bMini('ti-git-branch','regel','Regeln'+(b?.regeln.length?` (${b.regeln.length})`:''),"gvZeige('benutzt')")}${bMini(cfg.locked?'ti-lock':'ti-lock-open','grau',cfg.locked?'Gesperrt':'Sperren',`gvSperren(${!cfg.locked})`,!!cfg.locked)}${bMini('ti-replace','sensor','Ersetzen','gvErsetzenStart()')}${S.adminMode?bMini('ti-code','grau','Technik','gvTechnik()'):''}${bMini('ti-trash','heiz','Entfernen',`gvLoeschenStart(['${n}'])`)}</div>
    ${mehr?gvListe(mehr):''}`,`<button class="icon-btn${an?' an':''}" aria-pressed="${an}" aria-label="Auf der Startseite anheften" onclick="gvAnheften(${!an});renderVerwaltung()">${bIcon(an?'ti-pin-filled':'ti-pin')}</button>`];
}
function gvSperren(an){ ensureDeviceConfig(GV.dev).locked=an; saveConfig(); renderVerwaltung(); }

// 3 Name und Raum
function gvNamen(){ GV.technik=GV.dev; GV.ohne=new Set(); GV.code=[]; gvZeige('namen',{alias:gvDev(GV.dev)?.Attributes?.alias||'',raum:gvRaum(GV.dev)?.id||''}); gvEigenerCode(GV.dev).then(c=>{ GV.code=c; gvTechHinweis(); }).catch(()=>{}); }
function gvNamenHtml(){
  return ['Name und Raum','',`
    <label class="field-label" for="gv-alias">Anzeigename</label><input id="gv-alias" class="ga-feld gv-eng" type="text" value="${E(GV.alias)}" placeholder="${E(gvTitel(GV.dev))}" oninput="GV.alias=this.value"><p class="ga-text">So heißt das Gerät im Dashboard. Du kannst ihn jederzeit ändern.</p>
    ${gvUeber('Raum')}${gvRaumChips(GV.raum,'gvRaumTipp')}
    <div class="dev-card"><h2 class="ga-h2">Technischer Name</h2><p class="ga-text">${gvFest(GV.dev)?`<b>${E(GV.dev)}</b><br>Eine Funktion von AutoDash braucht genau diesen Namen. Er lässt sich deshalb nicht ändern.`:'Unter diesem Namen kennen FHEM und alle Regeln das Gerät.'}</p><input ${gvFest(GV.dev)?'hidden':''} class="ga-feld gv-code" type="text" aria-label="Technischer Name" autocapitalize="off" autocorrect="off" spellcheck="false" value="${E(GV.technik)}" oninput="GV.technik=this.value.trim();gvTechHinweis()"><div id="gv-tech"></div></div>
    <button class="go-btn" onclick="gvNamenSpeichern()">Speichern</button>`];
}
function gvTechHinweis(){
  const z=$('gv-tech'); if(!z||!GV.bestand) return; const neu=GV.technik; if(neu===GV.dev||!neu){ z.innerHTML=''; return; }
  if(!/^[\w.]+$/.test(neu)){ z.innerHTML='<div class="info-box err">Erlaubt sind Buchstaben ohne Umlaute, Ziffern, Punkt und Unterstrich.</div>'; return; }
  const l=gvStellen(GV.dev,neu), m=gvMuster(GV.dev,neu); l.filter(s=>!s.sicher&&!GV.gesehen).forEach(s=>GV.ohne.add(s.n+'|'+s.feld));
  z.innerHTML=`<div class="info-box warn gv-block">${l.length?`<span>Der Name kommt an <b>${l.length} ${l.length===1?'Stelle':'Stellen'}</b> vor. AutoDash ändert sie mit und sichert vorher die fhem.cfg.</span><button class="ga-text-knopf" onclick="GV.gesehen=true;gvZeige('stellen')">Stellen ansehen</button>`:'<span>Der Name wird sonst nirgends benutzt.</span>'}${m.length?`<span>Diese Regeln finden das Gerät über ein Namensmuster, das danach nicht mehr passt: <b>${E(m.map(x=>x.attr.alias||x.n).join(', '))}</b></span>`:''}${GV.code.length?`<span>Der Name steht auch in deinem Programmcode (${E(GV.code.join(', '))}). Dort musst du ihn selbst ändern.</span>`:''}</div>`;
}
function gvStellenHtml(){
  const l=gvStellen(GV.dev,GV.technik), k=s=>s.n+'|'+s.feld;
  return ['Stellen','Hier ändert AutoDash den Namen mit',gvListe(l.map(s=>gvSchalter(gvZeile(s.n)?.attr.alias||s.n,`${s.t}${s.feld==='DEF'?'':', '+(s.feld==='autodashRegel'?'Baukasten':s.feld)}${s.sicher?'':': nicht sicher, ob das Gerät gemeint ist'}`,!GV.ohne.has(k(s)),`GV.ohne[this.checked?'delete':'add']('${E(k(s))}')`)).join(''))+'<button class="go-btn" onclick="gvWegZurueck()">Fertig</button>'];
}
function gvRaumTipp(id){ id=gvRaumId(id); GV.raum=GV.raum===id?'':id; renderVerwaltung(); }
function gvNamenSpeichern(){
  const n=GV.dev, alias=GV.alias.replace(/\s+/g,' ').trim(), alt=gvDev(n)?.Attributes?.alias||'', neu=GV.technik;
  gvLauf('Wird gespeichert …',async()=>{
    let z=0, x=n;
    if(neu&&neu!==n){ z=await gvUmbenennen(n,neu,GV.ohne); x=GV.dev=neu; GV.weg.forEach(w=>{ if(w[1]===n) w[1]=neu; }); }
    if(alias!==alt) await gvTu(alias?'CommandAttr':'CommandDeleteAttr',alias?`${x} alias ${alias}`:`${x} alias`);
    if(GV.raum!==(gvRaum(x)?.id||'')) gvRaumSetzen(x,GV.raum);
    await saveConfig(); await fhemPost('save'); await gvNeuLaden();
    GV.gesehen=false; const w=GV.weg.pop(); GV.v=w?w[0]:'geraet'; showToast(z?`Gespeichert, ${z} ${z===1?'Stelle':'Stellen'} angepasst`:'Gespeichert');
  });
}

// 4 Anzeige
function gvAnzeigeHtml(){
  const n=GV.dev, d=gvDev(n), t=detectNaturalType(d).type, c=ensureDeviceConfig(n), st=S.deviceStates[n]||{}, heiz=t==='thermostat'||isThermostatLikeType(t), sens=isSensorLikeType(t), virt=isVirtualValveDevice(d);
  const kat=S.deviceCategoryOverride?.[n]||'', da=S.selectedIds.has(n), sel=(id,l,an,opt,fn)=>`<label class="field-label" for="${id}">${l}</label><select id="${id}" class="ga-feld gv-eng" onchange="${fn}">${opt.map(([v,x])=>`<option value="${E(v)}" ${v===an?'selected':''}>${E(x)}</option>`).join('')}</select>`;
  const werte=[...new Set([...Object.keys(st).filter(k=>k!=='state'&&!k.startsWith('.')),...c.visibleReadings])].sort((a,b)=>c.visibleReadings.includes(b)-c.visibleReadings.includes(a)||rlRead(a).localeCompare(rlRead(b),'de')), zeig=GV.alleWerte||werte.length<9?werte:werte.slice(0,Math.max(6,c.visibleReadings.length));
  const kan=switchChannels(st), ro=[['','Automatisch erkennen'],...Object.keys(st).sort().map(k=>[k,`${rlRead(k)||k} (${st[k]})`.slice(0,60)])];
  const feuchte=S.allDevices.filter(x=>x.Internals?.NAME!==n&&(hasHumidityReading(x)||/shelly/i.test(x.Internals?.TYPE+x.Internals?.NAME))).map(x=>[x.Internals.NAME,gvTitel(x.Internals.NAME)]);
  return ['Anzeige','Wie das Gerät im Dashboard erscheint',`
    ${gvUeber('Typ')}${gaChips([['switch','Schalter'],['light','Licht'],['shutter','Rollladen'],['thermostat','Heizung'],['sensor','Sensor'],['button','Taster']],t,'gvTypSetzen')}
    ${gvListe(gaZeile('Symbol',c.icon?ROOM_ICON_NAME(c.icon):'Passend zum Typ',"gvZeige('symbol',{isuche:''})"))}
    ${sel('gv-kat','Eigene Kategorie',kat,[['','Keine'],...(S.deviceCategories||[]).map(x=>[x.id,x.name]),['+','+ Neue Kategorie']],'gvKategorie(this.value)')}
    ${gvListe(gvSchalter('Im Dashboard zeigen','Ausgeblendete Geräte arbeiten in FHEM weiter',da,"gvZeigen(this.checked)")+gvSchalter('Auf der Startseite anheften','',(S.homePinnedDevices||[]).includes(n),"gvAnheften(this.checked)")
      +(sens?gvSchalter('Im Tab „Sensoren“ zeigen','',S.sensorTabOverride?.[n]!==false,`setTabMembership('sensor','${n}',this.checked?'':'0')`):'')+(heiz?gvSchalter('Im Tab „Heizung“ zeigen','',S.heatingTabOverride?.[n]!==false,`setTabMembership('heating','${n}',this.checked?'':'0')`):'')
      +(heiz&&!virt&&hasTemperatureReading(d)?gvSchalter('Zusätzlich als Sensor zeigen','Die Temperatur erscheint auch unter „Sensoren“',S.sensorDuplicates?.has(n),`toggleSensorDuplicate('${n}',this.checked)`):''))}
    ${virt?sel('gv-feu','Luftfeuchte kommt von',S.humidityMap?.[n]||'',[['','Keinem Sensor'],...feuchte],`setHumiditySource('${n}',this.value)`):''}
    ${heiz?sel('gv-ist','Gemessene Temperatur',c.actualReading||'',ro,`setDeviceThermoReading('${n}','actualReading',this.value)`)+sel('gv-soll','Zieltemperatur',c.targetReading||'',ro,`setDeviceThermoReading('${n}','targetReading',this.value)`):''}
    ${messAlter(d)?sel('gv-alter','Als überholt melden',String(c.alterGrenze??''),[['',`Automatisch (nach ${(h=>h<48?h+' Stunden':h/24+' Tagen')(messGrenze({...d,Internals:{...d.Internals,NAME:''}}))})`],['1','Nach 1 Stunde'],['3','Nach 3 Stunden'],['6','Nach 6 Stunden'],['12','Nach 12 Stunden'],['24','Nach 1 Tag'],['72','Nach 3 Tagen'],['0','Nie']],`gvAlter(this.value)`):''}
    ${kan.length>1?gvUeber('Kanäle benennen')+kan.map(k=>`<input class="ga-feld gv-eng" type="text" aria-label="Kanal ${k}" placeholder="Kanal ${k}" value="${E(c.channelLabels?.[k]||'')}" oninput="setChannelLabel('${n}',${k},this.value)">`).join(''):''}
    ${werte.length?gvUeber('Zusätzliche Werte auf der Karte')+gvListe(zeig.map(k=>gvSchalter(rlRead(k)||k,String(st[k]??'').slice(0,60),c.visibleReadings.includes(k),`gvWert('${E(k)}',this.checked)`)).join(''))+(zeig.length<werte.length?`<button class="back-btn" onclick="GV.alleWerte=true;renderVerwaltung()">Alle ${werte.length} Werte zeigen</button>`:''):''}`];
}
const ROOM_ICON_NAME=i=>ROOM_ICON_LIST.find(x=>x.i===i)?.l||'Eigenes Symbol';
async function gvTypSetzen(t){ await gvLauf('Wird geändert …',async()=>{ await gvAttrErlauben(); await gvTu('CommandAttr',`${GV.dev} autodashTyp ${t}`); await fhemPost('save'); await gaNachladen([GV.dev]); GV.bestand=null; await gvBestand(); }); }
function gvKategorie(id){
  if(id==='+'){ const n=(prompt('Name der Kategorie:','')||'').trim(); if(!n){ renderVerwaltung(); return; } S.deviceCategories=S.deviceCategories||[]; const da=S.deviceCategories.find(c=>c.name.toLowerCase()===n.toLowerCase()); id=da?da.id:'cat'+Date.now(); if(!da) S.deviceCategories.push({id,name:n,icon:'ti-tag',order:S.deviceCategories.reduce((m,c)=>Math.max(m,c.order||0),0)+10}); }
  assignDeviceCategory(GV.dev,id); renderVerwaltung();
}
function gvAlter(v){ const c=ensureDeviceConfig(GV.dev); if(v==='') delete c.alterGrenze; else c.alterGrenze=Number(v); saveConfig(); renderVerwaltung(); }
function gvZeigen(an){ S.selectedIds[an?'add':'delete'](GV.dev); saveConfig(); }
function gvAnheften(an){ S.homePinnedDevices=(S.homePinnedDevices||[]).filter(x=>x!==GV.dev); if(an) S.homePinnedDevices.push(GV.dev); saveConfig(); }
function gvWert(k,an){ const c=ensureDeviceConfig(GV.dev); c.visibleReadings=c.visibleReadings.filter(x=>x!==k); if(an) c.visibleReadings.push(k); saveConfig(); }
function gvSymbolHtml(){ return ['Symbol',gvTitel(GV.dev),`<input class="ga-feld" type="search" aria-label="Symbol suchen" placeholder="Suchen" oninput="GV.isuche=this.value;$('gv-sy').innerHTML=gvSymbole()"><div id="gv-sy">${gvSymbole()}</div><button class="back-btn" onclick="gvSymbol('')">Passend zum Typ</button>`]; }
function gvSymbole(){ const q=(GV.isuche||'').toLowerCase(), an=ensureDeviceConfig(GV.dev).icon; return `<div class="icon-pick-grid">${ROOM_ICON_LIST.filter(x=>x.l.toLowerCase().includes(q)).map(({i,l})=>`<button class="icon-pick-item${an===i?' selected':''}" onclick="gvSymbol('${i}')"><i class="ti ${i}" aria-hidden="true"></i><span class="gv-sn">${E(l)}</span></button>`).join('')||'<p class="ga-text">Kein passendes Symbol.</p>'}</div>`; }
function gvSymbol(i){ const c=ensureDeviceConfig(GV.dev); if(i) c.icon=i; else delete c.icon; saveConfig(); gvWegZurueck(); }

// 5 Wird benutzt in
const gvRegelKurz=x=>{ const t=rlText(x.t,x.def,x.attr,x.n); return t?`Wenn ${t.wenn.join(' oder ')}`:'Regel mit eigenem Code'; };
function gvBenutztHtml(){
  if(!GV.bestand) return ['Wird benutzt in','','<p class="ga-text">Wird gesucht …</p>'];
  const n=GV.dev, b=gvBetroffen([n]), z=x=>{ const y=gvZeile(x); return y?.attr.alias||x; }, plan=b.dazu.filter(x=>/^(WeekdayTimer|weekprofile)$/.test(gvZeile(x)?.t)), log=b.dazu.filter(x=>!plan.includes(x));
  const wert=(t,s)=>`<div class="ga-zeile gv-fest"><span><b>${E(t)}</b><small>${E(s)}</small></span></div>`;
  const dash=[...Object.entries(S.humidityMap||{}).filter(([,v])=>v===n).map(([k])=>wert(gvTitel(k),'Bekommt die Luftfeuchte von diesem Gerät'))];
  const in1=[...plan.map(x=>wert(z(x),gvZeile(x).t==='weekprofile'?'Wochenplan':'Zeitplan')),...b.attrs.map(a=>wert(z(a.n),{mitglieder:'Sonnenschutz fährt dieses Gerät',raumZuordnung:'Sonnenschutz, Raumtemperatur',heizung:'Ferienplan'}[a.a]||a.a)),...dash];
  return ['Wird benutzt in',`Alles, was „${gvTitel(n)}“ steuert oder auswertet`,`${in1.length?gvUeber('In AutoDash')+gvListe(in1.join('')):''}
    ${b.regeln.length?gvUeber('Regeln')+gvListe(b.regeln.map(x=>gaZeile(x.attr.alias||x.n,gvRegelKurz(x),`rgOeffnen('${x.n}')`)).join('')):''}
    ${log.length+b.zeigt.length?gvUeber('Aufzeichnung und Anzeige')+gvListe([...log,...b.zeigt].map(x=>wert(z(x),gvZeile(x)?.t==='FileLog'?'Protokoll':gvZeile(x)?.t==='SVG'?'Diagramm':'Zeigt oder verrechnet Werte')).join('')):''}
    ${!in1.length&&!b.regeln.length&&!log.length&&!b.zeigt.length?'<p class="ga-text">Dieses Gerät wird sonst nirgends benutzt.</p>':''}<button class="go-btn" onclick="rgNeu('${n}')">Neue Regel mit diesem Gerät</button>
    <p class="ga-text">Gesucht wird in allen Regeln, Gruppen, Zeitplänen und Einstellungen. In eigenem Programmcode zusammengesetzte Namen kann AutoDash nicht finden.</p>`];
}

// 6 Entfernen
function gvLoeschenStart(namen){
  GV.ziel=namen; GV.wahl={}; GV.ganz=namen.length>1||!S.selectedIds.has(namen[0]); GV.protokolle=true; GV.betroffen=null; gvZeige('loeschen');
  gvLauf('Regeln werden durchgesehen …',async()=>{ await gvBestand(true); GV.namen=[...new Set(namen.flatMap(gvEinheit))]; GV.betroffen=gvBetroffen(GV.namen); });
}
function gvLoeschenHtml(){
  const l=GV.ziel, b=GV.betroffen, einer=l.length===1, t=einer?gvTitel(l[0]):`${l.length} Geräte`, r=b?.regeln||[], offen=b?gvOffen():[], mit=(GV.namen||[]).filter(n=>!l.includes(n)&&S.selectedIds.has(n));
  const auto=b?[b.dazu.some(x=>/^(WeekdayTimer|weekprofile)$/.test(gvZeile(x)?.t))?'Zeitpläne':'',b.attrs.some(a=>a.a!=='heizung')?'Sonnenschutz':'',b.attrs.some(a=>a.a==='heizung')?'Ferienplan':''].filter(Boolean):[], logs=b?.dazu.some(x=>gvZeile(x)?.t==='FileLog');
  return [`${t} entfernen`,einer?'':l.slice(0,5).map(gvTitel).join(', ')+(l.length>5?' …':''),`
    ${gvRadio('Nur ausblenden','Verschwindet aus dem Dashboard. Zeitpläne und Regeln laufen weiter.',!GV.ganz,"GV.ganz=false;renderVerwaltung()",'gv-e')}
    ${gvRadio('Ganz löschen',`Entfernt ${einer?'das Gerät':'die Geräte'} aus FHEM. ${KORB_TAGE} Tage lang kannst du ${einer?'es':'sie'} zurückholen.`,GV.ganz,"GV.ganz=true;renderVerwaltung()",'gv-e')}
    ${GV.ganz&&l.some(gvFest)?`<div class="info-box warn">Eine Funktion von AutoDash braucht ${E(l.filter(gvFest).map(gvTitel).join(', '))}. Ohne ${einer?'dieses Gerät':'diese Geräte'} arbeitet sie nicht mehr richtig.</div>`:''}${GV.ganz&&b?`${mit.length?`<div class="info-box warn">Dazu gehören auch: ${E(mit.map(gvTitel).join(', '))}. Sie werden mitgelöscht.</div>`:''}
      ${auto.length||r.length?gvUeber(einer?'Das Gerät wird noch benutzt':'Wird noch benutzt')+gvListe((auto.length?`<div class="ga-zeile gv-fest"><span><b>${auto.join(' und ')}</b><small>${auto.length===1&&auto[0]==='Zeitpläne'?'Werden mitgelöscht':'Räumt AutoDash von selbst auf'}</small></span></div>`:'')+(r.length?gaZeile(`${r.length} ${r.length===1?'Regel':'Regeln'}`,offen.length?`${offen.length===1?'1 davon musst':offen.length+' davon musst'} du selbst entscheiden`:`Für ${r.length===1?'sie':'alle'} gibt es einen Lösungsvorschlag`,"gvZeige('regeln')"):'')):''}
      ${b.zeigt.length?`<p class="ga-text">Diese Einträge zeigen Werte davon an und bleiben, wie sie sind: ${E(b.zeigt.map(x=>gvZeile(x)?.attr.alias||x).slice(0,5).join(', '))}</p>`:''}
      ${logs?gvListe(gvSchalter('Protokolldateien behalten','Gelöschte Dateien lassen sich nicht zurückholen',GV.protokolle,"GV.protokolle=this.checked")):''}
      ${offen.length?`<div class="info-box warn">${offen.length===1?'Eine Regel ist':offen.length+' Regeln sind'} noch offen.</div><button class="go-btn" onclick="gvRegelOeffnen('${offen[0].n}')">Jetzt entscheiden</button>`:`<button class="go-btn gv-weg" onclick="gvLoeschenTun()">${einer?'Gerät':t} löschen</button>`}`:!GV.ganz?`<button class="go-btn" onclick="gvNurAus()">Ausblenden</button>`:''}
    <button class="back-btn" onclick="gvWegZurueck()">Abbrechen</button>`];
}
function gvNurAus(){ GV.ziel.forEach(n=>S.selectedIds.delete(n)); saveConfig(); showToast('Ausgeblendet'); gvHeim(); }
function gvLoeschenTun(){
  const l=GV.ziel, t=l.length===1?gvTitel(l[0]):`${gvTitel(l[0])} und ${l.length-1} weitere`;
  gvLauf('Wird gelöscht …',async()=>{ await gvEntfernen(GV.namen,t,{protokolleWeg:!GV.protokolle}); GV.weg=[['liste','']]; GV.v='korb'; GV.modus=false; GV.an.clear(); showToast('Gelöscht. Du kannst es hier zurückholen.'); });
}
// 7/8 Regeln beim Löschen
const GV_WAS={raus:'Gerät herausnehmen',weg:'Regel mitlöschen',aus:'Regel ausschalten',nichts:'Nichts ändern',tausch:'Anderes Gerät einsetzen'};
function gvRegelnHtml(){
  const r=GV.betroffen.regeln;
  return ['Regeln anpassen',`Diese Regeln benutzen ${GV.ziel.length===1?`„${gvTitel(GV.ziel[0])}“`:'die Geräte'}`,gvListe(r.map(x=>{ const w=gvWahl(x); return gaZeile(x.attr.alias||x.n,w.was?`${GV.wahl[x.n]?'':'Vorschlag: '}${GV_WAS[w.was]}${w.ziel?': '+gvTitel(w.ziel):''}`:'Hier musst du entscheiden',`gvRegelOeffnen('${x.n}')`); }).join(''))+'<button class="go-btn" onclick="gvWegZurueck()">Fertig</button>'];
}
function gvRegelOeffnen(n){ gvZeige('regel',{regel:n}); }
function gvRegelBild(x,namen){
  const t=rlText(x.t,x.def,x.attr,x.n), N=new Set(namen||[]), zu=a=>a.g.length&&a.g.filter(Boolean).length&&a.g.every(g=>N.has(g)), tat=l=>l.map(a=>`<li class="${zu(a)?'gv-strich':''}">${E(a.t)}</li>`).join('');
  if(!t){ let c=E(x.def); N.forEach(n=>{ c=rlTauschen(c,n,'\u0001'+n+'\u0002'); }); return `<div class="dev-card"><p class="ga-text">Diese Regel enthält eigenen Code. Hier ist sie, wie sie in FHEM steht${N.size?'. Die Stellen mit dem Gerät sind markiert':''}.</p><pre class="ga-pre">${c.replace(/\u0001/g,'<mark>').replace(/\u0002/g,'</mark>')}</pre></div>`; }
  const fall=f=>`<p><span>Wenn</span> ${E(f.wenn.join(' oder '))}${f.nur.length?`<br><span>und nur wenn</span> ${E(f.nur.join(' und '))}`:''}</p>${f.dann.length?`<p><span>dann</span></p><ul>${tat(f.dann)}</ul>`:''}${f.sonst.length?`<p><span>${t.modell?.wenn[0].k==='wert'?'wenn es vorbei ist':'sonst'}</span></p><ul>${tat(f.sonst)}</ul>`:''}`;
  return `<div class="dev-card gv-regel">${[t,...(t.mehr||[])].map(fall).join('<hr>')}</div>`;
}
function gvRegelHtml(){
  const l=GV.betroffen.regeln, i=l.findIndex(x=>x.n===GV.regel), x=l[i], w=gvWahl(x), p=x.p, kann=[...(p.art==='raus'?[['raus','Gerät aus der Regel nehmen','Der Rest der Regel bleibt gleich.']]:p.art==='weg'?[['weg','Regel mitlöschen',p.grund==='ausloeser'?'Sie würde nie mehr auslösen. Zurückholen holt auch sie zurück.':'Sie hätte nichts mehr zu tun. Zurückholen holt auch sie zurück.']]:[]),
    ['tausch','Anderes Gerät einsetzen','Es übernimmt die Rolle in dieser Regel.'],...(x.t!=='structure'?[['aus','Regel ausschalten','Sie bleibt erhalten, du kannst sie später anpassen.']]:[]),...(p.art==='schwer'?[['weg','Regel mitlöschen','Zurückholen holt auch sie zurück.']]:[]),['nichts','Nichts ändern',p.art==='raus'?'Der Rest läuft weiter, bei jedem Mal steht ein Fehler im Log.':'Die Regel arbeitet dann nicht mehr richtig.']];
  const warum={bedingung:'Das Gerät steht in der Bedingung. Ohne es lässt sich nicht sagen, wann die Regel noch arbeiten soll.',ausloeser:'Das Gerät gehört zu einem Auslöser, den AutoDash nicht sicher zerlegen kann.',code:'Die Regel enthält eigenen Code. Den ändert AutoDash nicht von selbst.'}[p.grund];
  const einfach=l.filter(y=>gvVorschlag(y)&&!GV.wahl[y.n]).length, naechste=l.slice(i+1).find(y=>!GV.wahl[y.n])||l.find(y=>y.n!==x.n&&!gvWahl(y).was);
  const art=gvTyp(gvDev(GV.ziel[0])||{Internals:{}}), andere=gvGeraete().filter(d=>!GV.namen.includes(d.Internals.NAME)).sort((a,b)=>(gvTyp(b)===art)-(gvTyp(a)===art)||gvTitel(a.Internals.NAME).localeCompare(gvTitel(b.Internals.NAME),'de'));
  return [x.attr.alias||x.n,`Regel ${i+1} von ${l.length}`,`${gvRegelBild(x,GV.namen)}${p.art==='schwer'?`<div class="info-box warn gv-block"><b>Hier musst du entscheiden</b><span>${warum}</span></div>`:''}
    ${gvUeber(p.art==='schwer'?'Was soll passieren?':'Vorschlag')}${kann.map(([k,t,s])=>gvRadio(t,s,w.was===k,`gvRegelWahl('${k}')`,'gv-r')+(k==='tausch'&&w.was===k?`<select class="ga-feld gv-eng" aria-label="Anderes Gerät" onchange="GV.wahl[GV.regel].ziel=this.value;renderVerwaltung()"><option value="">Bitte wählen</option>${andere.map(d=>`<option value="${d.Internals.NAME}" ${w.ziel===d.Internals.NAME?'selected':''}>${E(gvTitel(d.Internals.NAME))} (${E(gvTyp(d))})</option>`).join('')}</select>`:'')).join('')}
    <button class="go-btn" ${!w.was||(w.was==='tausch'&&!w.ziel)?'disabled':''} onclick="gvRegelWeiter('${naechste?.n||''}')">${naechste?'Weiter zur nächsten Regel':'Fertig'}</button>
    ${einfach>1&&gvVorschlag(x)?`<button class="back-btn" onclick="gvAlleVorschlaege()">Alle ${einfach} Vorschläge annehmen</button>`:''}`];
}
function gvRegelWahl(k){ GV.wahl[GV.regel]={was:k,ziel:''}; const y=scrollY; renderVerwaltung(); scrollTo(0,y); }
function gvBisLoeschen(){ while(GV.v!=='loeschen'&&GV.weg.length) [GV.v]=GV.weg.pop(); renderVerwaltung(); scrollTo(0,0); }
function gvRegelWeiter(n){ GV.wahl[GV.regel]=gvWahl(gvRegelFund(GV.regel)); if(n){ GV.regel=n; renderVerwaltung(); scrollTo(0,0); } else gvBisLoeschen(); }
const gvRegelFund=n=>GV.betroffen.regeln.find(x=>x.n===n);
function gvAlleVorschlaege(){ GV.betroffen.regeln.forEach(r=>{ if(gvVorschlag(r)&&!GV.wahl[r.n]) GV.wahl[r.n]={was:gvVorschlag(r)}; }); const o=gvOffen()[0]; if(o){ GV.regel=o.n; renderVerwaltung(); scrollTo(0,0); } else gvBisLoeschen(); }

// 9 Papierkorb
function gvKorbHtml(){
  const l=GV.korb; if(!l){ gvKorbLesen().then(()=>renderVerwaltung()).catch(e=>{ GV.korb=[]; GV.fehler=e.message; renderVerwaltung(); }); return ['Papierkorb','','<p class="ga-text">Einen Moment …</p>']; }
  const rest=x=>{ const t=Math.ceil(KORB_TAGE-(Date.now()-x.zeit)/864e5); return Date.now()-x.zeit<36e5?'Gerade gelöscht':`Noch ${t} ${t===1?'Tag':'Tage'}`; };
  return ['Papierkorb',`Gelöschtes bleibt ${KORB_TAGE} Tage hier`,l.length?`${gvListe(l.map(x=>`<div class="ga-zeile gv-fest"><span><b>${E(x.titel)}</b><small>${rest(x)}${x.ausgetauscht?', ersetzt':''}</small></span><button class="gv-knopf" onclick="gvZurueckholen('${x.id}')">Zurückholen</button></div>`).join(''))}
    <p class="ga-text">Beim Zurückholen kommen Name, Raum, Einstellungen, Regeln und die Verbindung zum Funkgerät wieder.</p><button class="back-btn" onclick="gvKorbLeeren()">Papierkorb leeren</button>`:'<p class="ga-text">Der Papierkorb ist leer.</p>'];
}
function gvZurueckholen(id){ const t=GV.korb.find(x=>x.id===id)?.titel; gvLauf('Wird zurückgeholt …',async()=>{ const h=await gvZurueck(id); showToast(`„${t}“ ist wieder da`); if(h.length) alert(h.join('\n')); }); }
function gvKorbLeeren(){ if(!confirm('Papierkorb endgültig leeren?')) return; gvLauf('Wird geleert …',async()=>{ await gvKorbSchreiben([]); await fhemPost('save'); }); }

// 10 Ersetzen
function gvErsetzenStart(){ GV.neu=''; gvZeige('ersetzen'); gvBestand(true).then(()=>renderVerwaltung()).catch(e=>{ GV.fehler=e.message; renderVerwaltung(); }); }
function gvErsetzenHtml(){
  const n=GV.dev, d=gvDev(n), t=detectNaturalType(d).type, eigen=GV.bestand?gvEinheit(n):[n], k=gvGeraete().filter(x=>!eigen.includes(x.Internals.NAME)&&detectNaturalType(x).type===t&&x.Internals.TYPE!=='dummy'), frisch=x=>GA.neu.includes(x.Internals.NAME)||!gvRaum(x.Internals.NAME);
  k.sort((a,b)=>frisch(b)-frisch(a)||(b.Internals.TYPE===d.Internals.TYPE)-(a.Internals.TYPE===d.Internals.TYPE)||gvTitel(a.Internals.NAME).localeCompare(gvTitel(b.Internals.NAME),'de')); const l=GV.alleNeu?k:k.slice(0,6), y=GV.neu&&gvDev(GV.neu);
  return ['Gerät ersetzen','Für ein defektes Gerät. Das neue muss schon angelernt sein.',`<div class="dev-card"><div class="ga-klein">Altes Gerät</div><h2 class="ga-h2">${E(gvTitel(n))}</h2></div>${gvUeber('Neues Gerät')}
    ${l.length?l.map(x=>gvRadio(gvTitel(x.Internals.NAME),[x.Internals.TYPE!==d.Internals.TYPE?'Anderes System: Regeln mit eigenen Befehlen danach prüfen':GV_SYS[x.Internals.TYPE]||x.Internals.TYPE,gvRaum(x.Internals.NAME)?.name||'noch ohne Raum',...(x.Attributes?.alias?[]:[x.Internals.NAME])].join(', '),GV.neu===x.Internals.NAME,`GV.neu='${x.Internals.NAME}';renderVerwaltung()`,'gv-n')).join(''):`<p class="ga-text">Es gibt kein anderes Gerät vom Typ ${E(gvTyp(d))}. Lerne das neue zuerst an.</p>`}
    ${k.length>l.length?`<button class="back-btn" onclick="GV.alleNeu=true;renderVerwaltung()">Alle ${k.length} zeigen</button>`:''}
    ${y?`<div class="dev-card" style="margin-top:.75rem"><h2 class="ga-h2">Das übernimmt das neue Gerät</h2><ul class="gv-haken"><li>Anzeigename und Raum</li><li>Zeitplan, Sonnenschutz und Ferien</li><li>Den technischen Namen, damit alle Regeln weiterlaufen</li></ul><p class="ga-text">Das alte Gerät kommt in den Papierkorb.${t==='thermostat'?' Den Wochenplan musst du danach einmal ans neue Gerät übertragen.':''}</p></div><button class="go-btn" onclick="gvErsetzenTun()">Ersetzen</button>`:''}
    <button class="back-btn" onclick="gaZeige('start')">Neues Gerät anlernen</button>`];
}
function gvErsetzenTun(){ gvLauf('Wird ersetzt …',async()=>{ const t=gvTitel(GV.dev); await gvErsetzen(GV.dev,GV.neu); GV.weg.pop(); GV.v='geraet'; showToast(`„${t}“ ist ersetzt`); }); }

// 12 Technik: Aktionen; die Seite selbst steht in geraet-technik.js
function gvAttr(k,v){ if(!/^[\w.-]+$/.test(k)) return; if(!v.trim()&&!confirm(`Attribut „${k}“ löschen?`)){ renderVerwaltung(); return; } gvLauf('Wird gespeichert …',async()=>{ await gvTu(v.trim()?'CommandAttr':'CommandDeleteAttr',v.trim()?`${GV.dev} ${k} ${v}`:`${GV.dev} ${k}`); await fhemPost('save'); await gaNachladen([GV.dev]); await gvBestand(true); if(window.TE) TE.attr=''; }); }
function gvBefehl(){ gvLauf('Wird gesendet …',async()=>{ GV.antwort=(await fhemPost(GV.befehl||'')).trim()||'Gesendet'; await gaNachladen([GV.dev]); }); }
function gvDef(){ const v=$('gv-def').value; if(!confirm('Definition ändern? Eine falsche Angabe kann das Gerät unbrauchbar machen.')) return; gvLauf('Wird geändert …',async()=>{ await upCfgSichern(); await gvTu('CommandModify',`${GV.dev} ${v}`); await fhemPost('save'); await gvNeuLaden(); }); }
function gvRoh(){ gvLauf('Wird geladen …',async()=>{ GV.roh=GV.roh?'':await fhemPost('list '+GV.dev); }); }

// Einstieg von der Karte und aus der Raumübersicht im Admin-Bereich
const openDeviceConfig=n=>gvOeffnen(n), openAdminDeviceInspector=n=>window.gvTechnik(n);
Object.assign(window,{gvProblem,gvDa,gvHex,GV,GV_SYS,openDeviceConfig,openAdminDeviceInspector,gvLauf,gvZeile,gvDev,gvTitel,gvTyp,gvStand,gvRaum,gvGeraete,gvUeber,gvListe,gvSchalter,gvRadio,gvAttrErlauben,gvBestand,gvHeim});
FHEM.registerScreen({id:'verwaltung',render:renderVerwaltung});
[gvTu,gvNeuLaden,gvSichern,gvAnlegen,gvKorbLesen,gvKorbSchreiben,gvBetroffen,gvEntfernen,gvZurueck,gvUmbenennen,gvErsetzen,gvStellen,gvZeige,gvWegZurueck,gvOeffnen,renderVerwaltung,gvListeInnen,gvFilter,gvModus,gvAn,gvAusblenden,gvMehrereRaum,gvSperren,gvNamen,gvTechHinweis,gvRaumTipp,gvNamenSpeichern,gvTypSetzen,gvKategorie,gvZeigen,gvAlter,gvAnheften,gvWert,gvSymbole,gvSymbol,gvLoeschenStart,gvNurAus,gvLoeschenTun,gvRegelOeffnen,gvRegelBild,gvRegelWahl,gvRegelWeiter,gvAlleVorschlaege,gvZurueckholen,gvKorbLeeren,gvErsetzenStart,gvErsetzenTun,gvAttr,gvBefehl,gvDef,gvRoh].forEach(f=>{ window[f.name]=f; });

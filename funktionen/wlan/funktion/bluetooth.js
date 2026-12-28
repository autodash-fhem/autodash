// Geräte-Assistent, Teil Bluetooth: Shelly BLU und andere BTHome-Sensoren, die ein Shelly
// (Pro, Gen3 oder neuer) empfängt und über MQTT weitergibt. AutoDash fragt den Shelly einmal,
// welche Sensoren er kennt, und legt für jeden ein MQTT2_DEVICE an, das dessen Nachrichten
// mitliest. Ein eigenes FHEM-Modul ist nicht nötig, und danach läuft alles ohne AutoDash.
// Attribut autodashBlu am Gerät: {gw,addr,ids}
const BL={liste:null,fehler:'',an:null,neu:[]};
const E=escapeHtml;
// BTHome-Kennung -> [Reading, Beschriftung, Einheit]
const BL_OBJ={1:['battery','Batterie',' %'],2:['temperature','Temperatur',' °C'],69:['temperature','Temperatur',' °C'],3:['humidity','Luftfeuchte',' %'],46:['humidity','Luftfeuchte',' %'],4:['pressure','Luftdruck',' hPa'],5:['illuminance','Helligkeit',' lx'],
  17:['contact','Kontakt',''],26:['contact','Tür',''],27:['contact','Tor',''],45:['contact','Fenster',''],33:['motion','Bewegung',''],35:['presence','Anwesenheit',''],32:['water','Wasser',''],41:['smoke','Rauch',''],44:['vibration','Erschütterung',''],63:['rotation','Neigung',' °'],64:['distance','Abstand',' mm'],58:['button','Taste','']};
const blName=d=>d.name||(d.sensoren.some(s=>s.obj===58)&&!d.sensoren.some(s=>s.r==='contact'||s.r==='motion')?'Bluetooth-Taster':d.sensoren.some(s=>s.r==='contact')?'Tür- oder Fensterkontakt':d.sensoren.some(s=>s.r==='motion')?'Bewegungsmelder':d.sensoren.some(s=>s.r==='temperature')?'Temperatursensor':'Bluetooth-Sensor');
const blText=(r,v)=>r==='contact'?(/^(true|1|open)$/.test(String(v))?'Offen':'Zu'):r==='button'?'':/^(true|false)$/.test(String(v))?(String(v)==='true'?'Ja':'Nein'):String(v).replace('.',',');

// ── Shelly fragen ────────────────────────────────────────
// FHEM stellt die Anfrage: Der Browser darf fremde Geräte im Netz nicht abfragen
async function blRuf(ip,methode){
  if(!/^\d+(\.\d+){3}$/.test(ip)) throw new Error('Die Adresse des Shellys ist unbekannt.');
  const url=[...new TextEncoder().encode(`http://${ip}/rpc/${methode}`)].map(x=>x.toString(16).padStart(2,'0')).join('');
  const a=await gaPerl(`{require HttpUtils;my ($e,$d)=HttpUtils_BlockingGet({url=>pack("H*","${url}"),timeout=>5,loglevel=>5});$d=Encode::encode("UTF-8",$d) if(utf8::is_utf8($d//""));($e?"F":"O").unpack("H*",$e||$d||"")}`);
  const t=new TextDecoder().decode(new Uint8Array((a.slice(1).match(/../g)||[]).map(x=>parseInt(x,16))));
  if(a[0]!=='O') throw new Error('Der Shelly antwortet nicht: '+t.slice(0,120));
  try{ return JSON.parse(t); }catch{ throw new Error('Der Shelly gibt keine Auskunft. Vielleicht ist er mit einem Passwort geschützt.'); }
}
async function blVerbunden(){
  const a=await gaPerl('{join("\\n",map{join(" ",$defs{$_}{cid},$defs{$_}{PEER},$defs{$_}{SNAME}//"")}grep{$defs{$_}{TYPE}&&$defs{$_}{TYPE} eq "MQTT2_SERVER"&&$defs{$_}{cid}&&$defs{$_}{PEER}}sort keys %defs)}');
  return a.split('\n').filter(Boolean).map(z=>{ const [cid,ip,io]=z.split(' '); return {cid,ip,io}; });
}
async function blLesen(){
  await gvBestand(true); const alle=await blVerbunden(), gws=alle.filter(v=>/shelly/i.test(v.cid)||GV.bestand.some(x=>x.t==='MQTT2_DEVICE'&&x.def.trim()===v.cid&&/bthomesensor/.test(BL.quellen?.[x.n]||''))), out=[], fehler=[];
  for(const g of gws){
    try{
      const teile=[]; let von=0,ges=1;
      while(von<ges&&von<400){ const r=await blRuf(g.ip,`Shelly.GetComponents?dynamic_only=true&offset=${von}&include=%5B%22config%22,%22status%22%5D`); if(!Array.isArray(r.components)) break; teile.push(...r.components); ges=r.total||0; if(!r.components.length) break; von+=r.components.length; }
      const sen=teile.filter(c=>/^bthomesensor:/.test(c.key)), dev=teile.filter(c=>/^bthomedevice:/.test(c.key)); if(!sen.length&&!dev.length) continue;
      const m=await blRuf(g.ip,'Mqtt.GetConfig'), map=new Map();
      const hole=addr=>{ const k=String(addr||'').toLowerCase(); if(!map.has(k)) map.set(k,{...g,addr:k,prefix:m.topic_prefix||m.client_id||g.cid,meldet:m.rpc_ntf!==false||!!m.status_ntf,rpc:m.rpc_ntf!==false,status:!!m.status_ntf,name:'',id:null,batt:null,sensoren:[]}); return map.get(k); };
      dev.forEach(c=>{ const d=hole(c.config?.addr); d.name=c.config?.name||''; d.id=c.config?.id??+c.key.split(':')[1]; d.batt=c.status?.battery??null; });
      const mehrfach={};
      sen.forEach(c=>{ const f=c.config||{}, d=hole(f.addr), id=f.id??+c.key.split(':')[1], o=BL_OBJ[f.obj_id]||['wert_'+f.obj_id,'Wert '+f.obj_id,'']; const k=d.addr+o[0]; mehrfach[k]=(mehrfach[k]||0)+1; const r=mehrfach[k]>1&&o[0]!=='button'?o[0]+'_'+mehrfach[k]:o[0]; d.sensoren.push({id,obj:f.obj_id,r,t:o[1],e:o[2],wert:c.status?.value,ts:c.status?.last_updated_ts||c.status?.last_update_ts||0}); });
      out.push(...[...map.values()].filter(d=>d.sensoren.length||d.id!==null));
    }catch(e){ fehler.push(`${g.cid}: ${e.message}`); }
  }
  BL.gefragt=gws.length; BL.fehler=fehler.join(' '); BL.liste=out;
}

// ── Shelly und sein MQTT-Eintrag ─────────────────────────
// Derselbe Shelly steht oft zweimal in FHEM: als Gerät zum Schalten (Modul Shelly) und als
// MQTT-Eintrag, über den Bluetooth-Werte ankommen. Die Netzadresse verbindet beide.
async function blZuordnen(){ if(BL.verbunden&&Date.now()-BL.verbundenZeit<6e4) return false; BL.verbunden=await blVerbunden(); BL.verbundenZeit=Date.now(); return true; }
const blIp=d=>/\d+(?:\.\d+){3}/.exec(d?.Internals?.DEF||'')?.[0]||'';
function blZwilling(d){
  const v=BL.verbunden||[], t=d?.Internals?.TYPE;
  if(t==='Shelly'){ const ip=blIp(d), c=ip&&v.filter(x=>x.ip===ip).map(x=>x.cid); return c&&S.allDevices.find(x=>x.Internals?.TYPE==='MQTT2_DEVICE'&&c.includes((x.Internals.DEF||'').trim())&&detectNaturalType(x).type==='gateway')||null; }
  if(t==='MQTT2_DEVICE'){ const ip=v.find(x=>x.cid===(d.Internals.DEF||'').trim())?.ip; return ip&&S.allDevices.find(x=>x.Internals?.TYPE==='Shelly'&&blIp(x)===ip)||null; }
  return null;
}
// Zeilen für die Geräteseite des schaltbaren Shellys
function blZeilen(d){
  const g=blZwilling(d); if(!g||d.Internals.TYPE!=='Shelly') return '';
  const cid=g.Internals.DEF.trim(), da=(GV.bestand||[]).filter(x=>{ try{ return JSON.parse(x.attr.autodashBlu||'{}').gw===cid; }catch{ return false; } }).map(x=>x.attr.alias||x.n);
  return gaZeile('Empfängt Bluetooth-Sensoren',da.join(', ')||'Noch keiner direkt eingebunden',`blZeige('${d.Internals.NAME}')`)+(S.adminMode?gaZeile('MQTT-Eintrag',`${g.Internals.NAME}, über ihn kommen die Werte an`,`gvOeffnen('${g.Internals.NAME}')`):'');
}

// ── FHEM-Gerät dazu ──────────────────────────────────────
const blIds=d=>d.sensoren.map(s=>s.id);
const blFertig=d=>GV.bestand.find(x=>{ try{ return JSON.parse(x.attr.autodashBlu||'{}').addr===d.addr; }catch{ return false; } });
function blReadingList(d){
  const p=d.prefix.replace(/[^\w/-]/g,c=>'\\x'+c.charCodeAt(0).toString(16).padStart(2,'0')), werte=d.sensoren.filter(s=>s.obj!==58), taste=d.sensoren.some(s=>s.obj===58)||!d.sensoren.length, akku=d.id!==null&&!werte.some(s=>s.r==='battery');
  const namen=[...werte.map(s=>s.r),...(akku?['battery']:[])], filter=`'^(?:${[...new Set(namen)].join('|')})\\z'`, ktk=namen.filter(r=>/^(contact|motion)$/.test(r));
  const klar=c=>ktk.length?`{ my $h=${c};${ktk.map(r=>`if(defined($h->{${r}})){$h->{${r}}=$h->{${r}}=~/^(true|1)\\z/?"${r==='contact'?'open':'motion'}":"${r==='contact'?'closed':'noMotion'}";$h->{state}=$h->{${r}};}`).join('')} $h }`:`{ ${c} }`;
  const z=[];
  if(namen.length) z.push(`${p}/events/rpc:.* `+klar(`json2nameValue($EVENT,"",{${[...werte.map(s=>`"params_bthomesensor_${s.id}_value"=>"${s.r}"`),...(akku?[`"params_bthomedevice_${d.id}_battery"=>"battery"`]:[])].join(',')}},${filter})`));
  werte.forEach(s=>z.push(`${p}/status/bthomesensor.${s.id}:.* `+klar(`json2nameValue($EVENT,"",{"value"=>"${s.r}"},'^${s.r}\\z')`)));
  if(akku) z.push(`${p}/status/bthomedevice.${d.id}:.* { json2nameValue($EVENT,"",{},'^battery\\z') }`);
  if(taste&&d.id!==null) z.push(`${p}/events/rpc:.*"event":.* { $EVENT=~/"component":\\s*"(?:bthomedevice:${d.id}${d.sensoren.filter(s=>s.obj===58).map(s=>'|bthomesensor:'+s.id).join('')})"[^}]*?"event":\\s*"(\\w+)"/ ? {"button"=>$1,"state"=>$1} : {} }`);
  return z.join('\n');
}
const blStateFormat=d=>{ const h=r=>d.sensoren.some(s=>s.r===r); return h('contact')||h('motion')?'':h('temperature')?`T: temperature${h('humidity')?' H: humidity':''}`:''; };
async function blAnlegen(d,name,attr={}){
  await gaPerl('{addToAttrList("autodashBlu");addToAttrList("autodashTyp");""}');
  await gvTu('CommandDefine',`${name} MQTT2_DEVICE`);
  try{
    const a={...attr,...(d.io?{IODev:d.io}:{}),autocreate:'0',readingList:blReadingList(d),autodashBlu:JSON.stringify({gw:d.cid,addr:d.addr,ids:blIds(d)}),autodashTyp:d.sensoren.some(s=>s.obj!==58&&s.r!=='battery')?'sensor':'button'}, sf=blStateFormat(d); if(!a.stateFormat&&sf) a.stateFormat=sf;
    for(const [k,v] of Object.entries(a)) await gvTu('CommandAttr',`${name} ${k} ${v}`);
    // Gleich mit den Werten füllen, die der Shelly gerade kennt
    const w=d.sensoren.filter(s=>s.wert!==undefined&&s.wert!==null&&s.obj!==58).map(s=>[s.r,s.r==='contact'?(s.wert?'open':'closed'):s.r==='motion'?(s.wert?'motion':'noMotion'):String(s.wert)]); if(d.batt!==null&&!w.some(x=>x[0]==='battery')) w.push(['battery',String(d.batt)]);
    const z=w.find(x=>x[0]==='contact'||x[0]==='motion'); if(z) w.push(['state',z[1]]);
    for(const [r,v] of w) if(/^[\w.-]+$/.test(v)) await gaPerl(`{readingsSingleUpdate($defs{"${name}"},"${r}","${v}",1);""}`);
  }catch(e){ try{ await gvTu('CommandDelete',name); }catch{} throw e; }
}

// Bisheriger Weg: Eine Regel kopiert die Werte vom Shelly in einen Dummy
function blAlt(d){
  const ids=new Set(blIds(d)), regeln=GV.bestand.filter(x=>x.t==='notify'&&!/\bset\s+[\w.]/.test(x.def)&&[...x.def.matchAll(/bthomesensor_(\d+)_value/g)].some(m=>ids.has(+m[1]))&&GV.bestand.some(y=>y.t==='MQTT2_DEVICE'&&y.def.trim()===d.cid&&rlHat(x.def,y.n)));
  if(regeln.length!==1) return null; const ziele=[...regeln[0].def.matchAll(/setreading\s+([\w.]+)\s+(\w+)/g)], z=new Set(ziele.map(m=>m[1])); if(z.size!==1) return null;
  const n=[...z][0], r=ziele.map(m=>m[2]); return gvZeile(n)?.t==='dummy'&&r.every(x=>d.sensoren.some(s=>s.r===x))?{regel:regeln[0].n,ziel:n,readings:r}:null;
}
async function blUmstellen(d,alt){
  await gvBestand(true); const v=blAlt(d); if(!v||v.ziel!==alt.ziel) throw new Error('Die alte Regel hat sich inzwischen geändert.');
  await upCfgSichern(); const [dummy]=await gvSichern([v.ziel]), e={id:Date.now().toString(36),zeit:Date.now(),titel:`${gvTitel(v.ziel)}: alter Weg mit Regel`,namen:[v.ziel],statt:[v.ziel],geraete:[dummy,...(await gvSichern([v.regel])).map(g=>({...g,regel:true}))],regeln:[],attrs:[],dash:{}};
  await gvKorbSchreiben([e,...await gvKorbLesen()]);
  try{
    await gvTu('CommandDelete',v.regel); await gvTu('CommandDelete',v.ziel);
    const a={...dummy.attr}; ['readingList','setList','useSetExtensions','webCmd','autodashTyp'].forEach(k=>delete a[k]); await blAnlegen(d,v.ziel,a);
  }catch(f){ try{ await gvZurueck(e.id); }catch(g){ throw new Error(`${f.message} Das Zurückstellen klappte nicht: ${g.message} Der alte Stand liegt im Papierkorb.`); } throw new Error(f.message+' Es bleibt alles, wie es war.'); }
  await blMerken(d); await fhemPost('save'); await gvNeuLaden(); return v.ziel;
}
const blMerken=d=>gaMerken(blIds(d).map(i=>`blu.${d.cid.replace(/\W/g,'_')}.${i}`)).then(()=>{ BL.neu=BL.neu.filter(n=>!blIds(d).some(i=>n.endsWith('.'+i))); });

// ── Von selbst bemerken ──────────────────────────────────
// Sieht nur nach, welche BTHome-Werte schon in FHEM ankommen. Der Shelly wird dafür nicht gefragt.
async function blPruefen(){
  if(document.hidden||S.screen!=='dash'||!S.fhemUrl||!GA.bekannt) return;
  try{
    const a=await gaPerl('{join("\\n",map{my $d=$_;my %i;for my $r (keys %{$defs{$d}{READINGS}||{}}){$i{$1}=1 if($r=~/bthomesensor_(\\d+)_value/);}%i||AttrVal($d,"autodashBlu","")?join(" ",$d,$defs{$d}{CID}//"-",unpack("H*",AttrVal($d,"autodashBlu","")),sort keys %i):()}devspec2array("TYPE=MQTT2_DEVICE"))}');
    const z=a.split('\n').filter(Boolean).map(x=>x.split(' ')), da=new Set(); BL.quellen={};
    z.forEach(([,,h])=>{ if(h) try{ const j=JSON.parse(new TextDecoder().decode(new Uint8Array(h.match(/../g).map(x=>parseInt(x,16))))); j.ids.forEach(i=>da.add(`blu.${j.gw.replace(/\W/g,'_')}.${i}`)); }catch{} });
    const neu=new Set(); z.forEach(([n,cid,h,...ids])=>{ if(!h&&cid!=='-'){ BL.quellen[n]='bthomesensor'; ids.forEach(i=>neu.add(`blu.${cid.replace(/\W/g,'_')}.${i}`)); } });
    const l=[...neu].filter(k=>!da.has(k)&&!GA.bekannt.has(k)), anders=l.join()!==BL.neu.join(); BL.neu=l; if(anders&&S.screen==='dash') renderDash();
  }catch(e){ console.warn('Bluetooth-Suche:',e); }
}
setTimeout(blPruefen,9000); setInterval(blPruefen,300000);
FHEM.on('start.hinweis',()=>BL.neu.length&&!BL.spaeter?`<div class="ga-hinweis"><div><b>Bluetooth-Sensor gefunden</b><span>Einer deiner Shellys empfängt Messwerte. AutoDash kann den Sensor direkt einbinden.</span></div>
  <div class="ga-reihe"><button class="ga-hell" onclick="blZeige('')">Ansehen</button><button class="ga-leer" onclick="blNicht()">Nicht mehr zeigen</button></div></div>`:undefined);
async function blNicht(){ const l=BL.neu; BL.neu=[]; renderDash(); try{ await gaMerken(l); }catch(e){ showToast(e.message,true); } }

// ── Seiten ───────────────────────────────────────────────
async function blZeige(von){ if(von!==undefined) BL.von=von; BL.liste=null; BL.fehler=''; gaZeige('blu'); try{ await blLesen(); }catch(e){ BL.liste=[]; BL.fehler=e.message; } if(GA.v==='blu') renderGeraete(); }
const blWerte=d=>[...d.sensoren].sort((a,b)=>(a.r==='battery')-(b.r==='battery')||(b.r==='temperature')-(a.r==='temperature')).filter(s=>s.wert!==undefined&&s.wert!==null&&s.obj!==58).map(s=>(s.r==='battery'?'Batterie ':'')+blText(s.r,s.wert)+s.e).join(', ');
GA.seiten.blu=()=>{
  if(!BL.liste) return ['Bluetooth-Sensoren','','<p class="ga-text">AutoDash fragt deine Shellys …</p>',BL.von?`gvOeffnen('${BL.von}')`:undefined];
  const l=BL.liste, z=(d,i)=>{ const f=blFertig(d), a=!f&&blAlt(d); return f?`<button class="ga-zeile" onclick="gvOeffnen('${f.n}')"><span><b>${E(f.attr.alias||f.n)}</b><small>${E(blWerte(d)||blName(d))}</small></span><em>Eingerichtet</em></button>`:gaZeile(a?gvTitel(a.ziel):blName(d),(blWerte(d)||'Noch kein Wert')+(a?'. Läuft bisher über eine Regel':''),`blOeffnen(${i})`); };
  return ['Bluetooth-Sensoren','Shelly BLU und andere BTHome-Sensoren',`${l.length?[...new Set(l.map(d=>d.cid))].map(c=>`<div class="field-label">Empfangen von ${E(c)}</div><div class="dev-card ga-liste">${l.map((d,i)=>d.cid===c?z(d,i):'').join('')}</div>`).join(''):`<div class="dev-card"><h2 class="ga-h2">Kein Sensor gefunden</h2><p class="ga-text">${BL.gefragt?'Deine Shellys kennen noch keinen Bluetooth-Sensor.':'Es ist kein Shelly über MQTT mit FHEM verbunden, den AutoDash fragen könnte.'}</p></div>`}
    ${BL.fehler?`<div class="info-box warn">${E(BL.fehler)}</div>`:''}
    <div class="field-label">Weiteren Sensor hinzufügen</div><div class="dev-card"><ol class="ga-schritte">${gaSchritt(1,'Öffne die Webseite des Shellys, der am nächsten am Sensor ist. Er muss ein Pro-Gerät, Gen3 oder neuer sein.')}${gaSchritt(2,'Füge den Sensor dort unter <b>Bluetooth</b> hinzu und übernimm seine Messwerte.')}${gaSchritt(3,'Komm hierher zurück und suche noch einmal.')}</ol></div>
    <button class="go-btn" onclick="blZeige()">Noch einmal suchen</button>`,BL.von?`gvOeffnen('${BL.von}')`:undefined];
};
function blOeffnen(i){ BL.an=BL.liste[i]; BL.i=i; gaZeige('bludev'); }
GA.seiten.bludev=()=>{
  const d=BL.an, a=blAlt(d), gw=GV.bestand.filter(x=>x.t==='MQTT2_DEVICE'&&x.def.trim()===d.cid).map(x=>gvDev(x.n)).filter(Boolean);
  const warn=d.meldet?'':'<div class="info-box warn">Dieser Shelly schickt keine Änderungen über MQTT. Schalte auf seiner Webseite unter MQTT „RPC status notifications“ ein, sonst bleiben die Werte stehen.</div>', zurueck='blZeige()';
  if(!a) return [blName(d),'Empfangen von '+d.cid,`<div class="dev-card">${d.sensoren.map(s=>`<div class="ga-wert"><span>${E(s.t)}</span><b>${s.wert===undefined||s.wert===null?'–':E(blText(s.r,s.wert)+s.e)}</b></div>`).join('')||'<p class="ga-text">Meldet nur Tastendrücke.</p>'}</div>${warn}<button class="go-btn" onclick="blNeu()">Einrichten</button>`,zurueck];
  // Alt und neu nebeneinander, bevor etwas umgestellt wird
  const st=gvDev(a.ziel)?.Readings||{}, zeile=r=>{ const s=d.sensoren.find(x=>x.r===r), x=parseFloat(st[r]?.Value), y=parseFloat(s.wert), ok=!isNaN(x)&&!isNaN(y)&&Math.abs(x-y)<=(r==='humidity'?3:.5); return {ok,h:`<tr><th scope="row">${E(s.t)}</th><td>${E(blText(r,st[r]?.Value??'–')+(st[r]?s.e:''))}</td><td>${E(s.wert===undefined||s.wert===null?'–':blText(r,s.wert)+s.e)}</td><td><i class="ti ${ok?'ti-check':'ti-alert-triangle'}" aria-hidden="true"></i><span>${ok?'Passt':'Weicht ab'}</span></td></tr>`}; };
  const z=a.readings.map(zeile), gut=z.every(x=>x.ok), extra=d.sensoren.filter(s=>!a.readings.includes(s.r)&&s.obj!==58).map(s=>s.t), zeit=gw.flatMap(g=>Object.entries(g.Readings||{})).filter(([k])=>d.sensoren.some(s=>k.includes(`bthomesensor_${s.id}_value`))).map(([,v])=>v.Time).sort().pop();
  return [gvTitel(a.ziel),'Umstellen auf direkten Empfang',`<p class="ga-text">Bisher kopiert die Regel „${E(gvZeile(a.regel)?.attr.alias||a.regel)}“ die Werte in einen Platzhalter. Danach liest das Gerät sie selbst.</p>
    <div class="dev-card"><table class="bl-tab"><thead><tr><td></td><th scope="col">Bisher</th><th scope="col">Direkt</th><td></td></tr></thead><tbody>${z.map(x=>x.h).join('')}</tbody></table></div>
    ${zeit?`<p class="ga-text">Zuletzt über MQTT angekommen: ${E(zeit.slice(8,10)+'.'+zeit.slice(5,7)+'., '+zeit.slice(11,16))} Uhr.</p>`:'<div class="info-box warn">Von diesem Sensor ist noch nichts über MQTT angekommen.</div>'}${warn}
    ${gut?'':'<div class="info-box warn">Die Werte sind verschieden. Prüfe, ob es wirklich derselbe Sensor ist, bevor du umstellst.</div>'}
    <ul class="gv-haken"><li>Technischer Name, Anzeigename und Raum bleiben gleich</li><li>Heizung, Sonnenschutz und andere Regeln laufen weiter</li>${extra.length?`<li>Neu dazu: ${E([...new Set(extra)].join(', '))}</li>`:''}<li>Die alte Regel kommt für 30 Tage in den Papierkorb</li></ul>
    <button class="go-btn" onclick="blUmstellenTun()">${gut?'Umstellen':'Trotzdem umstellen'}</button><button class="back-btn" onclick="blZeige()">Alles lassen, wie es ist</button>`,zurueck];
};
async function blUmstellenTun(){ GA.laden=true; GA.fehler=''; showToast('Wird umgestellt …'); try{ const n=await blUmstellen(BL.an,blAlt(BL.an)); GA.laden=false; gvOeffnen(n); showToast('Umgestellt'); }catch(e){ GA.laden=false; GA.fehler=e.message; renderGeraete(); } }
async function blNeu(){
  const d=BL.an; GA.fehler='';
  try{ await gvBestand(true); let n='BLU_'+d.addr.replace(/\W/g,'').slice(-6).toUpperCase(), i=2; const b=n; while(gvZeile(n)) n=b+'_'+i++; await blAnlegen(d,n,{}); await blMerken(d); await fhemPost('save'); await gvNeuLaden(); await gaOeffnen(n); if(d.name&&!GA.name){ GA.name=d.name; renderGeraete(); } }
  catch(e){ GA.fehler='Nicht angelegt: '+e.message; renderGeraete(); }
}
Object.assign(window,{BL,blZuordnen,blZwilling,blZeilen,blZeige,blOeffnen,blNeu,blNicht,blUmstellenTun,blPruefen,blReadingList,blLesen});
FHEM.on('geraet.mehr',d=>{
  if(!/^(Shelly|MQTT2_DEVICE)$/.test(d.Internals.TYPE)) return '';
  const n=d.Internals.NAME; blZuordnen().then(neu=>{ if(neu&&S.screen==='verwaltung'&&GV.v==='geraet'&&GV.dev===n) renderVerwaltung(); }).catch(()=>{});
  return blZeilen(d);
});
// Karte des Empfängers: welcher Shelly ist das, und welche Sensoren hängen daran?
FHEM.on('empfaenger',d=>{ const z=blZwilling(d); return `${z?`<div class="hint" style="margin:.35rem 0 0">Geschaltet wird dieser Shelly über „${E(z.Attributes?.alias||z.Internals.NAME)}“.</div>`:''}<button class="back-btn" style="margin-top:.6rem" onclick="blZeige('${d.Internals.NAME}')">Bluetooth-Sensoren ansehen</button>`; });

// Technik-Seite eines Geräts, nur für Verwalter: Werte, Befehle, Attribute, Intern.
// Oben steht jeweils, was man meistens sucht, in Klartext. Der FHEM-Name bleibt klein sichtbar.
const E=escapeHtml;
const TE={dev:'',suche:'',befehl:'',attr:'',lang:new Set(),auf:new Set()};

// [Muster, Name, Einheit]; die Reihenfolge ist zugleich die Anzeigereihenfolge
const TE_WICHTIG=[
  [/^state$/,'Zustand'],[/^(temperature|measuredTemperature|measured-temp|tC|.*_tC|Temperatur)$/,'Temperatur','°C'],[/^(desiredTemperature|desired-temp|SOLL)$/,'Zieltemperatur','°C'],[/^IST$/,'Isttemperatur','°C'],
  [/^mode$/,'Betriebsart'],[/^(valveposition|ValvePosition|actuator)$/,'Ventil geöffnet','%'],[/^(humidity|.*_rh)$/,'Luftfeuchte','%'],[/^(pct|position|pos|level)$/,'Position','%'],
  [/^(contact|window|open)$/,'Kontakt'],[/^(motion|presence)$/,'Bewegung'],[/^(brightness|luminosity|illuminance)$/,'Helligkeit'],[/^(apower|power|.*_apower)$/,'Leistung','W'],[/^(energy|.*aenergy_total)$/,'Verbrauch','Wh'],[/^(voltage|.*_voltage)$/,'Spannung','V'],[/^(current|.*_current)$/,'Strom','A'],
  [/^(battery|batteryState)$/,'Batterie'],[/^(battery_percent|batteryPercent|.*battery_percent)$/,'Batterie','%'],[/^batteryVoltage$/,'Batteriespannung','V'],
  [/^comfortTemperature$/,'Komfort','°C'],[/^ecoTemperature$/,'Absenken','°C'],[/^windowOpenTemperature$/,'Bei offenem Fenster','°C'],[/^windowOpenDuration$/,'Fensterpause','Min.'],[/^(minimumTemperature)$/,'Kleinste Temperatur','°C'],[/^maximumTemperature$/,'Größte Temperatur','°C'],[/^measurementOffset$/,'Messkorrektur','K'],[/^boostDuration$/,'Boost-Dauer','Min.'],[/^(boostValveposition|boostValvePosition)$/,'Boost-Ventil','%'],[/^decalcification$/,'Entkalkungsfahrt'],
  [/^nextUpdate$/,'Nächste Schaltung'],[/^nextValue$/,'Nächster Wert'],[/^currValue$/,'Aktueller Wert'],[/^disabled$/,'Abgeschaltet'],
];
const TE_FUNK=[
  [/^(error|lastError|last_error)$/,'Letzter Fehler'],[/^(online|connection|reachable|Activity)$/,'Verbindung'],[/^(RSSI|rssi|.*_rssi)$/,'Empfang','dBm'],[/^(lastcmd|lastCmd)$/,'Letzter Befehl'],[/^packetsLost$/,'Verlorene Pakete'],[/^msgcnt$/,'Nachrichtenzähler'],[/^(gateway|IODev)$/,'Empfangen über'],
  [/^(firmware|version|fw_id|ver|D-firmware)$/,'Firmware'],[/^(uptime|.*_uptime)$/,'Läuft seit'],[/^(ip|ipaddress|.*_ip)$/,'IP-Adresse'],[/^(ssid|.*_ssid)$/,'WLAN'],[/^(mac|bssid)$/,'Funkadresse'],[/^(groupid|groupId)$/,'Gruppe'],[/^(SerialNr|serial|D-serialNr)$/,'Seriennummer'],[/^(PairedTo|peers|peerList)$/,'Gekoppelt mit'],[/^(CommandAccepted|commState)$/,'Übertragung'],[/^protocol$/,'Protokoll'],[/^testresult$/,'Funktest'],
];
const TE_TAGE=[['Mon','Mo'],['Tue','Di'],['Wed','Mi'],['Thu','Do'],['Fri','Fr'],['Sat','Sa'],['Sun','So']];
const TE_BEF={on:'Einschalten',off:'Ausschalten',toggle:'Umschalten',up:'Hoch',down:'Runter',stop:'Anhalten',my:'Lieblingsposition',go:'Los',open:'Öffnen',close:'Schließen',pct:'Position',position:'Position',dim:'Helligkeit',brightness:'Helligkeit',state:'Zustand setzen',
  'on-for-timer':'Für Sekunden ein','off-for-timer':'Für Sekunden aus','on-till':'Ein bis Uhrzeit','off-till':'Aus bis Uhrzeit','on-till-overnight':'Ein bis Uhrzeit, auch über Nacht','off-till-overnight':'Aus bis Uhrzeit, auch über Nacht',blink:'Blinken',intervals:'Zeitfenster',
  desiredTemperature:'Zieltemperatur','desired-temp':'Zieltemperatur',comfortTemperature:'Komforttemperatur',ecoTemperature:'Absenktemperatur',measurementOffset:'Messkorrektur',boostDuration:'Boost-Dauer',boostValveposition:'Boost-Ventilöffnung',maximumTemperature:'Größte Temperatur',minimumTemperature:'Kleinste Temperatur',windowOpenTemperature:'Temperatur bei offenem Fenster',windowOpenDuration:'Fensterpause',decalcification:'Zeit der Entkalkungsfahrt',maxValveSetting:'Größte Ventilöffnung',valveOffset:'Ventilkorrektur',weekProfile:'Wochenplan senden',wakeUp:'Aufwecken',groupid:'Funkgruppe',associate:'Koppeln mit',deassociate:'Kopplung lösen',
  factoryReset:'Auf Werkszustand setzen',deviceRename:'FHEM-Namen ändern',saveConfig:'Einstellungen sichern',restoreReadings:'Werte zurückholen',restoreDevice:'Gerät zurückholen',attrTemplate:'Vorlage anwenden',
  pairmode:'Neues Gerät koppeln',broadcastTime:'Uhrzeit an alle senden',deleteSendQueue:'Warteschlange leeren',reopen:'Verbindung neu öffnen',raw:'Rohen Funkbefehl senden',led:'Leuchte am Stick',freq:'Funkfrequenz',statusRequest:'Status abfragen',getConfig:'Einstellungen lesen',reboot:'Neu starten',
  enable:'Aktivieren',disable:'Abschalten',active:'Aktivieren',inactive:'Anhalten',initialize:'Neu starten',checkall:'Alle Bedingungen prüfen',execNow:'Jetzt ausführen',skip_next:'Nächste Ausführung überspringen',clear:'Leeren'};
const TE_OFT=/^(on|off|toggle|up|down|stop|my|go|open|close|pct|position|dim|brightness|state|desiredTemperature|desired-temp|statusRequest|Hoch|Runter|pairmode|reopen|wakeUp|enable|disable|active|inactive|execNow)$/;
const TE_VORSICHT=/^(factoryReset|deviceRename|deassociate|attrTemplate|absorb|raw|reboot|shutdown|deleteSendQueue|copyGplotFile|(un)?pair$|(remove|restore|clear|delete|reset|update|fw).*|.*RegexpPart)/i;
const TE_ATTR={alias:'Anzeigename',room:'FHEM-Raum',group:'Gruppe',icon:'Symbol in FHEM',comment:'Notiz',model:'Modell',IODev:'Funkt über',webCmd:'Knöpfe in FHEM',webCmdLabel:'Beschriftung der Knöpfe',devStateIcon:'Zustandssymbol',stateFormat:'Aufbau der Zustandsanzeige',userReadings:'Berechnete Werte',eventMap:'Umbenannte Befehle',setList:'Erlaubte Befehle',readingList:'Erlaubte Werte',verbose:'Protokollstufe',disable:'Abgeschaltet',ignore:'Ignorieren',dummy:'Nur empfangen, nie senden',sortby:'Sortierung',userattr:'Zusätzliche Attribute',room_map:'Raumzuordnung',subType:'Geräteart',weekprofile:'Wochenprofil',webhookPort:'Port',interval:'Abfrageabstand',autodashTyp:'Typ in AutoDash','event-on-change-reading':'Meldet nur Änderungen von','event-on-update-reading':'Meldet jeden Wert von','event-min-interval':'Kürzester Meldeabstand',do_not_notify:'Keine Meldungen',structexclude:'Von Gruppen ausnehmen'};
const TE_ANZEIGE=/^(alias|room|group|icon|comment|webCmd.*|devState.*|cmdIcon|sortby|stateFormat|widgetOverride)$/;
const TE_INTERN={TYPE:'FHEM-Modul',NAME:'FHEM-Name',STATE:'Zustand',addr:'Funkadresse',type:'Bauart',IODev:'Funkt über',LASTInputDev:'Zuletzt gehört von',MSGCNT:'Empfangene Nachrichten',DeviceName:'Anschluss',PARTIAL:'',VERSION:'Version',CUL_MSGCNT:'Nachrichten am Stick',sq:'Wartende Nachrichten',cul_dev:'Sendet über',IP:'IP-Adresse',model:'Modell',CFGFN:'Eingetragen in Datei'};

const teAlter=z=>{ const t=Date.parse(String(z||'').replace(' ','T')); if(!t) return ''; const m=Math.max(0,Math.round((Date.now()-t)/60000)); return m<1?'gerade eben':m<60?`vor ${m} Min.`:m<1440?`vor ${Math.round(m/60)} Std.`:m<2880?'gestern':m<60*24*60?`vor ${Math.round(m/1440)} Tagen`:new Date(t).toLocaleDateString('de-DE'); };
const teName=(l,k)=>{ const i=l.findIndex(x=>x[0].test(k)); return i<0?null:{i,name:l[i][1],e:l[i][2]||''}; };
const teZahl=(v,e)=>/^-?\d+([.,]\d+)?$/.test(String(v).trim())&&e?`${String(v).trim().replace('.',',')} ${e}`:String(v);
const teTrifft=(...t)=>{ const q=TE.suche.toLowerCase().trim(); return !q||t.join(' ').toLowerCase().includes(q); };
const teSuche=(n,p)=>n>10||TE.suche?`<input id="te-suche" class="ga-feld" type="search" aria-label="${p}" placeholder="${p}" value="${E(TE.suche)}" oninput="TE.suche=this.value;$('te-l').innerHTML=teListe()" autocomplete="off" autocapitalize="off">`:'';
const teGruppe=(t,x)=>x?`<h2 class="te-h">${t}</h2><div class="b-karte te-karte">${x}</div>`:'';
// Zusammengeklappter Teil; bleibt beim Neuzeichnen offen, wenn er offen war
const teKlappe=(id,t,n,x)=>x?`<details class="b-karte te-klappe" ${TE.auf.has(id)||TE.suche?'open':''} ontoggle="TE.auf[this.open?'add':'delete']('${id}')"><summary><b>${t}</b><span>${n}</span><i class="ti ti-chevron-down" aria-hidden="true"></i></summary>${x}</details>`:'';

function teZeile(k,wert,name,neben){
  const lang=String(wert).length>70, auf=TE.lang.has(k), t=name||k;
  const inhalt=`<span class="te-n"><b>${E(t)}</b><small>${[name&&name!==k?`<code>${E(k)}</code>`:'',neben?E(neben):''].filter(Boolean).join(' · ')}</small></span><span class="te-w${lang&&!auf?' kurz':''}">${E(wert===''?'leer':wert)}</span>`;
  return lang?`<button class="te-z lang" aria-expanded="${auf}" data-k="${E(k)}" onclick="teLang(this.dataset.k)">${inhalt}</button>`:`<div class="te-z">${inhalt}</div>`;
}
function teLang(k){ TE.lang[TE.lang.has(k)?'delete':'add'](k); $('te-l').innerHTML=teListe(); }

function teKopf(d){
  const R=d.Readings||{}, neu=Object.values(R).map(r=>r.Time||'').sort().pop(), p=gvProblem(d), roh=String(R.state?.Value??d.Internals.STATE??'').trim(), st=/^(\?\?\?|defined|initialized|)$/i.test(roh)?'':roh;
  const io=d.Attributes?.IODev||d.Internals.IODev||'', fakten=[['Zuletzt gemeldet',teAlter(neu)||'noch nie'],['FHEM-Modul',d.Internals.TYPE],...(io?[['Funkt über',io]]:[])];
  return `<div class="b-karte te-kopf"><div class="te-stand"><span class="te-punkt${p?' rot':st||neu?'':' grau'}"></span><b>${E(p||st.slice(0,90)||gvStand(d.Internals.NAME,d)||(roh&&roh!=='???'?'Bereit':'Meldet keinen Zustand'))}</b></div>${p&&st?`<p class="ga-text">Letzter Zustand: ${E(st.slice(0,90))}</p>`:''}<dl>${fakten.map(([a,b])=>`<div><dt>${a}</dt><dd>${E(b)}</dd></div>`).join('')}</dl></div>`;
}

// ── Werte ──
function teWerte(d){
  const alle=Object.entries(d.Readings||{}), plan={}, W=[],F=[],X=[];
  for(const [k,r] of alle){
    const wp=k.match(/^weekprofile-\d-(\w{3})-(temp|time)$/); if(wp){ (plan[wp[1]]??={})[wp[2]]=r.Value; continue; }
    const w=teName(TE_WICHTIG,k), f=w?null:teName(TE_FUNK,k), n=w||f; if(!teTrifft(k,n?.name||'',r.Value)) continue;
    (w?W:f?F:X).push([n?n.i:0,k,teZeile(k,teZahl(r.Value,n?.e),n?.name,teAlter(r.Time))]);
  }
  const h=l=>l.sort((a,b)=>a[0]-b[0]||a[1].localeCompare(b[1])).map(x=>x[2]).join('');
  const tage=TE_TAGE.filter(([t])=>plan[t]&&teTrifft('wochenplan')).map(([t,n])=>{ const z=(plan[t].time||'').split(/\s+\/\s+/), g=(plan[t].temp||'').split(/\s+\/\s+/); return `<div class="te-tag"><b>${n}</b><span>${z.map((x,i)=>`<i>${E(x.split('-')[0])}<em>${E((g[i]||'').replace(/\s*°C/,'°').replace('.0°','°').replace('.',','))}</em></i>`).join('')}</span></div>`; }).join('');
  return teGruppe('Das Wichtigste',h(W))+teKlappe('plan','Wochenplan im Ventil',Object.keys(plan).length+' Tage',tage)
    +(W.length?teKlappe('funk','Funk und Verbindung',F.length,h(F))+teKlappe('mehr','Weitere Werte',X.length,h(X)):teGruppe('Funk und Verbindung',h(F))+teGruppe('Werte',h(X)))
    ||`<p class="ga-text">${TE.suche?'Nichts gefunden.':'Das Gerät hat noch keine Werte gemeldet.'}</p>`;
}

// ── Befehle ── FHEM meldet sie als "name:auswahl name …"
function teBefehle(d){
  const m=new Map(); for(const x of (d.PossibleSets||'').split(/\s+/)){ const i=x.indexOf(':'), k=i<0?x:x.slice(0,i); if(/^[\w.-]+$/.test(k)) m.set(k,i<0?'':x.slice(i+1).replace(/&nbsp;/g,' ')); }
  if(!m.size) for(const k of (d.Attributes?.webCmd||'').split(':')) if(/^[\w.-]+$/.test(k)) m.set(k,'noArg');
  return m;
}
function teArt(w){
  if(w==='noArg') return {a:'nichts'};
  const s=w.match(/^slider,(-?[\d.]+),([\d.]+),(-?[\d.]+)/); if(s) return {a:'regler',von:s[1],schritt:s[2],bis:s[3]};
  if(/^time$/.test(w)) return {a:'zeit'};
  const l=w.split(',').map(x=>x.trim()).filter(Boolean);
  if(!l.length||/^(textField|colorpicker|multiple|bitfield|sortable|uzsu|knob|iconRadio|select|\?)/.test(l[0])) return {a:'text'};
  return {a:'wahl',l:l.every(x=>!isNaN(x))?l.sort((a,b)=>a-b):l};
}
function teBefehlListe(d){
  const alle=[...teBefehle(d)].filter(([k])=>teTrifft(k,TE_BEF[k]||'')), z=l=>l.map(([k,w])=>teBefehlZeile(d,k,w)).join('');
  const v=alle.filter(([k])=>TE_VORSICHT.test(k)), r=alle.filter(([k])=>!TE_VORSICHT.test(k)), oft=r.filter(([k])=>TE_OFT.test(k)), rest=r.filter(([k])=>!TE_OFT.test(k));
  const wenig=r.length<=8||!oft.length;
  return (wenig?teGruppe('Befehle',z(r)):teGruppe('Oft gebraucht',z(oft))+teKlappe('bef','Weitere Befehle',rest.length,z(rest)))+teKlappe('vor','Mit Vorsicht',v.length,z(v))
    ||`<p class="ga-text">${TE.suche?'Nichts gefunden.':'Dieses Gerät meldet keine festen Befehle.'}</p>`;
}
function teBefehlZeile(d,k,w){
  const a=teArt(w), auf=TE.befehl===k, name=TE_BEF[k]||k, ist=d.Readings?.[k]?.Value, jetzt=ist===undefined?'':String(ist).trim();
  const kopf=`<span class="te-n"><b>${E(name)}</b>${name!==k?`<small><code>${E(k)}</code></small>`:''}</span>`;
  if(a.a==='nichts') return `<div class="te-z">${kopf}<button class="te-los" data-k="${E(k)}" aria-label="${E(name)} ausführen" onclick="teSenden(this.dataset.k,'')">Ausführen</button></div>`;
  const e=/temp/i.test(k)?'°C':teName(TE_WICHTIG,k)?.e||'', id='te-b', feld=a.a==='wahl'?`<select id="${id}" class="ga-feld" aria-label="Wert">${a.l.map(x=>`<option value="${E(x)}" ${x===jetzt||(jetzt!==''&&!isNaN(x)&&+x===+jetzt)?'selected':''}>${E(teZahl(x,e))}</option>`).join('')}</select>`
    :a.a==='regler'?`<div class="te-regler"><input id="${id}" type="range" aria-label="Wert" min="${a.von}" max="${a.bis}" step="${a.schritt}" value="${E(isNaN(parseFloat(jetzt))?a.von:parseFloat(jetzt))}" oninput="this.nextElementSibling.textContent=this.value"><output>${E(isNaN(parseFloat(jetzt))?a.von:parseFloat(jetzt))}</output></div>`
    :`<input id="${id}" class="ga-feld" type="${a.a==='zeit'?'time':'text'}" aria-label="Wert" placeholder="Wert, falls nötig" autocapitalize="off" autocomplete="off">`;
  return `<div class="te-block${auf?' auf':''}"><button class="te-z" aria-expanded="${auf}" data-k="${E(k)}" onclick="teBefehlAuf(this.dataset.k)">${kopf}${jetzt&&jetzt.length<14?`<span class="te-w">${E(teZahl(jetzt,e))}</span>`:''}<i class="ti ti-chevron-${auf?'up':'down'}" aria-hidden="true"></i></button>
    ${auf?`<div class="te-ein">${feld}<button class="btn-primary" data-k="${E(k)}" onclick="teSenden(this.dataset.k,$('${id}').value)">Senden</button></div>`:''}</div>`;
}
function teBefehlAuf(k){ TE.befehl=TE.befehl===k?'':k; $('te-l').innerHTML=teListe(); if(TE.befehl) $('te-b')?.focus({preventScroll:true}); }
function teSenden(k,w){
  if(k==='desiredTemperature'&&w.trim()==='auto'&&gvDev(GV.dev)?.Internals.TYPE==='MAX'){ const g=maxPlanJetzt(GV.dev); if(g>=4.5) w='auto '+Number(g).toFixed(1); }
  const z=`${GV.dev} ${k}${w.trim()?' '+w.trim():''}`; if(TE_VORSICHT.test(k)&&!confirm(`„${TE_BEF[k]||k}“ wirklich ausführen?\n\nset ${z}`)) return;
  GV.antwort=''; gvLauf('Wird gesendet …',async()=>{ await gvTu('CommandSet',z); GV.antwort=`Gesendet: set ${z}`; await gaNachladen([GV.dev]); });
}

// ── Attribute ──
const teMoeglich=d=>new Map((d.PossibleAttrs||'').split(/\s+/).filter(Boolean).map(x=>{ const i=x.indexOf(':'); return i<0?[x,'']:[x.slice(0,i),x.slice(i+1)]; }));
function teAttrFeld(id,k,v,d){
  const a=teArt(teMoeglich(d).get(k)||''); if(a.a==='wahl'){ const l=a.l.includes(String(v))||v===''?a.l:[v,...a.l]; return `<select id="${id}" class="ga-feld" aria-label="Wert">${l.map(x=>`<option value="${E(x)}" ${x===String(v)?'selected':''}>${E(x)}</option>`).join('')}</select>`; }
  return `<textarea id="${id}" class="ga-feld gv-code" aria-label="Wert" rows="${Math.min(10,Math.max(1,String(v).split('\n').length,Math.ceil(String(v).length/32)))}" autocapitalize="off">${E(v)}</textarea>`;
}
function teAttrListe(d){
  const alle=Object.entries(d.Attributes||{}).filter(([k,v])=>teTrifft(k,TE_ATTR[k]||'',v)).sort(([a],[b])=>(TE_ATTR[a]||a).localeCompare(TE_ATTR[b]||b,'de'));
  const z=l=>l.map(([k,v])=>{ const auf=TE.attr===k, n=TE_ATTR[k]; return `<div class="te-block${auf?' auf':''}"><button class="te-z" aria-expanded="${auf}" data-k="${E(k)}" onclick="teAttrAuf(this.dataset.k)"><span class="te-n"><b>${E(n||k)}</b>${n?`<small><code>${E(k)}</code></small>`:''}</span>${auf?'':`<span class="te-w kurz">${E(v)}</span>`}<i class="ti ti-${auf?'chevron-up':'pencil'}" aria-hidden="true"></i></button>
    ${auf?`<div class="te-ein hoch">${teAttrFeld('te-a',k,v,d)}<div class="ga-reihe"><button class="back-btn" data-k="${E(k)}" onclick="gvAttr(this.dataset.k,'')">Entfernen</button><button class="btn-primary" data-k="${E(k)}" onclick="gvAttr(this.dataset.k,$('te-a').value)">Speichern</button></div></div>`:''}</div>`; }).join('');
  return teGruppe('Anzeige und Ordnung',z(alle.filter(([k])=>TE_ANZEIGE.test(k))))+teGruppe('Verhalten',z(alle.filter(([k])=>!TE_ANZEIGE.test(k))))||`<p class="ga-text">${TE.suche?'Nichts gefunden.':'Keine Attribute gesetzt.'}</p>`;
}
function teAttrAuf(k){ TE.attr=TE.attr===k?'':k; $('te-l').innerHTML=teListe(); }
function teAttrNeu(k){ const d=gvDev(GV.dev); $('te-neu').innerHTML=teMoeglich(d).has(k)?`${teAttrFeld('te-nv',k,d.Attributes?.[k]??'',d)}<button class="btn-primary" onclick="gvAttr($('te-nk').value.trim(),$('te-nv').value)">Hinzufügen</button>`:''; }

// ── Intern ──
const teInternListe=d=>{ const l=Object.entries(d.Internals||{}).filter(([k,v])=>k!=='DEF'&&teTrifft(k,TE_INTERN[k]||'',v)).sort(([a],[b])=>a.localeCompare(b)), z=x=>x.map(([k,v])=>teZeile(k,String(v),TE_INTERN[k]||'')).join(''), w=l.filter(([k])=>TE_INTERN[k]), r=l.filter(([k])=>!TE_INTERN[k]); return teGruppe('Kenndaten',z(w))+teKlappe('int','Weitere interne Werte',r.length,z(r)); };

function teListe(){ const d=gvDev(GV.dev); return ({werte:teWerte,befehle:teBefehlListe,attr:teAttrListe,intern:teInternListe}[GV.reiter]||teWerte)(d); }
function teReiter(r){ GV.reiter=r; GV.antwort=GV.fehler=''; TE.suche=TE.befehl=TE.attr=''; renderVerwaltung(); }
function gvTechnik(n){ if(n) GV.dev=n; if(TE.dev!==GV.dev){ Object.assign(TE,{dev:GV.dev,suche:'',befehl:'',attr:''}); TE.lang.clear(); GV.befehl=''; GV.reiter='werte'; } gvZeige('technik',{reiter:GV.reiter||'werte',roh:'',antwort:''}); gaNachladen([GV.dev]).then(()=>{ if(S.screen==='verwaltung'&&GV.v==='technik') renderVerwaltung(); }).catch(()=>{}); }
function gvTechnikHtml(){
  const n=GV.dev, d=gvDev(n); if(!S.adminMode||!d) return ['Technik','','<p class="ga-text">Nur für Verwalter.</p>'];
  const r=GV.reiter, anz={werte:Object.keys(d.Readings||{}).length,befehle:teBefehle(d).size,attr:Object.keys(d.Attributes||{}).length,intern:Object.keys(d.Internals||{}).length}[r], M=[...teMoeglich(d).keys()].filter(k=>!(k in (d.Attributes||{}))).sort();
  const oben=`${teKopf(d)}<div class="te-seg">${bSeg([['werte','Werte','',"teReiter('werte')"],['befehle','Befehle','',"teReiter('befehle')"],['attr','Attribute','',"teReiter('attr')"],['intern','Intern','',"teReiter('intern')"]],r)}</div>`;
  const antwort=GV.antwort?`<div class="info-box ok te-antwort" role="status">${E(GV.antwort)}</div>`:'';
  const unten=r==='befehle'?teKlappe('frei','Befehl selbst schreiben','',`<div class="te-ein hoch"><input id="gv-bef" class="ga-feld gv-code" type="text" aria-label="Befehl" value="${E(GV.befehl||`set ${n} `)}" oninput="GV.befehl=this.value" autocapitalize="off" autocomplete="off"><button class="btn-primary" onclick="gvBefehl()">Senden</button></div>`)
    :r==='attr'?teKlappe('neu','Attribut hinzufügen','',`<div class="te-ein hoch"><select id="te-nk" class="ga-feld" aria-label="Attribut" onchange="teAttrNeu(this.value)"><option value="">Attribut wählen</option>${M.map(k=>`<option value="${E(k)}">${E(TE_ATTR[k]?`${TE_ATTR[k]} (${k})`:k)}</option>`).join('')}</select><div id="te-neu"></div></div>`)
    :r==='intern'?teKlappe('def','Definition','',`<div class="te-ein hoch"><p class="ga-text">So ist das Gerät in FHEM angelegt. Eine falsche Angabe kann es unbrauchbar machen.</p><textarea id="gv-def" class="ga-feld gv-code" aria-label="Definition" rows="3">${E(gvZeile(n)?.def??d.Internals.DEF??'')}</textarea><button class="btn-primary" onclick="gvDef()">Definition ändern</button></div>`)
      +`<button class="back-btn" onclick="gvRoh()">${GV.roh?'Rohdaten schließen':'Rohdaten ansehen'}</button>${GV.roh?`<pre class="ga-pre">${E(GV.roh)}</pre>`:''}`:'';
  const p={werte:'Wert suchen',befehle:'Befehl suchen',attr:'Attribut suchen',intern:'Suchen'}[r];
  return [gvTitel(n),`Technik, ${n}`,`${oben}${antwort}${teSuche(anz,p)}<div id="te-l">${teListe()}</div>${unten}`];
}
Object.assign(window,{TE});
[teListe,teLang,teBefehlAuf,teSenden,teAttrAuf,teAttrNeu,teReiter,gvTechnik,gvTechnikHtml].forEach(f=>{ window[f.name]=f; });

// Funktion: Werkzeugkasten für FHEM (Serverstatus & Update-Check,
// FHEM-Konfig-Editor, Mail-Setup, Autocreate-Umschalter, Logfiles,
// ttyd-Terminal-Installer, Admin-Befehlszeile) sowie die Befehlszeile
// auf der Startseite (runHomeCmd — wird per onclick aus renderDash()
// im Kern angesprungen, daher die einzige Cross-Referenz nach außen).
//
// Bewusst EIN Modul statt sechs Einzeldateien: die Screens teilen sich
// intern Helfer (z.B. fhemPerlCmd, perlSingleQuoteEscape) und sind in
// der ursprünglichen App als ein zusammenhängender "Admin-Modus" gedacht.
function renderAdmin(){
  const G={dateien:'Dateien und Protokolle',geraete:'Geräte und Räume',autodash:'AutoDash selbst'}, alle=menueEintraege('admin').filter(m=>!['adminserver','admincmd'].includes(m.id));
  const k=m=>`<button onclick="goScreen('${m.id}')">${bIcon(m.icon)}${m.label}</button>`, gr=g=>alle.filter(m=>(G[m.gruppe]?m.gruppe:'autodash')===g).map(k).join('')+(g==='autodash'?k({id:'setup',icon:'ti-plug-connected',label:'Verbindung'})+k({id:'modules',icon:'ti-puzzle',label:'Module'}):'');
  const schalter=(t,s,an,js)=>`<div class="b-zwei"><span><b>${t}</b><small>${s}</small></span>${bSchalter(an,t,js)}</div>`;
  app.innerHTML=bKopf('Werkzeugkasten','FHEM direkt, für Verwalter',{zurueck:"goScreen('settings')"})+`<div class="b-seite">
    <div class="wk-cmd"><span>&gt;</span><input id="home-cmd-input" type="text" aria-label="FHEM-Befehl" placeholder="FHEM-Befehl" autocomplete="off" autocapitalize="none" spellcheck="false" onkeydown="if(event.key==='Enter')runHomeCmd()"><button onclick="runHomeCmd()">Senden</button></div><div class="cmd-log" id="home-cmd-log"></div>
    <button class="wk-stand" onclick="goScreen('adminserver')"><i id="wk-punkt"></i><span><b id="wk-t">Verbindung wird geprüft</b><small>Version, Updates und Neustart</small></span>${bIcon('ti-chevron-right')}</button>
    ${Object.entries(G).map(([g,t])=>bUeber(t)+`<div class="wk-raster">${gr(g)}</div>`).join('')}
    <div class="wk-karte">${schalter('Zusatzwerte auf Karten','Je Gerät ausgewählte Messwerte zeigen',S.showExtraReadings,'toggleShowExtraReadings(this.checked)')}${schalter('Befehlszeile auf der Startseite','Nur auf diesem Gerät',S.showHomeCmdBar,'toggleShowHomeCmdBar(this.checked)')}</div></div>`;
  fhemGet('{sprintf("%d",(time()-$fhem_started)/3600)}').then(h=>{ const n=parseInt(h,10); if(!$('wk-t')) return; $('wk-punkt').className='gut'; $('wk-t').textContent=isNaN(n)||n<1?'FHEM läuft':n<48?`FHEM läuft seit ${n} ${n===1?'Stunde':'Stunden'}`:`FHEM läuft seit ${Math.floor(n/24)} Tagen`; }).catch(()=>{ if($('wk-t')){ $('wk-punkt').className='schlecht'; $('wk-t').textContent='FHEM antwortet nicht'; } });
}

// ── FHEM-Räume-Übersicht ──────────────────────────────────
// Zeigt die *echten* FHEM-Raum-Zuordnungen (Attribut "room", von FHEM selbst
// verwaltet — z.B. für die FHEMWEB-Navigation), nicht die App-eigenen
// Dashboard-Räume (S.rooms). Ein Gerät kann in FHEM mehreren, kommagetrennten
// Räumen gleichzeitig stehen. Rein informativ.
function renderAdminFhemRooms(){
  const byRoom={};
  for(const d of S.allDevices){
    const rooms=(d.Attributes?.room||'').split(',').map(s=>s.trim()).filter(Boolean);
    const name=d.Internals?.NAME;
    if(!name) continue;
    if(rooms.length===0){ (byRoom['(kein Raum)']=byRoom['(kein Raum)']||[]).push(d); continue; }
    for(const r of rooms) (byRoom[r]=byRoom[r]||[]).push(d);
  }
  const roomNames=Object.keys(byRoom).sort((a,b)=>a.localeCompare(b,'de'));
  const sections=roomNames.map(r=>{
    const devs=byRoom[r].slice().sort((a,b)=>(a.Internals?.NAME||'').localeCompare(b.Internals?.NAME||'','de'));
    const rows=devs.map(d=>{
      const name=d.Internals?.NAME||'?';
      const alias=d.Attributes?.alias;
      return `<div class="assign-row" style="cursor:pointer" onclick="openAdminDeviceInspector('${name}')">
        <span class="dev-n">${escapeHtml(alias?alias+' ':'')}<span style="color:var(--t3);font-size:12px">${escapeHtml(name)}</span></span>
        <span style="color:var(--t3);font-size:11px">${escapeHtml(d.Internals?.TYPE||'')}</span>
        <i class="ti ti-chevron-right" style="color:var(--t3);flex-shrink:0" aria-hidden="true"></i>
      </div>`;
    }).join('');
    return `<p class="section-label" style="padding:0 0 .5rem;margin-top:1.5rem">${escapeHtml(r)} <span style="color:var(--t3);font-weight:400">(${devs.length})</span></p>
    <div class="assign-list">${rows}</div>`;
  }).join('');

  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">FHEM-Räume</h1><div class="sub">Echte FHEM-Raum-Zuordnungen (Attribut "room") — Gerät antippen für Details</div></div>
    <div class="icon-btn" onclick="goScreen('admin')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="hint">Das sind die Räume, wie FHEM selbst sie kennt (z.B. für die FHEMWEB-eigene Navigation) — unabhängig von den Dashboard-Räumen unter "Dashboard-Räume". Ein Gerät kann in FHEM mehreren Räumen gleichzeitig zugeordnet sein.</p>
    ${sections||'<p class="hint">Keine Geräte gefunden.</p>'}
  </div>`;
}

// ── Neues FHEM-Gerät anlegen ──────────────────────────────
const ADMIN_CREATE_TYPES=[
  {v:'dummy', l:'dummy — virtuelles Gerät (z.B. für eigene Readings/Zustände)'},
  {v:'DOIF', l:'DOIF — Automatisierungsregel ("wenn... dann...")'},
  {v:'notify', l:'notify — reagiert auf Events anderer Geräte'},
  {v:'at', l:'at — einmalig/wiederkehrend zu einer Uhrzeit ausführen'},
  {v:'weekprofile', l:'weekprofile — Wochenplan-Speicher (z.B. für Heizung)'},
  {v:'WeekdayTimer', l:'WeekdayTimer — wochentagsbasierter Zeitschalter'},
  {v:'structure', l:'structure — Gruppierung mehrerer Geräte'},
];
function renderAdminCreateDevice(){
  const options=ADMIN_CREATE_TYPES.map(t=>`<option value="${t.v}">${escapeHtml(t.l)}</option>`).join('');
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Gerät anlegen</h1><div class="sub">Neues FHEM-Gerät per "define" erstellen</div></div>
    <div class="icon-btn" onclick="goScreen('admin')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="hint" style="margin-bottom:.75rem">Entspricht direkt dem FHEM-Befehl <code>define &lt;Name&gt; &lt;Typ&gt; &lt;Definition&gt;</code>. Die genaue Syntax der Definition hängt vom gewählten Typ ab — bei DOIF/notify/at also die jeweilige Bedingung/Aktion, bei dummy meist einfach leer lassen.</p>
    <div class="field-label">Gerätename</div>
    <input id="admin-create-name" type="text" placeholder="z.B. Pool.Pumpe" style="width:100%;margin-bottom:.75rem">
    <div class="field-label">Typ</div>
    <select id="admin-create-type" style="width:100%;margin-bottom:.75rem">${options}</select>
    <div class="field-label">Definition (nach dem Typ)</div>
    <textarea id="admin-create-def" rows="4" placeholder="z.B. bei DOIF: ([Astro:SunAz] &gt; 90 and [Astro:SunAz] &lt; 180) (set Pool.Pumpe on) DOELSE (set Pool.Pumpe off)" style="width:100%;font-family:monospace;font-size:13px;margin-bottom:.75rem"></textarea>
    <div class="field-label">Alias (optional)</div>
    <input id="admin-create-alias" type="text" placeholder="Anzeigename" style="width:100%;margin-bottom:.75rem">
    <div class="field-label">Raum (optional, FHEM-Attribut "room")</div>
    <input id="admin-create-room" type="text" placeholder="z.B. Garten" style="width:100%;margin-bottom:.75rem">
    <button class="btn-primary" style="width:100%" onclick="submitAdminCreateDevice()">Anlegen</button>
    <p id="admin-create-status" class="hint" style="margin-top:.75rem"></p>
  </div>`;
}
async function submitAdminCreateDevice(){
  const name=($('admin-create-name')?.value||'').trim();
  const type=$('admin-create-type')?.value||'';
  const def=($('admin-create-def')?.value||'').trim();
  const alias=($('admin-create-alias')?.value||'').trim();
  const room=($('admin-create-room')?.value||'').trim();
  const statusEl=$('admin-create-status');
  if(!name || !/^[a-zA-Z0-9_.]+$/.test(name)){
    if(statusEl){ statusEl.textContent='Ungültiger Gerätename (nur Buchstaben, Zahlen, "_" und "." erlaubt).'; statusEl.style.color='#C0392B'; }
    return;
  }
  try{
    // FHEM antwortet auch bei einem Fehler mit HTTP 200, der Fehler steht im Text
    const antwort=(await fhemPost('define '+name+' '+type+(def?' '+def.replace(/;/g,';;'):''))).trim();
    const da=await fhemJson('jsonlist2 '+name).then(d=>(d.Results||[])[0]).catch(()=>null);
    if(antwort||!da) throw new Error(antwort||'FHEM hat das Gerät nicht angelegt');
    if(alias) await fhemPost('attr '+name+' alias '+alias.replace(/;/g,';;'));
    if(room) await fhemPost('attr '+name+' room '+room.replace(/;/g,';;'));
    await fhemPost('save');
    const neu=await fhemJson('jsonlist2 '+name).then(d=>(d.Results||[])[0]).catch(()=>da);
    if(!S.allDevices.some(d=>d.Internals?.NAME===name)) S.allDevices.push(neu);
    if(statusEl){ statusEl.textContent='„'+name+'" angelegt.'; statusEl.style.color='var(--a)'; }
  }catch(e){
    if(statusEl){ statusEl.textContent='Fehler beim Anlegen: '+e.message; statusEl.style.color='#C0392B'; }
  }
}

// ── Serverdaten: Version + Update-Prüfung ────────────────
function renderAdminServer(){
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Serverdaten</h1><div class="sub">Status auf einen Blick</div></div>
    <div class="icon-btn" onclick="goScreen('admin')" title="Zurück"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="section-label">Status</p>
    <div class="dev-card" id="admin-status-card"></div>

    <p class="section-label" style="margin-top:1.5rem">Updates</p>
    <div class="dev-card" id="admin-update-card"></div>

    <p class="section-label" style="margin-top:1.5rem">FHEM neu starten</p>
    <div class="dev-card">
      <p class="hint" style="margin:0 0 .75rem">Startet den kompletten FHEM-Server neu. Alle Geräte sind für die Dauer des Neustarts (meist wenige Sekunden bis eine Minute) nicht erreichbar, auch dieses Dashboard verliert kurz die Verbindung.</p>
      <button class="btn-primary" style="width:100%;background:#C0392B" onclick="confirmAdminRestart()">FHEM jetzt neu starten</button>
      <p id="admin-restart-status" class="hint" style="margin-top:.5rem"></p>
    </div>
  </div>`;
  loadServerStatus();
  checkForUpdates();
}
function confirmAdminRestart(){
  if(!confirm('FHEM wirklich jetzt neu starten? Alle Geräte sind kurz nicht erreichbar.')) return;
  runAdminRestart();
}
async function runAdminRestart(){
  const statusEl=$('admin-restart-status');
  if(statusEl){ statusEl.textContent='Neustart wird ausgelöst…'; statusEl.style.color='var(--t3)'; }
  try{
    await fhemPost('shutdown restart');
    if(statusEl){ statusEl.textContent='Neustart ausgelöst. Diese Seite in ca. einer Minute neu laden.'; statusEl.style.color='var(--a)'; }
  }catch(e){
    // Ein Verbindungsabbruch direkt nach dem Befehl ist beim Neustart normal
    // und kein echter Fehler — FHEM beendet sich ja gerade.
    if(statusEl){ statusEl.textContent='Befehl gesendet (Verbindung unterbrochen — das ist beim Neustart normal). Seite in ca. einer Minute neu laden.'; statusEl.style.color='var(--a)'; }
  }
}

async function loadServerStatus(){
  const box=$('admin-status-card');
  if(!box) return;
  box.innerHTML=`<div style="text-align:center;padding:.5rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Lade…</div></div>`;
  let version='nicht abrufbar';
  try{ version=(await fhemGet('version')).trim(); }catch{}
  if(!$('admin-status-card')) return; // Screen inzwischen verlassen
  $('admin-status-card').innerHTML=`
    <div class="server-info-row"><span class="lbl">Version</span><span class="val">${escapeHtml(version)}</span></div>
  `;
}

async function checkForUpdates(){
  const box=$('admin-update-card');
  if(!box) return;
  box.innerHTML=`<div style="text-align:center;padding:.5rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Prüfe auf Updates…</div></div>`;
  try{
    const txt=(await fhemGet('update check')).trim();
    const upToDate = txt==='' || /nothing to do|is up[- ]to[- ]date|bereits aktuell|keine[nr]? aktualisierung/i.test(txt);
    renderUpdateCard(upToDate?'ok':'available', txt);
  }catch(e){
    renderUpdateCard('error', e.message);
  }
}

function renderUpdateCard(status,detail){
  const box=$('admin-update-card');
  if(!box) return;
  const badge = status==='ok' ? '<span class="badge-ok">aktuell</span>'
    : status==='available' ? '<span class="badge-warn">Update verfügbar</span>'
    : status==='done' ? '<span class="badge-ok">Update ausgeführt</span>'
    : '<span class="badge-warn">Fehler</span>';
  box.innerHTML=`
    <div class="server-info-row"><span class="lbl">Status</span><span class="val">${badge}</span></div>
    ${detail?`<div class="cmd-entry-out" style="margin-top:.5rem;max-height:160px;overflow:auto"><pre>${escapeHtml(detail)}</pre></div>`:''}
    <div style="display:flex;gap:8px;margin-top:.75rem">
      <button class="back-btn" style="flex:1;padding:8px" onclick="checkForUpdates()"><i class="ti ti-refresh" style="margin-right:4px"></i>Prüfen</button>
      <button class="btn-primary" style="flex:1" onclick="goScreen('updates')"><i class="ti ti-download" style="margin-right:4px"></i>Aktualisieren</button>
    </div>
  `;
}

async function runUpdate(){
  if(!confirm('FHEM jetzt aktualisieren? Der Server kann danach kurz neu starten.')) return;
  const box=$('admin-update-card');
  if(!box) return;
  box.innerHTML=`<div style="text-align:center;padding:.5rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Aktualisiere…</div></div>`;
  try{
    const txt=(await fhemGet('update')).trim();
    renderUpdateCard('done', txt||'OK – keine Ausgabe');
  }catch(e){
    renderUpdateCard('error', e.message);
  }
}

// ── fhem.cfg-Editor ───────────────────────────────────────
// Liest/schreibt die Datei direkt über einen Perl-Befehl auf dem Server
// (Pfad aus $attr{global}{configfile}), statt den internen, undokumentierten
// FHEMWEB-Dateieditor nachzubauen. FHEM zerlegt jeden gesendeten Befehl an
// jedem ';' — deshalb wird ein einzelnes Semikolon vor dem Senden immer zu
// ';;' verdoppelt (FHEMs eigene Escape-Konvention, macht daraus wieder ein
// echtes Semikolon). Der Dateiinhalt geht als einfach gequoteter
// Perl-String mit (nur dafür nötigem) Escaping von \ und ' über die
// Leitung — ganz ohne Zusatzmodule wie MIME::Base64, die nicht auf jedem
// FHEM-System installiert sind. Vor jedem Speichern wird automatisch ein
// "<datei>.bak" angelegt.
function fhemPerlCmd(code){
  return code.replace(/;/g, ';;');
}
function perlSingleQuoteEscape(str){
  return str.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
}

// Liest die letzten Zeilen des FHEM-Hauptlogs direkt von der Platte —
// zuverlässiger als sich auf die Rückmeldung eines einzelnen Befehls zu
// verlassen, weil FHEM Parse-/Definitionsfehler (z.B. bei DOIF) oft nur
// ins Log schreibt, nicht zwingend in die Befehls-Antwort selbst.
// ResolveDateWildcards löst %Y-%m-%d etc. im konfigurierten Logdateinamen
// auf (FHEM-Bordmittel, dasselbe was FHEM beim Schreiben selbst benutzt).
async function loadFhemLogTail(maxChars){
  maxChars=maxChars||6000;
  const cmd=fhemPerlCmd(`{ my $f=AttrVal("global","logfile",""); $f=ResolveDateWildcards($f) if($f); my $c=''; if(open(my $fh,'<',$f)){local $/; $c=<$fh>; close($fh);} length($c)>${maxChars} ? substr($c,-${maxChars}) : $c }`);
  return (await fhemGet(cmd)).trim();
}
function renderLogTailBlock(txt, title){
  const clean=(txt||'').trim();
  return `<p class="section-label" style="padding:0 0 .5rem;margin-top:1rem">${title||'FHEM-Log (Ende)'}</p>
    <pre class="cfg-editor" style="min-height:auto;max-height:40vh;overflow-y:auto;white-space:pre-wrap;font-size:11.5px">${escapeHtml(clean||'(Log ist leer oder konnte nicht gelesen werden)')}</pre>`;
}
function renderAdminCfg(){
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">fhem.cfg</h1><div class="sub">Konfigurationsdatei bearbeiten</div></div>
    <div class="icon-btn" onclick="goScreen('admin')" title="Zurück"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <div class="info-box warn"><i class="ti ti-alert-triangle"></i>Änderungen wirken erst nach "Neu einlesen" oder einem FHEM-Neustart. Vor jedem Speichern wird automatisch eine .bak-Sicherung angelegt — trotzdem: mit Vorsicht bearbeiten.</div>
    <div class="dev-card" id="admin-cfg-card">
      <div style="text-align:center;padding:.75rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Lade Konfiguration…</div></div>
    </div>
  </div>`;
  cfgLoad();
}

async function cfgLoad(){
  const box=$('admin-cfg-card');
  if(!box) return;
  box.innerHTML=`<div style="text-align:center;padding:.75rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Lade Konfiguration…</div></div>`;
  try{
    const cmd=fhemPerlCmd(`{ my $f=AttrVal("global","configfile",""); my $c=''; if(open(my $fh,'<',$f)){local $/; $c=<$fh>; close($fh);} $c }`);
    const txt=await fhemGet(cmd);
    if(!$('admin-cfg-card')) return;
    box.innerHTML=`
      <textarea id="admin-cfg-text" class="cfg-editor" spellcheck="false" wrap="off">${escapeHtml(txt)}</textarea>
      <div style="display:flex;gap:8px;margin-top:.6rem">
        <button class="back-btn" style="flex:1;padding:9px" onclick="cfgLoad()"><i class="ti ti-refresh" style="margin-right:4px"></i>Neu laden</button>
        <button class="btn-primary" style="flex:1" onclick="cfgSave()"><i class="ti ti-device-floppy" style="margin-right:4px"></i>Speichern &amp; einlesen</button>
      </div>
      <button class="back-btn" style="width:100%;margin-top:.5rem;padding:9px" onclick="cfgReread()"><i class="ti ti-reload" style="margin-right:4px"></i>Jetzt neu einlesen (rereadcfg)</button>
      <button class="back-btn" style="width:100%;margin-top:.5rem;padding:9px" onclick="showFhemLogTailNow()"><i class="ti ti-file-text" style="margin-right:4px"></i>FHEM-Log anzeigen</button>

      <div class="field-label" style="margin-top:1.25rem">Per E-Mail senden</div>
      <div class="dev-card" id="admin-cfg-mail-card" style="margin:0 0 .75rem">
        <div style="text-align:center;padding:.5rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Prüfe MSGMail…</div></div>
      </div>

      <div id="admin-cfg-msg"></div>
    `;
    mailCheckStatus();
  }catch(e){
    box.innerHTML=`<div class="info-box err"><i class="ti ti-alert-circle"></i>Konnte fhem.cfg nicht laden: ${escapeHtml(e.message)}</div>`;
  }
}

// ── Mail-Versand über das FHEM-eigene Modul MSGMail ──────
// Automatisiert alles, was FHEM selbst sicher per Befehl erledigen kann:
// Gerät anlegen, Attribute setzen, Zugangsdaten-Datei schreiben. Fehlende
// Perl-Systempakete (MIME::Lite, Net::SMTP) können NICHT automatisch
// nachinstalliert werden — das bräuchte Root-Rechte auf dem Server-Shell,
// die der FHEM-Prozess i.d.R. nicht hat, und ein Web-Button, der
// System-Pakete installiert, wäre ein Sicherheitsrisiko. Stattdessen werden
// die exakten Befehle zum manuellen Nachinstallieren angezeigt.
async function mailCheckStatus(){
  const box=$('admin-cfg-mail-card');
  if(!box) return;
  box.innerHTML=`<div style="text-align:center;padding:.5rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Prüfe MSGMail…</div></div>`;
  try{
    const modCmd=fhemPerlCmd(`{ my @m; eval{require MIME::Lite;1} or push(@m,"MIME::Lite"); eval{require Net::SMTP;1} or push(@m,"Net::SMTP"); @m?join(",",@m):"OK" }`);
    const [modRes, devRes] = await Promise.allSettled([
      fhemGet(modCmd),
      fhemJson('jsonlist2 TYPE=MSGMail'),
    ]);
    const missing = modRes.status==='fulfilled' ? modRes.value.trim() : '?';
    if(missing && missing!=='OK'){
      mailRenderMissingModules(missing.split(','));
      return;
    }
    const devs = devRes.status==='fulfilled' ? (devRes.value.Results||[]) : [];
    if(devs.length>0){
      const dev=devs[0];
      mailRenderReady(dev.Internals?.NAME||'MSGMail', dev.Attributes?.to||'');
    } else {
      mailRenderSetupForm();
    }
  }catch(e){
    box.innerHTML=`<div class="info-box err"><i class="ti ti-alert-circle"></i>MSGMail-Status nicht abrufbar: ${escapeHtml(e.message)}</div>`;
  }
}

function mailRenderMissingModules(missing){
  const box=$('admin-cfg-mail-card');
  if(!box) return;
  box.innerHTML=`
    <div class="info-box warn"><i class="ti ti-alert-triangle"></i>Für MSGMail fehlen Perl-Pakete auf dem Server: <strong>${escapeHtml(missing.join(', '))}</strong>. Das kann ich aus Sicherheitsgründen nicht automatisch installieren (dafür braucht es Root-Zugriff auf die Server-Konsole). Bitte einmalig per SSH nachholen:</div>
    <div class="cmd-entry-out"><pre>sudo apt-get install libmime-lite-perl libnet-smtp-ssl-perl libauthen-sasl-perl</pre></div>
    <p class="hint" style="margin-top:.5rem">Falls dein System kein apt hat, alternativ: <code>sudo cpan -i MIME::Lite Net::SMTP::SSL Authen::SASL</code></p>
    <button class="back-btn" style="width:100%;margin-top:.5rem;padding:9px" onclick="mailCheckStatus()"><i class="ti ti-refresh" style="margin-right:4px"></i>Erneut prüfen</button>
  `;
}

function mailRenderSetupForm(){
  const box=$('admin-cfg-mail-card');
  if(!box) return;
  const lastTo=localStorage.getItem('fhem_cfg_mail_to')||'';
  box.innerHTML=`
    <p style="font-size:13px;color:var(--t2);margin-bottom:.75rem">Noch kein MSGMail-Gerät gefunden. Einmalig einrichten:</p>
    <div class="field-label">Von (Absender)</div>
    <input id="mm-from" type="email" placeholder="fhem@meine-domain.de" style="width:100%;padding:9px 12px;border:0.5px solid var(--br2);border-radius:var(--rm);background:var(--s);color:var(--t1);font-size:14px;font-family:inherit;outline:none;margin-bottom:.6rem">
    <div class="field-label">An (Standard-Empfänger)</div>
    <input id="mm-to" type="email" placeholder="empfänger@beispiel.de" value="${escapeHtml(lastTo)}" style="width:100%;padding:9px 12px;border:0.5px solid var(--br2);border-radius:var(--rm);background:var(--s);color:var(--t1);font-size:14px;font-family:inherit;outline:none;margin-bottom:.6rem">
    <div class="field-label">SMTP-Server</div>
    <input id="mm-host" type="text" placeholder="smtp.beispiel.de" style="width:100%;padding:9px 12px;border:0.5px solid var(--br2);border-radius:var(--rm);background:var(--s);color:var(--t1);font-size:14px;font-family:inherit;outline:none;margin-bottom:.6rem">
    <div class="field-label">SMTP-Port (optional)</div>
    <input id="mm-port" type="text" placeholder="587" style="width:100%;padding:9px 12px;border:0.5px solid var(--br2);border-radius:var(--rm);background:var(--s);color:var(--t1);font-size:14px;font-family:inherit;outline:none;margin-bottom:.6rem">
    <div class="field-label">Benutzername (SMTP-Login)</div>
    <input id="mm-user" type="text" autocomplete="off" style="width:100%;padding:9px 12px;border:0.5px solid var(--br2);border-radius:var(--rm);background:var(--s);color:var(--t1);font-size:14px;font-family:inherit;outline:none;margin-bottom:.6rem">
    <div class="field-label">Passwort</div>
    <input id="mm-pass" type="password" autocomplete="off" style="width:100%;padding:9px 12px;border:0.5px solid var(--br2);border-radius:var(--rm);background:var(--s);color:var(--t1);font-size:14px;font-family:inherit;outline:none;margin-bottom:.4rem">
    <p class="hint">Zugangsdaten werden in einer eigenen Datei im FHEM-Verzeichnis abgelegt (nur für den FHEM-Prozess lesbar, chmod 600) — nicht in der fhem.cfg selbst.</p>
    <button class="btn-primary" style="width:100%;margin-top:.4rem" onclick="mailSetup()"><i class="ti ti-plug-connected" style="margin-right:4px"></i>MSGMail einrichten</button>
    <div id="admin-cfg-mail-setup-msg"></div>
  `;
}

async function mailSetup(){
  const from=$('mm-from').value.trim(), to=$('mm-to').value.trim(), host=$('mm-host').value.trim();
  const port=$('mm-port').value.trim(), user=$('mm-user').value.trim(), pass=$('mm-pass').value;
  if(!from||!to||!host){ alert('Bitte mindestens Absender, Empfänger und SMTP-Server angeben.'); return; }
  const msg=$('admin-cfg-mail-setup-msg');
  msg.innerHTML=`<div style="color:var(--t3);font-size:12px;margin-top:.5rem">richte ein…</div>`;
  const q=s=>`'${perlSingleQuoteEscape(s)}'`;
  let code=`{ my $d=AttrVal("global","modpath","."); my $af=$d.'/msgmailauth'; open(my $fh,'>',$af) or die $!; print $fh ${q(user)}."\\n".${q(pass)}."\\n"; close($fh); chmod(0600,$af); `;
  code+=`CommandDefine(undef, 'MSGMail MSGMail '.${q(from)}.' '.${q(to)}.' '.${q(host)}.' '.$af) if(!$defs{'MSGMail'}); `;
  code+=`CommandAttr(undef, 'MSGMail subject fhem.cfg'); `;
  if(port) code+=`CommandAttr(undef, 'MSGMail smtpport '.${q(port)}); `;
  code+=`'OK' }`;
  try{
    const res=(await fhemPost(fhemPerlCmd(code))).trim();
    if(res==='OK'){
      localStorage.setItem('fhem_cfg_mail_to', to);
      mailCheckStatus();
    } else {
      msg.innerHTML=`<div class="info-box err" style="margin:.5rem 0 0"><i class="ti ti-alert-circle"></i>Einrichtung fehlgeschlagen — Antwort:<pre style="white-space:pre-wrap;margin:.4rem 0 0">${escapeHtml(res||'(leer)')}</pre></div>`;
    }
  }catch(e){
    msg.innerHTML=`<div class="info-box err" style="margin:.5rem 0 0"><i class="ti ti-alert-circle"></i>Fehler: ${escapeHtml(e.message)}</div>`;
  }
}

function mailRenderReady(deviceName, currentTo){
  const box=$('admin-cfg-mail-card');
  if(!box) return;
  const addr=localStorage.getItem('fhem_cfg_mail_to')||currentTo||'';
  box.innerHTML=`
    <div class="server-info-row"><span class="lbl">MSGMail-Gerät</span><span class="val"><span class="badge-ok">${escapeHtml(deviceName)}</span></span></div>
    <div class="url-row" style="margin-top:.6rem">
      <input id="admin-cfg-mail" type="email" placeholder="empfänger@beispiel.de" value="${escapeHtml(addr)}">
      <button class="btn-primary" onclick="mailSendViaMsgMail('${deviceName.replace(/'/g,"")}')"><i class="ti ti-mail" style="margin-right:4px"></i>Senden</button>
    </div>
    <p class="hint">Verschickt fhem.cfg direkt über FHEM (MSGMail), ohne dein eigenes Mail-Programm. <a href="#" onclick="cfgMailSend();return false;" style="color:var(--a2)">Stattdessen eigenes Mail-Programm öffnen</a> · <a href="#" onclick="cfgDownload();return false;" style="color:var(--a2)">als Datei herunterladen</a></p>
    <div id="admin-cfg-mail-send-msg"></div>
  `;
}

async function mailSendViaMsgMail(deviceName){
  const ta=$('admin-cfg-text'), mailInp=$('admin-cfg-mail');
  if(!ta||!mailInp) return;
  const addr=mailInp.value.trim();
  if(!addr){ mailInp.focus(); return; }
  localStorage.setItem('fhem_cfg_mail_to', addr);
  const msg=$('admin-cfg-mail-send-msg');
  msg.innerHTML=`<div style="color:var(--t3);font-size:12px;margin-top:.5rem">sende…</div>`;
  try{
    await fhemPost(fhemPerlCmd(`{ CommandAttr(undef, '${deviceName}'.' to '.'${perlSingleQuoteEscape(addr)}') }`));
    await fhemPost(`set ${deviceName} clear`);
    const addCmd=fhemPerlCmd(`set ${deviceName} add ${ta.value}`);
    await fhemPost(addCmd);
    const sendRes=(await fhemPost(fhemPerlCmd(`set ${deviceName} send`))).trim();
    msg.innerHTML=`<div class="info-box ok" style="margin:.5rem 0 0"><i class="ti ti-check"></i>Gesendet.${sendRes?` <pre style="white-space:pre-wrap;margin:.4rem 0 0">${escapeHtml(sendRes)}</pre>`:''}</div>`;
  }catch(e){
    msg.innerHTML=`<div class="info-box err" style="margin:.5rem 0 0"><i class="ti ti-alert-circle"></i>Fehler beim Senden: ${escapeHtml(e.message)}</div>`;
  }
}

function cfgMailSend(){
  const ta=$('admin-cfg-text'), mailInp=$('admin-cfg-mail');
  if(!ta||!mailInp) return;
  const addr=mailInp.value.trim();
  if(!addr){ mailInp.focus(); return; }
  localStorage.setItem('fhem_cfg_mail_to', addr);
  const mailto=`mailto:${encodeURIComponent(addr)}?subject=${encodeURIComponent('fhem.cfg')}&body=${encodeURIComponent(ta.value)}`;
  if(mailto.length>6000 && !confirm('Die Konfiguration ist recht groß — manche Mail-Programme kürzen lange mailto-Links automatisch ab. Trotzdem im Mail-Programm öffnen? (Alternativ unten als Datei herunterladen und manuell anhängen.)')) return;
  window.location.href=mailto;
}

function cfgDownload(){
  const ta=$('admin-cfg-text');
  if(!ta) return;
  const blob=new Blob([ta.value],{type:'text/plain;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url; a.download='fhem.cfg';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
}

// Formatiert die Antwort von FHEM auf "rereadcfg" — leer/reine Whitespace-
// Antwort bedeutet bei FHEM "fehlerfrei eingelesen", jede andere Ausgabe
// enthält üblicherweise Fehler-/Warnmeldungen zu einzelnen Gerätedefinitionen
// (z.B. doppelte Namen, fehlerhafte Syntax, fehlendes IODev) und wird daher
// als Fehler behandelt, nicht als reine Info.
function formatRereadResult(txt){
  const clean=(txt||'').trim();
  if(!clean){
    return `<div class="info-box ok" style="margin:.6rem 0 0"><i class="ti ti-check"></i>Neu eingelesen, keine Fehlermeldungen von FHEM.</div>`;
  }
  return `<div class="info-box err" style="margin:.6rem 0 0">
    <i class="ti ti-alert-circle"></i>FHEM hat beim Einlesen Meldungen ausgegeben — bitte prüfen, ob alles wie erwartet geladen wurde:
    <pre style="white-space:pre-wrap;margin:.4rem 0 0;font-size:12px">${escapeHtml(clean)}</pre>
  </div>`;
}

async function cfgSave(){
  const ta=$('admin-cfg-text');
  if(!ta) return;
  if(!confirm('fhem.cfg jetzt überschreiben und sofort neu einlesen? Eine .bak-Sicherung der bisherigen Datei wird zuvor automatisch angelegt.')) return;
  // Defensiv: msg als Funktion kapseln statt direkt auf das Element
  // zuzugreifen — falls admin-cfg-msg aus irgendeinem Grund gerade nicht im
  // DOM steht, darf das den Ablauf nicht lautlos abbrechen (das war
  // vermutlich die Ursache dafür, dass gar keine Rückmeldung erschien).
  const setMsg=html => { const el=$('admin-cfg-msg'); if(el) el.innerHTML=html; else console.warn('admin-cfg-msg nicht gefunden:', html); };
  setMsg(`<div style="color:var(--t3);font-size:12px;margin-top:.5rem">speichert…</div>`);
  let logTailHtml='';
  try{
    const payload=perlSingleQuoteEscape(ta.value);
    const cmd=fhemPerlCmd(`{ require File::Copy; my $f=AttrVal("global","configfile",""); File::Copy::copy($f,"$f.bak") if(-e $f); open(my $fh,'>',$f) or die $!; print $fh '${payload}'; close($fh); 'OK' }`);
    const res=(await fhemPost(cmd)).trim();
    if(res!=='OK'){
      setMsg(`<div class="info-box err" style="margin:.6rem 0 0"><i class="ti ti-alert-circle"></i>Speichern fehlgeschlagen — Antwort von FHEM:<pre style="white-space:pre-wrap;margin:.4rem 0 0">${escapeHtml(res||'(leere Antwort)')}</pre></div>`);
      return;
    }
    // Datei ist geschrieben — jetzt direkt einlesen lassen, damit
    // Syntaxfehler/Konflikte sofort sichtbar werden, statt erst beim
    // nächsten manuellen "Neu einlesen" oder gar erst bei einem Neustart.
    setMsg(`<div style="color:var(--t3);font-size:12px;margin-top:.5rem">gespeichert, lese neu ein…</div>`);
    const rereadTxt=(await fhemGet('rereadcfg')).trim();
    // Zusätzlich zur direkten Befehls-Antwort das Log-Ende holen — FHEM
    // schreibt Parse-/Definitionsfehler oft dorthin, auch wenn die
    // Befehls-Antwort selbst leer/unauffällig aussieht.
    try{ logTailHtml=renderLogTailBlock(await loadFhemLogTail(), 'FHEM-Log (nach dem Einlesen)'); }catch{}
    setMsg(`<div class="info-box ok" style="margin:.6rem 0 0"><i class="ti ti-check"></i>Gespeichert (Sicherung als .bak angelegt).</div>${formatRereadResult(rereadTxt)}${logTailHtml}`);
  }catch(e){
    try{ logTailHtml=renderLogTailBlock(await loadFhemLogTail(), 'FHEM-Log (nach dem Fehler)'); }catch{}
    setMsg(`<div class="info-box err" style="margin:.6rem 0 0"><i class="ti ti-alert-circle"></i>Fehler beim Speichern: ${escapeHtml(e.message)}</div>${logTailHtml}`);
  }
}

async function cfgReread(){
  if(!confirm('Konfiguration jetzt neu einlesen (rereadcfg)? Alle Geräte werden dabei kurz neu geladen.')) return;
  const setMsg=html => { const el=$('admin-cfg-msg'); if(el) el.innerHTML=html; };
  setMsg(`<div style="color:var(--t3);font-size:12px;margin-top:.5rem">liest neu ein…</div>`);
  try{
    const txt=await fhemGet('rereadcfg');
    let logTailHtml='';
    try{ logTailHtml=renderLogTailBlock(await loadFhemLogTail(), 'FHEM-Log (nach dem Einlesen)'); }catch{}
    setMsg(formatRereadResult(txt)+logTailHtml);
  }catch(e){
    setMsg(`<div class="info-box err" style="margin:.6rem 0 0"><i class="ti ti-alert-circle"></i>Fehler: ${escapeHtml(e.message)}</div>`);
  }
}

async function showFhemLogTailNow(){
  const el=$('admin-cfg-msg');
  if(el) el.innerHTML=`<div style="color:var(--t3);font-size:12px;margin-top:.5rem">lade Log…</div>`;
  try{
    const html=renderLogTailBlock(await loadFhemLogTail(), 'FHEM-Log (Ende)');
    if(el) el.innerHTML=html;
  }catch(e){
    if(el) el.innerHTML=`<div class="info-box err" style="margin:.6rem 0 0"><i class="ti ti-alert-circle"></i>Log nicht lesbar: ${escapeHtml(e.message)}</div>`;
  }
}

// ── Weitere Einstellungen: Autocreate & Logfiles ─────────
function renderAdminMore(){
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Weitere Einstellungen</h1><div class="sub">Autocreate &amp; Logfiles</div></div>
    <div class="icon-btn" onclick="goScreen('admin')" title="Zurück"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="section-label">Autocreate</p>
    <div class="dev-card" id="admin-autocreate-card"></div>

    <p class="section-label" style="margin-top:1.5rem">Logfiles</p>
    <div class="dev-card" id="admin-logfiles-card"></div>
  </div>`;
  loadAutocreateStatus();
  loadLogfiles();
}

async function loadAutocreateStatus(){
  const box=$('admin-autocreate-card');
  if(!box) return;
  box.innerHTML=`<div style="text-align:center;padding:.5rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Lade…</div></div>`;
  try{
    const data=await fhemJson('jsonlist2 autocreate');
    const dev=(data.Results||[])[0];
    if(!dev){
      box.innerHTML=`<div class="info-box warn"><i class="ti ti-alert-triangle"></i>Kein Gerät "autocreate" gefunden.</div>`;
      return;
    }
    const disabled = dev.Attributes?.disable==='1';
    renderAutocreateCard(!disabled);
  }catch(e){
    box.innerHTML=`<div class="info-box err"><i class="ti ti-alert-circle"></i>Status nicht abrufbar: ${escapeHtml(e.message)}</div>`;
  }
}

function renderAutocreateCard(active){
  const box=$('admin-autocreate-card');
  if(!box) return;
  box.innerHTML=`
    <div class="server-info-row"><span class="lbl">Status</span><span class="val">${active?'<span class="badge-ok">aktiv</span>':'<span class="badge-warn">deaktiviert</span>'}</span></div>
    <button class="btn-primary" style="width:100%;margin-top:.75rem" onclick="toggleAutocreate(${active})">
      <i class="ti ${active?'ti-player-pause':'ti-player-play'}" style="margin-right:4px"></i>${active?'Autocreate deaktivieren':'Autocreate aktivieren'}
    </button>
    <p class="ga-text" style="margin:.7rem 0 0">Kann ausgeschaltet bleiben. AutoDash schaltet es beim Anlernen neuer Geräte für kurze Zeit ein und danach wieder aus.</p>
  `;
}

async function toggleAutocreate(currentlyActive){
  const box=$('admin-autocreate-card');
  if(box) box.innerHTML=`<div style="text-align:center;padding:.5rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Ändere…</div></div>`;
  try{
    await fhemGet(`attr autocreate disable ${currentlyActive?1:0}`);
    await fhemGet('save');
    renderAutocreateCard(!currentlyActive);
  }catch(e){
    if(box) box.innerHTML=`<div class="info-box err"><i class="ti ti-alert-circle"></i>Fehler: ${escapeHtml(e.message)}</div>`;
  }
}

async function loadLogfiles(){
  const box=$('admin-logfiles-card');
  if(!box) return;
  box.innerHTML=`<div style="text-align:center;padding:.5rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Lade…</div></div>`;
  try{
    const data=await fhemJson('jsonlist2 TYPE=FileLog');
    const devs=data.Results||[];
    if(!devs.length){
      box.innerHTML=`<div style="color:var(--t3);font-size:12px;padding:.4rem 0">Keine Logfiles gefunden</div>`;
      return;
    }
    const rows=devs.map(d=>{
      const name=d.Internals?.NAME||'?';
      const path=d.Internals?.currentlogfile||d.Attributes?.logfile||'–';
      return `<div class="logfile-row"><span class="lf-name">${escapeHtml(name)}</span><span class="lf-path" title="${escapeHtml(path)}">${escapeHtml(path)}</span></div>`;
    }).join('');
    box.innerHTML=rows+`<button class="back-btn" style="width:100%;margin-top:.75rem;padding:8px" onclick="loadLogfiles()"><i class="ti ti-refresh" style="margin-right:4px"></i>Aktualisieren</button>`;
  }catch(e){
    box.innerHTML=`<div class="info-box err"><i class="ti ti-alert-circle"></i>Logfiles nicht abrufbar: ${escapeHtml(e.message)}</div>`;
  }
}

// ── Terminal (SSH über selbst gehosteten Web-Terminal-Dienst) ─
// Ein Browser kann kein rohes SSH sprechen und auch nicht ins Dateisystem
// des Servers schauen; dafür wird ein Dienst wie ttyd auf dem Server
// vorausgesetzt, der WebSocket<->SSH übersetzt. Statt einer echten
// Dateiprüfung (technisch vom Browser aus nicht möglich) wird geprüft, ob
// unter der hinterlegten Adresse tatsächlich etwas antwortet — das ist der
// bestmögliche Nachweis "installiert & läuft", den eine reine
// Browser-Anwendung erbringen kann. Antwortet nichts, wird direkt die
// Installationsanleitung angezeigt statt nur eines leeren iframes.
const TTYD_ARCHS={
  armhf:{label:'ARM 32-bit (z.B. Raspberry Pi, 32-bit-System)', file:'ttyd.armhf'},
  aarch64:{label:'ARM 64-bit (z.B. Raspberry Pi, 64-bit-System)', file:'ttyd.aarch64'},
  x86_64:{label:'PC / Server (x86_64)', file:'ttyd.x86_64'},
  i686:{label:'PC 32-bit (i686)', file:'ttyd.i686'},
};
function renderAdminTerm(){
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Terminal</h1><div class="sub">SSH über Web-Terminal-Dienst (z.B. ttyd)</div></div>
    <div class="icon-btn" onclick="goScreen('admin')" title="Zurück"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor" id="admin-term-body"></div>`;
  termCheck();
}

function termProbe(url){
  return new Promise(resolve=>{
    const ctrl=new AbortController();
    const timer=setTimeout(()=>{ctrl.abort(); resolve(false);}, 2500);
    fetch(url, {mode:'no-cors', cache:'no-store', signal:ctrl.signal})
      .then(()=>{clearTimeout(timer); resolve(true);})
      .catch(()=>{clearTimeout(timer); resolve(false);});
  });
}

// Ermittelt die Prozessorarchitektur des FHEM-Servers über 'uname -m' —
// da ttyd auf demselben Server installiert wird, auf dem FHEM bereits
// läuft, muss der Endanwender die Architektur nicht selbst kennen.
async function termDetectArch(){
  try{
    const raw=(await fhemGet(fhemPerlCmd(`{ my $u=qx(uname -m); $u=~s/\\s+$//; $u }`))).trim();
    if(/aarch64|arm64/i.test(raw)) return {key:'aarch64', raw};
    if(/armv6|armv7|^arm/i.test(raw)) return {key:'armhf', raw};
    if(/x86_64|amd64/i.test(raw)) return {key:'x86_64', raw};
    if(/i[3-6]86/i.test(raw)) return {key:'i686', raw};
    return {key:null, raw};
  }catch{
    return {key:null, raw:''};
  }
}

async function termCheck(){
  const body=$('admin-term-body');
  if(!body) return;
  const url=localStorage.getItem('fhem_terminal_url')||'';
  if(!url){ termRenderInstall(false); return; }
  body.innerHTML=`<div style="text-align:center;padding:.75rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Prüfe, ob der Terminal-Dienst erreichbar ist…</div></div>`;
  const reachable=await termProbe(url);
  if(!$('admin-term-body')) return;
  if(reachable) termRenderFrame(url);
  else termRenderInstall(true, url);
}

function termRenderFrame(url){
  const body=$('admin-term-body');
  if(!body) return;
  body.innerHTML=`
    <div class="server-info-row"><span class="lbl">Status</span><span class="val"><span class="badge-ok">erreichbar</span></span></div>
    <div style="display:flex;gap:8px;margin:.6rem 0">
      <button class="back-btn" style="flex:1;padding:8px" onclick="termCheck()"><i class="ti ti-refresh" style="margin-right:4px"></i>Neu prüfen</button>
      <button class="back-btn" style="flex:1;padding:8px" onclick="termChangeUrl()"><i class="ti ti-settings" style="margin-right:4px"></i>Adresse ändern</button>
      <a class="back-btn" style="flex:1;padding:8px;text-align:center;text-decoration:none;display:flex;align-items:center;justify-content:center" href="${escapeHtml(url)}" target="_blank" rel="noopener"><i class="ti ti-external-link" style="margin-right:4px"></i>Neuer Tab</a>
    </div>
    <iframe class="term-frame" src="${escapeHtml(url)}"></iframe>
    <p class="hint" style="margin-top:.5rem">Bleibt das Fenster leer: Läuft der Dienst über HTTP, während dieses Dashboard über HTTPS geöffnet ist, blockieren Browser das (Mixed Content) — dann "Neuer Tab" nutzen.</p>
  `;
}

async function termRenderInstall(triedAndFailed, url){
  const body=$('admin-term-body');
  if(!body) return;
  body.innerHTML=`
    <div class="info-box ${triedAndFailed?'err':'warn'}"><i class="ti ti-alert-triangle"></i>${
      triedAndFailed
        ? `Unter <code>${escapeHtml(url)}</code> antwortet nichts. Entweder läuft der Terminal-Dienst noch nicht, oder die Adresse stimmt nicht.`
        : `Noch keine Terminal-Adresse hinterlegt — vermutlich ist noch kein Web-Terminal-Dienst installiert.`
    }</div>
    <p class="section-label">Installationsanleitung (ttyd)</p>
    <div style="text-align:center;padding:.75rem 0"><div class="spinner"></div><div style="color:var(--t3);font-size:13px">Ermittle passende Version für deinen Server…</div></div>
  `;
  const detected=await termDetectArch();
  if(!$('admin-term-body')) return;
  termRenderInstallBody(triedAndFailed, url, detected.key||'x86_64', detected.key===null);
}

// Rät die Terminal-Adresse anhand der bereits bekannten FHEM-Adresse (gleicher
// Host, nur Port 7681 statt FHEM-Port) — ttyd läuft in aller Regel auf
// demselben Server wie FHEM, daher muss der Nutzer das nicht selbst
// heraussuchen und eintippen.
function termGuessUrl(){
  try{
    const u=new URL(S.fhemUrl);
    return u.protocol+'//'+u.hostname+':7681';
  }catch{ return ''; }
}

function termRenderInstallBody(triedAndFailed, url, archKey, autoFailed){
  const body=$('admin-term-body');
  if(!body) return;
  const a=TTYD_ARCHS[archKey];
  const manualChips=Object.entries(TTYD_ARCHS).map(([k,v])=>
    `<div class="chip${k===archKey?' on':''}" onclick="termRenderInstallBody(${triedAndFailed}, ${url?`'${url}'`:'undefined'}, '${k}', ${autoFailed})">${v.label}</div>`
  ).join('');
  body.innerHTML=`
    <div class="info-box ${triedAndFailed?'err':'warn'}"><i class="ti ti-alert-triangle"></i>${
      triedAndFailed
        ? `Unter <code>${escapeHtml(url)}</code> antwortet nichts. Entweder läuft der Terminal-Dienst noch nicht, oder die Adresse stimmt nicht.`
        : `Noch keine Terminal-Adresse hinterlegt — vermutlich ist noch kein Web-Terminal-Dienst installiert.`
    }</div>

    <p class="section-label">Installationsanleitung (ttyd)</p>
    ${autoFailed
      ? `<p class="hint" style="margin-top:0">Architektur konnte nicht automatisch ermittelt werden — <strong>${escapeHtml(a.label)}</strong> angenommen. Falls das nicht stimmt, unten passende Version wählen.</p>`
      : `<p class="hint" style="margin-top:0">Automatisch erkannt: <strong>${escapeHtml(a.label)}</strong></p>`
    }
    <div class="cmd-entry-out"><pre>sudo curl -sSLo /usr/local/bin/ttyd https://github.com/tsl0922/ttyd/releases/latest/download/${a.file}
sudo chmod +x /usr/local/bin/ttyd
/usr/local/bin/ttyd -p 7681 -W -c pi:DEIN_PI_PASSWORT bash</pre></div>
    <p class="hint" style="margin-top:.5rem">Ersetze <code>pi</code> und <code>DEIN_PI_PASSWORT</code> durch deinen echten Benutzernamen und dein gewohntes System-Passwort. Wichtig: diesen Befehl <strong>ohne sudo</strong> ausführen (als dein normaler Benutzer, z.B. per SSH eingeloggt) — dann hat die Shell im Terminal genau dieselben Rechte wie ein normales Login, nicht mehr.</p>
    <p class="hint" style="margin-top:.5rem">Warum nicht <code>ttyd login</code>? Neuere Raspberry Pi OS/Debian-Versionen ("trixie", Debian 13) haben das Programm <code>login</code> umgestellt — dabei ist der Mechanismus kaputtgegangen, auf den sich ttyds Login-Modus verlässt (bekannter, bislang ungelöster ttyd-Bug). Das Terminal bleibt dann leer. Der obige Weg umgeht das komplett.</p>
    <p class="hint" style="margin-top:.5rem"><strong>Wichtig:</strong> Das gibt vollen Shell-Zugriff auf den Server. Nur im eigenen Netzwerk erreichbar lassen (nicht ins Internet weiterleiten). Für dauerhaften Betrieb im Hintergrund am besten als systemd-Dienst einrichten (dort <code>User=pi</code> statt root setzen).</p>

    <details style="margin-top:.5rem">
      <summary style="cursor:pointer;font-size:12px;color:var(--t3)">Trotzdem echtes System-Login probieren (funktioniert nicht auf allen Systemen)</summary>
      <div class="cmd-entry-out" style="margin-top:.5rem"><pre>sudo /usr/local/bin/ttyd -p 7681 -W login</pre></div>
      <p class="hint" style="margin-top:.4rem">Bleibt der Bildschirm nach der Eingabe leer/schwarz: das ist der oben beschriebene Bug — dann die Variante mit <code>bash</code> weiter oben nutzen.</p>
    </details>

    <details style="margin-top:.5rem">
      <summary style="cursor:pointer;font-size:12px;color:var(--t3)">Falls falsch erkannt: Architektur manuell wählen</summary>
      <div class="chip-bar" style="margin:.6rem 0 0">${manualChips}</div>
    </details>

    <p class="section-label" style="margin-top:1.25rem">Adresse eintragen &amp; prüfen</p>
    <p class="hint" style="margin-top:0">Vorausgefüllt mit derselben Serveradresse wie FHEM (nur Port 7681) — ttyd läuft normalerweise auf demselben Server. Falls das bei dir nicht stimmt, einfach anpassen.</p>
    <div class="url-row">
      <input id="admin-term-url" type="url" placeholder="http://192.168.1.10:7681" value="${escapeHtml(url||termGuessUrl())}">
      <button class="btn-primary" onclick="termSaveUrl()">Prüfen</button>
    </div>
  `;
}

function termSaveUrl(){
  const inp=$('admin-term-url');
  if(!inp) return;
  const url=inp.value.trim().replace(/\/+$/,'');
  if(!url) return;
  localStorage.setItem('fhem_terminal_url', url);
  termCheck();
}
function termChangeUrl(){
  localStorage.removeItem('fhem_terminal_url');
  termCheck();
}

// ── Befehlszeile ──────────────────────────────────────────
function renderAdminCmd(){
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Befehlszeile</h1><div class="sub">Befehle direkt an FHEM senden</div></div>
    <div class="icon-btn" onclick="goScreen('admin')" title="Zurück"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <div class="dev-card">
      <div class="url-row" style="margin-bottom:.4rem">
        <input id="admin-cmd-input" type="text" placeholder="z.B. get global version" autocomplete="off" spellcheck="false">
        <button class="btn-primary" onclick="runAdminCmd()">Senden</button>
      </div>
      <div class="hint" style="margin-bottom:0">Wird 1:1 wie in der FHEM-Befehlszeile ausgeführt; die Antwort erscheint als Meldung darunter.</div>
      <div class="cmd-log" id="admin-cmd-log"></div>
    </div>
  </div>`;
  $('admin-cmd-input').addEventListener('keydown',e=>{if(e.key==='Enter')runAdminCmd();});
}

async function runAdminCmd(){
  const inp=$('admin-cmd-input');
  const cmd=inp.value.trim();
  if(!cmd) return;
  const log=$('admin-cmd-log');
  const id='cmdlog-'+Date.now()+'-'+Math.floor(Math.random()*1000);
  log.insertAdjacentHTML('afterbegin', `<div class="cmd-entry" id="${id}">
    <div class="cmd-entry-cmd"><i class="ti ti-chevron-right"></i>${escapeHtml(cmd)}</div>
    <div class="cmd-entry-out" style="color:var(--t3)">wird gesendet…</div>
  </div>`);
  inp.value='';
  try{
    const res=await fhemGet(cmd);
    const entry=$(id); if(!entry) return;
    const out=(res||'').trim();
    entry.querySelector('.cmd-entry-out').innerHTML = out
      ? `<pre>${escapeHtml(out)}</pre>`
      : `<span style="color:var(--t3)">OK – keine Ausgabe</span>`;
  }catch(e){
    const entry=$(id); if(!entry) return;
    entry.querySelector('.cmd-entry-out').innerHTML = `<span style="color:#C0392B">Fehler: ${escapeHtml(e.message)}</span>`;
  }
}

// Kompakte Befehlszeile oben auf der Startseite — funktional identisch zu
// runAdminCmd(), nur mit eigenen Element-IDs (home-cmd-input/-log).
async function runHomeCmd(){
  const inp=$('home-cmd-input');
  const cmd=inp.value.trim();
  if(!cmd) return;
  const log=$('home-cmd-log');
  const id='homecmdlog-'+Date.now()+'-'+Math.floor(Math.random()*1000);
  log.insertAdjacentHTML('afterbegin', `<div class="cmd-entry" id="${id}">
    <div class="cmd-entry-cmd"><i class="ti ti-chevron-right"></i>${escapeHtml(cmd)}</div>
    <div class="cmd-entry-out" style="color:var(--t3)">wird gesendet…</div>
  </div>`);
  inp.value='';
  try{
    const res=await fhemGet(cmd);
    const entry=$(id); if(!entry) return;
    const out=(res||'').trim();
    entry.querySelector('.cmd-entry-out').innerHTML = out
      ? `<pre>${escapeHtml(out)}</pre>`
      : `<span style="color:var(--t3)">OK – keine Ausgabe</span>`;
  }catch(e){
    const entry=$(id); if(!entry) return;
    entry.querySelector('.cmd-entry-out').innerHTML = `<span style="color:#C0392B">Fehler: ${escapeHtml(e.message)}</span>`;
  }
}

// ── Systemkacheln ─────────────────────────────────────────
// Wie die "An Startseite anheften"-Funktion im Dashboard, aber als eigene
// Seite im Admin-Bereich — für Infrastruktur-Geräte (CUL-Stick, EnOcean-
// Gateway, …), die im normalen Dashboard nur stören würden, aber trotzdem
// mal auf einen Blick sichtbar sein sollen.
function renderAdminTiles(){
  const pinnedIds=(S.adminPinnedDevices||[]).filter(id=>S.allDevices.some(d=>d.Internals?.NAME===(isSensorDupId(id)?realNameFromDupId(id):id)));
  // Gleiche Gruppierung wie in den normalen Räumen: nach automatisch
  // erkanntem Gerätetyp, eigene Kategorien-Zuordnungen (siehe "Eigene
  // Kategorien") überschreiben das automatisch, da detectType() das schon
  // selbst berücksichtigt — hier ist nichts Kategorie-Spezifisches nötig.
  const TYPE_ORDER=currentTypeOrder();
  const TYPE_LABELS=currentTypeLabels();
  const groups={};
  for(const id of pinnedIds){
    const realId=isSensorDupId(id)?realNameFromDupId(id):id;
    const dev=S.allDevices.find(d=>d.Internals?.NAME===realId);
    if(!dev) continue;
    const t=detectType(dev).type;
    (groups[t]=groups[t]||[]).push(id);
  }
  // Innerhalb jeder Gruppe alphabetisch nach Anzeigenamen, wie in den
  // raumübergreifenden Sammel-Ansichten des Dashboards.
  for(const t of Object.keys(groups)){
    groups[t].sort((a,b)=>idLabel(a).localeCompare(idLabel(b),'de'));
  }
  let cards='';
  for(const t of TYPE_ORDER){
    if(!groups[t]) continue;
    cards+=`<p class="section-label" style="padding:0 1.25rem .5rem;margin-top:1.25rem">${TYPE_LABELS[t]}</p>`;
    cards+=groups[t].map(renderAdminTileCard).join('');
  }

  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Systemkacheln</h1><div class="sub">Infrastruktur-Geräte auf einen Blick</div></div>
    <div class="icon-btn" onclick="goScreen('admin')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor" style="padding-left:0;padding-right:0">
    <div class="dash-scroll-cards">${cards||'<p class="hint" style="margin:0 1.25rem">Noch keine Systemkacheln angeheftet.</p>'}</div>
    <div style="padding:0 1.25rem;margin-top:.75rem">
      <button class="btn-primary" style="width:100%" onclick="openAdminTilePicker()"><i class="ti ti-plus" style="margin-right:6px"></i>Gerät hinzufügen</button>
    </div>
  </div>`;
}
function renderAdminTileCard(id){
  const inner=renderCardForId(id);
  if(!inner) return '';
  return `<div>
    ${inner}
    <div style="text-align:right;margin:-.4rem 1.25rem .9rem 0">
      <span style="font-size:11px;color:var(--t3);cursor:pointer" onclick="unpinAdminTile('${id}')"><i class="ti ti-pinned-off" aria-hidden="true" style="font-size:12px;vertical-align:-1px"></i> Entfernen</span>
    </div>
  </div>`;
}
function openAdminTilePicker(){
  const pinned=new Set(S.adminPinnedDevices||[]);
  const candidates=allAssignableIds().filter(id=>!pinned.has(id)).sort((a,b)=>idLabel(a).localeCompare(idLabel(b),'de'));
  let ov=$('admintile-overlay');
  if(!ov){
    ov=document.createElement('div');
    ov.id='admintile-overlay';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:200;display:flex;align-items:flex-end;justify-content:center';
    ov.onclick=e=>{if(e.target===ov)ov.remove();};
    document.body.appendChild(ov);
  }
  ov.innerHTML=`<div style="background:var(--s);border-radius:var(--rx) var(--rx) 0 0;padding:1.25rem 1.25rem 2rem;width:100%;max-width:480px;max-height:70vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.875rem">
      <span style="font-size:15px;font-weight:600;color:var(--t1)">Gerät als Systemkachel hinzufügen</span>
      <div class="icon-btn" onclick="$('admintile-overlay').remove()"><i class="ti ti-x" aria-hidden="true"></i></div>
    </div>
    ${candidates.length===0?`<p class="hint">Keine weiteren Geräte verfügbar.</p>`:
    candidates.map(id=>`<div class="assign-row" style="cursor:pointer;margin-bottom:.5rem" onclick="pinAdminTile('${id}')">
      <i class="ti ${typeIcon(idType(id))}" style="margin-right:10px;color:var(--a)" aria-hidden="true"></i>
      <div style="font-size:14px">${idLabel(id)}</div>
    </div>`).join('')}
  </div>`;
}
function pinAdminTile(id){
  $('admintile-overlay')?.remove();
  const set=new Set(S.adminPinnedDevices||[]);
  set.add(id);
  S.adminPinnedDevices=[...set];
  saveConfig();
  renderAdminTiles();
}
function unpinAdminTile(id){
  const set=new Set(S.adminPinnedDevices||[]);
  set.delete(id);
  S.adminPinnedDevices=[...set];
  saveConfig();
  renderAdminTiles();
}

// ── Übersicht der Kern-Dateien (core.js + functions/) ────────────
// Die eigentliche Dateiliste kommt zur Laufzeit aus functions/manifest.json
// -- derselben Datei, die auch der Lader in index.html ausliest. Diese
// Beschreibungen sind rein kosmetisch (bessere Lesbarkeit) und optional:
// eine neue Datei in manifest.json taucht auch ohne Eintrag hier sofort mit
// Fallback-Text auf, es gibt also keine zweite Stelle, die gepflegt werden MUSS.
const CORE_FILE_DESCRIPTIONS = {
  'functions/config-storage.js': 'Dashboard-Konfiguration in FHEM speichern/laden (AutoDash_Config-Gerät)',
  'functions/fhem-api.js': 'Low-Level-Kommunikation mit FHEM (CSRF-Token, HTTP-Anfragen, Befehle senden)',
  'functions/module-loader.js': 'Lädt die Screens/Gerätetypen/Themes aus modules/ sowie nachinstallierte Zusatzmodule',
  'functions/theme.js': 'Hell/Dunkel, Akzentfarben, Hintergrund-Farbwelten, Dichte (kompakt/komfortabel)',
  'functions/device-types.js': 'Geräte-Typ-Erkennung (detectType, detectNaturalType) und Icon-Auflösung',
  'functions/polling.js': 'Regelmäßiges Abfragen der Gerätezustände (pollAll, readState, softReload)',
  'functions/setup-picker-screens.js': 'FHEM-Verbindung einrichten, Lade-Bildschirm, Geräte-Auswahl-Bildschirm',
  'functions/dash-screen.js': 'Start (Kacheln oder Haus), Geräte, Rollläden, Heizung und Räume',
  'functions/device-cards.js': 'Alle Gerätekarten (Thermostat, Rollo, Licht, Schalter, Sensor, …) und ihre Hilfsfunktionen',
  'functions/shutter-control.js': 'Rollladen-spezifische Hilfsfunktionen (Somfy-Erkennung, Auf/Zu)',
  'functions/settings-menu.js': 'Untere Leiste und die Bereiche Automatik und Mehr',
  'functions/bilder.js': 'Bildteile (Fenster, Ringe, Balken, Kacheln) und Werte der Geräte',
};
// Diese zwei sind die einzigen wirklich fest verdrahteten Dateien (in
// index.html direkt referenziert, nicht Teil von manifest.json) -- sie
// bilden zusammen mit dem kleinen Lade-Skript in index.html das minimale
// Bootstrap-Gerüst, das per Definition nicht selbst manifestgesteuert sein
// kann.
const FIXED_CORE_FILES = [
  {file:'core.js', desc:'Absoluter Kern: State (S), Registry (deviceTypes/screenRegistry/themeRegistry/FHEM), Rendering-Einstieg, goScreen/goHome'},
  {file:'loader.js', desc:'Lädt functions/*.js (aus manifest.json) und danach boot.js -- externe Datei statt Inline-Skript, damit strenge Content-Security-Policies nicht blockieren'},
  {file:'boot.js', desc:'Startsequenz -- lädt als letztes, damit garantiert alle anderen Dateien vorher fertig geladen sind'},
];
function coreFileRowHtml(file,desc){
  return `<div class="assign-row" style="flex-direction:column;align-items:stretch;gap:2px">
      <span style="font-size:13px;font-weight:600;font-family:monospace">${file}</span>
      <span style="font-size:12px;color:var(--t3)">${desc}</span>
    </div>`;
}
async function renderAdminCoreFiles(){
  const fixedRows=FIXED_CORE_FILES.map(f=>coreFileRowHtml(f.file,f.desc)).join('');
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Kern-Dateien</h1><div class="sub">Aufbau von core.js &amp; functions/</div></div>
    <div class="icon-btn" onclick="goScreen('admin')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="hint">Diese Dateien bilden zusammen das Grundgerüst des Dashboards (werden beim Laden der Seite alle sofort eingebunden, im Unterschied zu den Screens/Gerätetypen unter modules/, die erst bei Bedarf nachgeladen werden).</p>
    <div class="assign-list">${fixedRows}</div>
    <p class="section-label" style="margin-top:1rem">Aus functions/manifest.json</p>
    <div class="assign-list" id="core-files-dynamic-rows"><div class="hint">Lade Liste …</div></div>
  </div>`;
  try{
    const res=await fetch(`functions/manifest.json?v=${encodeURIComponent(BUILD_VERSION)}`);
    const files=res.ok ? await res.json() : [];
    const rows=(Array.isArray(files)?files:[]).map(f=>{
      const path='functions/'+f;
      return coreFileRowHtml(path, CORE_FILE_DESCRIPTIONS[path]||'(keine Beschreibung hinterlegt)');
    }).join('') || '<div class="empty" style="padding:.75rem 0">Keine Dateien in manifest.json gefunden.</div>';
    const target=$('core-files-dynamic-rows');
    if(target) target.innerHTML=rows;
  }catch(e){
    const target=$('core-files-dynamic-rows');
    if(target) target.innerHTML='<div class="empty" style="padding:.75rem 0">functions/manifest.json konnte nicht geladen werden.</div>';
  }
}

[
  {id:'admin',       render:renderAdmin},
  {id:'adminserver', render:renderAdminServer, menu:{where:'admin', icon:'ti-server-2', label:'Serverdaten', sub:'Version, Updates & Neustart'}},
  {id:'admincfg',    render:renderAdminCfg, menu:{where:'admin', gruppe:'dateien', icon:'ti-file-text', label:'fhem.cfg', sub:'Konfigurationsdatei bearbeiten'}},
  {id:'adminmore',   render:renderAdminMore, menu:{where:'admin', gruppe:'dateien', icon:'ti-adjustments', label:'Protokolle', sub:'Autocreate & Logfiles'}},
  {id:'adminterm',   render:renderAdminTerm, menu:{where:'admin', gruppe:'dateien', icon:'ti-device-desktop', label:'Terminal', sub:'SSH-Shell über Web-Terminal-Dienst'}},
  {id:'admincmd',    render:renderAdminCmd, menu:{where:'admin', icon:'ti-terminal-2', label:'Befehlszeile', sub:'Befehle direkt an FHEM senden'}},
  {id:'adminfhemrooms', render:renderAdminFhemRooms, menu:{where:'admin', gruppe:'geraete', icon:'ti-layout-grid', label:'FHEM-Räume', sub:'Übersicht aller FHEM-Raum-Zuordnungen (nicht die Dashboard-Räume)'}},
  {id:'admincreatedevice', render:renderAdminCreateDevice, menu:{where:'admin', gruppe:'geraete', icon:'ti-circle-plus', label:'Gerät per Befehl', sub:'Neues FHEM-Gerät per define erstellen'}},
  {id:'admintiles', render:renderAdminTiles, menu:{where:'admin', gruppe:'geraete', icon:'ti-layout-dashboard', label:'System&shy;kacheln', sub:'Infrastruktur-Geräte (CUL-Stick, Gateways, …) anheften'}},
  {id:'admincorefiles', render:renderAdminCoreFiles, menu:{where:'admin', gruppe:'autodash', icon:'ti-stack-2', label:'Kern-Dateien', sub:'Aufbau von core.js & functions/'}},
].forEach(s=>FHEM.registerScreen(s));

[renderAdmin, renderAdminServer, loadServerStatus, checkForUpdates, renderUpdateCard, runUpdate, confirmAdminRestart, runAdminRestart, fhemPerlCmd, perlSingleQuoteEscape, renderAdminCfg, cfgLoad, formatRereadResult, loadFhemLogTail, renderLogTailBlock, showFhemLogTailNow, mailCheckStatus, mailRenderMissingModules, mailRenderSetupForm, mailSetup, mailRenderReady, mailSendViaMsgMail, cfgMailSend, cfgDownload, cfgSave, cfgReread, renderAdminMore, loadAutocreateStatus, renderAutocreateCard, toggleAutocreate, loadLogfiles, renderAdminTerm, termProbe, termDetectArch, termCheck, termRenderFrame, termRenderInstall, termGuessUrl, termRenderInstallBody, termSaveUrl, termChangeUrl, renderAdminCmd, runAdminCmd, runHomeCmd, renderAdminFhemRooms, renderAdminCreateDevice, submitAdminCreateDevice, renderAdminTiles, renderAdminTileCard, openAdminTilePicker, pinAdminTile, unpinAdminTile, TTYD_ARCHS]
  .forEach(fn => { if(typeof fn==="function") window[fn.name] = fn; });
FHEM.registerFunktion('werkzeuge',{});

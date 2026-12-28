// Screen-Modul: Benachrichtigungen -- Push über ntfy.sh, konfigurierbar
// nach Kategorie. Die eigentliche Versandlogik (FhemPush) lebt komplett in
// FHEM (Perl-Sub, siehe fhem.cfg-Kommentar "Push-Benachrichtigungen"), dieses
// Modul ist nur die Bedienoberfläche für die zugehörigen Dummy-Geräte.

function benachrichtigungenDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Benachrichtigungen');
}
function benachrichtigungenTopicDevice(){
  return S.allDevices.find(d=>d.Internals?.NAME==='Benachrichtigungen.Topic');
}
function benachrichtigungenKategorieDevice(name){
  return S.allDevices.find(d=>d.Internals?.NAME==='Benachrichtigungen.'+name);
}
async function toggleBenachrichtigungen(on){
  const d=benachrichtigungenDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=on?'on':'off'; }
  await sendCmd('set Benachrichtigungen '+(on?'on':'off'));
  await sendCmd('save');
}
async function toggleBenachrichtigungKategorie(name,on){
  const d=benachrichtigungenKategorieDevice(name);
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=on?'on':'off'; }
  await sendCmd('set Benachrichtigungen.'+name+' '+(on?'on':'off'));
  await sendCmd('save');
}
async function setBenachrichtigungenTopic(val){
  const v=(val||'').trim();
  const d=benachrichtigungenTopicDevice();
  if(d){ if(!d.Internals) d.Internals={}; d.Internals.STATE=v; }
  await sendCmd('set Benachrichtigungen.Topic '+v);
  await sendCmd('save');
}
async function sendTestBenachrichtigung(){
  await sendCmd('set Benachrichtigungen.Test go');
  showToast('Testnachricht gesendet -- auf dem Handy prüfen');
}

function benachrichtigungKategorieRow(name,label,icon){
  const dev=benachrichtigungenKategorieDevice(name);
  if(!dev) return '';
  const on=dev.Internals?.STATE==='on';
  return `
    <div class="toggle-wrap" style="padding:.5rem 0">
      <div class="card-name" style="font-size:13.5px;font-weight:400"><i class="ti ${icon}" style="font-size:17px;color:var(--a)" aria-hidden="true"></i>${label}</div>
      <label class="toggle">
        <input type="checkbox" ${on?'checked':''} onchange="toggleBenachrichtigungKategorie('${name}',this.checked)">
        <span class="toggle-slider"></span>
      </label>
    </div>`;
}

function renderBenachrichtigungenScreen(){
  const masterDev=benachrichtigungenDevice();
  const topicDev=benachrichtigungenTopicDevice();
  const masterOn=masterDev?.Internals?.STATE==='on';

  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Meldungen</h1><div class="sub">Push aufs Handy über ntfy</div></div>
    <div class="icon-btn" onclick="goScreen('automatik')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    ${!masterDev?`<p class="hint">Die FHEM-Geräte dafür sind noch nicht angelegt -- Sonnenschutz-Beispiel-Konfiguration prüfen.</p>`:`
    <div class="dev-card" style="margin-bottom:1.25rem">
      <div class="toggle-wrap">
        <div class="card-name"><i class="ti ti-bell" style="font-size:18px;color:var(--a)" aria-hidden="true"></i>Push-Benachrichtigungen</div>
        <label class="toggle">
          <input type="checkbox" ${masterOn?'checked':''} onchange="toggleBenachrichtigungen(this.checked)">
          <span class="toggle-slider"></span>
        </label>
      </div>
      <div style="font-size:12px;color:var(--t3);margin-top:.5rem">Muss zusammen mit der jeweiligen Kategorie unten an sein, damit für diese Kategorie tatsächlich etwas verschickt wird.</div>

      ${topicDev?`<div style="margin-top:1rem">
        <div style="font-size:12.5px;color:var(--t2);margin-bottom:4px">ntfy-Themenname (Topic)</div>
        <div class="url-row">
          <input type="text" placeholder="z.B. mueller-haus-9f3k2" value="${escapeHtml(topicDev?.Internals?.STATE||'')}" onchange="setBenachrichtigungenTopic(this.value)">
        </div>
        <div style="font-size:11px;color:var(--t3);margin-top:.35rem">In der ntfy-App (iOS/Android) auf denselben Namen abonnieren. ntfy.sh ist öffentlich -- wer den Namen kennt, kann mitlesen; daher etwas Zufälliges wählen.</div>
      </div>`:''}

      <button class="btn-primary" style="width:100%;margin-top:1rem" onclick="sendTestBenachrichtigung()"><i class="ti ti-send" aria-hidden="true"></i> Testnachricht senden</button>
    </div>

    <div class="dev-card">
      <p class="section-label" style="padding:0 0 .35rem">Kategorien</p>
      ${benachrichtigungKategorieRow('Systemprobleme','Systemprobleme (Batterie, nicht erreichbar)','ti-alert-triangle')}
      ${benachrichtigungKategorieRow('Sicherheit','Sicherheit (Tür/Fenster, Alarm)','ti-shield-lock')}
      ${benachrichtigungKategorieRow('SonnenschutzAktionen','Sonnenschutz/Rollladen-Aktionen','ti-sun-high')}
    </div>
    `}
  </div>`;
}

FHEM.registerScreen({
  id: 'benachrichtigungen',
  render: renderBenachrichtigungenScreen,
  menu: { where:'automatik', reihe:50, farbe:'sensor', icon:'ti-bell', label:'Meldungen', sub:'Aufs Handy' }
});

[benachrichtigungenDevice, benachrichtigungenTopicDevice, benachrichtigungenKategorieDevice, toggleBenachrichtigungen, toggleBenachrichtigungKategorie, setBenachrichtigungenTopic, sendTestBenachrichtigung, benachrichtigungKategorieRow, renderBenachrichtigungenScreen]
  .forEach(fn => { window[fn.name] = fn; });
FHEM.on('fest',()=>/^Benachrichtigungen(\.|$)/);
FHEM.registerFunktion('meldungen',{});

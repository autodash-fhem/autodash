// Screen-Modul: AutoDash auf den Startbildschirm legen. Angaben zur App stehen in
// webapp.json und index.html. Android installiert nur über HTTPS richtig, das iPhone
// öffnet AutoDash auch ohne HTTPS im Vollbild.
let angebot=null;
window.addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); angebot=e; if(S.screen==='webapp') renderWebapp(); });
const istApp=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function renderWebapp(){
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1), android=/Android/.test(navigator.userAgent);
  const liste=l=>`<ol class="ga-schritte">${l.map((x,i)=>`<li><i>${i+1}</i><div>${x}</div></li>`).join('')}</ol>`;
  const karten={
    ios:['iPhone und iPad',liste(['Öffne diese Seite in <b>Safari</b>.','Tippe auf <b>Teilen</b>, das Quadrat mit dem Pfeil nach oben.','Wähle <b>Zum Home-Bildschirm</b> und dann <b>Hinzufügen</b>.'])],
    android:['Android',liste(['Öffne diese Seite in <b>Chrome</b>.','Tippe oben rechts auf die <b>drei Punkte</b>.','Wähle <b>Zum Startbildschirm hinzufügen</b>.'])+(isSecureContext?'':'<p class="ga-text" style="margin:0">Diese Adresse beginnt mit „http“. Android legt dann nur eine Verknüpfung an, die sich im Browser öffnet. Als richtige App lässt sich AutoDash dort nur über eine Adresse mit „https“ installieren.</p>')],
    pc:['Computer',`<p class="ga-text" style="margin:0">${isSecureContext?'In Chrome und Edge steht rechts in der Adresszeile ein Symbol zum Installieren.':'Leg dir ein Lesezeichen an. Installieren geht nur über eine Adresse mit „https“.'}</p>`]};
  const folge=ios?['ios','android','pc']:android?['android','ios','pc']:['pc','ios','android'];
  app.innerHTML=`<div class="dash-header" style="padding-bottom:.5rem"><div><h1 style="font-size:20px">Als App nutzen</h1><div class="sub">AutoDash auf dem Startbildschirm</div></div><button class="icon-btn" aria-label="Zurück" onclick="goScreen('settings')"><i class="ti ti-arrow-left" aria-hidden="true"></i></button></div>
  <div class="room-editor ga">${istApp()?'<div class="info-box ok">Du nutzt AutoDash gerade schon als App.</div>':''}${angebot?'<button class="go-btn" onclick="webappInstallieren()">Jetzt installieren</button>':''}
  ${folge.map(k=>`<div class="dev-card"><h2 class="ga-h2" style="margin-bottom:.7rem">${karten[k][0]}</h2>${karten[k][1]}</div>`).join('')}</div>`;
}
async function webappInstallieren(){ const a=angebot; angebot=null; if(a){ a.prompt(); await a.userChoice.catch(()=>{}); } renderWebapp(); }
FHEM.registerScreen({id:'webapp',render:renderWebapp,menu:{where:'settings',gruppe:'zugang',reihe:10,farbe:'sensor',icon:'ti-device-mobile',label:'Als App'}});
window.webappInstallieren=webappInstallieren;

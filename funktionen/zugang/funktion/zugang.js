// Funktion: AutoDash von unterwegs nutzen. Die Einrichtung selbst läuft im
// Assistenten auf dem Server (aussen/start.sh), weil sie Administratorrechte braucht.
// Er hinterlegt Adresse und Fassung im Reading "aussen" an AutoDash_Config.
const AUSSEN_VERSION=1; // steht auch in aussen/assistent.py
const AU={};
const auE=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function auLaden(){
  AU.laedt=true; AU.fehler='';
  try{
    const r=(await fhemJson(`jsonlist2 ${CFG_DEVICE} aussen`)).Results?.[0]?.Readings?.aussen?.Value;
    try{ AU.da=r?JSON.parse(r):null; }catch(e){ AU.da=null; }
    const o=await upOrdner(); if(o.fehlt) throw new Error('Der Ordner von AutoDash wurde auf dem Server nicht gefunden.');
    AU.pfad=o.pfad;
  }catch(e){ AU.fehler=e.message; }
  AU.laedt=false; if(S.screen==='aussen') renderAussen();
}
const auDraussen=()=>!!AU.da&&location.origin+'/'===AU.da.adresse;
function auBefehl(){
  const p=/^[\w\-.\/]+$/.test(AU.pfad)?AU.pfad:"'"+AU.pfad.replace(/'/g,"'\\''")+"'";
  // Von außen gesehen stimmt der Port von FHEM nicht, der Assistent kennt ihn dann schon
  if(auDraussen()) return `sudo bash ${p}/erweiterungen/zugang/aussen/start.sh`;
  const u=new URL('.',document.baseURI);
  return `sudo bash ${p}/erweiterungen/zugang/aussen/start.sh ${u.protocol}//127.0.0.1:${u.port||(u.protocol==='https:'?443:80)}${u.pathname}`;
}
async function auKopieren(b){
  const t=auBefehl();
  try{ await navigator.clipboard.writeText(t); }
  catch(e){ const x=document.createElement('textarea'); x.value=t; document.body.appendChild(x); x.select(); document.execCommand('copy'); x.remove(); }
  b.textContent='Kopiert';
}
function renderAussen(){
  if(!AU.laedt&&!AU.pfad&&!AU.fehler) auLaden();
  const da=AU.da, alt=da&&da.version<AUSSEN_VERSION;
  const befehl=()=>`<pre class="cfg-editor" style="min-height:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;margin:.2rem 0 .6rem">${auE(auBefehl())}</pre><button class="back-btn" style="width:100%" onclick="auKopieren(this)">Befehl kopieren</button>`;
  const schritte=l=>`<ol class="ga-schritte">${l.map((x,i)=>`<li><i>${i+1}</i><div>${x}</div></li>`).join('')}</ol>`;
  const inhalt=AU.fehler?`<div class="info-box err">${auE(AU.fehler)}</div><button class="back-btn" onclick="AU.fehler='';renderAussen()">Erneut versuchen</button>`
   :!AU.pfad?'<p class="ga-text">Wird geladen …</p>'
   :da?`<div class="info-box ok"><div>AutoDash ist von unterwegs erreichbar:<br><b style="overflow-wrap:anywhere">${auE(da.adresse)}</b></div></div>
    <button class="go-btn" onclick="auOeffnen()">Personen und Geräte verwalten</button>
    <p class="ga-text">Dort fügst du Personen hinzu, meldest Geräte ab und schaltest den Zugriff aus. Du brauchst dafür dein Passwort.</p>
    <div class="dev-card"><h2 class="ga-h2" style="margin-bottom:.4rem">${alt?'Neue Fassung':'Einrichtung ändern'}</h2><p class="ga-text">${alt?'Der Eingang auf dem Server ist älter als AutoDash. Starte den Befehl und wähle „Ändern oder neues Passwort“.':'Wieder einschalten, Verbindung prüfen, andere Adresse, Passwort vergessen oder ganz entfernen: Starte auf dem Server diesen Befehl.'}</p>${befehl()}</div>`
   :`<p class="ga-text">Bisher ist AutoDash nur in deinem Heimnetz erreichbar. Ein Assistent richtet dir eine eigene Adresse ein, verschlüsselt und nur mit Anmeldung. Zuhause bleibt alles, wie es ist.</p>
    <div class="dev-card"><h2 class="ga-h2" style="margin-bottom:.7rem">So startest du ihn</h2>${schritte(['Melde dich auf dem Server an, auf dem FHEM läuft, zum Beispiel mit SSH.','Führ diesen Befehl aus. Er braucht dein Passwort für den Server.'])}${befehl()}<div style="height:1rem"></div>${schritte(['Der Befehl zeigt dir eine Adresse. Öffne sie hier auf dem Handy oder am Computer.']).replace('<i>1</i>','<i>3</i>')}</div>
    <div class="info-box">Du brauchst eine Internetadresse, zum Beispiel eine Subdomain, und Zugang zu deinem Router. Gib im Router noch nichts frei, der Assistent sagt dir, wann.</div>`;
  app.innerHTML=`<div class="dash-header" style="padding-bottom:.5rem"><div><h1 style="font-size:20px">Von unterwegs nutzen</h1><div class="sub">AutoDash außerhalb deines Heimnetzes</div></div><button class="icon-btn" aria-label="Zurück" onclick="goScreen('settings')"><i class="ti ti-arrow-left" aria-hidden="true"></i></button></div><div class="room-editor ga">${inhalt}</div>`;
}
function auOeffnen(){ location.href=AU.da.adresse+'_aussen/#verwalten'; }
FHEM.registerScreen({id:'aussen',render:()=>{ if(!AU.laedt&&AU.pfad&&Date.now()-(AU.zeit||0)>3000){ AU.zeit=Date.now(); auLaden(); } renderAussen(); },menu:{where:'settings',gruppe:'zugang',reihe:20,farbe:'ferien',icon:'ti-world',label:'Von unterwegs'}});
Object.assign(window,{AU,renderAussen,auKopieren,auOeffnen});
// Personen verwalten, sobald der Eingang eingerichtet ist
FHEM.registerScreen({id:'aussenpersonen',render:()=>{ try{ location.href=JSON.parse(geraetZu(CFG_DEVICE).Readings.aussen.Value).adresse+'_aussen/#verwalten'; }catch{ goScreen('aussen'); } },
  menu:{where:'settings',gruppe:'zugang',reihe:30,farbe:'licht',icon:'ti-users',label:'Personen',wenn:()=>!!geraetZu(CFG_DEVICE)?.Readings?.aussen?.Value}});
FHEM.registerFunktion('zugang',{});

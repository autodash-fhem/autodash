// Von unterwegs steht eine Anmeldung vor FHEM (aussen/). Ist sie abgelaufen
// oder der Zugriff ausgeschaltet, kommt dieser Kopf statt einer Antwort von FHEM.
function anmeldungNoetig(r){
  if(!r.headers.get('X-AutoDash-Anmeldung')) return false;
  location.href='/_aussen/';
  return true;
}
async function fetchCsrfToken(){
  try{
    const r=await fetch(`${S.fhemUrl}?`,{credentials:'include', cache:'no-store'});
    if(anmeldungNoetig(r)) return null;
    const html=await r.text();
    let m=html.match(/fwcsrf['"]?\s*[:=]\s*['"]([^'"]+)['"]/);
    if(!m) m=html.match(/name=["']fwcsrf["']\s+value=["']([^'"]+)["']/);
    csrfToken=m?m[1]:null;
  }catch{csrfToken=null;}
  return csrfToken;
}
// Nach einem FHEM-Neustart gilt das alte CSRF-Token nicht mehr: FHEM lehnt
// die Anfrage dann mit HTTP 400 ab, OHNE den Befehl auszuführen. Deshalb darf
// sie nach dem Holen eines neuen Tokens gefahrlos einmal wiederholt werden.
async function fhemRequest(send){
  if(!csrfToken) await fetchCsrfToken();
  let r=await send();
  if(r.status===400){
    const alt=csrfToken;
    await fetchCsrfToken();
    if(csrfToken && csrfToken!==alt) r=await send();
  }
  if(!r.ok&&anmeldungNoetig(r)) throw new Error('Bitte neu anmelden');
  if(!r.ok) throw new Error('HTTP '+r.status);
  return r;
}
async function fhemGet(cmd){
  const r=await fhemRequest(()=>fetch(`${S.fhemUrl}?cmd=${encodeURIComponent(cmd)}&XHR=1`+(csrfToken?`&fwcsrf=${encodeURIComponent(csrfToken)}`:''),{credentials:'include', cache:'no-store'}));
  return r.text();
}
// Wiederholt eine fehlgeschlagene Anfrage einmal nach kurzer Pause, bevor der
// Fehler nach oben durchgereicht wird — hilft bei kurzen WLAN-/Netzwerk-
// Ausfällen, bei denen der erste Versuch mit einem generischen
// "NetworkError" abbricht, ein zweiter Versuch aber normal durchgeht.
async function withRetry(fn, tries=2, delayMs=1500){
  let lastErr;
  for(let i=0;i<tries;i++){
    try{ return await fn(); }
    catch(e){ lastErr=e; if(i<tries-1) await new Promise(res=>setTimeout(res, delayMs)); }
  }
  throw lastErr;
}
async function fhemJson(cmd){
  const text=await fhemGet(cmd);
  try{ return JSON.parse(text); }
  catch{ throw new Error('Kein gültiges JSON von FHEM'); }
}
// Kurze, unaufdringliche Meldung unten am Bildschirmrand — z.B. wenn ein
// Befehl an FHEM fehlschlägt, damit das nicht mehr lautlos verschluckt wird.
function showToast(msg,isError){
  let t=$('cmd-toast');
  if(!t){
    t=document.createElement('div');
    t.id='cmd-toast';
    t.style.cssText='position:fixed;left:50%;bottom:96px;transform:translateX(-50%);max-width:88%;z-index:300;padding:.65rem 1rem;border-radius:var(--rm);font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,.3);transition:opacity .25s;color:#fff;text-align:center';
    document.body.appendChild(t);
  }
  t.textContent=msg;
  t.style.background=isError?'#C0392B':'var(--a)';
  t.style.opacity='1';
  clearTimeout(t._hideTimer);
  t._hideTimer=setTimeout(()=>{ t.style.opacity='0'; },4000);
}
async function sendCmd(cmd){
  try{
    await fhemGet(cmd);
  }catch(e){
    console.warn('cmd failed',cmd,e);
    showToast('Befehl an FHEM fehlgeschlagen — prüfe Verbindung',true);
  }
}
// Wie sendCmd, aber setzt den betroffenen Reading-Wert sofort lokal
// ("optimistisch") auf den neuen Zustand, statt kurz danach bei FHEM
// nachzufragen — FHEM selbst hat den Shelly zu dem Zeitpunkt oft noch nicht
// neu abgefragt und würde sonst kurzzeitig den alten (falschen) Wert
// zurückliefern, wodurch der Schalter sichtbar zurückspringt. Der reguläre
// 30s-Poll gleicht den echten Zustand danach ganz normal wieder ab.
async function sendCmdRefresh(cmd,name,reading,value){
  if(name&&reading){
    if(!S.deviceStates[name]) S.deviceStates[name]={};
    S.deviceStates[name][reading]=value;
    if(S.screen==='dash') renderDash();
  }
  await sendCmd(cmd);
}

// ── Geräte-Konfiguration (Schalter: Kanäle, Readings, Sperre) ─────

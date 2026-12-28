function isSomfy(name){
  const dev=S.allDevices.find(d=>d.Internals?.NAME===name);
  // Zuverlässigste Quelle: FHEM meldet selbst, ob 'my' als Set-Befehl existiert
  const possible=dev?.PossibleSets||'';
  if(/(^|\s)my(:|\s|$)/i.test(possible)) return true;
  // Zweitbeste Quelle: webCmd, das die im Frontend gezeigten Befehle festlegt
  // (z.B. bei dummy-Rollogruppen: "my:Hoch:Runter")
  const webCmd=dev?.Attributes?.webCmd||'';
  if(webCmd.split(':').map(s=>s.trim().toLowerCase()).includes('my')) return true;
  // Fallback, falls weder PossibleSets noch webCmd etwas Eindeutiges liefern
  const type=dev?.Internals?.TYPE||'';
  // Ein dummy-Gerät landet nur dann überhaupt in der Rollladen-Karte, wenn es
  // bereits als Rollladen eingestuft wurde – daher reicht TYPE=dummy hier aus.
  return /SOMFY/i.test(type) || /^dummy$/i.test(type);
}
// ── Von Hand gefahren: Automatik pausiert ────────────────
// Wer einen Rollladen im Dashboard selbst bedient, soll nicht beim nächsten Durchlauf einer
// Automatik wieder umgestellt werden. Dafür setzt AutoDash am Rollladen das Reading
// "manuellUebersteuerung"; Automatiken lassen ihn dann in Ruhe. Die Pause endet über den Knopf
// auf der Karte oder wenn die Automatik sie selbst zurücknimmt, zum Beispiel jede Nacht.
function markManualOverride(name){
  // Fire-and-forget im Hintergrund: sperrt die Automatik für dieses Rollo
  // nur, wenn sie es gerade tatsächlich schließen würde (siehe
  // Platz 'rollo.vonHand'). Hat sie gerade nichts vor, übersteuert der Nutzer
  // gerade nichts Aktives, und die Automatik darf beim nächsten echten
  // Auslösezeitpunkt ganz normal weiterlaufen, statt bis zum nächtlichen
  // Reset zu pausieren. Bei Unsicherheit (Sensordaten fehlen, Check
  // schlägt fehl, kein Fassaden-Mitglied bekannt) wird sicherheitshalber
  // trotzdem gesperrt.
  (async()=>{
    let willClose=null;
    const fragen=FHEM.alle('rollo.vonHand',name); if(!fragen.length) return; // keine Funktion fährt Rollläden von selbst
    try{ willClose=await fragen[0]; }catch(e){ console.warn('Prüfung der Automatik fehlgeschlagen',e); }
    if(willClose===false) return;
    sendCmdRefresh('setreading '+name+' manuellUebersteuerung 1',name,'manuellUebersteuerung','1');
  })();
}
function resetAutomatik(name){
  sendCmdRefresh('setreading '+name+' manuellUebersteuerung 0',name,'manuellUebersteuerung','0');
}
function shutterAuf(name){
  markManualOverride(name);
  if(isSomfy(name)){sendCmd('set '+name+' Hoch');const e=$('sp-'+name);if(e)e.textContent='Hoch';return;}
  S.deviceStates[name]={...S.deviceStates[name],pct:'100'};
  const p=$('sp-'+name);
  if(p)p.textContent='100%';
  sendCmd('set '+name+' pct 100');
}
function shutterZu(name){
  markManualOverride(name);
  if(isSomfy(name)){sendCmd('set '+name+' Runter');const e=$('sp-'+name);if(e)e.textContent='Runter';return;}
  S.deviceStates[name]={...S.deviceStates[name],pct:'0'};
  const p=$('sp-'+name);
  if(p)p.textContent='0%';
  sendCmd('set '+name+' pct 0');
}
// MY-Taste (Somfy) bzw. 50%-Taste (sonstige Aktoren) auf der Rollo-Karte --
// zählt genauso als manueller Eingriff wie AUF/ZU.
function shutterMy(name){
  markManualOverride(name);
  if(isSomfy(name)){sendCmd('set '+name+' my');return;}
  sendCmd('set '+name+' pct 50');
}

// ── Helpers ──────────────────────────────────────────────

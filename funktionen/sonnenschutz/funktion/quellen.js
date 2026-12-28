// Welche Fühler benutzt der Sonnenschutz? Das steht in FHEM selbst: in den Bedingungen der
// Fassaden-Automatik und in den Hilfswerten am Außenfühler. AutoDash liest die Namen dort ab,
// statt bestimmte Gerätenamen vorauszusetzen. Fehlt etwas, blendet die Oberfläche es aus.
let ssqListe=null, ssqStand=null;
function ssQuellen(){
  // Die Funktion Sonnenschutz speichert ihre Fühler als Attribute
  const A=S.allDevices.find(d=>d.Internals?.NAME==='Sonnenschutz')?.Attributes, nur=x=>x&&x!=='online'?x.split(':')[0]:'';
  if(S.allDevices.some(d=>d.Internals?.NAME==='n.Sonnenschutz')) return {aussen:nur(A?.aussen),zweite:nur(A?.vergleich),strahlung:nur(A?.strahlung)};
  if(ssqListe===S.allDevices&&ssqStand) return ssqStand;
  const regeln=S.allDevices.filter(d=>/^Sonnenschutz\.(Sued|West|Ost)$/.test(d.Internals?.NAME||'')).map(d=>d.Internals.DEF||'').join('\n');
  const aus=w=>(new RegExp('\\[([\\w.-]+):'+w+'[\\]:]').exec(regeln)||[])[1]||'';
  const traeger=S.allDevices.find(d=>/\brubicsonOk_/.test(d.Attributes?.userReadings||'')), aussen=aus('temperature')||traeger?.Internals?.NAME||'';
  const zweite=[...(traeger?.Attributes?.userReadings||'').matchAll(/ReadingsVal\(["']([^"']+)["'],\s*["']temperature["']/g)].map(x=>x[1]).find(x=>x!==aussen)||'';
  const strahlung=aus('Rad1h_aktuell')||S.allDevices.find(d=>d.Readings?.Rad1h_aktuell)?.Internals?.NAME||'';
  ssqListe=S.allDevices; return ssqStand={aussen,zweite,strahlung};
}
// Aktuelle Werte, nach denen geschaltet wird; Strahlung in kJ/m² je Stunde
function ssLage(){
  const d=n=>S.allDevices.find(x=>x.Internals?.NAME===n), z=(n,r)=>{ const v=parseFloat(d(n)?.Readings?.[r]?.Value); return isNaN(v)?undefined:v; }, neu=!!d('n.Sonnenschutz'), n='Sonnenschutz';
  if(neu) return {neu,temp:z(n,'wTemp'),zweit:z(n,'wVergleich'),rad:z(n,'wStrahlung'),alt:z(n,'sonneHoehe'),az:z(n,'sonneAz'),tag:d(n)?.Readings?.tag?.Value!=='0',ohneRad:!d(n)?.Attributes?.strahlung};
  const q=ssQuellen(); return {neu,temp:z(q.aussen,'temperature'),zweit:z(q.zweite,'temperature'),rad:z(q.strahlung,'Rad1h_aktuell'),alt:z('Astro','SunAlt'),az:z('Astro','SunAz'),tag:d('Tageszeit')?.Internals?.STATE==='TAG',ohneRad:false};
}
window.ssAussen=()=>ssQuellen().aussen; window.ssVergleich=()=>ssQuellen().zweite; window.ssStrahlung=()=>ssQuellen().strahlung;
Object.assign(window,{ssQuellen,ssLage});

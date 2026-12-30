// Funktion: Auto, Teil ABRP (A Better Route Planner). Schickt Ladestand und Verbrauch an den Routenplaner.
//
// Das Senden übernimmt das Programm auf dem Server (server/autodash_auto.py). Es liest die Datei abrp im
// Ordner autodash-auto neben fhem.pl: token=… an=0|1 ort=0|1. Das Token geht nur dorthin, AutoDash liest
// es nie zurück. Ergebnis im Reading abrp: "ok oder fehler|Zeit|Grund".
const E=escapeHtml, AB={geladen:false,laedt:false,da:false,token:false,an:false,ort:false,setup:false,text:'',tut:false};
const AB_LESEN='my %m;if(open(my $d,"<","$o/abrp")){while(<$d>){$m{$1}=$2 if(/^(\\w+)=(.*)$/);}close($d);}';
async function abLaden(){
  if(AB.laedt) return; AB.laedt=true;
  try{ const t=await gaPerl(`{require Cwd;${AT_ORDNER}${AB_LESEN}join("|",(-e "$o/konto"?1:0),($m{token}?1:0),$m{an}||0,$m{ort}||0)}`), w=t.trim().split('|'); if(w.length===4) Object.assign(AB,{da:w[0]==='1',token:w[1]==='1',an:w[2]==='1',ort:w[3]==='1',geladen:true}); }catch(e){}
  AB.laedt=false;
}
// Ändert nur die genannten Werte
async function abSchreiben(w){
  const setz=Object.entries(w).map(([k,v])=>`$m{${k}}=pack("H*","${atHex(String(v))}");`).join('');
  const f=await gaPerl(`{require Cwd;${AT_ORDNER}${AB_LESEN}${setz}my $f="";my $u=umask(0077);if(open(my $d,">","$o/abrp.neu")){print $d "$_=$m{$_}\\n" foreach(sort keys %m);close($d);rename("$o/abrp.neu","$o/abrp") or $f="$!";}else{$f="$!";}umask($u);$f}`);
  if(f.trim()) throw new Error('FHEM kann die Einstellung nicht speichern: '+f.trim()); await abLaden();
}
async function abTun(f){ if(AB.tut) return; AB.tut=true; atMalen(); try{ await f(); }catch(e){ showToast(e.message,true); await abLaden(); } AB.tut=false; atMalen(); }
function abAn(an){ if(an&&!AB.token){ AB.setup=true; atMalen(); $('ab-t')?.focus(); return; } return abTun(async()=>{ await abSchreiben({an:an?1:0}); if(!an) AB.setup=false; }).then(()=>{ if(an) abPruefen(); }); }
function abOrt(an){ return abTun(()=>abSchreiben({ort:an?1:0})); }
function abTokenSichern(){
  const t=AB.text.trim(); if(!/^[\w-]{20,80}$/.test(t)){ showToast('Das ist kein ABRP-Token. Kopier es in der ABRP-App noch einmal.',true); return; }
  return abTun(async()=>{ await abSchreiben({token:t,an:1}); AB.text=''; AB.setup=false; }).then(()=>{ if(!AB.setup) abPruefen(); });
}
function abLoeschen(){ if(confirm('Das ABRP-Token löschen? Danach geht nichts mehr an ABRP.')) return abTun(async()=>{ await gaPerl(`{require Cwd;${AT_ORDNER}unlink("$o/abrp","$o/abrp.neu");""}`); AB.setup=false; AB.text=''; await abLaden(); }); }
const abPruefen=()=>stSenden('abrp','1','ABRP hat den Stand bekommen');
function abSetup(an){ AB.setup=an; AB.text=''; atMalen(); }
function abHtml(){
  if(AU_.d?.Attributes?.autoVersion!==AT_VERSION||!stKann('steuern')) return '';
  if(!AB.geladen){ if(!AB.laedt) abLaden().then(()=>AB.geladen&&atMalen()); return ''; }
  if(!S.adminMode&&!AB.an) return ''; const [art,zeit,grund]=atR('abrp').split('|'), d=new Date(+zeit*1000), wann=art?(d.toDateString()===new Date().toDateString()?'heute':d.toLocaleDateString('de-DE',{day:'numeric',month:'numeric'}))+', '+d.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})+' Uhr':'';
  const text=!AB.an?'Der Routenplaner kennt dann den echten Ladestand':ST.sendet==='abrp'?'Wird gesendet …':art==='fehler'?E(grund):art==='ok'?'Zuletzt gesendet: '+wann:'Eingeschaltet, noch nichts gesendet';
  return bUeber('ABRP')+`<div class="b-karte st-liste">${!AB.da?'<p class="ga-text" style="margin:0">ABRP geht nur, wenn das Auto direkt in AutoDash eingerichtet ist, nicht über den Serverbefehl.</p>':`<fieldset ${AB.tut||ST.sendet||!S.adminMode?'disabled':''}>
    <div class="b-zwei"><span><b>An ABRP senden</b><small>${text}</small></span>${bSchalter(AB.an||AB.setup,'An ABRP senden','abAn(this.checked)')}</div>
    ${AB.setup?`<label class="at-feld">Generisches Token<input id="ab-t" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" value="${E(AB.text)}" oninput="AB.text=this.value" onkeydown="if(event.key==='Enter') abTokenSichern()"></label>
      <p class="ga-text" style="margin:0">In der ABRP-App beim Fahrzeug unter Live-Daten, „Generisch“. Dort auf „Token kopieren“ tippen und hier einfügen.</p>
      <button class="btn-primary" style="width:100%" onclick="abTokenSichern()">Speichern</button><button class="back-btn" style="margin:0" onclick="abSetup(false)">Abbrechen</button>`
    :AB.an?`<div class="b-zwei"><span><b>Standort mitsenden</b><small>Auch Geschwindigkeit, Richtung und Höhe. ABRP sieht dann deine Fahrten.</small></span>${bSchalter(AB.ort,'Standort mitsenden','abOrt(this.checked)')}</div>
      <p class="ga-text" style="margin:0">Gesendet werden Ladestand, Leistung, Reichweite, Kilometerstand und Außentemperatur.</p>`:''}
    ${AB.token&&!AB.setup&&S.adminMode?`<p class="ga-text" style="margin:0"><button class="at-link" onclick="abSetup(true)">Token ändern</button> · <button class="at-link" onclick="abLoeschen()">Token löschen</button></p>`:''}</fieldset>`}</div>`;
}
Object.assign(window,{AB,abHtml,abAn,abOrt,abTokenSichern,abLoeschen,abSetup});

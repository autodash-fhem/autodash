// Funktion: Auto, Teil Steuern. Klima, Scheiben, Batterieheizung und Laden, dazu geplante Fahrten.
//
// Befehle gehen als "set AutoStand …" an das Programm auf dem Server (server/autodash_auto.py). Es
// prüft Akkustand und Häufigkeit und meldet das Ergebnis im Reading antwort: "Befehl|ok oder fehler|Zeit|Grund".
// Reading kann = "steuern" oder "steuern ziel" kommt nur von einer Fassung, die das alles kennt.
//
// Fahrten stehen im Attribut fahrten von AutoStand, getrennt durch Leerzeichen, je Fahrt:
//   an~Tage~Abfahrt~Grad~Minuten~Frost~Batterie~Ferien~Datum   Tage wie in Perl (0 = Sonntag), Minuten 0 = ohne Klima
// Mit Datum (2027-01-05) gilt die Fahrt nur einmal. Vergangene zeigt die Liste nicht mehr, beim nächsten Speichern fallen sie weg.
// n.AutoFahrt schaut jede Minute nach, was fällig ist. Der Ladeplan steht im Auto selbst.
const E=escapeHtml, AT='AutoStand', ST_AT='n.AutoFahrt', ST_BATTERIE=60, ST_TAGE=[[1,'Mo'],[2,'Di'],[3,'Mi'],[4,'Do'],[5,'Fr'],[6,'Sa'],[0,'So']];
const ST_TEXT=['tage','zeit','datum'], ST={sendet:'',temp:21,fahrt:null,nr:-1,plan:null}, stFeld='an tage zeit temp dauer frost batterie ferien datum'.split(' ');
const ST_PERL=String.raw`{my $n="AutoStand";my $jetzt=int(time()/60);my $von=$data{AutoFahrt}//($jetzt-1);$von=$jetzt-10 if($jetzt-$von>10);$data{AutoFahrt}=$jetzt;
my $frei=ReadingsVal("Ferienplaner","rollomodus","Normal") ne "Normal";
foreach my $f (split(/ /,AttrVal($n,"fahrten",""))){my($an,$tage,$zeit,$temp,$dauer,$frost,$bat,$ferien,$datum)=split(/~/,$f);next if(!$an||($ferien&&$frei&&!$datum));
for(my $m=$von+1;$m<=$jetzt;$m++){my $los=sub{my @l=localtime(($m+$_[0])*60);($datum?sprintf("%04d-%02d-%02d",$l[5]+1900,$l[4]+1,$l[3]) eq $datum:index($tage,$l[6])>=0)&&sprintf("%02d:%02d",$l[2],$l[1]) eq $zeit;};
fhem("set $n klima $temp $dauer".($frost?" frost":"")) if($dauer&&$los->($dauer));fhem("set $n batterie an") if($bat&&$los->(${ST_BATTERIE}));}}undef}`;

const stKann=x=>(' '+atR('kann')+' ').includes(` ${x} `);
const stFahrten=()=>(AU_.d?.Attributes?.fahrten||'').split(' ').filter(Boolean).map(z=>{ const w=z.split('~'), f={}; stFeld.forEach((k,i)=>{ f[k]=ST_TEXT.includes(k)?w[i]||'':+w[i]; }); return f; }).filter(f=>!f.datum||stWann(f)>Date.now()).sort((a,b)=>!a.datum-!b.datum||(a.datum?stWann(a)-stWann(b):0));
const stWann=f=>new Date(f.datum+'T'+f.zeit).getTime(), stTag=(n=0)=>{ const d=new Date(); d.setDate(d.getDate()+n); return d.toLocaleDateString('sv-SE'); };
const stDatum=t=>t===stTag()?'Heute':t===stTag(1)?'Morgen':new Date(t+'T12:00').toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit'});
const stTage=t=>{ const l=ST_TAGE.map(([d])=>t.includes(d)); if(l.every(Boolean)) return 'Jeden Tag'; const o=[]; for(let i=0;i<7;i++) if(l[i]){ let j=i; while(l[j+1]) j++; o.push(j-i>1?ST_TAGE[i][1]+'–'+ST_TAGE[j][1]:ST_TAGE.slice(i,j+1).map(x=>x[1]).join(', ')); i=j; } return o.join(', '); };

// ── Befehle ──────────────────────────────────────────────
async function stSenden(befehl,wert,fertig){
  if(ST.sendet) return false; ST.sendet=befehl; atMalen(); let ok=false;
  try{
    while(AU_.laedt) await new Promise(r=>setTimeout(r,100)); await atLaden(); const vorher=atR('antwort'); await gaOk(`set ${AT} ${befehl} ${wert}`);
    for(let i=0;;i++){ // das Auto muss erst aufwachen, das dauert bis zu einer Minute
      await new Promise(r=>setTimeout(r,2000)); await atLaden(); const a=atR('antwort');
      if(a!==vorher&&a.startsWith(befehl+'|')){ const [,art,,grund]=a.split('|'); if(art!=='ok') throw new Error(grund||'Das Auto hat den Befehl nicht angenommen.'); break; }
      if(i>60) throw new Error('Das Auto hat nicht geantwortet. Vielleicht steht es ohne Empfang.');
    }
    ok=true; showToast(fertig);
  }catch(e){ showToast(e.message,true); }
  ST.sendet=''; atMalen(); return ok;
}
const stKlimaAn=()=>!/^(off)?$/.test(atR('klima'));
function stKlima(){ return stKlimaAn()?stSenden('klima','aus','Klima ist aus'):stSenden('klima',ST.temp+' 10','Klima läuft, etwa zehn Minuten'); }
function stEnteisen(){ return stSenden('enteisen','1','Scheiben werden enteist'); }
function stBatterie(){ return atJa('batterieheizung')?stSenden('batterie','aus','Batterieheizung ist aus'):stSenden('batterie','an','Batterie wird geheizt'); }
function stLaden(){ return atJa('laedt')?stSenden('laden','aus','Laden gestoppt'):stSenden('laden','an','Laden gestartet'); }
function stTemp(d){ ST.temp=Math.min(28,Math.max(16,ST.temp+d)); atMalen(); }

// ── Laden ────────────────────────────────────────────────
const stPlan=()=>{ const [von,bis,art]=(atR('ladeplan')||'22:00 06:00 aus').split(' '); return {von,bis,art:art||'aus'}; };
function stPlanFeld(k,v){ ST.plan={...stPlan(),...ST.plan,[k]:v}; if(k==='art') atMalen(); else { const b=$('st-plan-ok'); if(b) b.hidden=false; } }
async function stPlanSpeichern(an){
  const p={...stPlan(),...ST.plan}; if(an!==undefined) p.art=an?(p.art==='aus'?'zeit':p.art):'aus';
  if(p.art!=='aus'&&(!/^\d\d:\d\d$/.test(p.von)||!/^\d\d:\d\d$/.test(p.bis)||p.von===p.bis)){ showToast('Beginn und Ende müssen zwei verschiedene Uhrzeiten sein',true); atMalen(); return; }
  if(await stSenden('ladeplan',p.art==='aus'?'aus':`${p.von} ${p.bis}${p.art==='ziel'?' ziel':''}`,p.art==='aus'?'Das Auto lädt wieder sofort':`Das Auto lädt ab ${p.von} Uhr`)) ST.plan=null; else if(an!==undefined) ST.plan=null;
  atMalen();
}

// ── Fahrten ──────────────────────────────────────────────
async function stFahrtenSchreiben(l){
  const t=l.map(f=>stFeld.map(k=>ST_TEXT.includes(k)?f[k]:+f[k]).join('~')).join(' ');
  if(t) await gvTu('CommandAttr',`${AT} fahrten ${t}`); else await gaOk(`deleteattr ${AT} fahrten`);
  if(t){ await gvTu('CommandDefMod',`${ST_AT} at +*00:01:00 ${ST_PERL}`); await gaOk(`attr ${ST_AT} room System`); }
  if(!t&&await gvDa(ST_AT)) await gaOk('delete '+ST_AT);
  await fhemPost('save'); await atLaden();
}
async function stSichern(f){ try{ await f(); return true; }catch(e){ showToast('Nicht gespeichert: '+e.message,true); await atLaden(); return false; }finally{ atMalen(); } }
function stFahrt(i){ ST.nr=i; ST.fahrt=i<0?{an:1,tage:'12345',zeit:'07:00',temp:21,dauer:10,frost:1,batterie:0,ferien:0,datum:''}:{...stFahrten()[i]}; atMalen(); scrollTo(0,0); }
function stFahrtZu(){ ST.fahrt=null; atMalen(); scrollTo(0,0); }
function stFahrtFeld(k,v){ ST.fahrt[k]=v; if(k!=='zeit') atMalen(); }
function stFahrtArt(einmal){ // das nächste Mal, wenn es diese Uhrzeit gibt
  const f=ST.fahrt; f.datum=einmal?f.datum||(stWann({datum:stTag(),zeit:f.zeit})>Date.now()?stTag():stTag(1)):''; if(!einmal&&!f.tage) f.tage='12345'; atMalen();
}
function stFahrtTag(d){ const t=ST.fahrt.tage; stFahrtFeld('tage',t.includes(d)?t.replace(d,''):t+d); }
async function stFahrtSpeichern(){
  const f=ST.fahrt; if(!/^\d\d:\d\d$/.test(f.zeit)){ showToast('Trag eine Abfahrtszeit ein',true); return; } if(f.datum&&!(stWann(f)>Date.now())){ showToast('Diese Abfahrt liegt schon in der Vergangenheit',true); return; } if(!f.datum&&!f.tage){ showToast('Wähl mindestens einen Tag',true); return; } if(!f.dauer&&!f.batterie){ showToast('Schalte Klima oder Batterieheizung ein',true); return; }
  if(await stSichern(async()=>{ await atLaden(); const l=stFahrten(); if(ST.nr<0) l.push(f); else l[ST.nr]=f; await stFahrtenSchreiben(l); })){ stFahrtZu(); stGleich(f); }
}
// Kurzfristig geplant: Was schon hätte anfangen sollen, jetzt gleich starten
async function stGleich(f){
  if(!f.datum||!f.an) return; const min=Math.floor(stWann(f)/6e4)-Math.floor(Date.now()/6e4);
  if(f.dauer&&min<f.dauer) await stSenden('klima',`${f.temp} ${min>10?f.dauer:10}${f.frost?' frost':''}`,'Klima läuft schon'); if(f.batterie&&min<ST_BATTERIE) await stSenden('batterie','an','Batterie wird geheizt');
}
async function stFahrtLoeschen(){ if(confirm('Diese Fahrt löschen?')&&await stSichern(async()=>{ await atLaden(); await stFahrtenSchreiben(stFahrten().filter((_,i)=>i!==ST.nr)); })) stFahrtZu(); }
function stFahrtAn(i,an){ return stSichern(async()=>{ await atLaden(); const l=stFahrten(); if(!l[i]) return; l[i].an=an?1:0; await stFahrtenSchreiben(l); }); }
const stWas=f=>[f.dauer?f.temp+'°, '+f.dauer+' Min. vorher':'',f.dauer&&f.frost?'enteisen bei Frost':'',f.batterie?'Batterie vorheizen':'',f.ferien&&!f.datum?'nicht in den Ferien':''].filter(Boolean).join(' · ');

function stFahrtHtml(){
  const f=ST.fahrt, zwei=(t,s,k,an,js)=>`<div class="b-zwei"><span><b>${t}</b><small>${s}</small></span>${bSchalter(an,t,js||`stFahrtFeld('${k}',this.checked?1:0)`)}</div>`;
  return bKopf(ST.nr<0?'Neue Fahrt':'Fahrt','',{zurueck:'stFahrtZu()'})+`<div class="b-seite"><div class="b-karte at-form">
      ${bSeg([[0,'Regelmäßig','','stFahrtArt(false)'],[1,'Einmalig','','stFahrtArt(true)']],f.datum?1:0)}
      ${f.datum?`<label class="at-feld">Tag<input type="date" min="${stTag()}" value="${E(f.datum)}" onchange="if(this.value) stFahrtFeld('datum',this.value)"></label>`:''}
      <label class="at-feld">Abfahrt<input type="time" value="${E(f.zeit)}" oninput="stFahrtFeld('zeit',this.value)"></label>
      ${f.datum?'':`<div class="at-feld">Tage<div class="ga-chips st-tage">${ST_TAGE.map(([d,t])=>`<button class="${f.tage.includes(d)?'an':''}" aria-pressed="${f.tage.includes(d)}" onclick="stFahrtTag('${d}')">${t}</button>`).join('')}</div></div>`}</div>
    <div class="b-karte st-liste">${zwei('Innenraum klimatisieren','Heizt oder kühlt, bis du losfährst','dauer',f.dauer>0,"stFahrtFeld('dauer',this.checked?10:0)")}
      ${f.dauer?`<div class="st-temp">${bRund('ti-minus','Kälter',"stFahrtFeld('temp',Math.max(16,ST.fahrt.temp-1))")}<b>${f.temp}°</b>${bRund('ti-plus','Wärmer',"stFahrtFeld('temp',Math.min(28,ST.fahrt.temp+1))",true)}</div>
      ${bSeg([[10,'10 Minuten','',"stFahrtFeld('dauer',10)"],[20,'20 Minuten','',"stFahrtFeld('dauer',20)"]],f.dauer)}
      <p class="ga-text" style="margin:0">Das Auto schaltet die Klimaanlage nach etwa zehn Minuten selbst ab. Bei 20 Minuten schaltet AutoDash sie einmal wieder ein.</p>
      ${zwei('Bei Frost Scheiben enteisen','Ab 3 Grad und kälter','frost',f.frost)}`:''}</div>
    <div class="b-karte st-liste">${zwei('Batterie vorheizen','Eine Stunde vor der Abfahrt. Das Auto lehnt ab, wenn die Batterie warm genug ist.','batterie',f.batterie)}</div>
    ${gvDev('Ferienplaner')&&!f.datum?`<div class="b-karte st-liste">${zwei('In den Ferien aussetzen','Solange der Ferienplaner Ferien oder Verreist meldet','ferien',f.ferien)}</div>`:''}
    <button class="btn-primary" style="width:100%" onclick="stFahrtSpeichern()">Speichern</button>${ST.nr<0?'':'<button class="back-btn" style="margin:12px 0 0;width:100%" onclick="stFahrtLoeschen()">Fahrt löschen</button>'}</div>`;
}
function stHtml(){
  if(!stKann('steuern')) return AU_.umgestellt?`<div class="info-box">${AU_.selbst===false?'Damit AutoDash Klima und Laden steuern kann, führ den Serverbefehl noch einmal aus. Du findest ihn unter „Zugangsdaten ändern“.':'Klima und Laden werden eingerichtet. Das dauert ein bis zwei Minuten.'}</div>`:'';
  const w=ST.sendet, an=stKlimaAn(), bat=atJa('batterieheizung'), laedt=atJa('laedt'), steckt=atJa('stecker')||laedt, F=stFahrten(), p={...stPlan(),...ST.plan}, pAn=p.art!=='aus', g=atZahl('ladegrenze'), aussen=atZahl('aussen');
  const k=(b,i,t,js,x)=>bMini(w===b?'ti-loader-2':i,b==='laden'?'regel':b==='klima'?'heiz':'sensor',t,js,x);
  return `${bUeber('Klima')}<div class="b-karte st-klima"><fieldset ${w?'disabled':''}><div class="st-temp">${bRund('ti-minus','Kälter','stTemp(-1)')}<span><b>${ST.temp}°</b><small>${w?'Wird ans Auto geschickt …':an?(atR('klima')==='front'?'Scheiben werden enteist':'Klima läuft'):[atZahl('kabine')===null?'':'innen '+bGrad(atZahl('kabine')),aussen===null?'':'außen '+bGrad(aussen)].filter(Boolean).join(', ')||'aus'}</small></span>${bRund('ti-plus','Wärmer','stTemp(1)',true)}</div>
    <div class="b-raster ${steckt?'vier':'drei'}">${k('klima','ti-propeller',an?'Klima aus':'Klima an','stKlima()',an)}${k('enteisen','ti-snowflake','Enteisen','stEnteisen()')}${k('batterie','ti-battery-charging',bat?'Batterie heizt':'Batterie heizen','stBatterie()',bat)}${steckt?k('laden',laedt?'ti-plug-off':'ti-plug',laedt?'Laden stoppen':'Jetzt laden','stLaden()',laedt):''}</div></fieldset></div>
    ${bUeber('Geplante Fahrten')}<div class="b-karte st-liste">${F.map((f,i)=>`<div class="b-zwei"><button class="st-zeile" onclick="stFahrt(${i})"><b>${f.datum?`${stDatum(f.datum)}, ${E(f.zeit)}`:`${E(f.zeit)} · ${stTage(f.tage)}`}</b><small>${stWas(f)}</small></button>${bSchalter(f.an,`Fahrt um ${f.zeit}`,`stFahrtAn(${i},this.checked)`)}</div>`).join('')||'<p class="ga-text" style="margin:0">Sag, wann du losfährst. AutoDash heizt oder kühlt das Auto rechtzeitig vor.</p>'}<button class="back-btn st-neu" onclick="stFahrt(-1)">${bIcon('ti-plus')} Fahrt planen</button></div>
    ${bUeber('Laden')}<div class="b-karte st-liste"><fieldset ${w?'disabled':''}><div class="b-zwei"><span><b>Nur zu bestimmten Zeiten laden</b><small>${stPlan().art==='aus'?'Lädt sofort, wenn du ansteckst':`Täglich ab ${E(stPlan().von)} Uhr${stPlan().art==='ziel'?' bis zur Ladegrenze':` bis ${E(stPlan().bis)} Uhr`}`}</small></span>${bSchalter(pAn,'Nur zu bestimmten Zeiten laden','stPlanSpeichern(this.checked)')}</div>
      ${pAn?`<div class="st-zeiten"><label class="at-feld">Von<input type="time" value="${E(p.von)}" oninput="stPlanFeld('von',this.value)"></label><label class="at-feld">Bis<input type="time" value="${E(p.bis)}" oninput="stPlanFeld('bis',this.value)"></label></div>
      ${stKann('ziel')?bSeg([['zeit','Bis zur Uhrzeit','',"stPlanFeld('art','zeit')"],['ziel','Bis zur Ladegrenze','',"stPlanFeld('art','ziel')"]],p.art):''}<button id="st-plan-ok" class="btn-primary" style="width:100%" ${ST.plan?'':'hidden'} onclick="stPlanSpeichern()">Speichern</button>`:''}
      ${stKann('ziel')?`<label class="at-feld">Ladegrenze<select onchange="stSenden('ladegrenze',this.value,'Ladegrenze gespeichert')">${g?'':'<option value="" selected disabled>Wählen</option>'}${[40,50,60,70,80,90,100].map(x=>`<option value="${x}" ${x===g?'selected':''}>${x} %</option>`).join('')}</select></label>`:''}</fieldset></div>`;
}
const stStil=document.createElement('style'); stStil.textContent=`.st-klima fieldset,.st-liste fieldset{border:0;margin:0;padding:0;min-width:0;display:flex;flex-direction:column;gap:16px}.st-liste{display:flex;flex-direction:column;gap:16px}fieldset[disabled] .b-mini,fieldset[disabled] .b-rund{opacity:.55}
.st-temp{display:flex;align-items:center;justify-content:center;gap:22px}.st-temp b{display:block;font-size:32px;font-weight:500;letter-spacing:-.6px;min-width:64px;text-align:center}.st-temp span{text-align:center;flex:1;max-width:190px}.st-temp small{display:block;color:var(--t2);font-size:14px}.st-klima .b-raster.drei{grid-template-columns:repeat(3,minmax(0,1fr))}
.st-zeile{flex:1;min-width:0;border:0;background:none;padding:4px 0;font:inherit;color:inherit;text-align:left;cursor:pointer}.st-zeile b{display:block;font-weight:500}.st-zeile small{display:block;color:var(--t2);font-size:14px;margin-top:2px}.st-neu{margin:0!important;width:100%}.st-zeiten{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.st-zeiten input{min-width:0;padding:0 10px}
.at-feld select{margin-top:6px;height:50px;padding:0 16px;border:1px solid var(--rand);border-radius:16px;background:var(--leise);color:var(--t1);font:400 16px var(--font);width:100%}.st-tage{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin-top:6px}.st-tage button{padding:0;height:42px;min-width:0;justify-content:center}`;
document.head.appendChild(stStil);
Object.assign(window,{ST,stKann,stHtml,stFahrtHtml,stSenden,stKlima,stEnteisen,stBatterie,stLaden,stTemp,stPlanFeld,stPlanSpeichern,stFahrt,stFahrtZu,stFahrtFeld,stFahrtArt,stFahrtTag,stFahrtSpeichern,stFahrtLoeschen,stFahrtAn});

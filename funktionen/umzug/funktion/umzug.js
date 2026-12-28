// Screen-Modul: FHEM auf einen anderen Server umziehen (Werkzeugkasten).
// Die Arbeit machen umzug.py (prüfen, vorbereiten, als Benutzer fhem), wechsel.py (umschalten,
// als root auf dem alten Server) und abschluss.sh (auf dem neuen Server oder dem Proxmox-Wirt).
// Passwörter verschlüsselt der Browser mit einem Einmal-Schlüssel des Servers, so stehen sie weder lesbar
// im Heimnetz noch im FHEM-Log. Gespeichert werden sie nicht.
const UM={geladen:false,st:null,plan:null,pfad:'',tut:false,meldung:'',wechsel:null,ct:0,ip:true,f:{altNutzer:'pi',altPort:'',neu:'',neuNutzer:'root'}};
const umE=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const UM_ORDNER='my $o=Cwd::abs_path(AttrVal("global","modpath","."))."/autodash-umzug";';
const umHex=t=>[...new TextEncoder().encode(t)].map(b=>b.toString(16).padStart(2,'0')).join('');
const umRuf=(was,...mehr)=>`system("python3",pack("H*","${umHex(UM.pfad+'/erweiterungen/umzug/umzug.py')}"),"${was}",$o${mehr.map(x=>`,"${x}"`).join('')});`;
const umPort=()=>+new URL(S.fhemUrl,location.href).port||(location.protocol==='https:'?443:80);
async function umStand(){
  const t=await gaPerl(`{require Cwd;${UM_ORDNER}my @r;for my $n ("status","plan"){my $x="";if(open(my $d,"<","$o/$n")){local $/;$x=<$d>;close($d);}push(@r,unpack("H*",$x));}join("|",@r)}`), [a,b]=t.trim().split('|').map(h=>{ try{ return JSON.parse(new TextDecoder().decode(new Uint8Array((h.match(/../g)||[]).map(x=>parseInt(x,16))))); }catch(e){ return null; } });
  UM.st=a; UM.plan=b; return a;
}
async function umLaden(){
  UM.laedt=true; try{ const o=await upOrdner(); if(o.fehlt) throw new Error('Der Ordner von AutoDash wurde auf dem Server nicht gefunden.'); UM.pfad=o.pfad; await umStand(); try{ const r=await fetch('umzug/fertig.json?t='+Date.now(),{cache:'no-store'}); UM.fertig=r.ok?await r.json():null; }catch(e){ UM.fertig=null; } }catch(e){ UM.meldung=e.message; }
  UM.laedt=false; UM.geladen=true; umMalen(); if(UM_LAEUFT.includes(UM.st?.schritt)&&!UM.wechsel) umWarten();
}
const UM_LAEUFT=['anmelden','neu','container','programme','kopieren'];
const umMalen=()=>{ if(S.screen==='umzug'){ const y=scrollY; renderUmzug(); scrollTo(0,y); } };
// RSA mit Zufallsauffüllung (PKCS#1 v1.5); die Web-Kryptografie des Browsers gibt es nur mit https
function umVerschluesseln(text,nHex){
  const n=BigInt('0x'+nHex), k=nHex.length/2, d=new TextEncoder().encode(text), aus=[], hoch=(b,e,m)=>{ let r=1n; b%=m; while(e){ if(e&1n) r=r*b%m; b=b*b%m; e>>=1n; } return r; };
  for(let i=0;i<d.length;i+=k-11){ const s=d.slice(i,i+k-11), z=new Uint8Array(k); z[1]=2; const fuell=crypto.getRandomValues(new Uint8Array(k-s.length-3)); for(let j=0;j<fuell.length;j++){ while(!fuell[j]) fuell.set(crypto.getRandomValues(new Uint8Array(1)),j); z[2+j]=fuell[j]; } z.set(s,k-s.length);
    aus.push(hoch(BigInt('0x'+[...z].map(b=>b.toString(16).padStart(2,'0')).join('')),65537n,n).toString(16).padStart(k*2,'0')); }
  return aus.join(' ');
}
async function umLauf(f){ if(UM.tut) return; UM.tut=true; UM.meldung=''; if(UM.st) UM.st.text=''; umMalen(); try{ await f(); }catch(e){ UM.meldung=e.message; } UM.tut=false; umMalen(); }
async function umWarten(){ // bis das Programm auf dem Server fertig ist
  if(UM.wartet) return; UM.wartet=true; const seit=Date.now(); let alt='';
  try{ for(;;){ await new Promise(r=>setTimeout(r,1500)); const s=(await umStand().catch(()=>UM.st))?.schritt||''; if(s!==alt){ alt=s; umMalen(); } if(s&&!UM_LAEUFT.includes(s)) break; if(!s&&Date.now()-seit>25e3) throw new Error('Das Programm ist auf dem Server nicht gestartet. Ist dort Python installiert?'); } }
  catch(e){ UM.meldung=e.message; } UM.wartet=false; umMalen();
}
function umPruefen(){
  for(const k of ['altNutzer','altPort','neu','neuNutzer']) UM.f[k]=($('um-'+k)?.value||'').trim(); const pa=$('um-altPw')?.value||'', pn=$('um-neuPw')?.value||'', f=UM.f;
  if(!f.altNutzer||!pa||!f.neu||!f.neuNutzer||!pn){ UM.meldung='Füll alle Felder aus.'; umMalen(); return; } if(f.altPort&&!/^\d{2,5}$/.test(f.altPort)){ UM.meldung='Der Port ist eine Zahl, meistens 22.'; umMalen(); return; }
  return umLauf(async()=>{
    await fhemPost('save'); UM.fertig=null;
    const info=JSON.parse(await gaPerl(`{require Cwd;require Config;my $m=Cwd::abs_path(AttrVal("global","modpath","."));my @g;for my $n (sort keys %defs){my $d=$defs{$n}{DeviceName}||$defs{$n}{DEF}||"";push(@g,"{\\"name\\":\\"$n\\",\\"pfad\\":\\"$1\\"}") if($d=~m,(/dev/[\\w./:+-]+),&&$1!~m,^/dev/null,&&!IsDisabled($n));}
      my @k=grep{$_} ($Config::Config{privlibexp},$Config::Config{archlibexp});my @i;for my $n (sort keys %INC){my $p=$INC{$n}//"";next if($n!~/^[\\w\\/]+\\.pm$/||$p!~m,^/,||index($p,"$m/")==0||grep{index($p,"$_/")==0} @k);push(@i,"{\\"n\\":\\"$n\\",\\"p\\":\\"$p\\"}");}
      "{\\"ordner\\":\\"$m\\",\\"pid\\":$$,\\"geraete\\":[".join(",",@g)."],\\"module\\":[".join(",",@i)."]}"}`));
    const a=await gaPerl(`{require Cwd;${UM_ORDNER}my $f="";if(!-d $o&&!mkdir($o,0700)){$f="FHEM darf den Ordner $o nicht anlegen: $!";}else{chmod(0700,$o);unlink("$o/status","$o/plan","$o/los");}$f}`); if(a) throw new Error(a);
    const n=(await gaPerl(`{require Cwd;${UM_ORDNER}my $x="";my $alt=$SIG{CHLD};{local $SIG{CHLD}="DEFAULT";if(open(my $h,"-|","python3",pack("H*","${umHex(UM.pfad+'/erweiterungen/umzug/umzug.py')}"),"schluessel",$o)){local $/;$x=<$h>//"";close($h);}}$x}`)).trim(); if(!/^[0-9A-F]{512}$/i.test(n)) throw new Error('Auf dem Server fehlt Python oder OpenSSL.');
    const daten=JSON.stringify({alt:{adresse:f.altPort?'127.0.0.1:'+f.altPort:'',nutzer:f.altNutzer,passwort:pa},neu:{adresse:f.neu,nutzer:f.neuNutzer,passwort:pn},fhem:{ordner:info.ordner,pid:info.pid,port:umPort(),geraete:info.geraete}});
    const w=(name,hex)=>`my $m=umask(0077);if(open(my $d,">","$o/${name}")){print $d pack("H*","${hex}");close($d);}umask($m);`;
    await gaPerl(`{require Cwd;${UM_ORDNER}${w('eingabe',umHex(umVerschluesseln(daten,n)))}""}`); await gaPerl(`{require Cwd;${UM_ORDNER}${w('module',umHex(JSON.stringify(info.module)))}${umRuf('pruefen')}""}`); UM.st={schritt:'anmelden'}; umMalen(); await umWarten();
  });
}
function umVorbereiten(){ const ct=UM.plan?.art==='proxmox'?UM.ct:0; if(UM.plan?.art==='proxmox'&&!ct){ UM.meldung='Wähl den Container für FHEM aus.'; umMalen(); return; } return umLauf(async()=>{ await fhemPost('save'); await gaPerl(`{require Cwd;${UM_ORDNER}unlink("$o/status");${umRuf('vorbereiten',ct)}""}`); UM.neuCt=ct==='neu'; UM.st={schritt:UM.neuCt?'container':'programme'}; umMalen(); await umWarten(); }); }
function umAbbrechen(){ if(UM.plan?.angelegt&&!confirm('Umzug abbrechen? Der neu angelegte Container wird dabei wieder gelöscht.')) return; return umLauf(async()=>{ await gaPerl(`{require Cwd;${UM_ORDNER}unlink("$o/status");${umRuf('abbrechen')}""}`); await umWarten(); UM.st=null; UM.plan=null; UM.ct=0; }); }

// ── Umschalten ───────────────────────────────────────────
function umSchalten(){
  const p=UM.plan, mit=p.uebernahme&&UM.ip; if(!confirm(`Jetzt umschalten? Das Haus läuft dann etwa ${umMin(p)} Minuten lang ohne FHEM.${mit?' Der alte Server schaltet sich danach aus.':''}`)) return;
  return umLauf(async()=>{
    await fhemPost('save'); await gaPerl(`{require Cwd;${UM_ORDNER}unlink("$o/status");${umRuf('umschalten',mit?1:0)}""}`);
    UM.wechsel={mit,plan:p,seit:Date.now(),weg:0,neu:mit?`${location.protocol}//${p.alt.ip}:${umPort()}`:`${location.protocol}//${p.ctip}:${umPort()}`}; umUeberwachen();
  });
}
const umMin=p=>Math.max(5,Math.ceil((p.dauer||60)/60*1.5)+4);
const umErreichbar=async(u,o)=>{ const c=new AbortController(), t=setTimeout(()=>c.abort(),4000); try{ return await fetch(u,{cache:'no-store',signal:c.signal,...o}); }catch(e){ return null; }finally{ clearTimeout(t); } };
const UM_AUS_MS=240e3, UM_PHASE={anhalten:'FHEM wird angehalten.',kopieren:'Der letzte Stand wird übertragen.',vergleichen:'Beide Kopien werden Datei für Datei verglichen. Das kann einige Minuten dauern.',tauschen:'Der neue Server übernimmt die Daten.',ausschalten:'Alles ist übertragen. Der alte Server schaltet sich aus.',uebergeben:'Alles ist übertragen. Der neue Server startet FHEM.'};
async function umUeberwachen(){
  const w=UM.wechsel, pfad=new URL('.',document.baseURI).pathname;
  while(UM.wechsel===w){
    await new Promise(r=>setTimeout(r,4000)); if(document.hidden) continue; const r=await umErreichbar('erweiterungen/umzug/fertig.json?t='+Date.now());
    const j=r?.ok?await r.json().catch(()=>null):null; // fehlt die Datei noch, antwortet FHEM trotzdem mit 200 und Text
    if(j?.schritt){ // FHEM steht, an seiner Stelle antwortet wechsel.py
      if(!w.weg) w.weg=Date.now(); if(w.phase!==j.schritt){ w.phase=j.schritt; w.phaseSeit=Date.now(); umMalen(); } }
    if(w.phase==='ausschalten'&&!w.haengt&&Date.now()-w.phaseSeit>UM_AUS_MS){ w.haengt=true; umMalen(); }
    if(j?.schritt) continue;
    if(j?.zeit&&w.weg){ w.da=location.origin; w.fertig=j; umMalen(); return; }
    if(!r){ if(!w.weg){ w.weg=Date.now(); umMalen(); } }
    else{ // FHEM antwortet noch oder wieder hier: hat es nicht geklappt?
      try{ await fetchCsrfToken(); const s=await umStand(); if(s?.schritt==='fehler'){ UM.wechsel=null; UM.meldung=s.text; umMalen(); return; } }catch(e){} }
    if(w.weg&&Date.now()-w.weg>20e3&&w.neu!==location.origin&&await umErreichbar(w.neu+pfad,{mode:'no-cors'})){ w.da=w.neu; umMalen(); return; }
  }
}
function umHin(){ const w=UM.wechsel; if(w.da===location.origin) location.reload(); else location.href=w.da+new URL('.',document.baseURI).pathname; }

// ── Seite ────────────────────────────────────────────────
const umFeld=(id,l,wert,mehr='')=>`<label class="um-feld">${l}<input id="um-${id}" value="${umE(wert)}" autocomplete="off" autocapitalize="none" spellcheck="false" ${mehr}></label>`;
const umSticks=(p,nur)=>(p.alt.sticks||[]).filter((s,i,a)=>a.findIndex(x=>x.pfad===s.pfad)===i&&(!nur||nur.includes(s.pfad)));
const umStickName=s=>`<b>${umE(s.name)}</b><small>${umE(s.pfad.split('/').pop().replace(/^usb-/,'').replace(/-if\d.*$/,'').replace(/_/g,' '))}</small>`;
function umFormular(){
  const f=UM.f;
  return `<div class="b-karte um-form"><p class="ga-text" style="margin:0">AutoDash packt FHEM mit allem ein, was dazugehört: Geräte, Regeln, Verläufe, AutoDash selbst und die Zählerstände der Somfy-Rollläden. Auf dem neuen Server installiert es, was FHEM braucht. Umgeschaltet wird erst, wenn du es sagst.</p></div>
  ${bUeber('Alter Server')}<div class="b-karte um-form"><p class="ga-text" style="margin:0">Der Server, auf dem FHEM jetzt läuft. AutoDash braucht hier die Anmeldung, um FHEM am Ende anzuhalten.</p>${umFeld('altNutzer','Benutzer',f.altNutzer)}${umFeld('altPw','Passwort','','type="password"')}<details class="um-mehr" ${f.altPort?'open':''}><summary>SSH läuft auf einem anderen Port</summary>${umFeld('altPort','Port',f.altPort,'inputmode="numeric" placeholder="22"')}</details></div>
  ${bUeber('Neuer Server')}<div class="b-karte um-form"><p class="ga-text" style="margin:0">Er darf noch leer sein, AutoDash installiert alles Nötige. Es genügt, dass er per SSH erreichbar ist und Debian, Ubuntu oder Raspberry Pi OS hat. Bei <b>Proxmox</b> meldest du dich am Proxmox-Server selbst an, AutoDash legt dann auf Wunsch auch den Container an.</p>${umFeld('neu','IP-Adresse',f.neu,'inputmode="url" placeholder="192.168.178.10"')}${umFeld('neuNutzer','Benutzer',f.neuNutzer)}${umFeld('neuPw','Passwort','','type="password" onkeydown="if(event.key===\'Enter\') umPruefen()"')}</div>
  <p class="ga-text">Die Passwörter werden verschlüsselt übertragen und nicht gespeichert. Für den Umzug richtet AutoDash einen eigenen Schlüssel ein und löscht ihn am Ende wieder.</p>
  <button class="btn-primary" style="width:100%" ${UM.tut?'disabled':''} onclick="umPruefen()">Verbindung prüfen</button>`;
}
function umSchritteHtml(s){
  const L=UM.plan&&['container','programme','kopieren'].includes(s)?[...(s==='container'||UM.neuCt||UM.plan.angelegt?[['container','Container mit Debian 13 anlegen']]:[]),['programme','Programme installieren, das dauert ein paar Minuten'],['kopieren','Probekopie von FHEM übertragen']]:[['anmelden','Am alten Server anmelden'],['neu','Am neuen Server anmelden']], n=L.findIndex(x=>x[0]===s);
  return `<div class="b-karte" role="status"><b>${n<0?'Einen Moment':L.length&&L[L.length-1][0]==='kopieren'?'Der neue Server wird vorbereitet':'Verbindung wird geprüft'}</b><ol class="um-lauf">${L.map(([k,t],i)=>`<li class="${i<n?'fertig':i===n?'jetzt':''}">${bIcon(i<n?'ti-check':i===n?'ti-loader-2':'ti-circle')}${t}</li>`).join('')}</ol>${L.length&&L[L.length-1][0]==='kopieren'?'<p class="ga-text" style="margin:12px 0 0">FHEM läuft dabei ganz normal weiter. Du kannst die Seite auch verlassen.</p>':''}</div>`;
}
function umContainer(p){
  if(!UM.ct){ const l=p.container.filter(c=>/fhem|auto|smart|haus/i.test(c.name)); UM.ct=p.ct||(l.length===1?l[0].id:p.container.length?0:'neu'); }
  return `${p.art==='proxmox'?`${bUeber('In welchen Container soll FHEM?')}<div class="b-karte b-liste" role="radiogroup">${p.container.map(c=>`<label class="b-zeile"><span class="b-haupt"><span><b>${umE(c.name)}</b><small>Nummer ${c.id}, ${c.laeuft?'läuft':'aus, wird gestartet'}</small></span></span><input type="radio" name="um-ct" ${UM.ct===c.id?'checked':''} onchange="UM.ct=${c.id}" aria-label="${umE(c.name)}"></label>`).join('')}<label class="b-zeile"><span class="b-haupt"><span><b>Neuen Container anlegen</b><small>Mit Debian 13, 2 Kernen und 1 GB Arbeitsspeicher</small></span></span><input type="radio" name="um-ct" ${UM.ct==='neu'?'checked':''} onchange="UM.ct='neu'" aria-label="Neuen Container anlegen"></label></div>`:`<div class="b-karte"><b>Angemeldet auf ${umE(p.name)}</b></div>`}
    <p class="ga-text">AutoDash installiert dort die nötigen Programme und überträgt eine Probekopie. FHEM läuft hier solange weiter. Gibt es dort schon ein FHEM, bleibt es als Sicherung daneben liegen.</p>
    <button class="btn-primary" style="width:100%" ${UM.tut?'disabled':''} onclick="umVorbereiten()">Vorbereiten</button><button class="back-btn" ${UM.tut?'disabled':''} onclick="umAbbrechen()">Abbrechen</button>`;
}
function umBereit(p){
  const s=umSticks(p), mit=p.uebernahme&&UM.ip, H=[...(p.module?.length?[`Diese Perl-Module fehlen auf dem neuen Server: ${p.module.join(', ')}. Geräte, die sie brauchen, laufen dort vielleicht nicht.`]:[]),...(p.hinweise||[])], ab=(p.alt.fehlt||[]).filter((x,i,a)=>a.findIndex(y=>y.pfad===x.pfad)===i);
  if(ab.length) H.push(`Schon jetzt nicht angesteckt: ${ab.map(x=>x.name).join(', ')}.`); if(!mit&&p.alt.ip) H.push(`Der neue Server hat eine andere Adresse. Alles, was sich selbst bei FHEM meldet (etwa Shellys über MQTT), musst du von ${p.alt.ip} auf ${p.ctip} umstellen.`);
  return `<div class="b-karte um-form"><b>Alles vorbereitet</b><p class="ga-text" style="margin:0">Die Probekopie liegt auf ${p.art==='proxmox'?'dem Container '+umE(p.container.find(c=>c.id===p.ct)?.name):umE(p.name)} (${umE(p.system)}). Sie hat ${p.dauer<90?'gut eine Minute':Math.round(p.dauer/60)+' Minuten'} gedauert. FHEM läuft weiter hier.</p></div>
    ${H.length?`${bUeber('Das solltest du wissen')}<div class="b-karte"><ul class="um-hin">${H.map(h=>`<li>${umE(h)}</li>`).join('')}</ul></div>`:''}
    ${bUeber('Beim Umschalten')}<div class="b-karte um-form">${p.uebernahme?`<div class="b-zwei"><span><b>Adresse ${umE(p.alt.ip)} übernehmen</b><small>Dann finden alle Geräte den neuen Server von selbst. Der alte schaltet sich dafür aus.</small></span>${bSchalter(UM.ip,'Adresse übernehmen','UM.ip=this.checked;umMalen()')}</div>`:''}
      <ol class="um-nr"><li>AutoDash hält FHEM hier an und überträgt den letzten Stand.</li>${mit?'<li>Der alte Server schaltet sich aus.</li>':''}${s.length?`<li>Du steckst ${s.length===1?'den Funkstick':s.length+' Funksticks'} um.</li>`:''}<li>FHEM startet auf dem neuen Server.</li></ol>
      <p class="ga-text" style="margin:0">Rechne mit etwa ${umMin(p)} Minuten ohne FHEM. Geht beim Übertragen etwas schief, startet das alte FHEM von selbst wieder.</p></div>
    <button class="btn-primary" style="width:100%" ${UM.tut?'disabled':''} onclick="umSchalten()">${UM.tut?'Wird gestartet …':'Jetzt umschalten'}</button><button class="back-btn" ${UM.tut?'disabled':''} onclick="umVorbereiten()">Probekopie erneuern</button><button class="back-btn" ${UM.tut?'disabled':''} onclick="umAbbrechen()">Umzug abbrechen</button>`;
}
function umWechselHtml(p){
  const w=UM.wechsel; p=w.plan; const s=umSticks(p); if(w.da) return `<div class="b-karte um-form"><b>FHEM läuft auf dem neuen Server</b><p class="ga-text" style="margin:0">${w.fertig?.fehlt?.length?`Es fehlen noch Funksticks (${umSticks(p,w.fertig.fehlt).map(x=>umE(x.name)).join(', ')}). Steck sie in den neuen Server, AutoDash bindet sie von selbst ein.`:'Der Umzug ist fertig.'}${w.da!==location.origin?` Die neue Adresse ist ${umE(w.da)}.`:''}</p><button class="btn-primary" style="width:100%" onclick="umHin()">Öffnen</button></div>`;
  return `<div class="b-karte um-form" role="status"><b>${w.weg?'FHEM ist angehalten':'FHEM wird angehalten'}</b>${UM_PHASE[w.phase]?`<p style="margin:0">${UM_PHASE[w.phase]}</p>`:''}<p class="ga-text" style="margin:0">Lass diese Seite offen. Sie merkt von selbst, wenn der neue Server übernimmt.</p>${w.haengt?'<div class="info-box warn" role="alert"><span><b>Ist der alte Server noch an?</b> Dann zieh jetzt seinen Netzstecker. Alles ist übertragen und geprüft, der neue Server wartet nur noch auf die Adresse.</span></div>':''}
    <ol class="um-nr"><li>${w.mit?'Warte, bis der alte Server aus ist. Beim Raspberry Pi leuchtet dann nur noch die rote Lampe.':`Warte etwa ${Math.ceil((p.dauer||60)/60)+2} Minuten, solange überträgt AutoDash den letzten Stand.`}</li>
      ${s.length?`<li>Steck ${s.length===1?'diesen Funkstick':'diese Funksticks'} in den neuen Server:<div class="um-sticks">${s.map(x=>`<span>${bIcon('ti-usb')}<span>${umStickName(x)}</span></span>`).join('')}</div></li>`:''}<li>Warte, bis hier „FHEM läuft“ steht.</li></ol></div>
    <p class="ga-text">Steckst du die Sticks nicht innerhalb von fünf Minuten um, startet FHEM schon ohne Funk und nimmt sie später dazu. Schalte den alten Server nicht wieder ein: Zwei FHEM gleichzeitig bringen die Rollläden durcheinander.</p>`;
}
function renderUmzug(){
  if(!UM.geladen&&!UM.laedt){ umLaden(); } const s=UM.st?.schritt||'', p=UM.plan;
  if(s==='fehler'&&!UM.meldung&&!UM.tut) UM.meldung=UM.st.text; const fern=!!UM.fertig&&!UM.wechsel&&!s;
  app.innerHTML=bKopf('Umzug','FHEM auf einen neuen Server',{zurueck:"goScreen('admin')"})+`<div class="b-seite um">
    ${UM.meldung?`<div class="info-box warn" role="alert">${umE(UM.meldung)}</div>`:''}
    ${!UM.geladen?'<p class="ga-text">Wird geladen …</p>':UM.wechsel?umWechselHtml(p):UM.wartet||UM_LAEUFT.includes(s)?umSchritteHtml(s):s==='bereit'||s==='fehler'&&UM.st.bei==='umschalten'&&p?.system?umBereit(p):s==='angemeldet'||s==='fehler'&&UM.st.bei==='vorbereiten'&&p?umContainer(p):`${fern?`<div class="b-karte um-form"><b>Umgezogen am ${new Date(UM.fertig.zeit*1000).toLocaleDateString('de-DE')}</b><p class="ga-text" style="margin:0">${UM.fertig.fehlt?.length?'Diese Sticks fehlen noch: '+UM.fertig.fehlt.map(x=>umE(x.split('/').pop())).join(', ')+'.':'Alle Funksticks sind da.'} Der alte Server startet FHEM nicht mehr von selbst.</p></div>`:''}${umFormular()}`}</div>`;
}
const umStil=document.createElement('style'); umStil.textContent=`.um-form{display:flex;flex-direction:column;gap:14px}.um-feld{display:block;font-size:14px;color:var(--t2)}.um-feld input{display:block;width:100%;height:50px;margin-top:6px;padding:0 16px;border:1px solid var(--rand);border-radius:16px;background:var(--leise);color:var(--t1);font:400 16px var(--font);box-sizing:border-box}.um-mehr summary{color:var(--prim);cursor:pointer;font-size:15px;padding:2px 0 8px}
.um-lauf{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:12px}.um-lauf li{display:flex;gap:12px;align-items:center;color:var(--t2)}.um-lauf li i{font-size:22px;flex:none}.um-lauf .jetzt{color:var(--t1);font-weight:500}.um-lauf .fertig i{color:var(--prim)}.um-lauf .jetzt i{animation:um-dreh 1.2s linear infinite}@keyframes um-dreh{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.um-lauf .jetzt i{animation:none}}
.um-nr,.um-hin{margin:0;padding-left:22px;font-size:16px;line-height:1.45}.um-nr li+li,.um-hin li+li{margin-top:10px}.um-sticks{display:grid;gap:10px;margin:12px 0 4px}.um-sticks>span{display:flex;gap:12px;align-items:center}.um-sticks i{font-size:22px;color:var(--prim)}.um-sticks b,.um-sticks small{display:block}.um-sticks b{font-weight:500}.um-sticks small{font-size:14px;color:var(--t2);overflow-wrap:anywhere}.um>.btn-primary{margin-top:6px}`;
document.head.appendChild(umStil);
FHEM.registerScreen({id:'umzug',render:renderUmzug,menu:{where:'admin',icon:'ti-server-bolt',label:'Umzug',sub:'FHEM auf einen neuen Server übertragen'}});
[renderUmzug,umPruefen,umVorbereiten,umAbbrechen,umSchalten,umHin,umMalen].forEach(f=>{ window[f.name]=f; }); window.UM=UM;
FHEM.registerFunktion('umzug',{});

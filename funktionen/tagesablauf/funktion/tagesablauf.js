// Funktion: Heizen nach Tagesablauf. Statt fester Absenkzeiten am Tag gibt es nur noch Aufstehen und
// Schlafen. Dazwischen gilt durchgehend die Wunschtemperatur; abgesenkt wird tagsüber allein durch die
// Funktion "Heizung bei Abwesenheit". "Heizung lernen" sorgt dafür, dass es zum Aufstehen schon warm ist.
//
// Hier läuft kein eigener Takt: Aus den Zeiten entsteht ein gewöhnlicher Heizplan, der im Ventil bzw. im
// WeekdayTimer steht. So heizt das Haus auch dann richtig, wenn der Server steht, und der Ferienplaner
// arbeitet weiter wie bisher.
//
// FHEM:  Tagesablauf   Attribute: zeiten  "Mo–Fr,Sa,So,Ferien", je "06:00-22:30"; Ferien "-" = unverändert
//                                 raeume  "Gerät~an~Tag~Nacht~eigene Zeiten …", eigene mit "+" oder "-"
//        je Wochenprofil   Profil "Tagesablauf", Sicherungen "Vorher.<Ziel>" und "VorherFerien.<Ziel>"
const TA='Tagesablauf', TA_VERSION='1', TX=escapeHtml, TA_TAGE=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], TA_ART=['Montag bis Freitag','Samstag','Sonntag','Ferien'], TA_VORGABE=['06:30-22:30','08:00-23:00','08:00-22:30','08:00-23:00'];
const TAS={raum:'',neu:null,laden:'',fehler:'',alt:{},ok:''};
const taDev=()=>geraetZu(TA), taDa=()=>!!taDev();
const taZeit=x=>/^\d\d:\d\d-\d\d:\d\d$/.test(x||'');
const taLesen=()=>{ const A=taDev()?.Attributes||{}, z=(A.zeiten||'').split(',');
  return {zeiten:TA_VORGABE.map((v,i)=>taZeit(z[i])?z[i]:i===3&&z[i]==='-'?'-':v),raeume:(A.raeume||'').split(' ').filter(Boolean).map(x=>{ const [g,an,tag,nacht,e]=x.split('~'), l=(e||'-').split('+'); return {g,an:an==='1',tag:+tag,nacht:+nacht,eigen:l.length===4?l:null}; })}; };
const taText=r=>r.map(x=>[x.g,x.an?1:0,x.tag.toFixed(1),x.nacht.toFixed(1),x.eigen?x.eigen.join('+'):'-'].join('~')).join(' ');
const taStand=()=>TAS.neu||taLesen(), taGeaendert=()=>!!TAS.neu&&JSON.stringify(TAS.neu)!==JSON.stringify(taLesen());
// Vor dem ersten Ändern eine Arbeitskopie; gespeichert wird erst auf Knopfdruck, der Funk ist langsam
const taTun=f=>{ TAS.neu??=taLesen(); TAS.ok=''; f(TAS.neu); if(!taGeaendert()) TAS.neu=null; taNeu(); };
const taNeu=()=>{ if(S.screen==='tagesablauf'){ const y=scrollY; renderTagesablauf(); scrollTo(0,y); } };
const taMin=t=>{ const [h,m]=t.split(':'); return +h*60+ +m; };
const taUhr=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
const taName=g=>{ const r=S.rooms.find(r=>r.deviceIds.includes(g)); return r&&r.deviceIds.filter(x=>taKann(x)).length===1?r.name:nameVon(g); };

// ── Heizpläne ────────────────────────────────────────────
// Welche Thermostate können einen Heizplan annehmen, und wohin geht er?
function taKann(g){ const d=geraetZu(g), R=d?.Readings||{}; return !!d&&(d.Internals.TYPE==='MAX'&&!!R.desiredTemperature||R.SOLL!==undefined); }
function taAlle(){ return [...new Set(dashListen().heizung.map(id=>isSensorDupId(id)?realNameFromDupId(id):id))].filter(taKann); }
async function taZiel(g,anlegen){
  const max=geraetZu(g)?.Internals.TYPE==='MAX', kurz=g.replace(/^(thv|ventil)\.?/i,'')||g; let wp=weekprofileFor(g), ziel=g;
  if(!max){ const t=weekdayTimerFor(g), m=/weekprofile:([^\s:]+)/.exec(geraetZu(t)?.Internals.DEF||''); ziel=t||''; if(m) wp=m[1]; else if(t) throw new Error(`Der Zeitplan ${t} kennt kein Wochenprofil`); }
  if((!wp||!ziel)&&!anlegen) return null;
  const frei=async n=>{ let x=n, i=2; while(await gvDa(x)) x=n+'.'+i++; return x; };
  if(!wp){ wp=await frei('Wochenprofil.'+kurz); await gaOk(`define ${wp} weekprofile${max?' '+g:''}`); await gaOk(`attr ${wp} room Heizung`); (S.weekprofileMap??={})[g]=wp; }
  if(!ziel){ ziel=await frei('WDT.'+kurz); await gvTu('CommandDefine',`${ziel} WeekdayTimer ${g} weekprofile:${wp} {fhem("setreading $NAME SOLL $EVENT")}`); await gaOk(`attr ${ziel} room Heizung`); await gaOk(`attr ${ziel} switchInThePast 1`); (S.weekdayTimerMap??={})[g]=ziel; }
  await gaNachladen([wp,ziel]); return {g,wp,ziel,max};
}
const taPlanOk=p=>p&&TA_TAGE.every(t=>p[t]?.time?.length&&p[t].time.length===p[t].temp?.length);
async function taProfil(wp,p){ try{ const j=JSON.parse(await gaPerl(`{CommandGet(undef,"${wp} profile_data ${p} -1")//""}`)); return taPlanOk(j)?j:null; }catch{ return null; } }
// Der Ferienplaner schaltet nachts allein um, sein Stand muss vor jedem Schreiben frisch sein
const taFrisch=async()=>{ if(geraetZu('Ferienplaner')) await gaNachladen(['Ferienplaner']); };
// Der Plan, der gerade gilt: rund um die Ferien aus der Sicherung des Ferienplaners
async function taJetzt(z){
  await taFrisch();
  const N=FHEM.run('geraet.ferien',z.g,'thermostat')?.normal; if(N){ const p=await taProfil(N.wp,N.profil); if(p) return p; }
  let j=''; try{ j=await gaPerl(z.max?`{my $x=weekprofile_readDevProfile("${z.ziel}","MAX","${z.wp}");ref($x) eq "HASH"?JSON->new->encode($x):""}`:`{my ($e)=values(%{$defs{"${z.ziel}"}{weekprofiles}//{}});$e->{PROFILE_JSON}//""}`); const p=JSON.parse(j); return taPlanOk(p)?p:null; }catch{ return null; }
}
// Woche aus [Mo–Fr, Sa, So]; Schlafen nach Mitternacht zählt zum Vortag
function taWoche(zeiten,tag,nacht,max){
  const Z=TA_TAGE.map((_,i)=>zeiten[i<5?0:i-4].split('-').map(taMin)), o={};
  TA_TAGE.forEach((t,i)=>{
    const [auf,ab]=Z[i], [vauf,vab]=Z[(i+6)%7], l=[]; if(vab<=vauf&&vab>0) l.push([Math.min(vab,auf),tag]);
    if(auf>0) l.push([auf,nacht]); if(ab>auf){ l.push([ab,tag]); l.push([1440,nacht]); }else l.push([1440,tag]);
    const k=[]; for(const [e,g] of l){ const v=k[k.length-1]; if(v&&(v[1]===g||e<=v[0])) v[0]=Math.max(v[0],e); else k.push([e,g]); }
    if(max&&(k.length<2||k[k.length-2][0]<1435)) k.splice(-1,1,[1435,k[k.length-1][1]],[1440,k[k.length-1][1]]); // siehe https://wiki.fhem.de/wiki/MAX
    o[t]={time:k.map(x=>x[0]===1440?'24:00':taUhr(x[0])),temp:k.map(x=>x[1].toFixed(1))};
  }); return o;
}
const taBild=p=>{ const d=p[TA_TAGE[(new Date().getDay()+6)%7]]; return bStufen(d.time.map((t,i)=>[i?bStd(d.time[i-1]):0,parseFloat(d.temp[i])]).filter((x,i,a)=>x[0]<23.9&&(!i||a[i-1][1]!==x[1]))); };
const taSetzenProfil=(wp,p,j)=>gvTu('CommandSet',`${wp} profile_data ${p} ${JSON.stringify(j)}`);
async function taPlanJetzt(z){ // MAX folgt einem neuen Plan erst ab der nächsten Schaltzeit
  if(!z.max) return; await gaNachladen([z.g]); const st=S.deviceStates[z.g]||{}; if(st.mode!=='auto'||FHEM.run('heizung.abgesenkt',z.g)||FHEM.run('heizung.komfort',z.g)) return;
  return p=>{ const d=p[TA_TAGE[(new Date().getDay()+6)%7]], j=bJetzt()*60, i=d.time.findIndex(t=>taMin(t)>j); return gaOk(`set ${z.g} desiredTemperature auto ${Number(d.temp[i<0?d.temp.length-1:i]).toFixed(1)}`); };
}
// Wartet noch ein älterer Plan auf den Funk, käme er nach dem neuen an: vorher aus der Schlange nehmen
const taFunkLeeren=t=>gaPerl(`{my $q=$defs{"${t}"}{IODev};$q=ref($q) eq "HASH"?$q->{sendQueue}:undef;if(ref($q) eq "ARRAY"){@{$q}=grep{$_->{sent}||($_->{dst}//"") ne ($defs{"${t}"}{addr}//"-")||($_->{cmd}//"") ne "ConfigWeekProfile"}@{$q};}""}`);
// Plan dorthin schreiben, wo er gilt. Gibt die Profile zurück, von denen der Ferienplaner wissen muss
async function taSchreiben(z,plan,ferien){
  await taFrisch();
  const F=FHEM.run('geraet.ferien',z.g,'thermostat'), melden=[];
  if(F?.normal){ await taSetzenProfil(F.normal.wp,F.normal.profil,plan); melden.push(F.normal.profil); }
  else{ await taSetzenProfil(z.wp,TA,plan); if(z.max) await taFunkLeeren(z.ziel); await gvTu('CommandSet',`${z.wp} send_to_device ${TA} ${z.ziel}`); const f=await taPlanJetzt(z); if(f) await f(plan); }
  if(ferien&&F?.verreist){ await taSetzenProfil(z.wp,'Ferien',ferien); melden.push('Ferien'); }
  return melden;
}
async function taUmstellen(r,zeiten){
  const z=await taZiel(r.g,true), sich='Vorher.'+z.ziel, l=r.eigen||zeiten;
  if(!await taProfil(z.wp,sich)){ const alt=await taJetzt(z); if(alt) await taSetzenProfil(z.wp,sich,alt); else if(z.max) throw new Error(`Der jetzige Heizplan von „${taName(r.g)}“ ist nicht lesbar, deshalb bleibt dort alles, wie es ist`); }
  if(FHEM.run('geraet.ferien',r.g,'thermostat')?.verreist&&!await taProfil(z.wp,'VorherFerien.'+z.ziel)){ const f=await taProfil(z.wp,'Ferien'); if(f) await taSetzenProfil(z.wp,'VorherFerien.'+z.ziel,f); }
  const fe=l[3]!=='-'?taWoche([l[3],l[3],l[3]],r.tag,r.nacht,z.max):null;
  return taSchreiben(z,taWoche(l,r.tag,r.nacht,z.max),fe);
}
async function taZurueck(r){
  const z=await taZiel(r.g); if(!z) return []; const alt=await taProfil(z.wp,'Vorher.'+z.ziel), fe=await taProfil(z.wp,'VorherFerien.'+z.ziel);
  if(!alt) return []; const m=await taSchreiben(z,alt,fe);
  for(const p of ['Vorher.','VorherFerien.']) if(await taProfil(z.wp,p+z.ziel)) await gvTu('CommandSet',`${z.wp} remove_profile ${p+z.ziel}`);
  return m;
}
async function taMelden(l){ for(const p of new Set(l)) await FHEM.run('wochenplan.gespeichert',p); GP.plan={}; await gaNachladen([TA,...taLesen().raeume.map(r=>r.g)]).catch(()=>{}); }

// ── Speichern ────────────────────────────────────────────
async function taLauf(text,f){ if(TAS.laden) return; TAS.laden=text; TAS.fehler=''; TAS.ok=''; taNeu(); try{ await f(); }catch(e){ TAS.fehler=e.message; } TAS.laden=''; taNeu(); if(TAS.fehler||TAS.ok) scrollTo(0,0); }
// Vorgaben aus den bisherigen Plänen: erster Sprung nach oben und letzter nach unten
async function taVorschlag(){
  const R=[], A=[[],[],[]], B=[[],[],[]], med=l=>l.sort((a,b)=>a-b)[l.length>>1];
  for(const g of taAlle()){
    const z=await taZiel(g).catch(()=>null), p=z&&await taJetzt(z); let tag=21, nacht=17;
    if(p){
      const T=TA_TAGE.flatMap(t=>p[t].temp.map(Number)); tag=Math.min(28,Math.max(...T)); nacht=Math.max(5,Math.min(...T));
      if(tag-nacht>=.5) TA_TAGE.forEach((t,i)=>{ const k=i<5?0:i-4, d=p[t], b=d.time.map((_,j)=>j?taMin(d.time[j-1]):0), v=d.temp.map(Number), auf=v.findIndex((x,j)=>j&&x>v[j-1]+.4), ab=v.findLastIndex((x,j)=>j&&x<v[j-1]-.4); if(auf>0&&b[auf]>=240&&b[auf]<=660) A[k].push(b[auf]); if(ab>0&&b[ab]>=1140) B[k].push(b[ab]); });
    }
    R.push({g,an:false,tag:Math.round(tag*2)/2,nacht:Math.round(nacht*2)/2,eigen:null});
  }
  const zeit=k=>{ const [a,b]=TA_VORGABE[k].split('-'), r=m=>taUhr(Math.round(m/5)*5); return `${A[k].length?r(med(A[k])):a}-${B[k].length?r(Math.min(1435,med(B[k]))):b}`; };
  return {zeiten:[zeit(0),zeit(1),zeit(2),FHEM.run('geraet.ferien',R[0]?.g,'thermostat')?zeit(2):'-'],raeume:R};
}
const taEinrichten=()=>taLauf('Wird eingerichtet …',async()=>{
  const v=await taVorschlag(); if(!v.raeume.length) throw new Error('Kein Thermostat gefunden, dessen Heizplan AutoDash ändern kann');
  if(!await gvDa(TA)) await gaOk(`define ${TA} dummy`);
  await gaOk(`attr ${TA} userattr zeiten raeume ablaufVersion`); await gaOk(`attr ${TA} alias Heizen nach Tagesablauf`); await gaOk(`attr ${TA} room System`); await gaOk(`attr ${TA} ablaufVersion ${TA_VERSION}`);
  await gvTu('CommandAttr',`${TA} zeiten ${v.zeiten.join(',')}`); await gvTu('CommandAttr',`${TA} raeume ${taText(v.raeume)}`); await fhemPost('save'); await gaNachladen([TA]);
});
const taSpeichern=()=>taLauf('Heizpläne werden geschrieben …',async()=>{
  const alt=taLesen(), neu=TAS.neu||alt, gleich=JSON.stringify(alt.zeiten)===JSON.stringify(neu.zeiten), melden=[], fehl=[], frisch=[]; let n=0;
  for(const r of neu.raeume){
    const a=alt.raeume.find(x=>x.g===r.g), anders=JSON.stringify(a)!==JSON.stringify(r)||!gleich&&!r.eigen; if(!anders||!r.an&&!a?.an) continue;
    TAS.laden=`${taName(r.g)} …`; taNeu();
    try{ melden.push(...(r.an?await taUmstellen(r,neu.zeiten):await taZurueck(r))); n++; if(r.an&&!a?.an) frisch.push(r.g); }catch(e){ fehl.push(e.message); if(a) Object.assign(r,a); else r.an=false; }
  }
  await gvTu('CommandAttr',`${TA} zeiten ${neu.zeiten.join(',')}`); await gvTu('CommandAttr',`${TA} raeume ${taText(neu.raeume)}`); await gaNachladen([TA]); await saveConfig(); await taMelden(melden);
  // Ohne Absenkung bei Abwesenheit würde ein Raum tagsüber immer durchheizen
  if(geraetZu('Heizabsenkung')&&window.haRaeume) for(const g of frisch) if(!haRaeume().some(x=>x.g===g)) await haMit(g,true);
  await fhemPost('save'); TAS.neu=null;
  if(fehl.length) throw new Error(fehl.join('. ')); TAS.ok=n?`Gespeichert. ${neu.raeume.some(r=>geraetZu(r.g)?.Internals.TYPE==='MAX')?'Bis alle Ventile den neuen Plan haben, kann es eine Stunde dauern.':'Der neue Plan gilt sofort.'}`:'Gespeichert.';
});

// ── Seite ────────────────────────────────────────────────
function taZeitZeile(t,i,x,js){
  const [a,b]=x==='-'?['','']:x.split('-');
  return `<div class="ta-zeile"><b>${t}</b><div><label><small>Aufstehen</small><input type="time" step="300" value="${a}" aria-label="${t}, Aufstehen" onchange="${js}(${i},0,this.value)"></label><label><small>Schlafen</small><input type="time" step="300" value="${b}" aria-label="${t}, Schlafen" onchange="${js}(${i},1,this.value)"></label></div></div>`;
}
function taUm(l,i,k,v){ if(!/^\d\d:\d\d$/.test(v)) return i===3&&!v?void(l[3]='-'):undefined; const p=(l[i]==='-'?TA_VORGABE[i]:l[i]).split('-'); p[k]=taUhr(Math.min(1435,Math.round(taMin(v)/5)*5)); if(p[0]!==p[1]) l[i]=p.join('-'); }
const taHausZeit=(i,k,v)=>taTun(s=>taUm(s.zeiten,i,k,v)), taRaumZeit=(i,k,v)=>taTun(s=>taUm(s.raeume.find(r=>r.g===TAS.raum).eigen,i,k,v));
const taRaum=f=>taTun(s=>f(s.raeume.find(r=>r.g===TAS.raum),s));
const taRaumAn=(g,an)=>taTun(s=>{ let r=s.raeume.find(x=>x.g===g); if(!r) s.raeume.push(r={g,an,tag:21,nacht:17,eigen:null}); r.an=an; });
const taFerien=()=>!!geraetZu('Ferienplaner')&&taAlle().some(g=>FHEM.run('geraet.ferien',g,'thermostat')?.verreist);
const taKnopf=()=>taGeaendert()?`<div class="ta-speichern"><button class="btn-primary" ${TAS.laden?'disabled':''} onclick="taSpeichern()">${TAS.laden?TX(TAS.laden):'Speichern und übertragen'}</button>${TAS.laden?'':`<button class="b-text" onclick="TAS.neu=null;taNeu()">Verwerfen</button>`}</div>`:'';
function taGeht(){ // Was fehlt, damit tagsüber wirklich abgesenkt wird?
  const h=geraetZu('Heizabsenkung'); if(!h||h.Attributes?.aus==='1') return `<div class="info-box warn gp-abw"><span>„Heizung bei Abwesenheit“ ist ${h?'ausgeschaltet':'noch nicht eingerichtet'}. Umgestellte Räume heizen dann den ganzen Tag durch.</span><button class="gv-knopf" onclick="goScreen('${window.renderHeizabsenkung?'heizabsenkung':'updates'}')">${h?'Einschalten':'Einrichten'}</button></div>`;
  const l=geraetZu('Heizungslernen'); if(!l||l.Attributes?.vorheizen==='0') return `<div class="info-box gp-abw"><span>Ohne „Heizung lernen“ beginnt das Heizen erst zur Aufstehzeit. Mit dem Modul ist es dann schon warm.</span><button class="gv-knopf" onclick="goScreen('${window.renderHeizungslernen?'heizungslernen':'updates'}')">Ansehen</button></div>`;
  return '';
}
function renderTagesablauf(){
  if(S.screen!=='tagesablauf') return;
  const meld=`${TAS.fehler?`<div class="info-box err" role="alert">${TX(TAS.fehler)}</div>`:''}${TAS.ok?`<div class="info-box ok" role="status">${TX(TAS.ok)}</div>`:''}`;
  let kopf=bKopf('Heizen nach Tagesablauf','',{zurueck:"goScreen('automatik')"}), h;
  if(!taDa()) h=`<div class="b-karte ha-ein"><b>Warm, solange jemand da ist</b><p>${bIcon('ti-bed')}<span>Fest eingetragen sind nur Aufstehen und Schlafen</span></p><p>${bIcon('ti-door-exit')}<span>Tagsüber sinkt die Temperatur nur, wenn niemand da ist, nicht mehr nach der Uhr</span></p><p>${bIcon('ti-arrow-back-up')}<span>Du stellst jeden Raum einzeln um. Der bisherige Heizplan bleibt gesichert</span></p><button class="btn-primary" style="width:100%" ${TAS.laden?'disabled':''} onclick="taEinrichten()">${TAS.laden||'Einrichten'}</button></div>`;
  else{
    const s=taStand(), r=s.raeume.find(x=>x.g===TAS.raum), g=TAS.raum, ferien=taFerien();
    if(g&&r){
      const l=r.eigen||s.zeiten, grad=x=>bGrad(x);
      kopf=bKopf(TX(taName(g)),r.an?'Nach Tagesablauf':'Nach bisherigem Heizplan',{zurueck:"TAS.raum='';renderTagesablauf();scrollTo(0,0)"});
      h=`<div class="b-karte b-zwei"><span><b>Nach Tagesablauf heizen</b><small>${r.an?'Tagsüber wird nur bei Abwesenheit abgesenkt':'Der bisherige Heizplan gilt'}</small></span>${bSchalter(r.an,'Nach Tagesablauf heizen',`taRaumAn('${g}',this.checked)`)}</div>
        ${bUeber('So sieht heute aus, wenn jemand da ist')}<div class="b-karte">${taBild(taWoche(l,r.tag,r.nacht))}</div>
        ${bUeber('Temperaturen')}<div class="b-karte">${sonnenschutzSlider('ta-tag','Wenn jemand da ist',r.tag,grad(r.tag),15,26,.5,"taRaum(r=>{ r.tag=+this.value; r.nacht=Math.min(r.nacht,r.tag); })","$('ta-tag').textContent=this.value.replace('.',',')+'°'")}${sonnenschutzSlider('ta-nacht','Nachts',r.nacht,grad(r.nacht),10,24,.5,"taRaum(r=>{ r.nacht=Math.min(+this.value,r.tag); })","$('ta-nacht').textContent=this.value.replace('.',',')+'°'")}</div>
        ${bUeber('Zeiten')}<div class="b-karte b-zwei"><span><b>Eigene Zeiten</b><small>${r.eigen?'Gelten nur für diesen Raum':'Es gelten die Zeiten für das ganze Haus'}</small></span>${bSchalter(!!r.eigen,'Eigene Zeiten','taRaum((r,s)=>{ r.eigen=this.checked?[...s.zeiten]:null; })')}</div>
        ${r.eigen?`<div class="b-karte ta-liste">${TA_ART.slice(0,ferien?4:3).map((t,i)=>taZeitZeile(t,i,r.eigen[i],'taRaumZeit')).join('')}</div>`:''}`;
    }else{
      const neu=taAlle().filter(x=>!s.raeume.some(r=>r.g===x)).map(g=>({g,an:false,tag:21,nacht:17})), R=[...s.raeume.filter(r=>geraetZu(r.g)),...neu], an=R.filter(r=>r.an).length;
      h=`${an?taGeht():''}${bUeber('Das ganze Haus')}<div class="b-karte ta-liste">${TA_ART.slice(0,ferien?4:3).map((t,i)=>taZeitZeile(t,i,s.zeiten[i],'taHausZeit')).join('')}</div>
        <p class="ga-text">Schlafen nach Mitternacht gehört noch zum Tag davor.</p>
        ${bUeber('Räume')}<div class="b-karte b-liste">${R.map(r=>`<div class="b-zeile"><button class="b-haupt" onclick="${neu.includes(r)?`taRaumAn('${r.g}',false);`:''}TAS.raum='${r.g}';renderTagesablauf();scrollTo(0,0)">${bFleck(r.an?'ti-home-check':'ti-calendar',r.an?'heiz':'grau')}<span><b>${TX(taName(r.g))}</b><small>${r.an?`${bGrad(r.tag)}, nachts ${bGrad(r.nacht)}${r.eigen?', eigene Zeiten':''}`:'Nach bisherigem Heizplan'}</small></span></button>${bSchalter(r.an,taName(r.g)+' nach Tagesablauf heizen',`taRaumAn('${r.g}',this.checked)`)}</div>`).join('')}</div>
        <p class="ga-text">Stellst du einen Raum zurück, gilt wieder sein bisheriger Heizplan. Für selten genutzte Räume ist ein eigener Plan oft sparsamer.</p>`;
    }
    h=meld+h+taKnopf();
  }
  app.innerHTML=kopf+`<div class="b-seite">${taDa()?'':meld}${h}</div>`;
}
const taStil=document.createElement('style'); taStil.textContent='.ta-liste{display:grid;gap:18px}.ta-zeile>div{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}.ta-zeile label{display:grid;gap:4px;min-width:0}.ta-zeile small{color:var(--t2);font-size:13px}.ta-zeile input{width:100%;min-width:0;height:48px;padding:0 12px;border:0;border-radius:12px;background:var(--leise);color:var(--t1);font:inherit;font-size:17px;box-sizing:border-box}.ta-speichern{position:sticky;bottom:calc(96px + env(safe-area-inset-bottom));z-index:5;display:grid;gap:4px;padding:10px;border-radius:22px;background:var(--s);box-shadow:0 6px 24px rgba(0,0,0,.18)}.ta-speichern .btn-primary{width:100%;margin:0}'; document.head.appendChild(taStil);
FHEM.registerScreen({id:'tagesablauf',render:renderTagesablauf,menu:{where:'automatik',reihe:25,farbe:'heiz',icon:'ti-sunrise',label:'Heizen nach Tagesablauf',sub:'Aufstehen, Schlafen und wer da ist',stand:()=>{ if(!taDa()) return ''; const n=taLesen().raeume.filter(r=>r.an).length; return n?`${n} ${n===1?'Raum':'Räume'}`:'Aus'; }}});
// Eigene Profile im Wochenplan-Editor verstecken
FHEM.on('wochenplan.profilAusblenden',n=>/^Vorher(Ferien)?\./.test(n)||undefined);
Object.assign(window,{TAS,renderTagesablauf,taNeu,taEinrichten,taSpeichern,taHausZeit,taRaumZeit,taRaum,taRaumAn,taWoche,taLesen,taJetzt,taZiel,taAlle});
async function taAlleRaeume(f){ await gaNachladen([TA]).catch(()=>{}); if(!taDa()) return; const m=[]; for(const r of taLesen().raeume.filter(r=>r.an)) m.push(...await f(r)); await taMelden(m); await fhemPost('save'); }
FHEM.registerFunktion('tagesablauf',{
  ausschalten:()=>taAlleRaeume(taZurueck),
  einschalten:()=>taAlleRaeume(r=>taUmstellen(r,taLesen().zeiten)),
  async entfernen(){ await taAlleRaeume(taZurueck); if(await gvDa(TA)){ await gaOk('delete '+TA); await fhemPost('save'); } }
});
FHEM.on('fest',()=>/^(n\.)?(Tagesablauf)(\.|$)/); // Namen, die sich nicht ändern lassen

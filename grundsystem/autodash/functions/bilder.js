// Bildteile und Werte für Start, Geräte, Automatik und Mehr: Fenster mit
// Rollladen, Temperaturring, Tagesbalken, Kacheln. Farben je Bereich stehen als
// Klassen f-… in style.css, damit sie auch im Dunkelmodus stimmen.
const bIcon=(i,extra='')=>`<i class="ti ${i}${extra?' '+extra:''}" aria-hidden="true"></i>`;
const bFleck=(icon,f,rund)=>`<span class="b-fleck f-${f}${rund?' rund':''}">${bIcon(icon)}</span>`;
const bGrad=x=>isNaN(x)||x===null?'–':Number(x).toFixed(1).replace('.',',')+'°';
// p: Prozent offen, null = unbekannt
function bFenster(p,w=40,h=48){
  const un=p===null||p===undefined||isNaN(p), q=un?100:Math.max(0,Math.min(100,p)), zu=(h-6)*(100-q)/100;
  let l=''; for(let y=5;y<zu-1;y+=5) l+=`M4 ${(3+y).toFixed(1)}h${w-8}`;
  return `<svg class="b-fenster${un?' unklar':''}" role="img" aria-label="${un?'Stellung unbekannt':Math.round(q)+' Prozent offen'}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect class="glas" x="1.5" y="1.5" width="${w-3}" height="${h-3}" rx="5"></rect><path class="kreuz" d="M${w/2} 3v${h-6}M3 ${h/2}h${w-6}"></path><rect class="panzer" x="3" y="3" width="${w-6}" height="${zu.toFixed(1)}"></rect><path class="fuge" d="${l}"></path>${un?`<text x="${w/2}" y="${h/2+5}" text-anchor="middle">?</text>`:''}</svg>`;
}
function bRing(text,anteil,f,s=64,d=7,g=16){
  const r=(s-d)/2, u=2*Math.PI*r, a=Math.max(0,Math.min(1,anteil||0));
  return `<span class="b-ring f-${f}" style="width:${s}px;height:${s}px"><svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><circle class="spur" cx="${s/2}" cy="${s/2}" r="${r}" stroke-width="${d}"></circle>${a?`<circle class="wert" cx="${s/2}" cy="${s/2}" r="${r}" stroke-width="${d}" stroke-dasharray="${(u*a).toFixed(1)} ${u.toFixed(1)}"></circle>`:''}</svg><b style="font-size:${g}px">${text}</b></span>`;
}
const bKachel=(icon,f,t,s,js,marke='')=>`<button class="b-kachel" onclick="${js}">${bFleck(icon,f)}${marke?`<em class="b-marke f-${f}">${marke}</em>`:''}<span><b>${t}</b>${s?`<small>${s}</small>`:''}</span></button>`;
const bMini=(icon,f,t,js,an)=>`<button class="b-mini${an?' an':''}" ${an===undefined?'':`aria-pressed="${!!an}"`} onclick="${js}">${bFleck(icon,f,true)}<span>${t}</span></button>`;
const bSeg=(l,an,f='rollo')=>`<div class="b-seg f-${f}" style="grid-template-columns:repeat(${l.length},minmax(0,1fr))">${l.map(([id,t,icon,js])=>`<button aria-pressed="${id===an}" onclick="${js}">${icon?bIcon(icon):''}${t}</button>`).join('')}</div>`;
const bUeber=(t,rechts='')=>`<div class="b-ueber"><h2>${t}</h2>${rechts}</div>`;
const bRund=(icon,l,js,voll)=>`<button class="b-rund${voll?' voll':''}" aria-label="${escapeHtml(l)}" onclick="${js}">${/^ti-/.test(icon)?bIcon(icon):`<span>${icon}</span>`}</button>`;
const bSchalter=(an,l,js)=>`<label class="toggle"><input type="checkbox" role="switch" aria-label="${escapeHtml(l)}" ${an?'checked':''} onchange="${js}"><span class="toggle-slider"></span></label>`;
const bKopf=(t,s,o={})=>`<header class="b-kopf${o.zurueck?' unter':''}">${o.zurueck?`<button class="b-zurueck" aria-label="Zurück" onclick="${o.zurueck}">${bIcon('ti-chevron-left')}</button>`:''}<div><h1>${t}</h1>${s?`<p>${s}</p>`:''}</div>${o.rechts?`<div class="b-rechts">${o.rechts}</div>`:''}</header>`;
const bJetzt=()=>{ const d=new Date(); return d.getHours()+d.getMinutes()/60; };
const bStd=t=>{ const m=/^(\d{1,2}):(\d{2})/.exec(t||''); return m?+m[1]+m[2]/60:null; };
const bUhr=h=>{ const m=Math.round(h*60); return Math.floor(m/60)+':'+String(m%60).padStart(2,'0'); };
// Tagesbalken; spannen = [[von,bis],…] in Stunden, bis=null heißt offen bis zum Abend
function bTag(spannen,f,jetzt=true){
  const p=t=>(t/24*100).toFixed(2);
  return `<div class="b-tag f-${f}"><div>${spannen.map(([a,b])=>`<i${b===null?' class="offen"':''} style="left:${p(a)}%;width:${p((b===null?24:b)-a)}%"></i>`).join('')}${jetzt?`<u style="left:${p(bJetzt())}%"></u>`:''}</div><p>${['0','6','12','18','24 Uhr'].map((x,i)=>`<span style="left:${i*25}%">${x}</span>`).join('')}</p></div>`;
}
// Temperaturverlauf eines Tages; l = [[Beginn in Stunden, Temperatur],…]
function bStufen(l,f='heiz'){
  if(!l.length) return '';
  const T=l.map(x=>x[1]), lo=Math.min(...T)-2, hi=Math.max(...T), X=t=>t/24*320, Y=g=>84-(g-lo)/Math.max(3,hi-lo)*60;
  let d=`M0 ${Y(T[0]).toFixed(1)}`; for(const [t,g] of l.slice(1)) d+=`H${X(t).toFixed(1)}V${Y(g).toFixed(1)}`; d+='H320';
  const tx=l.map(([t,g],i)=>{ const e=l[i+1]?l[i+1][0]:24; return e-t<2.2?'':`<text class="g" x="${X((t+e)/2).toFixed(0)}" y="${(Y(g)-6).toFixed(0)}" text-anchor="middle">${String(g).replace('.',',')}°</text>`; }).join('');
  return `<svg class="b-stufen f-${f}" role="img" aria-label="Temperaturverlauf über den Tag" viewBox="0 0 320 108"><path class="fl" d="${d}V88H0Z"></path><path class="li" d="${d}"></path><path class="jz" d="M${X(bJetzt()).toFixed(1)} 6V88"></path>${tx}${[0,6,12,18,24].map(t=>`<text x="${X(t)}" y="104" text-anchor="${t===0?'start':t===24?'end':'middle'}">${t===24?'24 Uhr':t}</text>`).join('')}</svg>`;
}

// ── Werte der Geräte ─────────────────────────────────────
const geraetZu=id=>S.allDevices.find(d=>d.Internals?.NAME===(isSensorDupId(id)?realNameFromDupId(id):id));
// FHEM-Namen ohne Leerzeichen dürfen nach einem Punkt umbrechen
const nameHtml=id=>escapeHtml(nameVon(id)).replace(/\.(?=\S)/g,'.<wbr>');
const nameVon=id=>geraetZu(id)?.Attributes?.alias||(isSensorDupId(id)?realNameFromDupId(id):id);
// Wie weit ist ein Rollladen offen? 100 = offen, 0 = zu, null = FHEM weiß es nicht
function rolloPct(id){
  const st=S.deviceStates[id]||{}, d=geraetZu(id), s=String(st.state??d?.Internals?.STATE??'').replace(/^set_/,'').trim();
  if(d?.Internals?.TYPE!=='SOMFY') for(const k of ['pct','position','level']){ const n=parseFloat(st[k]); if(!isNaN(n)) return Math.max(0,Math.min(100,n)); }
  if(/^(hoch|open|opened|offen|up|off|auf)$/i.test(s)) return 100;
  if(/^(runter|closed|close|zu|down|on|geschlossen)$/i.test(s)) return 0;
  if(/^(my|go-my|half)$/i.test(s)) return 50;
  // SOMFY zählt andersherum: 0 ist offen
  const n=parseFloat(s); if(!isNaN(n)&&/^\d+(\.\d+)?$/.test(s)) return Math.max(0,Math.min(100,d?.Internals?.TYPE==='SOMFY'?100-n:n));
  return null;
}
const rolloText=p=>p===null?'Stellung unbekannt':p>=99?'Offen':p<=1?'Zu':Math.round(p)+' % offen';
function thermoWerte(name){
  const st=S.deviceStates[name]||{}, c=S.deviceConfig?.[name], zahl=(...l)=>{ for(const x of l){ const n=parseFloat(x); if(!isNaN(n)) return n; } return NaN; };
  // Virtuelle Ventile (dummy mit IST/SOLL) und echte Thermostate. In der Anzeige
  // eines Geräts lässt sich für beides ein anderes Reading wählen.
  const virtuell=st.SOLL!==undefined||st.IST!==undefined;
  const ist=c?.actualReading&&st[c.actualReading]!==undefined?parseFloat(st[c.actualReading]):virtuell?parseFloat(st.IST||'NaN'):parseFloat(st.temperature||st.measured_temperature||st.measuredTemperature||st['measured-temp']||st.temp||'NaN');
  const soll=c?.targetReading&&st[c.targetReading]!==undefined?parseFloat(st[c.targetReading]):virtuell?parseFloat(st.SOLL||'NaN'):parseFloat(st.desiredTemperature||st['desired-temp']||st.desired_temperature||st.setpoint||'NaN');
  const feuchte=virtuell?shellyHumidityFor(name):zahl(st.humidity);
  return {virtuell,ist,soll,feuchte,heizt:!isNaN(ist)&&!isNaN(soll)&&ist<soll-.3&&messFrisch(name),befehl:virtuell?'setreading':'set',feld:virtuell?'SOLL':st.desiredTemperature!==undefined?'desiredTemperature':'desired-temp'};
}
const _thermoWarten={};
// MAX: Läuft das Ventil nach Plan, bleibt es dabei. "auto 21" gilt bis zur nächsten Schaltzeit,
// nur "21" würde es dauerhaft auf Handbetrieb stellen.
function thermoZiel(name,t){
  const st=S.deviceStates[name]||{}; return geraetZu(name)?.Internals?.TYPE==='MAX'&&String(st.mode).toLowerCase()==='auto'?'auto '+Number(t).toFixed(1):String(t);
}
// Mehrfaches Tippen sammelt sich zu einem Befehl
function thermoUm(name,diff){
  if(S.deviceConfig?.[name]?.locked) return;
  const w=thermoWerte(name), neu=Math.max(5,Math.min(30,Math.round(((isNaN(w.soll)?20:w.soll)+diff)*2)/2));
  S.deviceStates[name]={...S.deviceStates[name],[w.feld]:String(neu)}; render();
  clearTimeout(_thermoWarten[name]); _thermoWarten[name]=setTimeout(()=>sendCmd(`${w.befehl} ${name} ${w.feld} ${thermoZiel(name,neu)}`),700);
}
const lichtAn=id=>/^(on|an)\b/i.test(S.deviceStates[id]?.state||'')||Object.entries(S.deviceStates[id]||{}).some(([k,v])=>/^relay_\d+$/.test(k)&&/^(on|1|true)$/i.test(v));
function temperaturVon(id){
  const n=isSensorDupId(id)?realNameFromDupId(id):id, st=S.deviceStates[n]||{}, d=geraetZu(n); if(!d) return NaN;
  if(isThermostatLikeType(detectNaturalType(d).type)) return thermoWerte(n).ist;
  const x=st.temperature??st.measuredTemperature??st['measured-temp']??st.params_temperature_0_tC??st.tC??Object.entries(st).find(([k])=>/^(temperatur|temp)$/i.test(k))?.[1];
  return parseFloat(x);
}
// Was ist in einem Raum los? Für Kacheln und Haus
function raumWerte(r,L){
  const ids=r.deviceIds.filter(id=>L.alle.has(id)), P=ids.filter(id=>L.rollo.includes(id)).map(rolloPct).filter(p=>p!==null);
  // Zuerst zählt die Heizung im Raum, sie misst sicher drinnen
  const T=[...ids.filter(id=>L.heizung.includes(id)),...ids.filter(id=>L.sensor.includes(id)&&(etageVon(r)==='d'||!/(au(ß|ss)en|outdoor|vordach|garten)/i.test(nameVon(id)+' '+id)))].filter(messFrisch).map(temperaturVon).find(t=>!isNaN(t));
  return {anzahl:ids.length,rollos:ids.some(id=>L.rollo.includes(id)),pct:P.length?P.reduce((a,b)=>a+b,0)/P.length:null,temp:T,licht:ids.some(id=>L.licht.includes(id)&&lichtAn(id)),arten:raumArten(ids,L)};
}
// Ein Symbol je Geräteart im Raum. Farbig heißt: Licht brennt, Heizung heizt
function raumArten(ids,L){
  const echt=id=>isSensorDupId(id)?realNameFromDupId(id):id, z=(i,f,an,l)=>`<i class="ti ${i}${an?' an f-'+f:''}" role="img" aria-label="${l}"></i>`, out=[], da=new Set();
  const nimm=l=>{ const x=ids.filter(id=>l.includes(id)&&!da.has(id)); x.forEach(id=>da.add(id)); return x; };
  const R=nimm(L.rollo), H=nimm(L.heizung), B=nimm(L.licht), S1=nimm(L.sensor), G=nimm(L.gruppen), W=ids.filter(id=>!da.has(id));
  if(R.length){ const P=R.map(rolloPct).filter(p=>p!==null); out.push(bFenster(P.length?P.reduce((a,b)=>a+b,0)/P.length:null,22,26)); }
  if(H.length){ const an=H.some(id=>thermoWerte(echt(id)).heizt); out.push(z(an?'ti-flame':'ti-temperature','heiz',an,an?'Heizung heizt':'Heizung')); }
  const lampen=B.filter(id=>L.von('light').includes(id)), dosen=B.filter(id=>!lampen.includes(id));
  if(lampen.length) out.push(z('ti-bulb','licht',lampen.some(lichtAn),lampen.some(lichtAn)?'Licht an':'Licht aus'));
  if(dosen.length) out.push(z('ti-plug-connected','licht',dosen.some(lichtAn),dosen.some(lichtAn)?'Schalter an':'Schalter aus'));
  if(S1.length) out.push(z('ti-chart-line','sensor',false,'Sensor'));
  if(G.length) out.push(z('ti-stack-2','regel',false,'Gruppe'));
  if(W.length) out.push(z('ti-dots','grau',false,'Weitere Geräte'));
  return out.join('');
}
function sonnenschutzSlider(id,label,rawVal,displayText,min,max,step,onchange,oninput){
  return `
    <div style="margin-top:.85rem">
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px">
        <span style="font-size:12.5px;color:var(--t2)">${label}</span>
        <span style="font-size:12.5px;color:var(--t1);font-weight:600" id="${id}">${displayText}</span>
      </div>
      <div class="slider-row" style="margin-top:0">
        <input type="range" min="${min}" max="${max}" step="${step}" value="${rawVal}"
          oninput="${oninput}" onchange="${onchange}">
      </div>
    </div>`;
}

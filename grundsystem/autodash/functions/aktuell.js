// Ist ein Messwert noch aktuell? FHEM behält den letzten Wert für immer, auch wenn ein Fühler
// längst verstummt ist. Hier steht einmal für alle Anzeigen, wie alt ein Wert ist und ab wann er
// als überholt gilt. Die Grenze richtet sich danach, wie oft die Geräteart von selbst funkt.
const AK_LESEN=['IST','temperature','measured_temperature','measuredTemperature','measured-temp','temp','params_temperature_0_tC','tC','Temperatur','humidity','params_humidity_0_rh'];
function messGrenze(d){
  const eigen=S.deviceConfig?.[d.Internals.NAME]?.alterGrenze; if(eigen!==undefined&&eigen!=='') return Number(eigen)||Infinity; // 0: nie melden
  if(d.Attributes?.autodashBlu) return 12;
  const t=d.Internals.TYPE; return /^(CUL_HM|HMCCUDEV|HMCCUCHN|CUL_TCM97001|SD_WS\d*|LaCrosse|CUL_WS|CUL_EM|Hideki|OREGON|PCA301)$/.test(t)?3:t==='MAX'?72:24;
}
// null: Das Gerät misst nichts oder FHEM kennt keinen verlässlichen Zeitpunkt
function messAlter(x){
  const d=typeof x==='string'?geraetZu(isSensorDupId(x)?realNameFromDupId(x):x):x; if(!d?.Internals||d.Internals.NAME===CFG_DEVICE) return null;
  const typ=detectNaturalType(d).type; if(!(isSensorLikeType(typ)||isThermostatLikeType(typ)||typ==='enocean_thermostat')||d.Attributes?.['timestamp-on-change-reading']) return null;
  const R=d.Readings||{}, eigen=S.deviceConfig?.[d.Internals.NAME]?.actualReading, k=[eigen,...AK_LESEN].find(k=>k&&!isNaN(parseFloat(R[k]?.Value))), ms=k?Date.parse(String(R[k].Time||'').replace(' ','T')):NaN;
  if(isNaN(ms)) return null;
  const h=(Date.now()-ms)/36e5; return {h,alt:h>messGrenze(d),text:alterText(R[k].Time)};
}
const messFrisch=x=>!messAlter(x)?.alt;
const stilleText=h=>h<24?`Seit ${Math.floor(h)} Stunden kein Kontakt`:h<48?'Seit gestern kein Kontakt':`Seit ${Math.floor(h/24)} Tagen kein Kontakt`;
// Zeile unter einer Karte: bei Sensoren immer, bei Heizkörpern nur, wenn der Wert überholt ist
function messKarte(html,d){
  const a=messAlter(d); if(!a||html.includes('wt-werte')||!a.alt&&!isSensorLikeType(detectNaturalType(d).type)) return html;
  const i=html.lastIndexOf('</div>'); if(i<0) return html;
  return (html.slice(0,i)+`<p class="ak-zeile">${a.alt?bIcon('ti-alert-triangle')+`<span>Kein aktueller Wert, zuletzt gemeldet ${a.text}</span>`:`<span>Zuletzt gemeldet ${a.text}</span>`}</p>`+html.slice(i)).replace('class="dev-card',a.alt?'class="dev-card ak-alt':'class="dev-card');
}
Object.assign(window,{messAlter,messFrisch,messGrenze,stilleText,messKarte});

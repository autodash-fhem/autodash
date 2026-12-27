// Funktion: Schneefall auf der Startseite, zum Ausprobieren des Updaters.
const ST_DEV='AutoDash.Updatetest';
const stAn=()=>{ try{ return localStorage.getItem('fhem_schnee')!=='0'; }catch{ return true; } };
const stRuhig=matchMedia('(prefers-reduced-motion: reduce)');
let stBild=null, stFlocken=[], stZeit=0;

function stSichtbar(){ return stAn() && S.screen==='dash' && S.activeTab==='__home__' && !document.hidden && !stRuhig.matches; }
function stSchneien(t){
  if(!stSichtbar()){ if(stBild){ stBild.remove(); stBild=null; } return; } // stTakt startet neu
  if(!stBild){
    stBild=document.createElement('canvas'); stBild.setAttribute('aria-hidden','true');
    stBild.style.cssText='position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40';
    document.body.appendChild(stBild); stZeit=t;
    stFlocken=Array.from({length:45},()=>({x:Math.random(),y:Math.random()*-1,r:1.5+Math.random()*3,v:.05+Math.random()*.07,p:Math.random()*6}));
  }
  const b=innerWidth,h=innerHeight,g=stBild.getContext('2d'),dt=Math.min(.1,(t-stZeit)/1000); stZeit=t;
  if(stBild.width!==b||stBild.height!==h){ stBild.width=b; stBild.height=h; }
  g.clearRect(0,0,b,h); g.fillStyle='rgba(120,170,210,.75)'; g.beginPath();
  for(const f of stFlocken){
    f.y+=f.v*dt; if(f.y>1.02){ f.y=-.02; f.x=Math.random(); }
    const x=(f.x+Math.sin(t/1500+f.p)*.015)*b, y=f.y*h; g.moveTo(x+f.r,y); g.arc(x,y,f.r,0,7);
  }
  g.fill(); requestAnimationFrame(stSchneien);
}
setInterval(()=>{ if(!stBild && stSichtbar()) requestAnimationFrame(stSchneien); },1000);

function stSchalten(an){ try{ localStorage.setItem('fhem_schnee',an?'1':'0'); }catch{} renderSchneetest(); }
FHEM.registerFunktion('schneefall',{ async entfernen(){
  const d=await fhemJson('jsonlist2').then(x=>x.Results||[]);
  if(d.some(x=>x.Name===ST_DEV)){ await fhemPost('delete '+ST_DEV); await fhemPost('save'); }
} });
function renderSchneetest(){
  const ok=S.allDevices.find(d=>d.Internals?.NAME===ST_DEV)?.Internals?.STATE==='angekommen';
  const zeile=(gut,t,s)=>`<div style="display:flex;gap:10px;padding:.7rem 0;border-top:0.5px solid var(--br)"><i class="ti ${gut?'ti-circle-check':'ti-circle-x'}" style="font-size:18px;color:var(--a)" aria-hidden="true"></i><div><div style="font-size:14px;font-weight:500">${t}</div><div style="font-size:13px;color:var(--t2);margin-top:2px">${s}</div></div></div>`;
  app.innerHTML=`<div class="dash-header" style="padding-bottom:.5rem"><div><h1 style="font-size:20px">Schneefall</h1><div class="sub">Test für den Updater</div></div>
    <div class="icon-btn" onclick="goScreen('settings')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div></div>
  <div class="room-editor">
    <div class="dev-card" style="margin:0 0 1rem"><div class="toggle-wrap"><div class="card-name">Schneefall auf der Startseite</div><label class="toggle"><input type="checkbox" aria-label="Schneefall" ${stAn()?'checked':''} onchange="stSchalten(this.checked)"><span class="toggle-slider"></span></label></div>
      ${stRuhig.matches?'<div style="font-size:13px;color:var(--t2);margin-top:.6rem">Dein Gerät hat Animationen reduziert, deshalb bleibt der Schnee aus.</div>':''}</div>
    <div class="dev-card" style="margin:0 0 1rem"><div class="card-name" style="margin-bottom:.6rem">Ergebnis</div>
      ${zeile(true,'AutoDash-Dateien','Angekommen, sonst gäbe es diese Seite nicht. Entfernen kannst du sie unter „Mehr, Updates“.')}
      ${zeile(ok,'FHEM-Befehle',ok?'Angekommen, das Testgerät ist da.':'Testgerät nicht vorhanden.')}
    </div>
    <button class="go-btn" onclick="goHome()">Zur Startseite</button>
  </div>`;
}
FHEM.registerScreen({id:'schneetest',render:renderSchneetest,menu:{where:'settings',icon:'ti-snowflake',label:'Schneefall',sub:'Test für den Updater'}});
[stSchalten,renderSchneetest].forEach(fn=>{ window[fn.name]=fn; });

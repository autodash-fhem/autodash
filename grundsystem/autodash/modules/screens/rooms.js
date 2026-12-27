// Screen-Modul: Räume-Editor (Reihenfolge, Symbole, Geräte zuordnen).
// Ausgelagert aus core.js. dedupeRooms() und roomIcon()/ROOM_ICONS bleiben
// bewusst im Kern: dedupeRooms() wird beim Boot aufgerufen (bevor Module
// geladen sein müssen) und roomIcon() wird auch vom Dashboard-Screen selbst
// benutzt, der ebenfalls im Kern bleibt.
function goToRooms(){
  // Alle bereits zugewiesenen Geräte-IDs sammeln
  const assignedIds = new Set(S.rooms.flatMap(r => r.deviceIds));

  // Neu hinzugekommene Geräte (noch in keinem Raum) anhand FHEM-room-Attribut einordnen
  for(const id of S.selectedIds){
    if(assignedIds.has(id)) continue; // bereits zugewiesen, überspringen
    const dev = S.allDevices.find(d => d.Internals?.NAME === id);
    const fhemRoom = (dev?.Attributes?.room || '').split(',')[0].trim();
    if(!fhemRoom) continue; // kein FHEM-Raum → landet in "Sonstige"

    // Passenden Raum suchen (case-insensitive), ggf. neu anlegen
    let room = S.rooms.find(r => r.name.toLowerCase() === fhemRoom.toLowerCase());
    if(!room){
      room = {id: 'r'+Date.now()+'_'+Math.random().toString(36).slice(2), name: fhemRoom, deviceIds: []};
      S.rooms.push(room);
    }
    if(!room.deviceIds.includes(id)) room.deviceIds.push(id);
  }

  // Beim allerersten Start (noch keine Räume): alle Geräte einordnen
  if(S.rooms.length === 0){
    const roomMap = {};
    for(const id of S.selectedIds){
      const dev = S.allDevices.find(d => d.Internals?.NAME === id);
      const fhemRoom = (dev?.Attributes?.room || 'Sonstige').split(',')[0].trim();
      if(!roomMap[fhemRoom]) roomMap[fhemRoom] = [];
      roomMap[fhemRoom].push(id);
    }
    S.rooms = Object.entries(roomMap).map(([name,deviceIds],i) => ({id:'r'+i, name, deviceIds}));
  }

  saveRooms();
  S.screen = 'rooms'; render();
}


const ROOM_ICON_LIST = [
  // Räume
  {i:'ti-home-2',l:'Haus'},{i:'ti-home',l:'Zuhause'},{i:'ti-sofa',l:'Wohnzimmer'},
  {i:'ti-bed',l:'Schlafzimmer'},{i:'ti-bath',l:'Badezimmer'},{i:'ti-chef-hat',l:'Küche'},
  {i:'ti-door',l:'Flur/Diele'},{i:'ti-stairs-up',l:'Obergeschoss'},{i:'ti-stairs-down',l:'Keller'},
  {i:'ti-building-playground',l:'Kinderzimmer'},{i:'ti-desk',l:'Arbeitszimmer'},
  {i:'ti-device-tv',l:'TV-Zimmer'},{i:'ti-armchair',l:'Lesezimmer'},
  {i:'ti-shirt',l:'Hauswirtschaft'},{i:'ti-car',l:'Garage'},{i:'ti-umbrella',l:'Terrasse'},
  {i:'ti-plant',l:'Garten'},{i:'ti-trees',l:'Außenbereich'},{i:'ti-sun',l:'Außen'},
  {i:'ti-droplet',l:'Pool'},{i:'ti-flame',l:'Grill/BBQ'},
  // Technik & Energie
  {i:'ti-temperature',l:'Heizung'},{i:'ti-snowflake',l:'Klimaanlage'},
  {i:'ti-bulb',l:'Beleuchtung'},{i:'ti-sun-high',l:'Solar'},{i:'ti-plug',l:'Steckdosen'},
  {i:'ti-battery-charging',l:'Energie'},{i:'ti-cpu',l:'Server/IT'},{i:'ti-router',l:'Netzwerk'},
  {i:'ti-device-desktop',l:'Computer'},{i:'ti-printer',l:'Drucker'},
  {i:'ti-camera',l:'Kamera'},{i:'ti-lock',l:'Schloss'},{i:'ti-shield',l:'Sicherheit'},
  {i:'ti-bell',l:'Alarm'},{i:'ti-key',l:'Schlüssel'},
  // Rollladen & Fenster
  {i:'ti-layout-sidebar',l:'Rollladen'},{i:'ti-alignment-top',l:'Jalousie'},
  {i:'ti-layout-navbar',l:'Vorhang'},{i:'ti-rectangle',l:'Fenster'},
  {i:'ti-door-enter',l:'Eingang'},{i:'ti-door-exit',l:'Ausgang'},
  // Personen & Leben
  {i:'ti-user',l:'Person'},{i:'ti-users',l:'Familie'},{i:'ti-baby-carriage',l:'Baby'},
  {i:'ti-dog',l:'Hund'},{i:'ti-cat',l:'Katze'},{i:'ti-heart',l:'Favorit'},
  {i:'ti-star',l:'Stern'},{i:'ti-crown',l:'Haupt'},
  // Wetter & Umgebung
  {i:'ti-cloud',l:'Wetter'},{i:'ti-cloud-rain',l:'Regen'},{i:'ti-wind',l:'Wind'},
  {i:'ti-moon',l:'Nacht'},{i:'ti-sunrise',l:'Morgen'},{i:'ti-tornado',l:'Sturm'},
  // Geräte & Haushalt
  {i:'ti-kettle',l:'Küche/Kochen'},{i:'ti-coffee',l:'Küche/Kaffee'},
  {i:'ti-music',l:'Musik'},{i:'ti-headphones',l:'Audio'},
  {i:'ti-device-speaker',l:'Lautsprecher'},{i:'ti-smart-home',l:'Smart Home'},
  {i:'ti-wash',l:'Waschen'},{i:'ti-steam',l:'Trocknen'},
  // Allgemein
  {i:'ti-layout-grid',l:'Alle'},{i:'ti-dots',l:'Sonstige'},
  {i:'ti-settings',l:'Einstellungen'},{i:'ti-adjustments-horizontal',l:'Steuerung'},
  {i:'ti-dashboard',l:'Dashboard'},{i:'ti-list',l:'Liste'},
  {i:'ti-bookmark',l:'Merkliste'},{i:'ti-flag',l:'Markierung'},
  {i:'ti-map-pin',l:'Ort'},{i:'ti-building',l:'Gebäude'},
  {i:'ti-box',l:'Lager'},{i:'ti-tool',l:'Werkzeug'},{i:'ti-hammer',l:'Handwerk'},
  {i:'ti-bolt',l:'Strom'},{i:'ti-recycle',l:'Umwelt'},{i:'ti-beach',l:'Urlaub'},
];

function iconPickerGrid(roomId, filter){
  const r=S.rooms.find(x=>x.id===roomId);
  const cur=r?.icon||roomIcon(r?.name||'');
  const list=filter?ROOM_ICON_LIST.filter(x=>x.l.toLowerCase().includes(filter.toLowerCase())):ROOM_ICON_LIST;
  if(!list.length) return '<div style="padding:1rem;color:var(--t3);font-size:13px;text-align:center">Keine Symbole gefunden</div>';
  return list.map(({i,l})=>`
    <div class="icon-pick-item${cur===i?' selected':''}" onclick="pickIcon('${roomId}','${i}')" title="${l}">
      <i class="ti ${i}" aria-hidden="true"></i>
      <span style="font-size:9px;color:var(--t3);margin-top:2px;text-align:center;line-height:1.2;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${l}</span>
    </div>`).join('');
}

function openIconPicker(roomId){
  const r=S.rooms.find(x=>x.id===roomId);
  if(!r) return;
  let ov=$('icon-picker-overlay');
  if(!ov){
    ov=document.createElement('div');
    ov.id='icon-picker-overlay';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:200;display:flex;align-items:flex-end;justify-content:center';
    ov.onclick=e=>{if(e.target===ov)ov.remove();};
    document.body.appendChild(ov);
  }
  ov.innerHTML=`<div style="background:var(--s);border-radius:var(--rx) var(--rx) 0 0;padding:1.25rem 1.25rem 2rem;width:100%;max-width:480px;max-height:75vh;display:flex;flex-direction:column">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.875rem;flex-shrink:0">
      <span style="font-size:15px;font-weight:600;color:var(--t1)">Symbol für „${r.name}"</span>
      <div class="icon-btn" onclick="$('icon-picker-overlay').remove()"><i class="ti ti-x" aria-hidden="true"></i></div>
    </div>
    <div style="flex-shrink:0;margin-bottom:.875rem">
      <input id="icon-search" type="search" placeholder="Suchen…"
        style="width:100%;padding:8px 12px;border:0.5px solid var(--br2);border-radius:var(--rm);background:var(--s2);color:var(--t1);font-size:14px;font-family:inherit;outline:none"
        oninput="$('icon-pick-grid-inner').innerHTML=iconPickerGrid('${roomId}',this.value)">
    </div>
    <div style="overflow-y:auto;flex:1">
      <div class="icon-pick-grid" id="icon-pick-grid-inner">${iconPickerGrid(roomId,'')}</div>
    </div>
  </div>`;
  setTimeout(()=>$('icon-search')?.focus(),50);
}

function pickIcon(roomId, icon){
  const r=S.rooms.find(x=>x.id===roomId);
  if(r){ r.icon=icon; saveRooms(); }
  const ov=$('icon-picker-overlay');
  if(ov) ov.remove();
  render();
}

function renderRooms(){
  const mergedCount=dedupeRooms();
  const assignableSet=new Set(allAssignableIds());
  const roomRows=S.rooms.map((r,i)=>{
    const cnt=r.deviceIds.filter(id=>assignableSet.has(id)).length;
    const icon=r.icon||roomIcon(r.name);
    return `<div class="room-edit-row" data-id="${r.id}" draggable="true"
      ondragstart="dragStart(event,'${r.id}')"
      ondragover="dragOver(event)"
      ondrop="dragDrop(event,'${r.id}')"
      ondragend="dragEnd()">
      <div class="room-drag-handle"><i class="ti ti-grip-vertical" aria-hidden="true"></i></div>
      <button class="room-icon-btn" onclick="openIconPicker('${r.id}')" title="Symbol ändern">
        <i class="ti ${icon}" aria-hidden="true"></i>
      </button>
      <div class="room-edit-text"><div class="room-edit-name">${r.name}</div><div class="room-edit-count">${cnt} Gerät${cnt!==1?'e':''}</div></div>
      <div class="room-edit-btns">
        <button class="room-edit-btn${r.hideFromHome?'':' active'}" onclick="toggleRoomHome('${r.id}')" title="${r.hideFromHome?'Auf Startseite einblenden':'Von Startseite ausblenden'}"><i class="ti ${r.hideFromHome?'ti-eye-off':'ti-eye'}"></i></button>
        <button class="room-edit-btn" onclick="editRoomAssign('${r.id}')" title="Geräte zuweisen"><i class="ti ti-device-desktop"></i></button>
        <button class="room-edit-btn" onclick="renameRoom('${r.id}')" title="Umbenennen"><i class="ti ti-pencil"></i></button>
        <button class="room-edit-btn danger" onclick="deleteRoom('${r.id}')" title="Löschen"><i class="ti ti-trash"></i></button>
      </div>
    </div>`;
  }).join('')||`<div class="empty" style="padding:1.5rem 0">Noch keine Räume — füge einen hinzu.</div>`;

  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Räume</h1><div class="sub">Symbol tippen · Zeile ziehen zum Sortieren</div></div>
    <div class="icon-btn" onclick="settingsBack('pick')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    ${mergedCount>0?`<div class="info-box ok"><i class="ti ti-info-circle"></i>${mergedCount} doppelte Raum-Eintrag${mergedCount===1?'':'e'} gefunden und zusammengeführt.</div>`:''}
    <div class="hint" style="margin-bottom:.75rem">
      <i class="ti ti-eye" style="color:var(--a)"></i> Sichtbar auf Startseite — legt fest, welche Räume dort als Kachel erscheinen
    </div>
    <div class="room-list-edit" id="room-list">${roomRows}</div>
    ${S.rooms.some(r=>r.hideFromHome)?`<button class="back-btn" style="margin-top:.5rem" onclick="showAllRoomsOnHome()">Alle Räume wieder auf der Startseite anzeigen</button>`:''}
    <div class="field-label">Neuen Raum hinzufügen</div>
    <div class="add-room-row">
      <input id="new-room-input" type="text" placeholder="Raumname…">
      <button class="btn-primary" onclick="addRoom()">Hinzufügen</button>
    </div>
    <button class="go-btn" onclick="startDash()">Dashboard starten →</button>
    <button class="back-btn" onclick="settingsBack('pick')">Zurück zur Geräteliste</button>
  </div>`;
  $('new-room-input').addEventListener('keydown',e=>{if(e.key==='Enter')addRoom();});
}

// ── Drag & Drop Sortierung ────────────────────────────────
let _dragId=null, _dragOver=null;
function dragStart(e,id){ _dragId=id; e.currentTarget.style.opacity='.4'; e.dataTransfer.effectAllowed='move'; }
function dragEnd(){ document.querySelectorAll('.room-edit-row').forEach(el=>el.style.opacity=''); _dragOver=null; }
function dragOver(e){ e.preventDefault(); e.dataTransfer.dropEffect='move'; }
function dragDrop(e,targetId){
  e.preventDefault();
  if(!_dragId||_dragId===targetId) return;
  const from=S.rooms.findIndex(r=>r.id===_dragId);
  const to=S.rooms.findIndex(r=>r.id===targetId);
  if(from<0||to<0) return;
  const [moved]=S.rooms.splice(from,1);
  S.rooms.splice(to,0,moved);
  saveRooms(); renderRooms();
}

function addRoom(){
  const inp=$('new-room-input');
  const name=(inp?.value||'').trim();
  if(!name) return;
  if(S.rooms.some(r=>(r.name||'').trim().toLowerCase()===name.toLowerCase())){
    alert(`Ein Raum namens "${name}" existiert bereits.`);
    return;
  }
  S.rooms.push({id:'r'+Date.now(),name,deviceIds:[]});
  saveRooms(); renderRooms();
}
function deleteRoom(id){
  S.rooms=S.rooms.filter(r=>r.id!==id);
  saveRooms(); renderRooms();
}
function renameRoom(id){
  const r=S.rooms.find(x=>x.id===id);
  if(!r) return;
  const name=prompt('Neuer Name für "'+r.name+'":', r.name);
  if(name&&name.trim()) {r.name=name.trim(); saveRooms(); renderRooms();}
}
function toggleRoomHome(id){
  const r=S.rooms.find(x=>x.id===id);
  if(!r) return;
  r.hideFromHome=!r.hideFromHome;
  saveRooms(); renderRooms();
}
function showAllRoomsOnHome(){
  S.rooms.forEach(r=>{ r.hideFromHome=false; });
  saveRooms(); renderRooms();
}

// Geräte eines Raums an- und abwählen. Ein Gerät liegt immer in genau einem Raum,
// Anhaken holt es also aus seinem bisherigen. Oben steht, was vermutlich hierher gehört.
const RG={raum:null,von:'rooms',an:null,suche:''};
function editRoomAssign(id,von='rooms'){
  const r=S.rooms.find(x=>x.id===id); if(!r) return;
  Object.assign(RG,{raum:id,von,an:new Set(r.deviceIds),suche:''}); goScreen('raumgeraete'); scrollTo(0,0);
}
function raumPasst(r){
  const k=x=>String(x||'').toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss'), w=x=>k(x).split(/[^a-z0-9]+/).filter(Boolean), name=w(r.name), out=new Set();
  // Der Sonnenschutz weiß, welches Ventil zu welchem Rollladen gehört
  S.allDevices.filter(d=>/^Sonnenschutz\.Fassade\./.test(d.Internals?.NAME||'')).forEach(d=>Object.entries(parseFacadeRaumZuordnung(d)||{}).forEach(([rollo,v])=>{ if(r.deviceIds.includes(rollo)) out.add(v); }));
  allAssignableIds().forEach(id=>{ const n=isSensorDupId(id)?realNameFromDupId(id):id, d=geraetZu(n);
    if((d?.Attributes?.room||'').split(',').some(x=>w(x).join(' ')===name.join(' '))||name.length&&[n,nameVon(n)].some(x=>name.every(y=>w(x).includes(y)))) out.add(n); });
  return id=>out.has(isSensorDupId(id)?realNameFromDupId(id):id);
}
function raumListe(){
  const r=S.rooms.find(x=>x.id===RG.raum), L=dashListen(), q=RG.suche.toLowerCase().trim(), passt=raumPasst(r);
  const wo=id=>S.rooms.find(x=>x.deviceIds.includes(id)), art=id=>isSensorDupId(id)?'sensor':detectNaturalType(geraetZu(id)||{}).type;
  const ids=L.ids.filter(id=>geraetZu(id)&&(!q||(nameVon(id)+' '+id+' '+(wo(id)?.name||'')).toLowerCase().includes(q))).sort((a,b)=>nameVon(a).localeCompare(nameVon(b),'de'));
  const zeile=id=>`<label class="b-zeile"><span class="b-haupt">${bFleck(isSensorDupId(id)?'ti-droplet':typeIcon(art(id)),{shutter:'rollo',thermostat:'heiz',light:'licht',switch:'licht'}[art(id)]||'sensor')}<span><b>${nameHtml(id)}</b><small>${escapeHtml(isSensorDupId(id)?'Sensor-Ansicht, ':'')}${escapeHtml(wo(id)?wo(id).id===r.id?'in diesem Raum':'bisher in '+wo(id).name:'ohne Raum')}</small></span></span><input type="checkbox" class="rg" ${RG.an.has(id)?'checked':''} onchange="RG.an[this.checked?'add':'delete']('${id}')"></label>`;
  const block=(t,l)=>l.length?bUeber(escapeHtml(t))+`<div class="b-karte b-liste">${l.map(zeile).join('')}</div>`:'';
  const drin=ids.filter(id=>r.deviceIds.includes(id)), vor=ids.filter(id=>!r.deviceIds.includes(id)&&!L.gruppen.includes(id)&&passt(id)), da=new Set([...drin,...vor]);
  return block('Passt vermutlich hierher',vor)+block('In diesem Raum',drin)+[...currentTypeOrder()].map(t=>block(artName(t),ids.filter(id=>!da.has(id)&&art(id)===t))).join('')||'<p class="ga-text">Nichts gefunden.</p>';
}
function renderRaumGeraete(){
  const r=S.rooms.find(x=>x.id===RG.raum); if(!r){ goScreen('rooms'); return; }
  app.innerHTML=bKopf('Geräte für '+escapeHtml(r.name),'Anhaken holt ein Gerät in diesen Raum',{zurueck:'raumZu()'})+`<div class="b-seite"><input class="ga-feld" type="search" aria-label="Geräte suchen" placeholder="Name oder Raum" value="${escapeHtml(RG.suche)}" oninput="RG.suche=this.value;$('rg-l').innerHTML=raumListe()" autocomplete="off"><div id="rg-l" class="b-seite" style="padding:0">${raumListe()}</div><button class="btn-primary rg-fertig" onclick="raumSpeichern()">Übernehmen</button></div>`;
}
function raumZu(){ if(['rooms','einrichtung'].includes(RG.von)) goScreen(RG.von); else{ S.screen='dash'; S.activeTab=RG.raum; render(); } scrollTo(0,0); }
function raumSpeichern(){
  const r=S.rooms.find(x=>x.id===RG.raum), neu=[...RG.an].filter(id=>!r.deviceIds.includes(id));
  S.rooms.forEach(x=>{ if(x!==r) x.deviceIds=x.deviceIds.filter(id=>!neu.includes(id)); });
  r.deviceIds=[...r.deviceIds.filter(id=>RG.an.has(id)),...neu]; saveRooms(); showToast('Gespeichert'); raumZu();
}




// Als Screen registrieren, inkl. Einstellungen-Menüeintrag
FHEM.registerScreen({
  id: 'rooms',
  render: renderRooms,
  menu: { where:'settings', gruppe:'aussehen', reihe:10, farbe:'rollo', icon:'ti-sofa', label:'Räume' }
});

// Für onclick-Handler im gerenderten HTML global verfügbar machen: Dateien,
// die per dynamic import() geladen werden, sind echte ES-Module — ihre
// Top-Level-Deklarationen landen anders als in core.js (klassisches Script)
// NICHT automatisch auf window.
FHEM.registerScreen({id:'raumgeraete',render:renderRaumGeraete});
window.RG=RG;
[raumListe, renderRaumGeraete, raumZu, raumSpeichern, goToRooms, iconPickerGrid, openIconPicker, pickIcon, renderRooms, dragStart, dragEnd, dragOver, dragDrop, addRoom, deleteRoom, renameRoom, toggleRoomHome, showAllRoomsOnHome, editRoomAssign]
  .forEach(fn => { window[fn.name] = fn; });
window.ROOM_ICON_LIST = ROOM_ICON_LIST;

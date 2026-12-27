// Screen-Modul: Benutzerdefinierte Geräteklassen (Kategorien) — unabhängig
// von Räumen und von der automatischen Typ-Erkennung. Ein Gerät kann in
// höchstens einer eigenen Kategorie sein; die Zuordnung überschreibt für
// dieses Gerät nur Gruppierung/Beschriftung im Dashboard (siehe
// detectType() im Kern), die Kartendarstellung bleibt die des natürlich
// erkannten Typs (ein Sensor bleibt eine Sensor-Karte, auch in einer
// eigenen Kategorie).
//
// Nutzt ROOM_ICON_LIST aus modules/screens/rooms.js (muss laut
// modules/screens/manifest.json vor dieser Datei geladen werden).
//
// Sensor-Duplikate (die zusätzliche Sensor-Ansicht eines virtuellen
// Heizungsventils) werden bewusst NICHT zur Zuordnung angeboten: ihre
// Gruppierung ist im Kern fest auf "sensor" verdrahtet, eine Kategorie-
// Zuordnung hätte dort aktuell keine sichtbare Wirkung.

function iconPickerGridCat(catId, filter){
  const c=(S.deviceCategories||[]).find(x=>x.id===catId);
  const cur=c?.icon||'ti-tag';
  const list=filter?ROOM_ICON_LIST.filter(x=>x.l.toLowerCase().includes(filter.toLowerCase())):ROOM_ICON_LIST;
  if(!list.length) return '<div style="padding:1rem;color:var(--t3);font-size:13px;text-align:center">Keine Symbole gefunden</div>';
  return list.map(({i,l})=>`
    <div class="icon-pick-item${cur===i?' selected':''}" onclick="pickIconCat('${catId}','${i}')" title="${l}">
      <i class="ti ${i}" aria-hidden="true"></i>
      <span style="font-size:9px;color:var(--t3);margin-top:2px;text-align:center;line-height:1.2;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${l}</span>
    </div>`).join('');
}

function openIconPickerCat(catId){
  const c=(S.deviceCategories||[]).find(x=>x.id===catId);
  if(!c) return;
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
      <span style="font-size:15px;font-weight:600;color:var(--t1)">Symbol für „${c.name}"</span>
      <div class="icon-btn" onclick="$('icon-picker-overlay').remove()"><i class="ti ti-x" aria-hidden="true"></i></div>
    </div>
    <div style="flex-shrink:0;margin-bottom:.875rem">
      <input id="icon-search-cat" type="search" placeholder="Suchen…"
        style="width:100%;padding:8px 12px;border:0.5px solid var(--br2);border-radius:var(--rm);background:var(--s2);color:var(--t1);font-size:14px;font-family:inherit;outline:none"
        oninput="$('icon-pick-grid-cat-inner').innerHTML=iconPickerGridCat('${catId}',this.value)">
    </div>
    <div style="overflow-y:auto;flex:1">
      <div class="icon-pick-grid" id="icon-pick-grid-cat-inner">${iconPickerGridCat(catId,'')}</div>
    </div>
  </div>`;
  setTimeout(()=>$('icon-search-cat')?.focus(),50);
}

function pickIconCat(catId, icon){
  const c=(S.deviceCategories||[]).find(x=>x.id===catId);
  if(c){ c.icon=icon; saveConfig(); }
  const ov=$('icon-picker-overlay');
  if(ov) ov.remove();
  renderDeviceCategories();
}

function renderDeviceCategories(){
  const catRows=(S.deviceCategories||[]).map(c=>{
    const cnt=Object.values(S.deviceCategoryOverride||{}).filter(v=>v===c.id).length;
    const icon=c.icon||'ti-tag';
    return `<div class="room-edit-row" data-id="${c.id}" draggable="true"
      ondragstart="dragStartCat(event,'${c.id}')"
      ondragover="dragOverCat(event)"
      ondrop="dragDropCat(event,'${c.id}')"
      ondragend="dragEndCat()">
      <div class="room-drag-handle"><i class="ti ti-grip-vertical" aria-hidden="true"></i></div>
      <button class="room-icon-btn" onclick="openIconPickerCat('${c.id}')" title="Symbol ändern">
        <i class="ti ${icon}" aria-hidden="true"></i>
      </button>
      <div class="room-edit-name">${c.name}</div>
      <div class="room-edit-count">${cnt} Gerät${cnt!==1?'e':''}</div>
      <div class="room-edit-btns">
        <button class="room-edit-btn" onclick="editCategoryAssign('${c.id}')" title="Geräte zuweisen"><i class="ti ti-device-desktop"></i></button>
        <button class="room-edit-btn" onclick="renameCategory('${c.id}')" title="Umbenennen"><i class="ti ti-pencil"></i></button>
        <button class="room-edit-btn danger" onclick="deleteCategory('${c.id}')" title="Löschen"><i class="ti ti-trash"></i></button>
      </div>
    </div>`;
  }).join('')||`<div class="empty" style="padding:1.5rem 0">Noch keine eigenen Kategorien — füge eine hinzu.</div>`;

  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Eigene Kategorien</h1><div class="sub">Symbol tippen · Zeile ziehen zum Sortieren</div></div>
    <div class="icon-btn" onclick="goScreen('verwaltung')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="hint" style="margin-bottom:.75rem">Eigene Kategorien gruppieren Geräte unabhängig von Raum und automatischer Erkennung — z.B. „Außensensoren" für Geräte unterschiedlicher Hersteller/Protokolle, die für dich zusammengehören. Ein Gerät kann in höchstens einer eigenen Kategorie sein; ohne Zuordnung bleibt die automatische Erkennung bestehen.</p>
    <div class="room-list-edit" id="cat-list">${catRows}</div>
    <div class="field-label">Neue Kategorie hinzufügen</div>
    <div class="add-room-row">
      <input id="new-cat-input" type="text" placeholder="Kategoriename…">
      <button class="btn-primary" onclick="addCategory()">Hinzufügen</button>
    </div>
    <button class="back-btn" onclick="goScreen('verwaltung')">Zurück zu den Geräten</button>
  </div>`;
  $('new-cat-input').addEventListener('keydown',e=>{if(e.key==='Enter')addCategory();});
}

// ── Drag & Drop Sortierung ────────────────────────────────
let _dragCatId=null;
function dragStartCat(e,id){ _dragCatId=id; e.currentTarget.style.opacity='.4'; e.dataTransfer.effectAllowed='move'; }
function dragEndCat(){ document.querySelectorAll('#cat-list .room-edit-row').forEach(el=>el.style.opacity=''); }
function dragOverCat(e){ e.preventDefault(); e.dataTransfer.dropEffect='move'; }
function dragDropCat(e,targetId){
  e.preventDefault();
  if(!_dragCatId||_dragCatId===targetId) return;
  const list=S.deviceCategories||[];
  const from=list.findIndex(c=>c.id===_dragCatId);
  const to=list.findIndex(c=>c.id===targetId);
  if(from<0||to<0) return;
  const [moved]=list.splice(from,1);
  list.splice(to,0,moved);
  list.forEach((c,i)=>{ c.order=(i+1)*10; });
  saveConfig(); renderDeviceCategories();
}

function addCategory(){
  const inp=$('new-cat-input');
  const name=(inp?.value||'').trim();
  if(!name) return;
  if((S.deviceCategories||[]).some(c=>(c.name||'').trim().toLowerCase()===name.toLowerCase())){
    alert(`Eine Kategorie namens "${name}" existiert bereits.`);
    return;
  }
  if(!S.deviceCategories) S.deviceCategories=[];
  const maxOrder=S.deviceCategories.reduce((m,c)=>Math.max(m,c.order||0),0);
  S.deviceCategories.push({id:'cat'+Date.now(), name, icon:'ti-tag', order:maxOrder+10});
  saveConfig(); renderDeviceCategories();
  const inp2=$('new-cat-input'); if(inp2) inp2.value='';
}
function deleteCategory(id){
  if(!confirm('Kategorie wirklich löschen? Zugeordnete Geräte fallen zurück auf die automatische Erkennung.')) return;
  S.deviceCategories=(S.deviceCategories||[]).filter(c=>c.id!==id);
  for(const k of Object.keys(S.deviceCategoryOverride||{})){
    if(S.deviceCategoryOverride[k]===id) delete S.deviceCategoryOverride[k];
  }
  saveConfig(); renderDeviceCategories();
}
function renameCategory(id){
  const c=(S.deviceCategories||[]).find(x=>x.id===id);
  if(!c) return;
  const name=prompt('Neuer Name für "'+c.name+'":', c.name);
  if(name&&name.trim()){ c.name=name.trim(); saveConfig(); renderDeviceCategories(); }
}

function editCategoryAssign(catId){
  const cat=(S.deviceCategories||[]).find(c=>c.id===catId);
  if(!cat) return;
  const rows=allAssignableIds().filter(id=>!isSensorDupId(id)).map(id=>{
    const dev=S.allDevices.find(d=>d.Internals?.NAME===id);
    const baseAlias=dev?.Attributes?.alias||id;
    const opts=(S.deviceCategories||[]).map(c=>`<option value="${c.id}" ${S.deviceCategoryOverride?.[id]===c.id?'selected':''}>${c.name}</option>`).join('');
    return `<div class="assign-row">
      <span class="dev-n" title="${id}">${baseAlias}</span>
      <select onchange="assignDeviceCategory('${id}',this.value)">
        <option value="">– automatische Erkennung –</option>
        ${opts}
      </select>
    </div>`;
  }).join('');
  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Geräte zuweisen</h1><div class="sub">Welches Gerät gehört in „${cat.name}"? (überschreibt nur Gruppierung/Beschriftung, nicht die Kartendarstellung)</div></div>
    <div class="icon-btn" onclick="goScreen('devicecategories')"><i class="ti ti-arrow-left"></i></div>
  </div>
  <div class="room-editor">
    <div class="assign-list">${rows}</div>
    <button class="go-btn" onclick="goScreen('devicecategories')">Fertig</button>
  </div>`;
}

function assignDeviceCategory(deviceId, catId){
  if(!S.deviceCategoryOverride) S.deviceCategoryOverride={};
  if(catId) S.deviceCategoryOverride[deviceId]=catId;
  else delete S.deviceCategoryOverride[deviceId];
  saveConfig();
}

FHEM.registerScreen({
  id: 'devicecategories',
  render: renderDeviceCategories
});

[iconPickerGridCat, openIconPickerCat, pickIconCat, renderDeviceCategories, dragStartCat, dragEndCat, dragOverCat, dragDropCat, addCategory, deleteCategory, renameCategory, editCategoryAssign, assignDeviceCategory]
  .forEach(fn => { window[fn.name] = fn; });

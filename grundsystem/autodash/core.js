const $ = id => document.getElementById(id);
const app = $('app');
function escapeHtml(s){
  return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
// WICHTIG: Diese Version manuell synchron zu den "?v=..."-Parametern in
// index.html (core.js- und style.css-Referenz) halten! Nur BUILD_VERSION
// hier zu ändern reicht NICHT aus, um core.js selbst cache-sicher neu zu
// laden — das erledigen ausschließlich die Parameter in index.html.
const BUILD_VERSION='2026-12-27-grundsystem-v109';

// ── Modul-Registry ───────────────────────────────────────
// Geräteklassen, Screens, Themes und Iconpacks tragen sich hier ein,
// egal ob sie fest verdrahtet (weiter unten in dieser Datei), als
// statische Datei aus modules/ oder dynamisch aus FHEM geladen wurden.
const deviceTypes = [];   // [{type,match,icon,label,order,renderCard}]
const screenRegistry = {}; // {id: {id,render,menu}}
const themeRegistry  = { accent: [], bg: [] };

const FHEM = {
  registerDeviceType(def){
    if(!def || !def.type || typeof def.match!=='function' && !(def.match instanceof RegExp)){
      console.warn('registerDeviceType: ungültige Definition', def); return;
    }
    const matchFn = def.match instanceof RegExp ? (hay)=>def.match.test(hay) : def.match;
    const i = deviceTypes.findIndex(t=>t.type===def.type);
    const entry = {...def, matchFn};
    if(i>=0){ console.warn(`Gerätetyp "${def.type}" wurde von einem später geladenen Modul überschrieben.`); deviceTypes[i]=entry; }
    else deviceTypes.push(entry);
    deviceTypes.sort((a,b)=>(a.order??50)-(b.order??50));
  },
  registerScreen(def){
    if(!def || !def.id || typeof def.render!=='function'){
      console.warn('registerScreen: ungültige Definition', def); return;
    }
    if(screenRegistry[def.id]) console.warn(`Screen "${def.id}" wurde von einem später geladenen Modul überschrieben.`);
    screenRegistry[def.id]=def;
  },
  registerTheme(def){
    if(!def || !def.id || (def.kind!=='accent' && def.kind!=='bg')){
      console.warn('registerTheme: ungültige Definition (kind muss "accent" oder "bg" sein)', def); return;
    }
    const list = themeRegistry[def.kind];
    const i = list.findIndex(t=>t.id===def.id);
    if(i>=0) list[i]=def; else list.push(def);
  },
  registerIconPack(def){
    if(!def || !def.id || typeof def.resolve!=='function'){
      console.warn('registerIconPack: ungültige Definition', def); return;
    }
    iconPacks[def.id]=def;
    // Kein Zugriff auf S.iconPack hier: S ist zu diesem frühen Zeitpunkt
    // (Registrierung des Standard-Iconpacks läuft ganz oben in core.js)
    // noch nicht initialisiert. Icons.resolve() fällt ohnehin automatisch
    // auf iconPacks.tabler zurück, wenn S.iconPack (noch) nicht gesetzt ist.
  },
  // Kernel-Zugriff für Module:
  get S(){return S;}, $,
  get fhemGet(){return fhemGet;},
  get fhemJson(){return fhemJson;},
  get fhemPost(){return fhemPost;},
  get sendCmd(){return sendCmd;},
  get deviceTypes(){return deviceTypes;},
};
// ── Anknüpfpunkte für Funktionen (Ordner erweiterungen/) ──────────────
// Funktionen ändern keine Dateien des Grundsystems, sondern hängen sich mit
// FHEM.on(name, fn) an benannte Stellen. FHEM.run(name, …) liefert das erste
// Ergebnis, das nicht undefined ist. Fehler einer Funktion bleiben folgenlos.
const _anknuepfer = {};
FHEM.on = (name,fn)=>{ (_anknuepfer[name]=_anknuepfer[name]||[]).push(fn); };
FHEM.run = (name,...args)=>{
  for(const fn of _anknuepfer[name]||[]){
    try{ const r=fn(...args); if(r!==undefined) return r; }catch(e){ console.warn('Funktion an '+name+':',e); }
  }
};
// Plätze, an denen jede Funktion etwas beitragen kann; alle Beiträge erscheinen nacheinander.
// Das Grundsystem weiß dabei nicht, worum es geht. Neue Funktionen kommen deshalb ohne neues Grundsystem aus.
//   geraet.karte  (name,typ,gerät) → HTML unten in der Bedienkarte eines Geräts
//   geraet.seite  (name,typ,gerät) → HTML als eigene Karte darunter
//   geraet.zeile  (name,typ)       → kurzer Text in Listen
FHEM.alle = (name,...args)=>(_anknuepfer[name]||[]).map(fn=>{ try{ return fn(...args); }catch(e){ console.warn('Funktion an '+name+':',e); } }).filter(Boolean);
// Optionale Handgriffe {einschalten, ausschalten, entfernen}, die der Updater ausführt
FHEM.funktionen = {};
FHEM.registerFunktion = (id,def)=>{ FHEM.funktionen[id]=def; };
FHEM.grundsystem = Number((/v(\d+)$/.exec(BUILD_VERSION)||[])[1]||0);
window.FHEM = FHEM;

const iconPacks = {};
// Für die festen "Sensoren"/"Heizung"-Sammel-Tabs reicht ein exakter
// Vergleich mit dem literalen Typ-String "sensor"/"thermostat" nicht aus —
// ein eigenständig registrierter Gerätetyp (z.B. modules/devicetypes/
// cul_tcm97001.js) kann sich trotzdem inhaltlich als "sensorartig"
// verstehen. Dafür kann registerDeviceType() optional ein "category"-Feld
// mitgeben (rein informativ, beeinflusst Erkennung/Rendering nicht).
function guessFhemUrl(){
  const m=window.location.pathname.match(/^(.*\/fhem)\//);
  return (m&&window.location.protocol.startsWith('http'))?window.location.origin+m[1]:'';
}
let S={
  screen:'setup',
  fhemUrl:localStorage.getItem('fhem_url')||guessFhemUrl()||'',
  allDevices:[],
  filtered:[],
  selectedIds:new Set(JSON.parse(localStorage.getItem('fhem_sel')||'[]')),
  activeFilter:'all',
  deviceStates:{},
  // Räume: [{id, name, deviceIds:[]}]
  rooms:JSON.parse(localStorage.getItem('fhem_rooms')||'[]'),
  // Benutzerdefinierte Geräteklassen (unabhängig von Räumen und von der
  // automatischen Typ-Erkennung): [{id, name, icon, order}]
  deviceCategories:[],
  // Manuelle Zuordnung Gerät → Kategorie: {geräteName: kategorieId}.
  // Überschreibt die automatische Typ-Erkennung für Gruppierung/Beschriftung
  // im Dashboard, siehe detectType().
  deviceCategoryOverride:{},
  // Manuelle Übersteuerung, ob ein Gerät im festen "Sensoren"- bzw.
  // "Heizung"-Sammel-Tab erscheint: {geräteName: true|false}. true=immer
  // zeigen, false=nie zeigen, kein Eintrag=automatische Erkennung. Siehe
  // "Sensoren & Heizung auswählen" in den Einstellungen.
  sensorTabOverride:{},
  heatingTabOverride:{},
  // Eigene Sortierreihenfolge für die "Sensoren & Heizung auswählen"-Liste
  // (nur diese Auswahl-Ansicht, nicht die Sammel-Tabs im Dashboard selbst).
  sensorTabOrder:[],
  heatingTabOrder:[],
  // Benutzerdefinierte Struktur des Einstellungen-Menüs: Array aus
  // {type:'item', id} und {type:'folder', id, label, icon, children:[...]}.
  // Wird lazy über ensureLayout('settings') befüllt/ergänzt.
  settingsLayout:null,
  // Dieselbe Struktur für den Admin-Bereich — ensureLayout('admin'). Items
  // können zwischen beiden Layouts frei hin- und herverschoben werden, siehe
  // moveSettingsNode() in modules/screens/settings-menu-editor.js.
  adminLayout:null,
  // Versionszähler für die Admin-Layout-Struktur -- erhöht sich, wenn der
  // Standard-Aufbau (z.B. neue Ordnergruppierung) im Code geändert wird, damit
  // bestehende (bereits gespeicherte) Layouts einmalig automatisch migriert
  // werden, ohne künftige manuelle Umsortierungen der Nutzer zu überschreiben.
  adminLayoutVersion:0,
  // Manuelle Zuordnung: {thvGeräteName: feuchteSensorGeräteName}
  humidityMap:{},
  // Manuelle Zuordnung: {thvGeräteName: weekprofile-GeräteName}
  weekprofileMap:{},
  // Manuelle Zuordnung: {thvGeräteName: WeekdayTimer-GeräteName} (nur für virtuelle ThV-Ventile nötig)
  weekdayTimerMap:{},
  // Namen echter Ventile, die zusätzlich als eigene Sensor-Karte angezeigt werden sollen
  sensorDuplicates:new Set(),
  // Name des Zuhauses und des Orts, beide aus der Einrichtung
  hausName:'',
  ortName:'',
  // Pro-Gerät-Konfiguration für Schalter: Kanal-Bezeichnungen, sichtbare
  // zusätzliche Readings, Sperren gegen aktives Schalten.
  // {geräteName: {channelLabels:{0:'Name'}, visibleReadings:['apower_0'], locked:false}}
  deviceConfig:{},
  // Ausgeblendete Rolladen-Zeitplan-Profile (z.B. "Profil 2"), Standard: alle sichtbar
  hiddenTimerProfiles:[],
  // Einzelne Geräte, die direkt (als eigene Karte) auf der Startseite
  // angeheftet sind, z.B. ein einzelner Sensor oder Schalter.
  homePinnedDevices:[],
  // Wie homePinnedDevices, aber für die Systemkacheln-Seite im Admin-Bereich
  // (z.B. CUL-Stick, EnOcean-Gateway — Infrastruktur-Geräte, die im
  // normalen Dashboard nur stören würden).
  adminPinnedDevices:[],
  // Akzentfarbe des Dashboards ('karamell' = Standard, kein Attribut nötig)
  accent:'karamell',
  accentCustom:'',
  // Hintergrund-Farbwelt ('warm' = Standard)
  bgTheme:'warm',
  // Hell/Dunkel: 'system' folgt dem Gerät, sonst fest erzwungen
  themeMode:'system',
  // Abstände: 'comfortable' (Standard) oder 'compact'
  density:'comfortable',
  // "Alle"-Tab in der unteren Navigation anzeigen (Standard: an)
  showAlleTab:true,
  // Optionale "Rolläden"-Kachel auf der Startseite (über + hinzufügbar)
  // Geräteklassen, die als aufklappbare Kacheln auf der Startseite
  // erscheinen (über + bzw. Einstellungen wählbar). z.B. ['shutter','sensor']
  homeDeviceClasses:[],
  // Welche dieser Kacheln aktuell aufgeklappt sind (nur UI-Zustand, wird
  // nicht gespeichert/synchronisiert)
  homeExpandedClasses:new Set(),
  activeTab:'__all__',
  activeTypeFilter:'__all__',
  pollTimer:null,
  clock:null,
  // Admin-Modus: schaltet Serverdaten & Befehlszeile im Einstellungsmenü frei
  // Admin-Modus, Zusatz-Readings und Home-Befehlszeile sind bewusst
  // geräte-lokal (localStorage), nicht über FHEM synchronisiert — jedes
  // Tablet/Handy merkt sich also seine eigene Einstellung.
  adminMode:localStorage.getItem('fhem_admin')==='1',
  showExtraReadings:localStorage.getItem('fhem_extra_readings')!=='0',
  showHomeCmdBar:localStorage.getItem('fhem_home_cmdbar')==='1',
  // Startseite als 'kacheln' oder 'haus', gilt für dieses Gerät
  startAnsicht:localStorage.getItem('fhem_start')||'kacheln',
  // Aus welchem Bereich ein Tab geöffnet wurde, dorthin führt "Zurück"
  dashVon:'start',
};
let csrfToken=null;

// ── Farb-Hilfsfunktionen (für freie Akzentfarbe) ─────────
function goScreen(s){
  // Aus der Einrichtung geöffnete Seiten führen mit "Zurück" wieder dorthin
  if(S.zurueckZu&&S.screen!==S.zurueckZu&&['settings','automatik','admin','dash'].includes(s)){ if(s!=='dash') s=S.zurueckZu; S.zurueckZu=''; }
  // Unterseiten führen in ihren eigenen Bereich zurück, nicht immer zu "Mehr"
  if((s==='settings'||s==='admin')&&s!==S.screen){
    const b=bereichVon(S.screen);
    if(s==='settings'&&b==='geraete'&&S.screen!=='dash'){ goGeraete(); return; }
    if(s==='settings'&&b==='automatik'&&S.screen!=='automatik') s='automatik';
    if(s==='admin'&&S.screen==='updates') s='settings';
  }
  if(s==='admin'&&!screenRegistry.admin) s='settings'; // ohne Modul Werkzeugkasten
  S.screen=s; clearInterval(S.pollTimer); clearInterval(S.clock);
  app.classList.toggle('wide', s==='admincfg'||s==='adminterm');
  render();
  // Zurück im Dashboard (z.B. nach „Fertig" im Wochenplan) weiter aktualisieren
  if(s==='dash'){ S.pollTimer=setInterval(pollAll,30000); pollAll(); }
}
// Direkt zurück zum Start-Tab des Dashboards, ohne sich durch alle
// Einstellungs-Unterseiten zurückklicken zu müssen.
function goHome(){
  S.zurueckZu='';
  S.screen='dash';
  S.activeTab='__home__'; S.dashVon='start';
  app.classList.remove('wide');
  render();
  clearInterval(S.pollTimer);
  S.pollTimer=setInterval(pollAll,30000);
  pollAll();
}
// Zurück-Navigation für Unterseiten der Einstellungen: im laufenden Betrieb
// (Geräte bereits ausgewählt) geht's zur Einstellungen-Übersicht, während der
// Ersteinrichtung folgt es weiter der Onboarding-Kette.
function render(){
  const scr=screenRegistry[S.screen];
  if(scr) scr.render(); else renderDash();
  leisteZeigen();
}

// ── Modul-Lademechanismus ────────────────────────────────
// Zwei Quellen, dieselbe Registry:
//  1) Statisch: Dateien in modules/<kategorie>/, gelistet in
//     modules/<kategorie>/manifest.json. Kein Autoindex nötig — wichtig,
//     weil FHEMWEB (anders als Apache/nginx/lighttpd) kein Verzeichnis-
//     Listing kann. Neue Datei = Datei kopieren + eine Zeile in der
//     jeweiligen manifest.json ergänzen.
//  2) Dynamisch: Quelltext als FHEM-Reading auf "Dashboard_Modules", über
//     den Screen "modules" verwaltet (Hochladen/Aktivieren/Löschen) — ganz
//     ohne Datei-/Webserver-Zugriff.

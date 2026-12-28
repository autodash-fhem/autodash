// Funktion: Hallo Welt
let klicks = 0;

function renderHallo() {
  app.innerHTML = bKopf('Hallo Welt', 'Mein erstes Modul', { zurueck: "goScreen('settings')" }) + `<div class="b-seite">
    <div class="b-karte">
      <b>Hallo Welt!</b>
      <p>FHEM meldet ${S.allDevices.length} Geräte.</p>
      <button class="btn-primary" onclick="halloKlick()">${klicks} Mal gegrüßt</button>
    </div>
  </div>`;
}

function halloKlick() { klicks++; renderHallo(); }

// Seite anmelden, mit Eintrag unter „Mehr“
FHEM.registerScreen({ id: 'hallo', render: renderHallo,
  menu: { where: 'settings', icon: 'ti-puzzle', farbe: 'sensor', label: 'Hallo Welt', sub: 'Mein erstes Modul' } });
FHEM.registerFunktion('hallo', {});

// Was in onclick steht, muss von außen erreichbar sein
Object.assign(window, { halloKlick });

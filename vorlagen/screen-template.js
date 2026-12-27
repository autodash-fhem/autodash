// VORLAGE für ein neues Screen-/Feature-Modul.
// Zum Verwenden: Datei nach modules/screens/<name>.js kopieren und anpassen.
FHEM.registerScreen({
  id: 'pool_control',   // wird per goScreen('pool_control') angesprungen

  // Optional: Eintrag im Einstellungen-Menü. Ohne "menu" ist der Screen nur
  // über einen eigenen Link/Button (z.B. auf einer Gerätekarte) erreichbar.
  menu: { where: 'settings', icon: 'ti-droplet', label: 'Pool-Steuerung', sub: 'Filterpumpe & Heizung' },

  render() {
    // FHEM.$ = document.getElementById-Kurzform, FHEM.S = globaler App-State,
    // FHEM.sendCmd(cmd) = FHEM-Befehl senden, goScreen(id) = Navigation.
    const app = FHEM.$('app');
    app.innerHTML = `
      <div class="dash-header" style="padding-bottom:.5rem">
        <div><h1 style="font-size:20px">Pool-Steuerung</h1><div class="sub">Beispiel-Modul</div></div>
        <div class="icon-btn" onclick="goScreen('settings')"><i class="ti ti-arrow-left"></i></div>
      </div>
      <div class="room-editor">
        <p class="hint">Hier könnte z.B. eine Filterpumpen-Zeitsteuerung stehen.</p>
      </div>`;
  }
});

// VORLAGE für ein neues Geräteklassen-Modul.
// Zum Verwenden: Datei nach modules/devicetypes/<name>.js kopieren und
// anpassen (dieser examples/-Ordner selbst wird NICHT automatisch geladen).
//
// match kann ein RegExp sein (wird gegen "TYPE MODEL SUBTYPE" bzw. im
// 2. Durchgang zusätzlich gegen den Gerätenamen geprüft) oder eine eigene
// Funktion match(hay) => boolean für komplexere Logik.
FHEM.registerDeviceType({
  type: 'pool',                 // interner Schlüssel, muss eindeutig sein
  label: 'Pool',                // Anzeigename (Filter-Chips, Gruppen-Überschrift)
  icon: 'ti-droplet',           // Fallback-Icon (Tabler-Icons-Klasse), falls
                                 // das aktive Iconpack "pool" nicht kennt
  order: 70,                    // Sortierposition relativ zu den anderen Typen
  match: /pool|schwimmbad|pumpe.*pool/i,

  // Optional: eigene Kartendarstellung. Ohne renderCard greift automatisch
  // die generische Karte (FHEM.cards.generic).
  renderCard(dev, ctx) {
    // ctx = { name, alias, icon, st }  (st = zuletzt gepollter Reading-State)
    return `
      <div class="dev-row" style="cursor:default">
        <div class="dev-icon"><i class="ti ${ctx.icon}"></i></div>
        <div class="dev-info">
          <div class="dev-name">${ctx.alias}</div>
          <div class="dev-type">${ctx.st.state ?? '–'}</div>
        </div>
      </div>`;
  }
});

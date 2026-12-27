// Geräteklasse "Thermostat" (Heizung).
// Erkennung per Regex auf TYPE+MODEL+SUBTYPE (bzw. inkl. Name im 2. Durchgang).
// Sonderfälle (MAX-ShutterContact, Shelly-Roller, dummy/MQTT2-Namen) werden
// weiterhin vom Kern vor der Registry-Suche behandelt, siehe MIGRATION.md.
FHEM.registerDeviceType({
  type: 'thermostat',
  label: 'Thermostat',
  icon: 'thermostat',       // semantischer Schlüssel für das aktive Iconpack
  order: 10,
  // "CUL_HM.*TH" soll HomeMatic-Thermostat-Subtypen erfassen, darf dabei
  // aber NICHT auf "THSensor" (ein reiner Temperatur/Feuchte-SENSOR-Subtyp,
  // kein Thermostat) zutreffen — negative Lookahead schließt das gezielt aus.
  match: /HM-CC|thermostat|heizung|CUL_HM.*TH(?!Sensor)|MAX.*thermostat|^MAX$/i,
  renderCard(dev, ctx) {
    return FHEM.cards.thermostat(ctx.name, ctx.alias, ctx.icon, ctx.st);
  }
});

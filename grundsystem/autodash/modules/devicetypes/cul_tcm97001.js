// Geräteklasse für 433-MHz-Funk-Außensensoren vom Modultyp CUL_TCM97001
// (z.B. Marke "Rubicson", per CUL/SIGNALduino empfangen). Reine
// Temperaturanzeige, keine Steuerung — nutzt dieselbe Kartenansicht wie
// die eingebauten Sensoren.
FHEM.registerDeviceType({
  type: 'cul_tcm97001',
  label: 'Funk-Außensensor',
  icon: 'ti-temperature',       // Fallback, falls das Iconpack den Typ nicht kennt
  order: 55,                    // knapp nach den eingebauten Sensoren (order 50)
  // Rein informatives Feld: markiert diesen Typ als "sensorartig", damit er
  // auch in der festen "Sensoren"-Sammel-Ansicht berücksichtigt wird (die
  // sonst nur exakt nach dem Typ "sensor" sucht). Beeinflusst weder
  // Erkennung noch Darstellung.
  category: 'sensor',
  match(hay) {
    // hay ist "TYPE MODEL SUBTYPE" (1. Durchgang) bzw. zusätzlich der
    // Gerätename (2. Durchgang) — TYPE reicht hier zuverlässig aus.
    return /CUL_TCM97001/i.test(hay);
  },
  renderCard(dev, ctx) {
    return FHEM.cards.sensor(ctx.name, ctx.alias, ctx.icon, ctx.st);
  }
});

// Taster und Fernbedienungen: zeigen, was zuletzt gedrückt wurde. Erkannt werden sie
// in device-types.js (hmTyp) oder von Hand gewählt (Attribut autodashTyp).
FHEM.registerDeviceType({
  type: 'button',
  label: 'Taster',
  icon: 'ti-hand-click',
  order: 55,
  match: () => false,
  renderCard(dev, ctx) {
    return FHEM.cards.button(ctx.name, ctx.alias, ctx.icon, ctx.st);
  }
});

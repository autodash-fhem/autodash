// Präsenz hatte im Original keine eigene Kartenansicht und fiel auf
// cardGeneric() zurück – das bleibt hier bewusst so erhalten.
FHEM.registerDeviceType({
  type: 'presence',
  label: 'Präsenz',
  icon: 'ti-walk',
  order: 60,
  match: /presence|motion|pir|bewegu/i,
  renderCard(dev, ctx) {
    return FHEM.cards.generic(ctx.name, ctx.alias, ctx.icon, ctx.st);
  }
});

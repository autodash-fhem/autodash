FHEM.registerDeviceType({
  type: 'switch',
  label: 'Schalter',
  icon: 'ti-toggle-left',
  order: 30,
  match: /switch|steckdose|plug|outlet|socket|FS20|HM-ES|\bIT\b|itswitch/i,
  renderCard(dev, ctx) {
    return FHEM.cards.switch(ctx.name, ctx.alias, ctx.icon, ctx.st);
  }
});

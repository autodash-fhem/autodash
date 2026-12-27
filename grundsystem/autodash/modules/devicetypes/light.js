FHEM.registerDeviceType({
  type: 'light',
  label: 'Licht',
  icon: 'ti-bulb',
  order: 40,
  match: /light|lampe|bulb|dimmer|hue|tradfri|HM-LC-Dim/i,
  renderCard(dev, ctx) {
    return FHEM.cards.light(ctx.name, ctx.alias, ctx.icon, ctx.st);
  }
});

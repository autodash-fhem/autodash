FHEM.registerDeviceType({
  type: 'sensor',
  label: 'Sensor',
  icon: 'ti-chart-line',
  order: 50,
  match: /sensor|temp|humid|weather|owm|netatmo|feinstaub/i,
  renderCard(dev, ctx) {
    return FHEM.cards.sensor(ctx.name, ctx.alias, ctx.icon, ctx.st);
  }
});

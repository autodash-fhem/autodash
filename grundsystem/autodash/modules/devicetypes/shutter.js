FHEM.registerDeviceType({
  type: 'shutter',
  label: 'Rollladen',
  icon: 'ti-layout-sidebar',
  order: 20,
  match: /rollo|jalousie|shutter|blind|SOMFY|HomeMatic.*Bl|CUL_HM.*Bl/i,
  renderCard(dev, ctx) {
    return FHEM.cards.shutter(ctx.name, ctx.alias, ctx.icon, ctx.st);
  }
});

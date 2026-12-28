// Empfänger: MQTT-Eintrag eines Shellys, der Bluetooth-Sensoren weiterleitet. Er ist nur
// der Briefkasten, geschaltet wird der Shelly über sein eigenes Gerät.
FHEM.registerDeviceType({
  type: 'gateway',
  label: 'Empfänger',
  icon: 'ti-bluetooth',
  order: 95,
  match: () => false,
  renderCard(dev, ctx) {
    return `<div class="dev-card">
      <div class="card-head"><div class="card-name"><i class="ti ${ctx.icon}" aria-hidden="true"></i>${escapeHtml(ctx.alias)}</div>${adminConfigBtn(ctx.name)}</div>
      <div class="hint" style="margin:.35rem 0 0">Leitet Werte von Bluetooth-Sensoren weiter. Nicht löschen, solange du die Sensoren benutzt.</div>
      ${FHEM.alle('empfaenger', dev).join('')}
    </div>`;
  }
});

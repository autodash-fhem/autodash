// Geräteklasse für CUL-Funk-Sticks (TYPE=CUL) — das USB-Interface selbst,
// über das andere Geräte (FS20, CUL_TCM97001, SOMFY, …) angebunden sind.
// Reine Statusanzeige (Verbindungsstatus, Firmware, Laufzeit), keine
// Steuerung möglich oder sinnvoll.
//
// Erkennung bewusst als "^CUL(\s|$)" (TYPE exakt "CUL", ggf. gefolgt von
// Leerzeichen vor Model/Subtype) statt nur "CUL" — sonst würden auch
// CUL_HM, CUL_TCM97001, CUL_WS usw. (eigene FHEM-Modultypen für die am CUL
// angeschlossenen Geräte) fälschlich mit erfasst, da "CUL" dort nur ein
// Namens-Präfix ist, nicht der tatsächliche Modultyp.
FHEM.registerDeviceType({
  type: 'cul_interface',
  label: 'Funk-Interface (CUL)',
  icon: 'ti-antenna',
  order: 80,
  match(hay) {
    return /^CUL(\s|$)/i.test(hay);
  },
  renderCard(dev, ctx) {
    const { name, alias, icon, st } = ctx;
    const stateVal = st.state || dev.Internals?.STATE || '–';
    const stateOk = /init|open|connected/i.test(stateVal) && !/disconnect|error|fehler/i.test(stateVal);

    return `<div class="dev-card">
      <div class="card-head">
        <div class="card-name">
          <i class="ti ${icon}" aria-hidden="true"></i>${alias}${aliasEditBtn(name)}
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          ${adminConfigBtn(name)}
          <div class="card-val" style="font-size:13px;color:${stateOk?'var(--a)':'#C0392B'}">${escapeHtml(stateVal)}</div>
        </div>
      </div>
      ${st.version?`<div class="hint" style="margin-top:.4rem;font-size:11px">Firmware: ${escapeHtml(st.version)}</div>`:''}
      ${st.uptime?`<div class="hint" style="font-size:11px">Laufzeit: ${escapeHtml(st.uptime)}</div>`:''}
    </div>`;
  }
});

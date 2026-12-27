// Geräteklasse für EnOcean-Wandthermostate/Raumsensoren (z.B. EEP A5-10-xx,
// SUBTYPE roomSensorControl.*). Diese Geräte senden nur Werte an FHEM,
// nehmen aber selbst keine Befehle entgegen — es gibt daher bewusst KEINE
// Steuer-Buttons (kein Auto/Manuell, kein Tag/Nacht, kein Wochenplan-Link),
// nur eine reine Anzeige.
//
// Erkennung: TYPE=EnOcean UND Gerätename deutet auf Thermostat/Raumsensor
// hin (z.B. "Wandthermostat.1"). Eine zuverlässigere Erkennung über das
// EEP-Profil (Attribut "eep", z.B. "A5-10-02") ist mit der aktuellen
// Modul-Schnittstelle nicht möglich, da "match" nur TYPE/MODEL/SUBTYPE aus
// den FHEM-Internals plus den Gerätenamen sieht, keine Attribute. Falls bei
// dir andere Namensmuster üblich sind, unten in "match" ergänzen.
//
// Solltemperatur: EnOcean-Profile wie A5-10-xx liefern die Solltemperatur
// oft nur als Rohwert (0..255), dessen Umrechnung in °C von der
// geräteindividuellen Kalibrierung beim Teach-in abhängt — das kann dieses
// Modul nicht pauschal richtig raten. Stattdessen wird das Reading benutzt,
// das unter Einstellungen → Gerät → Konfiguration → "Temperatur-Readings"
// hinterlegt ist (z.B. ein eigenes userReadings-Feld in FHEM, das die
// Umrechnung schon korrekt vornimmt). Ohne diese Zuordnung zeigt die Karte
// "– nicht konfiguriert –" statt eines möglicherweise falschen Rohwerts.
FHEM.registerDeviceType({
  type: 'enocean_thermostat',
  label: 'EnOcean-Thermostat (nur lesend)',
  icon: 'ti-temperature',
  order: 5, // NIEDRIGER als der generische Thermostat (order 10): spezifischere
            // Typen müssen vor generischen geprüft werden, sonst gewinnt der
            // generische Typ zuerst, da "Wandthermostat" auch dessen Regex trifft
  match(hay) {
    return /EnOcean/i.test(hay) && /thermostat|raumsensor|raumfühler|wandthermostat/i.test(hay);
  },
  renderCard(dev, ctx) {
    const { name, alias, icon, st } = ctx;
    const cfg = (typeof S !== 'undefined' && S.deviceConfig) ? S.deviceConfig[name] : null;

    const actual = (cfg?.actualReading && st[cfg.actualReading] !== undefined)
      ? parseFloat(st[cfg.actualReading])
      : parseFloat(st.temperature ?? st.Temperatur ?? 'NaN');

    const targetConfigured = !!(cfg?.targetReading && st[cfg.targetReading] !== undefined);
    const target = targetConfigured ? parseFloat(st[cfg.targetReading]) : NaN;

    const MIN_T = 10, MAX_T = 30;
    const pct = isNaN(actual) ? 0 : Math.max(0, Math.min(100, (actual - MIN_T) / (MAX_T - MIN_T) * 100));
    const barColor = isNaN(actual) ? 'var(--s3)' : tempColor(actual);
    const targetPct = isNaN(target) ? null : Math.max(0, Math.min(100, (target - MIN_T) / (MAX_T - MIN_T) * 100));

    return `<div class="dev-card">
      <div class="card-head">
        <div class="card-name">
          <i class="ti ${icon}" aria-hidden="true"></i>${alias}${aliasEditBtn(name)}
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          ${adminConfigBtn(name)}
          <div class="card-val">${isNaN(actual)?'–':actual.toFixed(1).replace('.',',')}°</div>
        </div>
      </div>
      <div class="temp-bar-wrap">
        <div class="temp-bar-track">
          <div class="temp-bar-fill" style="width:${pct.toFixed(1)}%;background:${barColor}"></div>
          ${targetPct!==null?`<div class="temp-bar-target" style="left:${targetPct.toFixed(1)}%"></div>`:''}
        </div>
        <div class="temp-bar-labels">
          <span>${MIN_T}°</span>
          <span style="color:var(--t3);font-size:11px">
            ${targetConfigured
              ? `Ziel <span style="color:var(--a2);font-weight:500">${isNaN(target)?'–':target.toFixed(1).replace('.',',')+'°'}</span>`
              : `<span style="cursor:pointer;text-decoration:underline" onclick="openDeviceConfig('${name}')">Ziel-Reading nicht konfiguriert</span>`}
          </span>
          <span>${MAX_T}°</span>
        </div>
      </div>
      <p class="hint" style="margin-top:.5rem;font-size:11px">
        <i class="ti ti-info-circle" style="margin-right:4px"></i>EnOcean-Gerät — nur lesbar, keine Steuerung über das Dashboard möglich.
      </p>
    </div>`;
  }
});

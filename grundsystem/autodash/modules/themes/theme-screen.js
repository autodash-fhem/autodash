// Screen-Modul: "Design"-Einstellungsseite (Helligkeit, Akzentfarbe,
// Hintergrund, Abstände). Liest die Themes direkt aus der Theme-Registry
// (themeRegistry.accent / themeRegistry.bg im Kern) — neue, per Modul
// registrierte Themes tauchen hier automatisch mit auf.
function renderThemeScreen(){
  const current=S.accent||'karamell';
  const isCustom=current==='custom';
  const customHex=S.accentCustom||'#7A4FBF';
  const swatches=themeRegistry.accent.map(t=>`
    <div class="theme-swatch${current===t.id?' selected':''}" onclick="setAccent('${t.id}')">
      <div class="theme-dot" style="background:${t.dot}">${current===t.id?'<i class="ti ti-check"></i>':''}</div>
      <span>${t.label}</span>
    </div>`).join('')+`
    <div class="theme-swatch${isCustom?' selected':''}" onclick="$('accent-hex-input').click()">
      <div class="theme-dot" style="background:${isCustom?customHex:'conic-gradient(from 0deg,#e04040,#e0d040,#40c060,#40a0e0,#8040e0,#e04040)'}">${isCustom?'<i class="ti ti-check"></i>':'<i class="ti ti-color-picker"></i>'}</div>
      <span>Eigene</span>
    </div>
    <input id="accent-hex-input" type="color" value="${customHex}" style="position:absolute;width:0;height:0;opacity:0;pointer-events:none" onchange="setAccent('custom',this.value)">`;

  const modeOpts=[{id:'system',label:'System',icon:'ti-device-desktop'},{id:'light',label:'Hell',icon:'ti-sun'},{id:'dark',label:'Dunkel',icon:'ti-moon'}];
  const modeBar=`<div class="chip-bar" style="margin:0 0 1.25rem">${modeOpts.map(m=>`<div class="chip${S.themeMode===m.id?' on':''}" onclick="setMode('${m.id}')"><i class="ti ${m.icon}" style="margin-right:4px"></i>${m.label}</div>`).join('')}</div>`;

  const bgSwatches=themeRegistry.bg.map(b=>`
    <div class="theme-swatch${(S.bgTheme||'warm')===b.id?' selected':''}" onclick="setBg('${b.id}')">
      <div class="theme-dot bg-dot" style="background:${b.bg};border:1px solid var(--br2)">
        <span style="color:${b.text};font-size:13px;font-weight:600">Aa</span>
      </div>
      <span>${b.label}</span>
    </div>`).join('');

  const densityOpts=[{id:'comfortable',label:'Komfortabel'},{id:'compact',label:'Kompakt'}];
  const densityBar=`<div class="chip-bar">${densityOpts.map(d=>`<div class="chip${(S.density||'comfortable')===d.id?' on':''}" onclick="setDensity('${d.id}')">${d.label}</div>`).join('')}</div>`;

  app.innerHTML=`
  <div class="dash-header" style="padding-bottom:.5rem">
    <div><h1 style="font-size:20px">Design</h1><div class="sub">Farben, Helligkeit und Abstände</div></div>
    <div class="icon-btn" onclick="goScreen('settings')"><i class="ti ti-arrow-left" aria-hidden="true"></i></div>
  </div>
  <div class="room-editor">
    <p class="section-label" style="padding:0 0 .5rem">Helligkeit</p>
    ${modeBar}

    <p class="section-label" style="padding:0 0 .5rem">Akzentfarbe</p>
    <div class="theme-grid">${swatches}</div>
    <p class="hint" style="margin-top:.75rem">Hebt Schieberegler, aktive Tabs und Auswahl-Chips hervor.</p>

    <p class="section-label" style="padding:0 0 .5rem;margin-top:1.5rem">Hintergrund &amp; Schrift</p>
    <div class="theme-grid">${bgSwatches}</div>
    <p class="hint" style="margin-top:.75rem">Ändert Hintergrund-, Karten- und Textfarben passend zueinander.</p>

    <p class="section-label" style="padding:0 0 .5rem;margin-top:1.5rem">Abstände</p>
    ${densityBar}
    <p class="hint" style="margin-top:.75rem">Kompakt zeigt mehr Geräte auf einen Blick – praktisch auf kleinen Displays.</p>
  </div>`;
}

FHEM.registerScreen({
  id: 'theme',
  render: renderThemeScreen,
  menu: { where:'settings', gruppe:'aussehen', reihe:30, farbe:'regel', icon:'ti-palette', label:'Farben' }
});

window.renderThemeScreen = renderThemeScreen;

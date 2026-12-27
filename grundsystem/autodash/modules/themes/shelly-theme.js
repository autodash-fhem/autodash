// Theme-Modul, inspiriert vom Shelly-Geräte-Webinterface: reduziert, viel
// Weißraum, klare blaue Akzentfarbe, etwas kantigere statt sehr runde
// Ecken. Kein exaktes Nachbauen der Shelly-Marke, nur stilistisch angelehnt.
//
// Nutzt neben den bestehenden Farb-Variablen auch die neuen --rm/--rl/--rx
// (Eckenradius) und --font (Schriftart) — zeigt, dass ein Theme mehr als
// nur Farben verändern kann.
FHEM.registerTheme({
  kind: 'accent',
  id: 'shelly',
  label: 'Shelly',
  dot: '#2495F2',
  vars: { '--a':'#2495F2', '--a2':'#1B74C4', '--a3':'#DCEEFC', '--a4':'#F0F8FE' },
  darkVars: { '--a':'#4FADF7', '--a2':'#2495F2', '--a3':'#173049', '--a4':'#0F2436' },
});

FHEM.registerTheme({
  kind: 'bg',
  id: 'shelly',
  label: 'Shelly',
  bg: '#FFFFFF',
  text: '#152232',
  vars: {
    '--w':'#FFFFFF', '--s':'#FFFFFF', '--s2':'#F5F7FA', '--s3':'#EAEEF3',
    '--br':'rgba(30,60,90,0.12)', '--br2':'rgba(30,60,90,0.22)',
    '--t1':'#152232', '--t2':'#5B7086', '--t3':'#93A4B5',
    '--rm':'6px', '--rl':'10px', '--rx':'16px',
    '--font':"-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
  },
  darkVars: {
    '--w':'#12181F', '--s':'#1A222B', '--s2':'#212B36', '--s3':'#2A3542',
    '--br':'rgba(140,180,220,0.12)', '--br2':'rgba(140,180,220,0.22)',
    '--t1':'#EAF1F8', '--t2':'#9FB4C6', '--t3':'#66798C',
  },
});

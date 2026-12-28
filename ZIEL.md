# Ziel

AutoDash soll eine vollständige Software werden, die FHEM im Hintergrund nutzt. Wer AutoDash hat, braucht die Oberfläche von FHEM nicht mehr.

Daran messen wir jede neue Funktion:

- Sie lässt sich ohne FHEM-Kenntnisse bedienen. Fachbegriffe stehen nur dort, wo sie auch in der App des Geräts stehen.
- Sie legt in FHEM normale Geräte an. Wer FHEM kennt, kann alles weiter ansehen und ändern.
- Was jemand in FHEM selbst angelegt hat, ändert sie nur nach Rückfrage und so, dass es sich zurückholen lässt.
- Sie erscheint erst, wenn die passenden Geräte da sind.
- Sie ist ein Modul. Ins Grundsystem kommt nur, was jeder braucht, und es kennt kein einzelnes Modul beim Namen.

## Fahrplan

| | Stand |
|---|---|
| Geräte bedienen, Räume, Zeitpläne, Sonnenschutz, Ferien | fertig |
| Updates, Neustart, Sicherungen | fertig |
| Einrichtung eines neuen Servers | fertig, Test auf echtem Raspberry Pi fehlt |
| Geräte hinzufügen: WLAN, Suche, Fehlersuche, Hilfe | v62 |
| Funkgeräte anlernen: HomeMatic, MAX, EnOcean, Z-Wave, Somfy, Intertechno | v63, Test an echter Hardware fehlt |
| Bluetooth-Sensoren über einen Shelly | v67, Test mit echtem Sensor fehlt |
| Geräteverwaltung: umbenennen, einordnen, ersetzen, löschen, Papierkorb | v64 |
| Regeln: „Wenn … dann …“ | v64 |
| Eigenen Code in Regeln (Perl) ohne FHEM-Kenntnisse ändern | offen |
| Szenen und Gruppen | offen |
| Verlauf: Diagramme für Temperatur und Verbrauch | offen |
| Zustand: Batterien, Kontakt, Fehler in verständlicher Sprache | offen |
| Zugriff von außen: eigene Adresse, Zertifikat, Anmeldung, Personen | v69, Test an echtem Anschluss fehlt |
| Neue Menüordnung: Start, Geräte, Automatik, Mehr; Zeit- und Ferienplan am Gerät | v70 |
| Wetter: eigene Messwerte, Bericht für sieben Tage, Wetter im Hintergrund | v77 |
| Anwesenheit über die Fritzbox, als Auslöser für Regeln | v78, Test mit echter Fritzbox fehlt |
| Einheitliches Erscheinungsbild (Material 3) und Einrichtung mit bestehenden Werten | v76 |
| Sonnenschutz komplett in AutoDash einrichten, ohne feste Gerätenamen | v102 |
| Module und neue Versionen direkt aus dem Internet | v104 |
| Vorausschauend heizen und Heizen nach Tagesablauf | v106 |
| Grundsystem auf das Nötige verkleinert, der Rest als zuschaltbare Module | v109 |
| Zugang nur zum Bedienen oder Ansehen | offen |
| Passwort im Heimnetz ändern | offen |

## Neutral bleiben

AutoDash läuft in jedem Haus. Im Code stehen keine Gerätenamen, Räume oder Adressen einer bestimmten Installation. Was die Oberfläche anbietet, richtet sich danach, was in FHEM vorhanden ist und wirklich angeschlossen ist. Fehlt etwas, wird es ausgeblendet statt bemängelt. `bauen.sh` bricht ab, wenn bekannte Hausnamen im Code auftauchen.

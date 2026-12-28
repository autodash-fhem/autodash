# AutoDash

Oberfläche für [FHEM](https://fhem.de), gemacht für Handy und Tablet. Ziel ist eine vollständige Software, die FHEM im Hintergrund nutzt, siehe [ZIEL.md](ZIEL.md). Es liest die Geräte selbst aus FHEM aus und wird komplett im Browser eingerichtet.

- Heizung, Rollläden, Licht, Schalter, Sensoren und Anwesenheit, nach Räumen geordnet
- Assistent, der neue Geräte findet und durch das Einrichten führt
- Geräte umbenennen, einordnen, ersetzen und löschen, mit Papierkorb und Prüfung aller Regeln, in denen sie vorkommen
- Regeln nach dem Muster „Wenn … nur wenn … dann …“, angelegt als normale FHEM-Regeln (notify, at, DOIF, watchdog, sequence)
- Funkgeräte anlernen: HomeMatic, MAX!, EnOcean, Z-Wave, Somfy und Funksteckdosen
- Bluetooth-Sensoren (Shelly BLU, BTHome) über einen Shelly als Empfänger
- Wochenpläne für Heizkörper, mit Vorlagen und Übernahme von anderen Geräten
- Zeitsteuerung und Sonnenschutz für Rollläden
- Push-Nachrichten über ntfy
- Updates für Dashboard, Funktionen und FHEM über das Dashboard selbst

## Installation

Für Raspberry Pi OS, Debian und Ubuntu. Lade `autodash-installer.tar.gz` aus den Releases auf den Server und starte dort:

```
tar xzf autodash-installer.tar.gz
cd autodash-installer
sudo bash start.sh
```

Der Rest läuft im Browser. FHEM wird mitinstalliert, wenn es noch fehlt. Ein vorhandenes FHEM behält alle Geräte und Einstellungen.

> Der Installer ist neu und bisher nur in einer Testumgebung gelaufen, noch nicht auf einem echten Raspberry Pi.

## Grundsystem und Module

Das Grundsystem kann nur, was jeder braucht: Verbindung zu FHEM, Geräte anzeigen und bedienen, Geräte verwalten, Räume, Startseite, Einrichtung und Updates. Alles andere ist ein Modul in `funktionen/<id>/` und lässt sich einzeln laden, ausschalten und entfernen, zum Beispiel Zeitpläne, Regeln, Sonnenschutz, WLAN-Geräte, Funkgeräte, Wetter oder der Werkzeugkasten.

Das Grundsystem kennt kein einzelnes Modul. Module melden sich an festen Plätzen an:

| Platz | Zweck |
|---|---|
| `FHEM.registerScreen({id, render, menu, bereich})` | eigene Seite, auf Wunsch mit Kachel unter „Automatik“, „Mehr“ oder im Werkzeugkasten |
| `FHEM.registerDeviceType(…)` | eigene Gerätekarte |
| `FHEM.on('geraet.karte' / 'geraet.seite' / 'geraet.knopf' / 'geraet.mehr', …)` | Beiträge auf der Karte und der Seite eines Geräts |
| `FHEM.on('start.karte', …)`, `FHEM.on('start.hinweis', …)` | Karte oder Hinweis auf der Startseite |
| `FHEM.on('heute', …)`, `FHEM.on('automatik.kacheln', …)` | Tagesübersicht und Kacheln unter „Automatik“ |
| `FHEM.on('aussen', …)` | Gerät mit der Außentemperatur |
| `FHEM.on('rollo.vonHand', name => …)` | wird vor einer Fahrt von Hand gefragt, ob eine Automatik gleich gegensteuern würde |
| `FHEM.on('fest', name => …)`, `FHEM.on('attribute', …)` | Namen, die sich nicht ändern dürfen, und Attribute, in denen Geräte stehen |
| `GA.wege.<id>` | ein Weg, neue Geräte anzulernen |

Angaben in `paket.json`: `braucht` (kleinste passende Version des Grundsystems), `gruppe`, `icon`, `farbe`, `text`, `kann` und `seite` (so erscheint es auf der Seite „Module“), `brauchtModule`, `geraete` (Vorschlag nur bei passenden Geräten), `bereich` und `suche` (Suchwörter im Geräte-Assistenten), `noetig` (wann der Store es empfiehlt und warum), `nurAufWunsch` (wird nicht von selbst vorgeschlagen), `bisher` (steckte früher im Grundsystem und wird bei bestehenden Installationen einmal nachgeladen, siehe `functions/umstieg.js`).

### Eigenes Modul

`funktionen/hallo/` ist das kleinste vollständige Beispiel: eine Beschreibung (`paket.json`) und ein Programm (`funktion/hallo.js`) mit eigener Seite und Eintrag unter „Mehr“. Zum Ausprobieren beides in eine ZIP-Datei packen und unter „Updates“, „Aus einer Datei einspielen“ laden.

### Veröffentlichen

Eine neue Modulfassung braucht nur eine höhere `version` in `paket.json` und einen Push auf `main`: Nach der Prüfung steht sie im Katalog. Ein neues Grundsystem erscheint erst mit einem Release. Module, die schon das neue Grundsystem brauchen, warten bis dahin.

## Von unterwegs nutzen

In AutoDash unter „Mehr, Von unterwegs“ steht ein Befehl, der auf dem FHEM-Server einen Assistenten startet. Er richtet einen eigenen Eingang ein:

- nginx mit Zertifikat von Let's Encrypt, auf Port 443 oder einem anderen Port
- eine Anmeldung vor FHEM. Jede Anfrage aus dem Internet wird geprüft, fünf falsche Versuche sperren die Adresse für 15 Minuten
- DynDNS (Strato, DuckDNS oder eine eigene Update-Adresse)
- das Zertifikat auch ohne freien Port 80: Ein CNAME-Eintrag gibt die Prüfung an deSEC oder DuckDNS ab

Alles liegt in `/etc/autodash-aussen`, `/usr/local/lib/autodash-aussen`, `/var/lib/autodash-aussen*` und den Diensten `autodash-aussen*`. FHEM und vorhandene Webserver bleiben unverändert, der Assistent entfernt auf Wunsch alles wieder. Die Quellen stehen in `funktionen/zugang/funktion/aussen/`.

> Bisher nur in einer Testumgebung gelaufen, noch nicht an einem echten Internetanschluss.

## Updates

AutoDash sieht im Internet nach neuen Versionen und schlägt Module vor, die zu den vorhandenen Geräten passen. Eingespielt wird nur, was du unter **Admin → Updates** auswählst. Ohne Internet geht es auch mit den ZIP-Dateien aus den Releases.

Die Pakete liegen im Zweig `pakete`, mit `katalog.json` als Verzeichnis. Wer das Repo kopiert und dort einen Tag setzt, bekommt automatisch seine eigene Quelle.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `grundsystem/` | das Dashboard, reines HTML, CSS und JavaScript |
| `funktionen/` | Zusätze, die sich einzeln einspielen, abschalten und entfernen lassen |
| `installer/` | der Einrichtungsassistent |
| `vorlagen/` | Beispiele für eigene Gerätetypen und Seiten |

`bash bauen.sh` prüft alles und legt die Pakete in `dist/` ab.

### Neue Version veröffentlichen

1. Version an drei Stellen gleich setzen: `grundsystem/paket.json`, `BUILD_VERSION` in `core.js`, `?v=` in `index.html`.
2. Unter **Releases → Draft a new release** einen neuen Tag mit derselben Version anlegen, zum Beispiel `v104`, und veröffentlichen. GitHub baut die Pakete und erneuert den Katalog.

### Eigene Funktion

Ein Ordner unter `funktionen/` mit `paket.json` und dem Programm in `funktion/`. Funktionen ändern keine Dateien des Grundsystems, sondern hängen sich mit `FHEM.on()` an vorgesehene Stellen und melden sich mit `FHEM.registerFunktion()` an. `schneefall` ist ein kleines Beispiel.

## Bekannte Einschränkungen

- Der Ferienplaner kennt die Schulferien von Hessen. Eigene Zeiträume gehen überall.
- Die Symbole kommen von einem Server im Internet (jsDelivr).

## Lizenz

Copyright (C) 2026 AutoDash-Projekt

AutoDash ist freie Software unter der GNU General Public License, Version 3, siehe [LICENSE](LICENSE). Wer es weitergibt, auch verändert, gibt den Quellcode unter derselben Lizenz mit. AutoDash kommt ohne jede Gewährleistung.

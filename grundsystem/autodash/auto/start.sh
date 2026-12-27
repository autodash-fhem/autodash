#!/bin/bash
# Verbindet einen MG über iSMART mit FHEM. Aufruf:
#   sudo bash start.sh [Port des MQTT-Servers]      einrichten oder Zugangsdaten ändern
#   sudo bash start.sh entfernen                    alles wieder löschen
# Nutzt https://github.com/SAIC-iSmart-API/saic-python-mqtt-gateway (MIT-Lizenz), feste Fassung.
FASSUNG=444b370a6b0eba4ed578535ac789d1d06a6b0c88
ZIEL=/opt/autodash-auto; KONTO=/etc/autodash-auto.env; DIENST=/etc/systemd/system/autodash-auto.service
cd "$(dirname "$(readlink -f "$0")")" || exit 1
fehler(){ echo; echo "  $1"; echo; exit 1; }
[ "$(uname -s)" = Linux ] || fehler "Das geht nur auf Linux."
[ "$(id -u)" = 0 ] || fehler "Bitte mit sudo starten:  sudo bash $PWD/start.sh"
[ -d /run/systemd/system ] || [ -n "$AUTO_TEST" ] || fehler "Dafür braucht der Server systemd, wie Raspberry Pi OS oder Debian."
if [ "$1" = entfernen ]; then
  systemctl disable --now autodash-auto 2>/dev/null; rm -rf $ZIEL $KONTO $DIENST; systemctl daemon-reload 2>/dev/null
  echo; echo "  Entfernt. Die Zugangsdaten sind gelöscht."; echo; exit 0
fi
PORT=${1:-1883}; [[ $PORT =~ ^[0-9]{2,5}$ ]] || fehler "„$PORT“ ist kein Port."
python3 -c "import socket; socket.create_connection(('127.0.0.1',$PORT),3)" 2>/dev/null || fehler "Auf Port $PORT antwortet kein MQTT-Server. Läuft FHEM auf diesem Server?"
python3 -c 'import sys; sys.exit(sys.version_info<(3,12))' 2>/dev/null || fehler "Nötig ist Python 3.12 oder neuer, hier läuft $(python3 -V 2>&1). Raspberry Pi OS und Debian bringen es ab Version 13 (trixie) mit."

echo; echo "  Programme werden geladen, das dauert ein paar Minuten …"
if ! python3 -c 'import ensurepip, venv' 2>/dev/null; then apt-get update -qq && apt-get install -y -qq python3-venv >/dev/null || fehler "python3-venv ließ sich nicht installieren."; fi
NEU=$ZIEL.neu; rm -rf $NEU; mkdir -p $NEU/gateway || fehler "$ZIEL lässt sich nicht anlegen."
python3 - $FASSUNG $NEU/gateway <<'P' || fehler "Das Programm ließ sich nicht von GitHub laden. Hat der Server Internet?"
import io,os,sys,tarfile,urllib.request
f,ziel=sys.argv[1:]
d=urllib.request.urlopen(f'https://codeload.github.com/SAIC-iSmart-API/saic-python-mqtt-gateway/tar.gz/{f}',timeout=60).read()
with tarfile.open(fileobj=io.BytesIO(d)) as t:
    for m in t.getmembers():
        n=m.name.split('/',1)[-1]
        if m.isfile() and (n.startswith('src/') or n=='LICENSE.txt') and '..' not in n:
            z=os.path.join(ziel,n.removeprefix('src/')); os.makedirs(os.path.dirname(z),exist_ok=True); open(z,'wb').write(t.extractfile(m).read())
P
python3 -m venv $ZIEL.venv-neu && $ZIEL.venv-neu/bin/pip install -q --disable-pip-version-check saic-ismart-client-ng==0.10.0 httpx==0.28.1 inflection==0.5.1 apscheduler==3.11.2 python-dotenv==1.2.2 aiomqtt==2.5.1 || fehler "Die Bausteine ließen sich nicht installieren."
systemctl stop autodash-auto 2>/dev/null
cp autodash_auto.py $NEU/ && rm -rf $ZIEL && mv $NEU $ZIEL && mv $ZIEL.venv-neu $ZIEL/venv || fehler "Die Dateien ließen sich nicht ablegen."
chmod -R go=rX $ZIEL

while :; do
  echo; echo "  Zugang zur iSMART-App. Am besten ein eigenes Konto, für das du das Auto freigegeben hast."
  read -rp "  E-Mail oder Handynummer: " U </dev/tty || exit 1
  LAND=; [[ $U == *@* ]] || { read -rp "  Ländervorwahl [49]: " LAND </dev/tty; LAND=${LAND:-49}; }
  read -rsp "  Passwort (wird nicht angezeigt): " P </dev/tty; echo
  [ -n "$U" ] && [ -n "$P" ] || continue
  echo "  Anmeldung wird geprüft …"
  SAIC_USER="$U" SAIC_PASSWORD="$P" SAIC_PHONE_COUNTRY_CODE="$LAND" $ZIEL/venv/bin/python -I $ZIEL/autodash_auto.py pruefen 2>/dev/null && break
  read -rp "  Noch einmal versuchen? [J/n] " A </dev/tty; [[ $A == [nN]* ]] && fehler "Abgebrochen. Es läuft noch nichts."
done
# Nur für root lesbar; systemd reicht die Daten an den Dienst weiter
q(){ local s=${1//\\/\\\\}; s=${s//\"/\\\"}; s=${s//\$/\\\$}; s=${s//\`/\\\`}; printf '"%s"' "$s"; }
(umask 077; { echo "SAIC_USER=$(q "$U")"; echo "SAIC_PASSWORD=$(q "$P")"; [ -z "$LAND" ] || echo "SAIC_PHONE_COUNTRY_CODE=$(q "$LAND")"; echo "MQTT_URI=tcp://127.0.0.1:$PORT"; } >$KONTO)
unset P
cat >$DIENST <<T
[Unit]
Description=AutoDash: MG über iSMART
After=network-online.target fhem.service
Wants=network-online.target

[Service]
EnvironmentFile=$KONTO
ExecStart=$ZIEL/venv/bin/python -I $ZIEL/autodash_auto.py
DynamicUser=yes
Restart=always
RestartSec=300
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
NoNewPrivileges=yes
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX

[Install]
WantedBy=multi-user.target
T
[ -n "$AUTO_TEST" ] && exit 0
systemctl daemon-reload && systemctl enable -q autodash-auto && systemctl restart autodash-auto; sleep 8
systemctl is-active -q autodash-auto || fehler "Der Dienst ist nicht gestartet. Mehr dazu:  sudo journalctl -u autodash-auto -n 30"
cat <<T

  Fertig. In AutoDash erscheint das Auto in den nächsten Minuten.

T

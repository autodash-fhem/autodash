#!/bin/bash
# AutoDash von unterwegs nutzen: startet den Assistenten, der danach im Browser läuft.
# Aufruf:  sudo bash start.sh [Adresse des Dashboards auf diesem Server]
cd "$(dirname "$(readlink -f "$0")")" || exit 1
fehler(){ echo; echo "  $1"; echo; exit 1; }
[ "$(uname -s)" = Linux ] || fehler "Das geht nur auf Linux."
[ "$(id -u)" = 0 ] || fehler "Bitte mit sudo starten:  sudo bash $PWD/start.sh"
command -v apt-get >/dev/null || fehler "Unterstützt werden Raspberry Pi OS, Debian und Ubuntu."
command -v python3 >/dev/null || { apt-get update -qq && apt-get install -y -qq python3; } || fehler "Python ließ sich nicht installieren. Hat der Server Internet?"
PORT=${AUSSEN_PORT:-8098}
# Der Code verhindert, dass jemand anderes im Netz den Assistenten bedient
CODE=$(python3 -c 'import secrets; print("".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(10)))')
IP=$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -m1 -E '^[0-9]+\.' || true)
# Eine eigene Kopie nur für root, damit sich während der Einrichtung nichts ändert
rm -rf /run/autodash-aussen-assistent; mkdir -m 700 /run/autodash-aussen-assistent && cp -r assistent.py assistent.html programm /run/autodash-aussen-assistent/ || fehler "Die Dateien ließen sich nicht kopieren."
O=/run/autodash-aussen-assistent
(umask 077; printf 'AUSSEN_CODE=%s\nAUSSEN_PORT=%s\nAUSSEN_DASHBOARD=%s\n' "$CODE" "$PORT" "${1:-}" >$O/env)
if [ -d /run/systemd/system ]; then
  systemctl stop autodash-aussen-assistent 2>/dev/null; systemctl reset-failed autodash-aussen-assistent 2>/dev/null
  systemd-run --quiet --collect --unit=autodash-aussen-assistent --property=EnvironmentFile=$O/env python3 -I $O/assistent.py || fehler "Der Assistent ließ sich nicht starten."
else
  (set -a; . $O/env; set +a; exec nohup python3 -I $O/assistent.py >/var/log/autodash-aussen-assistent.log 2>&1) &
fi
for _ in 1 2 3 4 5 6 7 8 9 10; do
  sleep 0.5; python3 -c "import socket; socket.create_connection(('127.0.0.1',$PORT),1)" 2>/dev/null && OK=1 && break
done
[ -n "$OK" ] || fehler "Der Assistent antwortet nicht. Ist Port $PORT schon belegt?"
cat <<T

  Der Assistent ist bereit.

  Öffne auf Handy oder Computer in deinem Heimnetz diese Adresse:

      http://${IP:-IP-des-Servers}:$PORT/?code=$CODE

  Dieses Fenster kannst du danach schließen.

T

#!/bin/bash
# AutoDash-Installer: startet den Assistenten, der danach im Browser läuft.
# Aufruf:  sudo bash start.sh
cd "$(dirname "$(readlink -f "$0")")" || exit 1
fehler(){ echo; echo "  $1"; echo; exit 1; }
[ "$(uname -s)" = Linux ] || fehler "Der Installer läuft nur auf Linux."
[ "$(id -u)" = 0 ] || fehler "Bitte mit Administratorrechten starten:  sudo bash start.sh"
command -v apt-get >/dev/null || fehler "Unterstützt werden Raspberry Pi OS, Debian und Ubuntu."
if ! command -v python3 >/dev/null; then
  echo "Python wird installiert …"
  apt-get update -qq && apt-get install -y -qq python3 || fehler "Python ließ sich nicht installieren. Hat der Server Internet?"
fi
PORT=${AUTODASH_PORT:-8099}
# Der Code verhindert, dass jemand anderes im Netz den Assistenten bedient
CODE=$(python3 -c 'import secrets; print("".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(10)))')
IP=$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -m1 -E '^[0-9]+\.' || true)
if [ -d /run/systemd/system ]; then
  # Als eigener Dienst, damit ein Verbindungsabbruch die Installation nicht stoppt
  systemctl stop autodash-installer 2>/dev/null; systemctl reset-failed autodash-installer 2>/dev/null
  # Code über eine nur für root lesbare Datei, nicht über die Befehlszeile
  (umask 077; printf 'AUTODASH_CODE=%s\nAUTODASH_PORT=%s\n' "$CODE" "$PORT" >/run/autodash-installer.env)
  systemd-run --quiet --collect --unit=autodash-installer --property=EnvironmentFile=/run/autodash-installer.env \
    python3 -I "$PWD/installer/server.py" || fehler "Der Assistent ließ sich nicht starten."
else
  AUTODASH_CODE=$CODE AUTODASH_PORT=$PORT nohup python3 -I "$PWD/installer/server.py" >/var/log/autodash-installer.log 2>&1 &
fi
for _ in 1 2 3 4 5 6 7 8 9 10; do
  sleep 0.5; python3 -c "import socket; socket.create_connection(('127.0.0.1',$PORT),1)" 2>/dev/null && OK=1 && break
done
[ -n "$OK" ] || fehler "Der Assistent antwortet nicht. Ist Port $PORT schon belegt?"
cat <<T

  AutoDash ist bereit zum Einrichten.

  Öffne auf Handy oder Computer im selben Netz diese Adresse:

      http://${IP:-IP-des-Servers}:$PORT/?code=$CODE

  Dieses Fenster kannst du danach schließen.

T

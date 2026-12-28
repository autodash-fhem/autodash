# Letzter Schritt auf dem neuen Server (bei Proxmox auf dem Wirt). Davor stehen die Werte, siehe wechsel.py.
# Wartet, bis der alte Server aus ist, übernimmt seine Adresse und die Funksticks und startet FHEM.
# Später eingesteckte Sticks reicht es noch einen Tag lang nach.
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
exec >>/var/log/autodash-umzug.log 2>&1
sag(){ echo "$(date '+%F %T') $*"; }
drin(){ if [ -n "$CT" ]; then pct exec "$CT" -- "$@"; else "$@"; fi; }
aufraeumen(){
  H=$(getent passwd "$NUTZER" | cut -d: -f6); F="$H/.ssh/authorized_keys"; T=$(mktemp); grep -v ' autodash-umzug$' "$F" >"$T"; cat "$T" >"$F"; rm -f "$T"
  rm -f /etc/sudoers.d/autodash-umzug
}
drinnen_da(){ for s in $STICKS; do [ -e "$s" ] || return 1; done; }
fehlende(){ for s in $STICKS; do [ -e "$s" ] || echo "$s"; done; }
# Trägt vorhandene Sticks beim Container ein. Fehlende dürfen nicht drinstehen, sonst startet er nicht.
durchreichen(){
  K=$(pct config "$CT"); NEU=0
  for s in $STICKS; do
    E=$(echo "$K" | grep -E "^dev[0-9]+: (path=)?$s(,|\$)" | cut -d: -f1 | head -1)
    if [ -e "$s" ]; then
      [ -n "$E" ] && continue
      for i in $(seq 0 40); do echo "$K" | grep -q "^dev$i:" || break; done
      pct set "$CT" "--dev$i" "$s,gid=20,mode=0660" && NEU=1 && sag "Stick $s als dev$i"; K=$(pct config "$CT")
    elif [ -n "$E" ]; then pct set "$CT" --delete "$E"; K=$(pct config "$CT"); fi
  done
}
web_da(){ for _ in $(seq 1 "$1"); do drin bash -c "exec 3<>/dev/tcp/127.0.0.1/$WEB" 2>/dev/null && return 0; sleep 2; done; return 1; }
merken(){ # für AutoDash auf dem neuen Server
  L=$(fehlende | sed 's/.*/"&"/' | paste -sd,); drin bash -c "cat >$ZIEL && chown fhem:dialout $ZIEL" <<E
{"zeit":$(date +%s),"fehlt":[$L],"ip":"$IP"}
E
}
starten(){
  if [ -n "$CT" ]; then
    durchreichen; pct set "$CT" --onboot 1; pct config "$CT" | grep -q "^description: autodash-umzug" && pct set "$CT" --delete description; pct shutdown "$CT" --timeout 60 --forceStop 1 || pct stop "$CT"; sleep 2
    pct start "$CT" || { sag "Container startet nicht, Sticks wieder weg"; for d in $(pct config "$CT" | grep -oE '^dev[0-9]+'); do pct set "$CT" --delete "$d"; done; pct start "$CT"; }
    for _ in $(seq 1 30); do pct exec "$CT" -- true && break; sleep 2; done; sleep 3
  fi
  drin systemctl enable fhem.service; drin systemctl restart fhem.service
}
sag "Beginn"; aufraeumen
if [ -n "$IP" ]; then
  # Der alte Server schaltet sich aus. Erst wenn seine Adresse frei ist, darf der Container sie bekommen
  n=0; for _ in $(seq 1 1800); do if ping -c1 -W1 "$IP" >/dev/null 2>&1; then n=0; else n=$((n+1)); fi; [ $n -ge 5 ] && break; sleep 2; done
  if [ $n -lt 5 ]; then sag "Alter Server ist nach einer Stunde noch da, behalte die eigene Adresse"; IP=
  else
    N=$(pct config "$CT" | sed -n 's/^net0: //p' | tr ',' '\n' | grep -vE '^(ip|gw)=' | paste -sd,)
    pct set "$CT" --net0 "$N,ip=$IP/$NETZ,gw=$GW" && sag "Adresse $IP übernommen"
  fi
fi
# Fünf Minuten Zeit zum Umstecken, danach startet FHEM auch ohne Funk
if [ -n "$CT" ]; then for _ in $(seq 1 150); do drinnen_da && break; sleep 2; done; sleep 3; fi
starten
if web_da 90; then sag "FHEM läuft"; else sag "FHEM antwortet nicht auf Port $WEB"; fi
merken
if [ -n "$CT" ]; then
  for _ in $(seq 1 8640); do
    [ -z "$(fehlende)" ] && break; V=$(fehlende); sleep 10; [ "$(fehlende)" = "$V" ] && continue
    sleep 15; sag "Stick nachgesteckt"; starten; web_da 90; merken
  done
fi
sag "Ende"; rm -rf /usr/local/lib/autodash-umzug

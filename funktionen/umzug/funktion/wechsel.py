"""Schaltet FHEM vom alten auf den neuen Server um. Läuft auf dem alten Server als root (autodash-umzug.service),
weil FHEM sich dabei selbst anhält. Geht etwas schief, bevor der neue Server übernimmt, startet das alte FHEM wieder.
"""
import json
import os
import re
import shlex
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MARKE = 'autodash-umzug'
FEST = json.load(open(f'/usr/local/lib/{MARKE}/fest.json', encoding='utf-8'))
ARBEIT, ORDNER, DIENST = FEST['arbeit'], FEST['ordner'], FEST['dienst']


STAND = {'schritt': 'anhalten'}


def status(schritt, text='', **mehr):
    STAND['schritt'] = schritt
    n = os.path.join(ARBEIT, 'status')
    with open(n + '.neu', 'w', encoding='utf-8') as f:
        json.dump({'schritt': schritt, 'text': text, 'zeit': int(time.time()), **mehr}, f)
    os.chown(n + '.neu', FEST['nutzer'], -1)
    os.replace(n + '.neu', n)


class Auskunft(BaseHTTPRequestHandler):
    """Solange FHEM steht, sagt dieses Programm der offenen Seite an FHEMs Stelle, wie weit der Umzug ist."""
    timeout = 10

    def do_GET(self):
        b = json.dumps(STAND).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def log_message(self, *_):
        pass


def auskunft(port):
    for _ in range(5):
        try:
            s = ThreadingHTTPServer(('', int(port)), Auskunft)
            threading.Thread(target=s.serve_forever, daemon=True).start()
            return s
        except OSError:
            time.sleep(1)
    return None


def ausschalten():
    """Der neue Server wartet, bis dieser hier aus ist. Bleibt das Herunterfahren hängen, hilft der Wächter nach."""
    subprocess.run(['systemd-run', f'--unit={MARKE}-aus', '--collect', '--property=DefaultDependencies=no', '/bin/sh', '-c',
                    'sleep 120; systemctl poweroff --force; sleep 40; sync; systemctl poweroff --force --force'], capture_output=True)
    time.sleep(10)  # damit die offene Seite den letzten Schritt noch erfährt
    subprocess.run(['systemctl', 'poweroff', '-i'], capture_output=True)
    time.sleep(300)


def weg():
    subprocess.run(['systemctl', 'disable', '--now', f'{MARKE}.path'], capture_output=True)
    for n in (f'/etc/systemd/system/{MARKE}.path', f'/etc/systemd/system/{MARKE}.service', f'/usr/local/lib/{MARKE}/wechsel.py', f'/usr/local/lib/{MARKE}/abschluss.sh', f'/usr/local/lib/{MARKE}/fest.json'):
        if os.path.exists(n):
            os.remove(n)
    os.rmdir(f'/usr/local/lib/{MARKE}')
    subprocess.run(['systemctl', 'daemon-reload'])


def pruef(muster, wert):
    if not re.fullmatch(muster, str(wert)):
        raise RuntimeError(f'Unerwarteter Wert: {wert!r}')
    return str(wert)


def main():
    los = os.path.join(ARBEIT, 'los')
    with open(los, encoding='utf-8') as f:
        was = f.read().strip()
    os.remove(los)
    if was == 'weg':
        return weg()
    if was != 'los':
        return None
    # plan gehört dem Benutzer fhem: alles prüfen, was daraus in einen Befehl geht
    p = json.load(open(os.path.join(ARBEIT, 'plan'), encoding='utf-8'))
    z, alt = p['ziel'], p['alt']
    host, port, nutzer = pruef(r'[A-Za-z0-9][\w.-]*', z['host']), pruef(r'\d{2,5}', z['port']), pruef(r'[a-z_][\w.-]*', z['nutzer'])
    ct = pruef(r'[1-9]\d{2,8}', p['ct']) if p['art'] == 'proxmox' else ''
    ssh = ['ssh', '-T', '-p', port, '-i', f'{ARBEIT}/schluessel', '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12', '-o', 'ServerAliveInterval=15',
           '-o', 'LogLevel=ERROR', '-o', 'StrictHostKeyChecking=yes', '-o', f'UserKnownHostsFile={ARBEIT}/bekannt', f'{nutzer}@{host}']
    sudo = [] if nutzer == 'root' else ['sudo', '-n']
    innen = ['pct', 'exec', ct, '--'] if ct else []

    def fern(b, skript=None, stdin=None, frist=900):
        r = subprocess.run([*ssh, shlex.join([*sudo, *b])], capture_output=True, timeout=frist, **({'stdin': stdin} if stdin else {'input': (skript or '').encode()}))
        if r.returncode:
            raise RuntimeError((r.stderr or r.stdout).decode(errors='replace').strip()[-400:] or 'Der neue Server meldet einen Fehler.')
        return r.stdout.decode(errors='replace')

    web = pruef(r'\d{2,5}', alt['port'])
    steht, melder = False, None
    try:
        fern([*innen, 'test', '-d', f'{ORDNER}.umzug'])  # erst sehen, ob der neue Server da ist, dann anhalten
        status('anhalten')
        steht = True
        subprocess.run(['systemctl', 'stop', DIENST], check=True, timeout=180)
        time.sleep(1)
        melder = auskunft(web)
        # Endgültige Kopie erst jetzt: Somfy-Rollläden zählen ihre Funkcodes fort, der letzte Stand ist entscheidend
        status('kopieren')
        fern([*innen, 'bash', '-s'], f'set -e; systemctl stop fhem.service 2>/dev/null || true; rm -rf {ORDNER}.umzug; mkdir -p {ORDNER}.umzug')
        t = subprocess.Popen(['tar', '-C', ORDNER, *(f'--exclude={x}' for x in FEST['nicht']), '-czf', '-', '.'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        fern([*innen, 'tar', '-xzf', '-', '-C', f'{ORDNER}.umzug'], stdin=t.stdout, frist=7200)
        t.stdout.close()
        if t.wait():
            raise RuntimeError('FHEM ließ sich nicht vollständig einpacken.')
        status('vergleichen')
        pruefsumme = "cd {} && find . -type f " + ' '.join(f"-not -path '{x}/*'" for x in FEST['nicht']) + " -size -200M -print0 | sort -z | xargs -0 sha256sum | sha256sum"
        hier = subprocess.run(['bash', '-c', pruefsumme.format(shlex.quote(ORDNER))], capture_output=True, text=True, env=dict(os.environ, LC_ALL='C')).stdout.split()[0]
        dort = fern([*innen, 'env', 'LC_ALL=C', 'bash', '-c', pruefsumme.format(shlex.quote(ORDNER + '.umzug'))]).split()[0]
        if hier != dort:
            raise RuntimeError('Die Kopie stimmt nicht mit dem Original überein.')
        status('tauschen')
        zeit = time.strftime('%Y%m%d-%H%M%S')
        fern([*innen, 'bash', '-s'], f'''set -e
rm -rf {ORDNER}.umzug/{FEST['web']}/erweiterungen/umzug/fertig.json
chown -R fhem:dialout {ORDNER}.umzug; chmod 755 {ORDNER}.umzug
[ ! -e {ORDNER} ] || mv {ORDNER} {ORDNER}.vor-umzug-{zeit}
mv {ORDNER}.umzug {ORDNER}
''')
        ipmit = bool(ct and p.get('ipmit'))
        if ipmit:
            for w in (alt['ip'], alt['gw']):
                pruef(r'(\d{1,3}\.){3}\d{1,3}', w)
        werte = {'ORDNER': ORDNER, 'ZIEL': f"{ORDNER}/{FEST['web']}/erweiterungen/umzug/fertig.json", 'CT': ct, 'WEB': web, 'IP': alt['ip'] if ipmit else '', 'NETZ': pruef(r'\d{1,2}', alt['netz']) if ipmit else '', 'GW': alt['gw'] if ipmit else '',
                 'NUTZER': nutzer, 'STICKS': ' '.join(pruef(r'/dev/[\w./:+-]+', s['pfad']) for s in alt['sticks'])}
        with open(f'/usr/local/lib/{MARKE}/abschluss.sh', encoding='utf-8') as f:
            skript = f.read()
        kopf = ''.join(f'{k}={shlex.quote(v)}\n' for k, v in werte.items())
        fern(['bash', '-s'], f'''set -e
mkdir -p /usr/local/lib/{MARKE}
cat >/usr/local/lib/{MARKE}/abschluss.sh <<'AUTODASH_ENDE'
{kopf}{skript}
AUTODASH_ENDE
systemctl reset-failed {MARKE}-abschluss.service 2>/dev/null || true
systemd-run --unit={MARKE}-abschluss --collect /bin/bash /usr/local/lib/{MARKE}/abschluss.sh
''')
        # Ab hier gehört das Haus dem neuen Server. Das alte FHEM darf nie wieder parallel laufen
        subprocess.run(['systemctl', 'disable', DIENST], capture_output=True)
        steht = False
        status('ausschalten' if ipmit else 'uebergeben')
        for n in ('schluessel', 'schluessel.pub', 'bekannt', 'frage', 'module'):
            if os.path.exists(f'{ARBEIT}/{n}'):
                os.remove(f'{ARBEIT}/{n}')
        try:
            weg()
        except OSError:  # Reste stören nicht, ausschalten muss er sich trotzdem
            pass
        if ipmit:
            ausschalten()
    except Exception as x:  # noqa: BLE001
        status('fehler', f'{x}'[:400] + (' Das alte FHEM läuft wieder.' if steht else ''), bei='umschalten')
        if melder:
            melder.shutdown()
            melder.server_close()
        if steht:
            subprocess.run(['systemctl', 'start', DIENST])
        sys.exit(1)
    return None


if __name__ == '__main__':
    main()

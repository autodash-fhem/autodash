"""Richtet die Verbindung zum MG ohne Administratorrechte ein. FHEM ruft das Programm auf:
  selbst.py einrichten <Ordner> <MQTT-Port>   laden, Anmeldung prüfen, starten
  selbst.py starten <Ordner>                  starten, falls es nicht schon läuft (alle fünf Minuten)
  selbst.py stoppen <Ordner>
Die Zugangsdaten schreibt FHEM vorher nach <Ordner>/konto.neu. Der Fortschritt steht in <Ordner>/status.
Wer Befehle in FHEM ausführen darf, kann diese Dateien lesen.
"""
import fcntl
import hashlib
import io
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import time
import urllib.request

FASSUNG = '444b370a6b0eba4ed578535ac789d1d06a6b0c88'
BAUSTEINE = ['saic-ismart-client-ng==0.10.0', 'httpx==0.28.1', 'inflection==0.5.1', 'apscheduler==3.11.2',
             'python-dotenv==1.2.2', 'aiomqtt==2.5.1']
PIP = '25.3'
MARKE = f'{FASSUNG} {" ".join(BAUSTEINE)} {sys.version_info[0]}.{sys.version_info[1]}'
HIER = os.path.dirname(os.path.abspath(__file__))
DIENST = '/etc/systemd/system/autodash-auto.service'


class Fehler(Exception):
    pass


def status(schritt, text=''):
    with open('status.neu', 'w', encoding='utf-8') as f:
        json.dump({'schritt': schritt, 'text': text, 'zeit': int(time.time())}, f)
    os.replace('status.neu', 'status')


def abkoppeln():
    """FHEM soll nicht warten, und seine offenen Verbindungen gehören nicht in dieses Programm."""
    if os.fork():
        os._exit(0)
    os.setsid()
    if os.fork():
        os._exit(0)
    os.closerange(3, 4096)
    null = os.open(os.devnull, os.O_RDWR)
    for n in (0, 1, 2):
        os.dup2(null, n)
    if null > 2:
        os.close(null)


def sperre(name):
    """Gibt die offene Datei zurück oder None, wenn schon ein anderes Programm sie hält."""
    f = open(name, 'a+', encoding='utf-8')
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        return None
    return f


def stoppen():
    for _ in range(40):
        s = sperre('lauf')
        if s:
            s.close()
            return
        with open('lauf', encoding='utf-8') as f:
            pid = f.read().strip()
        if pid.isdigit():
            try:
                os.kill(int(pid), signal.SIGTERM if _ < 20 else signal.SIGKILL)
            except ProcessLookupError:
                pass
        time.sleep(0.5)


def holen(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read()


def laden():
    try:
        with open('programm/marke', encoding='utf-8') as f:
            if f.read() == MARKE:
                return
    except OSError:
        pass
    status('laden')
    shutil.rmtree('programm', ignore_errors=True)
    os.makedirs('programm/gateway')
    try:
        archiv = holen(f'https://codeload.github.com/SAIC-iSmart-API/saic-python-mqtt-gateway/tar.gz/{FASSUNG}')
        angaben = json.loads(holen(f'https://pypi.org/pypi/pip/{PIP}/json'))
        rad = next(u for u in angaben['urls'] if u['packagetype'] == 'bdist_wheel')
        pip = holen(rad['url'])
    except OSError as e:
        raise Fehler(f'Das Programm ließ sich nicht laden. Hat der Server Internet? ({e})') from e
    if hashlib.sha256(pip).hexdigest() != rad['digests']['sha256']:
        raise Fehler('Ein Baustein kam beschädigt an. Versuch es noch einmal.')
    with tarfile.open(fileobj=io.BytesIO(archiv)) as t:
        for m in t.getmembers():
            n = m.name.split('/', 1)[-1]
            if m.isfile() and (n.startswith('src/') or n == 'LICENSE.txt') and '..' not in n:
                z = os.path.join('programm/gateway', n.removeprefix('src/'))
                os.makedirs(os.path.dirname(z), exist_ok=True)
                with open(z, 'wb') as f:
                    f.write(t.extractfile(m).read())
    # Ohne pip in Python selbst: Debian liefert es nur mit einem Zusatzpaket, und das bräuchte root
    rad_datei = os.path.abspath(f'programm/pip-{PIP}-py3-none-any.whl')
    with open(rad_datei, 'wb') as f:
        f.write(pip)
    r = subprocess.run([sys.executable, '-m', 'venv', '--without-pip', 'programm/venv'], capture_output=True, text=True)
    if r.returncode == 0:
        r = subprocess.run(['programm/venv/bin/python', rad_datei + '/pip', 'install', '-q', '--no-cache-dir',
                            '--disable-pip-version-check', '--only-binary', ':all:', *BAUSTEINE],
                           capture_output=True, text=True, timeout=1500)
    if r.returncode:
        raise Fehler('Die Bausteine ließen sich nicht installieren: ' + (r.stderr or r.stdout).strip()[-300:])
    os.remove(rad_datei)
    with open('programm/marke', 'w', encoding='utf-8') as f:
        f.write(MARKE)


def umgebung(datei):
    with open(datei, encoding='utf-8') as f:
        k = json.load(f)
    e = {x: os.environ[x] for x in ('PATH', 'LANG', 'HTTPS_PROXY', 'SSL_CERT_FILE', 'TZ') if x in os.environ}
    e.update(SAIC_USER=k['nutzer'], SAIC_PASSWORD=k['passwort'], LOG_LEVEL='WARNING', HOME=os.getcwd())
    if k.get('land'):
        e['SAIC_PHONE_COUNTRY_CODE'] = k['land']
    return e, k


def befehl(*mehr):
    shutil.copy(os.path.join(HIER, 'autodash_auto.py'), 'programm/autodash_auto.py')
    return [os.path.abspath('programm/venv/bin/python'), '-I', os.path.abspath('programm/autodash_auto.py'), *mehr]


def einrichten(port):
    if os.path.exists(DIENST):
        raise Fehler('Auf dem Server läuft schon der Dienst aus dem Befehl. Ändere die Zugangsdaten mit demselben Befehl.')
    if sys.version_info < (3, 12):
        raise Fehler(f'Nötig ist Python 3.12 oder neuer, auf dem Server läuft {sys.version.split()[0]}. '
                     'Raspberry Pi OS bringt es ab der Fassung „trixie“ mit.')
    try:
        socket.create_connection(('127.0.0.1', int(port)), 5).close()
    except OSError as e:
        raise Fehler(f'Der MQTT-Server antwortet nicht auf Port {port}.') from e
    laden()
    status('anmelden')
    e, k = umgebung('konto.neu')
    r = subprocess.run(befehl('pruefen'), env=e, capture_output=True, text=True, timeout=120)
    if r.returncode:
        raise Fehler(r.stdout.strip() or 'Die Anmeldung ließ sich nicht prüfen: ' + r.stderr.strip()[-200:])
    k['port'] = int(port)
    with open(os.open('konto.neu', os.O_WRONLY | os.O_TRUNC), 'w', encoding='utf-8') as f:
        json.dump(k, f)
    stoppen()
    os.replace('konto.neu', 'konto')
    status('fertig', r.stdout.strip())


def starten():
    if os.path.exists(DIENST) or not os.path.exists('konto') or not os.path.exists('programm/marke'):
        return
    s = sperre('lauf')
    if not s:
        return
    s.truncate(0)
    s.write(str(os.getpid()))
    s.flush()
    e, k = umgebung('konto')
    e['MQTT_URI'] = f'tcp://127.0.0.1:{k["port"]}'
    os.set_inheritable(s.fileno(), True)  # die Sperre gilt, solange das Programm läuft
    log = os.open('meldungen.log', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    os.dup2(log, 1)
    os.dup2(log, 2)
    os.close(log)
    b = befehl()
    os.execve(b[0], b, e)


if __name__ == '__main__':
    # FHEM ignoriert SIGCHLD und vererbt das. Ohne diese Zeile gälte jeder Aufruf als geglückt
    signal.signal(signal.SIGCHLD, signal.SIG_DFL)
    was, ordner = sys.argv[1:3]
    os.umask(0o077)
    os.chdir(ordner)
    if was == 'stoppen':
        stoppen()
        sys.exit()
    abkoppeln()
    if was == 'starten':
        starten()
    elif was == 'einrichten':
        wache = sperre('einrichtung')
        if wache:
            try:
                status('pruefen')
                einrichten(sys.argv[3])
            except Exception as x:  # noqa: BLE001
                if os.path.exists('konto.neu'):
                    os.remove('konto.neu')
                status('fehler', str(x) if isinstance(x, Fehler) else f'Unerwarteter Fehler: {x!r}'[:300])
            wache.close()
            starten()

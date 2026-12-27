"""AutoDash-Installer: kleiner Webdienst für den Einrichtungsassistenten.

Läuft nur während der Einrichtung, mit Administratorrechten und nur mit der
Standardbibliothek von Python. Jeder Zugriff braucht den Code aus start.sh.
Er beendet sich nach der Einrichtung oder nach einer Stunde ohne Bedienung.

  /              Oberfläche (index.html)
  /api/pruefen   Voraussetzungen des Servers
  /api/ort       Ortssuche für Sonnenauf- und -untergang
  /api/start     Installation starten
  /api/stand     Fortschritt
  /api/ende      Assistent beenden
"""
import base64, datetime, hmac, http.cookies, json, os, platform, pwd, re, shutil, socket, ssl
import subprocess, threading, time, urllib.error, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HIER = os.path.dirname(os.path.abspath(__file__))
PAKET = os.path.dirname(HIER)
CODE = os.environ.get('AUTODASH_CODE', '')
PORT = int(os.environ.get('AUTODASH_PORT', '8099'))
FHEM = '/opt/fhem'
QUELLE = os.environ.get('AUTODASH_FHEM_QUELLE', 'https://debian.fhem.de').rstrip('/')
ORTSSUCHE = os.environ.get('AUTODASH_ORTSSUCHE', 'https://geocoding-api.open-meteo.com/v1/search')
SCHLUESSEL = '/usr/share/keyrings/debianfhemde-archive-keyring.gpg'
LISTE = '/etc/apt/sources.list.d/fhem.list'
# Liegt, solange eine Neuinstallation nicht fertig ist. Bricht sie ab, gilt das halb
# eingerichtete FHEM beim nächsten Start nicht als vorhandene Installation.
MARKE = '/var/lib/autodash-installer/neuinstallation'
PERL = ['libdevice-serialport-perl', 'libio-socket-ssl-perl', 'libwww-perl', 'libjson-perl', 'libjson-xs-perl',
        'libtimedate-perl', 'libxml-simple-perl', 'libxml-libxml-perl', 'libcrypt-rijndael-perl', 'libcrypt-cbc-perl']


class Fehler(Exception):
    pass


def lies(pfad, standard=''):
    try:
        with open(pfad, encoding='utf-8', errors='replace') as f:
            return f.read()
    except OSError:
        return standard


# ── FHEM ansprechen ──────────────────────────────────────
class Fhem:
    def __init__(self, port=8083, web='fhem', https=False, name='', passwort=''):
        self.url = f"{'https' if https else 'http'}://127.0.0.1:{port}/{web}"
        self.auth = 'Basic ' + base64.b64encode(f'{name}:{passwort}'.encode()).decode() if name else None
        self.ctx = ssl._create_unverified_context() if https else None  # nur dieser Rechner selbst

    def holen(self, pfad='', daten=None, anmelden=True):
        r = urllib.request.Request(self.url + pfad, data=daten)
        if anmelden and self.auth:
            r.add_header('Authorization', self.auth)
        return urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=self.ctx)).open(r, timeout=20)

    def befehl(self, cmd):
        # FHEM trennt Befehle am Semikolon, ein doppeltes steht für das Zeichen selbst
        with self.holen('?XHR=1') as a:
            token = a.headers.get('X-FHEM-csrfToken', '')
        d = urllib.parse.urlencode({'cmd': cmd.replace(';', ';;'), 'XHR': '1', 'fwcsrf': token}).encode()
        with self.holen('', d) as a:
            return a.read().decode('utf-8', 'replace').strip()

    def setze(self, cmd, erlaubt=''):
        antwort = self.befehl(cmd)
        if antwort and not (erlaubt and re.search(erlaubt, antwort)):
            raise Fehler('FHEM meldet: ' + antwort[:300])

    def geraete(self, spec):
        try:
            return json.loads(self.befehl('jsonlist2 ' + spec)).get('Results', [])
        except ValueError:
            return []


def fhem_cfg():
    """Port, Pfad und HTTPS der ersten Weboberfläche aus einer vorhandenen fhem.cfg."""
    t = lies(FHEM + '/fhem.cfg')
    m = re.search(r'^\s*define\s+(\S+)\s+FHEMWEB\s+(?:IPV6:)?(\d+)', t, re.M)
    if not m:
        return {'port': 8083, 'web': 'fhem', 'https': False}
    att = lambda a: re.search(r'^\s*attr\s+%s\s+%s\s+(\S+)' % (re.escape(m[1]), a), t, re.M)
    return {'port': int(m[2]), 'web': att('webname')[1] if att('webname') else 'fhem', 'https': bool(att('HTTPS') and att('HTTPS')[1] == '1')}


# ── Voraussetzungen ──────────────────────────────────────
def fhem_da():
    return os.path.exists(FHEM + '/fhem.pl') and not os.path.exists(MARKE)


def port_belegt(p):
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(('127.0.0.1', p)) == 0


def internet():
    try:
        urllib.request.urlopen(QUELLE + '/', timeout=8).close()
        return True
    except urllib.error.HTTPError:
        return True  # Server hat geantwortet
    except Exception:
        return False


def zeitzone():
    z = os.path.realpath('/etc/localtime')
    return z.split('/zoneinfo/')[1] if '/zoneinfo/' in z else lies('/etc/timezone').strip() or 'UTC'


def pruefen():
    os_rel = dict(re.findall(r'^(\w+)="?([^"\n]*)"?$', lies('/etc/os-release'), re.M))
    familie = (os_rel.get('ID', '') + ' ' + os_rel.get('ID_LIKE', '')).split()
    frei = shutil.disk_usage('/opt' if os.path.isdir('/opt') else '/').free // 10**6
    da = fhem_da()
    modell = lies('/proc/device-tree/model').strip('\0 \n')
    punkte = [
        {'t': 'Betriebssystem', 'w': os_rel.get('PRETTY_NAME', 'unbekannt') + (' auf ' + modell if modell else ''), 'ok': 'debian' in familie,
         'h': 'Unterstützt werden Raspberry Pi OS, Debian und Ubuntu.'},
        {'t': 'Speicherplatz', 'w': f'{frei / 1000:.1f} GB frei'.replace('.', ','), 'ok': frei > 1000, 'h': 'Mindestens 1 GB muss frei sein.'},
    ]
    if da:
        punkte.append({'t': 'FHEM', 'w': 'Vorhandene Installation gefunden', 'ok': True})
    else:
        netz = internet()
        punkte.append({'t': 'Internet', 'w': 'FHEM-Paketquelle erreichbar' if netz else 'FHEM-Paketquelle nicht erreichbar', 'ok': netz,
                       'h': 'FHEM wird aus dem Internet geladen. Prüfe die Netzwerkverbindung des Servers.'})
        belegt = port_belegt(8083) and not os.path.exists(MARKE)
        punkte.append({'t': 'Port 8083', 'w': 'Schon belegt' if belegt else 'Frei', 'ok': not belegt,
                       'h': 'Ein anderes Programm benutzt den Port, den FHEM braucht. Beende es und prüfe erneut.'})
    return {'punkte': punkte, 'bereit': all(p['ok'] for p in punkte), 'fhem': fhem_cfg() if da else None, 'zeitzone': zeitzone(),
            'installiert': autodash_da() if da else ''}


def version(ordner=None):
    m = re.search(r"BUILD_VERSION='([^']+)'", lies((ordner or PAKET + '/autodash') + '/core.js'))
    return m[1] if m else ''


def autodash_da():
    """Ordner einer schon vorhandenen AutoDash-Installation."""
    for wurzel, ordner, dateien in os.walk(FHEM + '/www'):
        ordner[:] = [o for o in ordner if not o.startswith('.')]
        if 'core.js' in dateien and 'loader.js' in dateien and version(wurzel):
            return wurzel
    return ''


# ── Eingaben prüfen ──────────────────────────────────────
def eingaben(d):
    e = {'neu': not fhem_da()}
    name, pw = str(d.get('name', '')), str(d.get('passwort', ''))
    if name or pw or (e['neu'] and d.get('schutz')):
        if not re.fullmatch(r'[A-Za-z0-9._-]{1,32}', name):
            raise Fehler('Der Benutzername darf nur Buchstaben ohne Umlaute, Ziffern, Punkt, Binde- und Unterstrich enthalten.')
        if e['neu'] and len(pw) < 10:
            raise Fehler('Das Passwort braucht mindestens 10 Zeichen.')
        if e['neu'] and not re.fullmatch(r'[\x21-\x7e]+', pw):
            raise Fehler('Im Passwort gehen keine Leerzeichen und keine Umlaute.')
    e['name'], e['passwort'] = name, pw
    if e['neu']:
        try:
            e['lat'], e['lon'] = float(d['lat']), float(d['lon'])
        except (KeyError, TypeError, ValueError):
            raise Fehler('Der Standort fehlt.')
        if not (-90 <= e['lat'] <= 90 and -180 <= e['lon'] <= 180):
            raise Fehler('Der Standort ist ungültig.')
        z = str(d.get('zeitzone') or '')
        if z and (not re.fullmatch(r'[A-Za-z0-9_+/-]+', z) or not os.path.isfile('/usr/share/zoneinfo/' + z)):
            raise Fehler('Diese Zeitzone kennt der Server nicht.')
        e['zeitzone'] = z
    return e


# ── Installation ─────────────────────────────────────────
LAUF = {'aktiv': False, 'fertig': False, 'fehler': '', 'schritte': [], 'log': [], 'ziel': ''}


def log(zeile):
    LAUF['log'] = (LAUF['log'] + [zeile.rstrip()])[-400:]


def rufe(*cmd, fehler='Der Befehl ist fehlgeschlagen'):
    log('$ ' + ' '.join(cmd))
    p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace',
                         env={**os.environ, 'DEBIAN_FRONTEND': 'noninteractive', 'LC_ALL': 'C.UTF-8', 'AUTODASH_CODE': ''})
    for z in p.stdout:
        log(z)
    if p.wait():
        raise Fehler(fehler)


def apt(*a, fehler):
    # Wartet, falls gerade die automatischen Updates des Systems laufen
    rufe('apt-get', '-o', 'DPkg::Lock::Timeout=300', '-y', *a, fehler=fehler)


def systemd():
    return os.path.isdir('/run/systemd/system')


def s_vorbereiten(e):
    if e['zeitzone'] and e['zeitzone'] != zeitzone():
        if systemd():
            rufe('timedatectl', 'set-timezone', e['zeitzone'], fehler='Die Zeitzone ließ sich nicht einstellen')
        else:
            os.path.lexists('/etc/localtime') and os.remove('/etc/localtime')
            os.symlink('/usr/share/zoneinfo/' + e['zeitzone'], '/etc/localtime')
            with open('/etc/timezone', 'w') as f:
                f.write(e['zeitzone'] + '\n')
    apt('update', fehler='Die Paketlisten ließen sich nicht laden')
    apt('install', 'ca-certificates', 'gnupg', 'perl', *PERL, fehler='Die Perl-Module ließen sich nicht installieren')


def s_quelle(e):
    try:
        with urllib.request.urlopen(QUELLE + '/archive.key', timeout=30) as a:
            key = a.read()
    except Exception as x:
        raise Fehler(f'Der Schlüssel der FHEM-Paketquelle ließ sich nicht laden ({x})')
    if b'BEGIN PGP' in key:
        p = subprocess.run(['gpg', '--batch', '--dearmor'], input=key, capture_output=True)
        if p.returncode:
            raise Fehler('Der Schlüssel der FHEM-Paketquelle ist beschädigt')
        key = p.stdout
    with open(SCHLUESSEL, 'wb') as f:
        f.write(key)
    os.chmod(SCHLUESSEL, 0o644)
    # Ältere Anleitungen tragen die Quelle in sources.list ein, doppelt gäbe es Warnungen
    if QUELLE.split('//')[1] not in lies('/etc/apt/sources.list'):
        with open(LISTE, 'w') as f:
            f.write(f'deb [signed-by={SCHLUESSEL}] {QUELLE}/nightly/ /\n')
    apt('update', fehler='Die FHEM-Paketquelle ließ sich nicht einlesen')


def s_fhem(e):
    os.makedirs(os.path.dirname(MARKE), exist_ok=True)
    open(MARKE, 'w').close()
    apt('install', 'fhem', fehler='FHEM ließ sich nicht installieren')
    if systemd():
        rufe('systemctl', 'enable', 'fhem', fehler='FHEM ließ sich nicht für den Autostart einrichten')
        rufe('systemctl', 'restart', 'fhem', fehler='FHEM ließ sich nicht starten')
    else:
        rufe('service', 'fhem', 'restart', fehler='FHEM ließ sich nicht starten')
    warte(e)


def warte(e):
    ende = time.time() + 90
    while time.time() < ende:
        try:
            e['fhem'].holen('?XHR=1').close()
            return
        except urllib.error.HTTPError as x:
            if x.code == 401:
                raise Fehler('FHEM verlangt eine Anmeldung, die nicht passt')
        except OSError:
            pass
        time.sleep(1)
    raise Fehler('FHEM antwortet nach 90 Sekunden noch nicht')


def s_sichern(e):
    warte(e)
    e['fhem'].befehl('save')
    if os.path.exists(FHEM + '/fhem.cfg'):
        ziel = f'{FHEM}/fhem.cfg.vor-autodash-{datetime.datetime.now():%Y-%m-%d_%H-%M-%S}'
        shutil.copy2(FHEM + '/fhem.cfg', ziel)
        log('Gesichert: ' + ziel)


def s_autodash(e):
    st = os.stat(FHEM + '/fhem.pl')
    ziel, neu = FHEM + '/www/autodash', FHEM + '/www/.autodash-neu'
    # FHEM läuft normalerweise als Benutzer fhem; ihm müssen die Dateien gehören,
    # damit später Updates über das Dashboard klappen.
    try:
        uid, gid = pwd.getpwnam('fhem').pw_uid, pwd.getpwnam('fhem').pw_gid
    except KeyError:
        uid, gid = st.st_uid, st.st_gid
    shutil.rmtree(neu, ignore_errors=True)
    shutil.copytree(PAKET + '/autodash', neu)
    for wurzel, ordner, dateien in os.walk(neu):
        os.chown(wurzel, uid, gid); os.chmod(wurzel, 0o755)
        for d in dateien:
            os.chown(f'{wurzel}/{d}', uid, gid); os.chmod(f'{wurzel}/{d}', 0o644)
    shutil.rmtree(ziel, ignore_errors=True)
    os.rename(neu, ziel)
    e['fhem'].setze('defmod AutoDash HTTPSRV autodash ./www/autodash AutoDash')
    e['fhem'].setze('attr AutoDash directoryindex index.html')


def s_einstellungen(e):
    f = e['fhem']
    f.setze(f"attr global latitude {e['lat']:.4f}")
    f.setze(f"attr global longitude {e['lon']:.4f}")
    f.setze('attr global language DE')
    f.setze('save', 'Wrote configuration')


def s_passwort(e):
    f = e['fhem']
    if not e['name']:
        return
    web = f.geraete('TYPE=FHEMWEB')
    f.setze('defmod allowed_WEB allowed')
    f.setze('attr allowed_WEB validFor ' + ','.join(w['Name'] for w in web))
    # FHEM speichert nur einen Hash, nicht das Passwort
    antwort = f.befehl(f"set allowed_WEB basicAuth {e['name']} {e['passwort']}")
    if antwort:
        raise Fehler('Das Passwort ließ sich nicht setzen')
    f.setze('save', 'Wrote configuration')


def s_pruefung(e):
    with e['fhem'].holen('/autodash/index.html') as a:
        if version().encode() not in a.read():
            raise Fehler('AutoDash wird nicht richtig ausgeliefert')
    if e['neu'] and e['name']:
        try:
            e['fhem'].holen('/autodash/index.html', anmelden=False).close()
        except urllib.error.HTTPError as x:
            if x.code != 401:
                raise
        else:
            raise Fehler('Der Passwortschutz greift nicht')
    if not e['neu']:
        e['fhem'].setze('save', 'Wrote configuration')


SCHRITTE_NEU = [('System vorbereiten', s_vorbereiten), ('FHEM-Paketquelle eintragen', s_quelle), ('FHEM installieren', s_fhem),
                ('AutoDash einspielen', s_autodash), ('Einstellungen übernehmen', s_einstellungen), ('Zugang schützen', s_passwort), ('Alles prüfen', s_pruefung)]
SCHRITTE_DA = [('fhem.cfg sichern', s_sichern), ('AutoDash einspielen', s_autodash), ('Alles prüfen', s_pruefung)]


def installieren(e):
    schritte = [s for s in (SCHRITTE_NEU if e['neu'] else SCHRITTE_DA) if e['name'] or s[1] is not s_passwort]
    LAUF.update(schritte=[{'t': t, 'stand': ''} for t, _ in schritte])
    try:
        for i, (_, fn) in enumerate(schritte):
            LAUF['schritte'][i]['stand'] = 'laeuft'
            fn(e)
            LAUF['schritte'][i]['stand'] = 'fertig'
        os.path.exists(MARKE) and os.remove(MARKE)
        LAUF['fertig'] = True
    except Exception as x:
        LAUF['schritte'][i]['stand'] = 'fehler'
        LAUF['fehler'] = str(x) if isinstance(x, Fehler) else f'Unerwarteter Fehler: {type(x).__name__} {x}'
    LAUF['aktiv'] = False


# Der Versuch kann abbrechen, wenn FHEM schon installiert ist. Beim Wiederholen
# soll daraus kein "vorhandenes FHEM" werden, deshalb merkt sich GEWAEHLT die Art.
GEWAEHLT = {}
SPERRE = threading.Lock()


def starten(d):
    with SPERRE:
        if LAUF['aktiv']:
            raise Fehler('Die Installation läuft schon')
        if GEWAEHLT and d.get('nochmal'):
            e = GEWAEHLT['e']
        else:
            e = eingaben(d)
            if not e['neu'] and autodash_da():
                raise Fehler('AutoDash ist hier schon installiert')
            GEWAEHLT['e'] = e
        cfg = {} if e['neu'] else fhem_cfg()
        e['fhem'] = Fhem(**cfg, name=e['name'], passwort=e['passwort'])
        if not e['neu']:
            try:
                e['fhem'].holen('?XHR=1').close()
            except urllib.error.HTTPError as x:
                raise Fehler('Benutzername oder Passwort passt nicht zu deinem FHEM' if x.code == 401 else f'FHEM antwortet mit Fehler {x.code}')
            except OSError:
                raise Fehler('FHEM läuft gerade nicht. Starte es und versuch es noch einmal.')
        LAUF.update(aktiv=True, fertig=False, fehler='', log=[], ziel=f"{'s' if cfg.get('https') else ''}:{cfg.get('port', 8083)}/{cfg.get('web', 'fhem')}/autodash/index.html")
        threading.Thread(target=installieren, args=(e,), daemon=True).start()


def ortssuche(d):
    q = str(d.get('ort', '')).strip()[:80]
    if len(q) < 2:
        return {'orte': []}
    try:
        with urllib.request.urlopen(ORTSSUCHE + '?' + urllib.parse.urlencode({'name': q, 'count': 6, 'language': 'de', 'format': 'json'}), timeout=10) as a:
            r = json.load(a).get('results', [])
    except Exception:
        raise Fehler('Die Ortssuche antwortet nicht. Du kannst die Koordinaten von Hand eintragen.')
    return {'orte': [{'name': ', '.join(x for x in (o.get('name'), o.get('admin1'), o.get('country')) if x), 'lat': o['latitude'], 'lon': o['longitude']} for o in r]}


# ── Webdienst ────────────────────────────────────────────
ZULETZT = [time.time()]
FALSCH = {}


class Dienst(BaseHTTPRequestHandler):
    server_version, sys_version, timeout = 'AutoDash', '', 60

    def log_message(self, *a):
        pass

    def antwort(self, code, inhalt, typ='application/json', kopf=()):
        b = inhalt if isinstance(inhalt, bytes) else json.dumps(inhalt, ensure_ascii=False).encode()
        self.send_response(code)
        for k, v in [('Content-Type', typ + '; charset=utf-8'), ('Content-Length', str(len(b))), ('Cache-Control', 'no-store'), ('X-Frame-Options', 'DENY'),
                     ('Referrer-Policy', 'no-referrer'), ('X-Content-Type-Options', 'nosniff'), *kopf]:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(b)

    def passt(self, code):
        ip = self.client_address[0]
        if FALSCH.get(ip, 0) >= 20:
            return False
        ok = bool(CODE) and hmac.compare_digest(code.encode(), CODE.encode())
        if code and not ok:
            FALSCH[ip] = FALSCH.get(ip, 0) + 1
            time.sleep(1)
        return ok

    def erlaubt(self):
        c = http.cookies.SimpleCookie()
        try:
            c.load(self.headers.get('Cookie', ''))
        except http.cookies.CookieError:
            return False
        return 'autodash_code' in c and self.passt(c['autodash_code'].value)

    def do_GET(self):
        pfad = urllib.parse.urlsplit(self.path)
        if pfad.path == '/':
            code = urllib.parse.parse_qs(pfad.query).get('code', [''])[0].strip().lower()
            if code and self.passt(code):  # Code aus der Adresszeile nehmen
                return self.antwort(303, b'', 'text/plain', [('Location', '/'), ('Set-Cookie', f'autodash_code={code}; HttpOnly; SameSite=Strict; Path=/')])
            seite = lies(HIER + '/index.html').replace('"__ANGEMELDET__"', 'true' if self.erlaubt() else 'false')
            return self.antwort(200, seite.encode(), 'text/html')
        if not self.erlaubt():
            return self.antwort(403, {'fehler': 'Der Code fehlt'})
        if pfad.path == '/api/pruefen':
            ZULETZT[0] = time.time()
            return self.antwort(200, {**pruefen(), 'lauf': LAUF['aktiv'] or LAUF['fertig'] or bool(LAUF['fehler'])})
        if pfad.path == '/api/stand':
            ZULETZT[0] = time.time()
            return self.antwort(200, LAUF)
        self.antwort(404, {'fehler': 'Unbekannt'})

    def do_POST(self):
        # Der eigene Kopf verhindert, dass fremde Webseiten Anfragen auslösen
        if not self.erlaubt() or self.headers.get('X-AutoDash') != '1':
            return self.antwort(403, {'fehler': 'Der Code fehlt'})
        ZULETZT[0] = time.time()
        try:
            n = int(self.headers.get('Content-Length', 0))
            d = json.loads(self.rfile.read(n)) if 0 < n < 20000 else {}
            if self.path == '/api/start':
                starten(d)
                return self.antwort(200, {'ok': True})
            if self.path == '/api/ort':
                return self.antwort(200, ortssuche(d))
            if self.path == '/api/ende':
                if LAUF['aktiv']:
                    raise Fehler('Die Installation läuft noch')
                self.antwort(200, {'ok': True})
                threading.Timer(1, lambda: os._exit(0)).start()
                return
            self.antwort(404, {'fehler': 'Unbekannt'})
        except Fehler as x:
            self.antwort(400, {'fehler': str(x)})
        except ValueError:
            self.antwort(400, {'fehler': 'Ungültige Anfrage'})


def waechter():
    while True:
        time.sleep(30)
        if not LAUF['aktiv'] and time.time() - ZULETZT[0] > 3600:
            os._exit(0)


if __name__ == '__main__':
    if not CODE:
        raise SystemExit('Bitte über start.sh starten')
    threading.Thread(target=waechter, daemon=True).start()
    ThreadingHTTPServer(('0.0.0.0', PORT), Dienst).serve_forever()

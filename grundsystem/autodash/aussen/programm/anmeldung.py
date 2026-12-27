"""AutoDash von unterwegs: Anmeldung vor FHEM.

nginx fragt bei jeder Anfrage aus dem Internet zuerst hier nach (/pruefen).
Nur mit gültiger Sitzung geht sie weiter an FHEM. Der Dienst läuft als eigener
Benutzer ohne Rechte, hört nur auf einen lokalen Socket und braucht nur die
Standardbibliothek von Python.
"""
import datetime, hashlib, hmac, http.cookies, ipaddress, json, os, re, secrets, socket, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HIER = os.path.dirname(os.path.abspath(__file__))
SOCKET = os.environ.get('AUSSEN_SOCKET', '/run/autodash-aussen/anmeldung.sock')
DATEN = os.environ.get('AUSSEN_DATEN', '/var/lib/autodash-aussen/daten.json')
STATUS = os.environ.get('AUSSEN_STATUS', '/var/lib/autodash-aussen-status/status.json')
KEKS = '__Host-autodash'
TAG = 86400
DAUER, KURZ = 90 * TAG, 12 * 3600       # ohne Benutzung; mit und ohne "angemeldet bleiben"
VERSUCHE, SPERRE = 5, 15 * 60
MIN_PW = 12


def hashen(pw, salz):
    return hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salz), n=2**15, r=8, p=1, maxmem=2**26, dklen=32).hex()


def person(pw, admin=False):
    salz = secrets.token_hex(16)
    return {'salz': salz, 'hash': hashen(pw, salz), 'admin': admin}


def name_ok(n):
    return isinstance(n, str) and bool(re.fullmatch(r'[^\W_][\w .-]{0,30}', n)) and n == n.strip()


def pw_ok(p):
    return isinstance(p, str) and MIN_PW <= len(p) <= 200


class Daten:
    """Personen, Sitzungen und Ereignisse. Sitzungen stehen nur als Prüfsumme in der Datei."""

    def __init__(self, pfad):
        self.pfad, self.sperre, self.gesichert = pfad, threading.RLock(), 0
        self.d = {'personen': {}, 'sitzungen': {}, 'ereignisse': [], 'aus': False}
        try:
            with open(pfad, encoding='utf-8') as f:
                self.d.update(json.load(f))
        except FileNotFoundError:
            pass

    def sichern(self):
        with self.sperre:
            neu = self.pfad + '.neu'
            with os.fdopen(os.open(neu, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w', encoding='utf-8') as f:
                json.dump(self.d, f, ensure_ascii=False)
                f.flush(); os.fsync(f.fileno())
            os.replace(neu, self.pfad)
            self.gesichert = time.time()

    def ereignis(self, art, name, ip):
        self.d['ereignisse'] = ([{'zeit': int(time.time()), 'art': art, 'name': name[:31], 'ip': ip}] + self.d['ereignisse'])[:100]

    def sitzung(self, wert, ip=''):
        if not wert or len(wert) > 100:
            return None
        k = hashlib.sha256(wert.encode()).hexdigest()
        with self.sperre:
            s, jetzt = self.d['sitzungen'].get(k), time.time()
            if not s:
                return None
            if jetzt - s['zuletzt'] > (DAUER if s['bleiben'] else KURZ) or s['name'] not in self.d['personen']:
                del self.d['sitzungen'][k]
                self.sichern()
                return None
            s['zuletzt'] = int(jetzt)
            if ip:
                s['ip'] = ip
            if jetzt - self.gesichert > 600:
                self.sichern()
            return {**s, 'id': k}


# ── Schutz gegen Ausprobieren ────────────────────────────
class Bremse:
    def __init__(self):
        self.l, self.sperre, self.rechnet = {}, threading.Lock(), threading.Semaphore(1)

    @staticmethod
    def netz(ip):
        try:
            a = ipaddress.ip_address(ip)
        except ValueError:
            return ip
        a = getattr(a, 'ipv4_mapped', None) or a
        return str(ipaddress.ip_network(f'{a}/64', strict=False)) if a.version == 6 else str(a)

    def wartet(self, ip):
        with self.sperre:
            n, bis = self.l.get(self.netz(ip), (0, 0))
            rest = bis - time.time()
            return int(rest) + 1 if n >= VERSUCHE and rest > 0 else 0

    # Der Versuch zählt schon vor dem Rechnen, sonst kämen viele gleichzeitig durch
    def beginnt(self, ip):
        with self.sperre:
            jetzt = time.time()
            if len(self.l) > 5000:
                self.l = {k: v for k, v in self.l.items() if v[1] > jetzt}
            k = self.netz(ip)
            n, bis = self.l.get(k, (0, 0))
            if bis <= jetzt:
                n = 0
            if n >= VERSUCHE:
                return False
            self.l[k] = (n + 1, jetzt + SPERRE)
            return True

    def richtig(self, ip):
        with self.sperre:
            self.l.pop(self.netz(ip), None)


D, B = None, Bremse()
LEER = {'salz': '00' * 16, 'hash': '00' * 32}


class Fehler(Exception):
    def __init__(self, text, code=400):
        super().__init__(text)
        self.code = code


def pruefe_pw(name, pw, ip):
    """Gleich langsam, ob es den Namen gibt oder nicht."""
    if not B.beginnt(ip):
        raise Fehler(f'Zu viele falsche Versuche. Bitte in {max(1, B.wartet(ip) // 60)} Minuten noch einmal.', 429)
    if not B.rechnet.acquire(timeout=8):
        raise Fehler('Gerade versuchen es zu viele gleichzeitig. Bitte gleich noch einmal.', 429)
    try:
        p = D.d['personen'].get(name)
        ok = hmac.compare_digest(hashen(pw, (p or LEER)['salz']), (p or LEER)['hash']) and bool(p)
    finally:
        B.rechnet.release()
    if ok:
        B.richtig(ip)
    else:
        with D.sperre:
            D.ereignis('falsch', name, ip)
            D.sichern()
    return ok


def geraet(agent):
    a = agent or ''
    g = next((n for k, n in (('iPhone', 'iPhone'), ('iPad', 'iPad'), ('Android', 'Android'), ('Windows', 'Windows'), ('Macintosh', 'Mac'), ('Linux', 'Linux')) if k in a), 'Unbekanntes Gerät')
    b = next((n for k, n in (('Edg', 'Edge'), ('Firefox', 'Firefox'), ('FxiOS', 'Firefox'), ('CriOS', 'Chrome'), ('Chrome', 'Chrome'), ('Safari', 'Safari')) if k in a), '')
    return g + (', ' + b if b else '')


class Dienst(BaseHTTPRequestHandler):
    server_version, sys_version, timeout, protocol_version = 'AutoDash', '', 30, 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def address_string(self):
        return '-'

    def antwort(self, code, inhalt=b'', typ='application/json', kopf=()):
        b = inhalt if isinstance(inhalt, bytes) else json.dumps(inhalt, ensure_ascii=False).encode()
        self.send_response(code)
        for k, v in [('Content-Type', typ + '; charset=utf-8'), ('Content-Length', str(len(b))), ('Cache-Control', 'no-store'), *kopf]:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(b)

    def ip(self):
        return self.headers.get('X-Real-IP', '?')

    def keks(self):
        c = http.cookies.SimpleCookie()
        try:
            c.load(self.headers.get('Cookie', ''))
        except http.cookies.CookieError:
            return ''
        return c[KEKS].value if KEKS in c else ''

    def sitzung(self):
        return None if D.d['aus'] else D.sitzung(self.keks(), self.ip())

    def do_GET(self):
        pfad = self.path.split('?')[0]
        if pfad == '/pruefen':
            return self.antwort(403 if D.d['aus'] else 204 if self.sitzung() else 401)
        if pfad == '/_aussen/':
            with open(HIER + '/anmeldung.html', 'rb') as f:
                return self.antwort(200, f.read(), 'text/html', [('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")])
        if pfad == '/_aussen/stand':
            return self.antwort(200, self.stand())
        self.antwort(404, {'fehler': 'Unbekannt'})

    def stand(self):
        s = self.sitzung()
        if not s:
            return {'aus': D.d['aus'], 'angemeldet': False}
        with D.sperre:
            admin = D.d['personen'][s['name']]['admin']
            r = {'angemeldet': True, 'ich': s['name'], 'admin': admin,
                 'geraete': sorted(({'id': k, 'name': x['name'], 'geraet': x['geraet'], 'zuletzt': x['zuletzt'], 'dieses': k == s['id']} for k, x in D.d['sitzungen'].items() if admin or x['name'] == s['name']), key=lambda x: -x['zuletzt'])}
            if admin:
                r['personen'] = [{'name': n, 'admin': p['admin']} for n, p in D.d['personen'].items()]
                r['ereignisse'] = D.d['ereignisse'][:30]
                try:
                    with open(STATUS, encoding='utf-8') as f:
                        r['status'] = json.load(f)
                except (OSError, ValueError):
                    r['status'] = {}
        return r

    def do_POST(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
            roh = self.rfile.read(n) if 0 <= n <= 10000 else None
            # Beides schickt nur die eigene Seite, fremde Webseiten können es nicht
            herkunft = self.headers.get('Origin')
            if roh is None or self.headers.get('X-AutoDash') != '1' or (herkunft and herkunft != 'https://' + self.headers.get('Host', '')):
                self.close_connection = True
                raise Fehler('Nicht erlaubt', 403)
            d = json.loads(roh or b'{}')
            if not isinstance(d, dict):
                raise ValueError
            t = {'/_aussen/anmelden': self.anmelden, '/_aussen/abmelden': self.abmelden, '/_aussen/person': self.person, '/_aussen/passwort': self.passwort,
                 '/_aussen/entfernen': self.entfernen, '/_aussen/aus': self.aus}.get(self.path)
            if not t:
                raise Fehler('Unbekannt', 404)
            t(d)
        except Fehler as x:
            self.antwort(x.code, {'fehler': str(x)})
        except (ValueError, KeyError, TypeError):
            self.antwort(400, {'fehler': 'Ungültige Anfrage'})

    def anmelden(self, d):
        if D.d['aus']:
            raise Fehler('Der Zugriff von außen ist ausgeschaltet.', 403)
        name, pw = str(d.get('name', '')).strip()[:40], str(d.get('passwort', ''))[:200]
        if not pruefe_pw(name, pw, self.ip()):
            raise Fehler('Name oder Passwort passt nicht.', 401)
        wert, bleiben = secrets.token_urlsafe(32), bool(d.get('bleiben'))
        with D.sperre:
            D.d['sitzungen'][hashlib.sha256(wert.encode()).hexdigest()] = {'name': name, 'seit': int(time.time()), 'zuletzt': int(time.time()), 'ip': self.ip(), 'geraet': geraet(self.headers.get('User-Agent')), 'bleiben': bleiben}
            D.ereignis('angemeldet', name, self.ip())
            D.sichern()
        self.antwort(200, {'ok': True}, kopf=[('Set-Cookie', f'{KEKS}={wert}; Path=/; Secure; HttpOnly; SameSite=Strict' + (f'; Max-Age={DAUER}' if bleiben else ''))])

    # ab hier nur mit Sitzung
    def wer(self, admin=False, passwort=None):
        s = self.sitzung()
        if not s:
            raise Fehler('Bitte neu anmelden.', 401)
        if admin and not D.d['personen'][s['name']]['admin']:
            raise Fehler('Das darf nur der Verwalter.', 403)
        if passwort is not None and not pruefe_pw(s['name'], str(passwort)[:200], self.ip()):
            raise Fehler('Dein Passwort passt nicht.', 403)
        return s

    def abmelden(self, d):
        s = self.wer()
        k = str(d.get('id') or s['id'])
        with D.sperre:
            x = D.d['sitzungen'].get(k)
            if x and (x['name'] == s['name'] or D.d['personen'][s['name']]['admin']):
                del D.d['sitzungen'][k]
                D.sichern()
        self.antwort(200, {'ok': True}, kopf=[('Set-Cookie', f'{KEKS}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0')] if k == s['id'] else ())

    def person(self, d):
        s = self.wer(True, d.get('mein', ''))
        if not name_ok(d.get('name')):
            raise Fehler('Der Name darf nur Buchstaben, Ziffern, Leerzeichen, Punkt und Bindestrich enthalten.')
        if not pw_ok(d.get('passwort')):
            raise Fehler(f'Das Passwort braucht mindestens {MIN_PW} Zeichen.')
        neu = person(d['passwort'])
        with D.sperre:
            if d['name'].lower() in (n.lower() for n in D.d['personen']):
                raise Fehler('Diese Person gibt es schon.')
            D.d['personen'][d['name']] = neu
            D.ereignis('neu', d['name'], self.ip())
            D.sichern()
        self.antwort(200, {'ok': True})

    def passwort(self, d):
        s = self.wer(False, d.get('mein', ''))
        if not pw_ok(d.get('passwort')):
            raise Fehler(f'Das Passwort braucht mindestens {MIN_PW} Zeichen.')
        neu = person(d['passwort'])
        with D.sperre:
            neu['admin'] = D.d['personen'][s['name']]['admin']
            D.d['personen'][s['name']] = neu
            # Wer das alte Passwort kannte, fliegt überall raus
            D.d['sitzungen'] = {k: x for k, x in D.d['sitzungen'].items() if x['name'] != s['name'] or k == s['id']}
            D.ereignis('passwort', s['name'], self.ip())
            D.sichern()
        self.antwort(200, {'ok': True})

    def entfernen(self, d):
        s = self.wer(True, d.get('mein', ''))
        with D.sperre:
            n = d.get('name')
            if n == s['name'] or n not in D.d['personen']:
                raise Fehler('Diese Person lässt sich nicht entfernen.')
            del D.d['personen'][n]
            D.d['sitzungen'] = {k: x for k, x in D.d['sitzungen'].items() if x['name'] != n}
            D.ereignis('entfernt', n, self.ip())
            D.sichern()
        self.antwort(200, {'ok': True})

    def aus(self, d):
        s = self.wer(True)
        with D.sperre:
            D.d['aus'], D.d['sitzungen'] = True, {}
            D.ereignis('aus', s['name'], self.ip())
            D.sichern()
        self.antwort(200, {'ok': True})


class Server(ThreadingHTTPServer):
    address_family, daemon_threads, request_queue_size = socket.AF_UNIX, True, 64

    def server_bind(self):
        if os.path.exists(SOCKET):
            os.remove(SOCKET)
        self.socket.bind(SOCKET)
        os.chmod(SOCKET, 0o660)
        self.server_name, self.server_port = 'autodash', 0

    def get_request(self):
        s, _ = self.socket.accept()
        return s, ('', 0)


if __name__ == '__main__':
    D = Daten(DATEN)
    Server(SOCKET, Dienst).serve_forever()

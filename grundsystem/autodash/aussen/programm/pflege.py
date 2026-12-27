"""AutoDash von unterwegs: hält Adresse und Zertifikat aktuell.

  pflege.py dyndns       meldet eine geänderte Internetadresse (alle 5 Minuten)
  pflege.py zertifikat   erneuert das Zertifikat, wenn es bald abläuft (täglich)
  pflege.py eintragen    ruft certbot auf: Prüfwert beim DNS-Dienst eintragen
  pflege.py austragen    ruft certbot auf: Prüfwert wieder entfernen
"""
import base64, ipaddress, json, os, random, re, socket, ssl, struct, subprocess, sys, time, urllib.error, urllib.parse, urllib.request

HIER = os.path.dirname(os.path.abspath(__file__))
ETC = os.environ.get('AUSSEN_ETC', '/etc/autodash-aussen')
KONFIG = ETC + '/config.json'
STATUS = os.environ.get('AUSSEN_STATUS', '/var/lib/autodash-aussen-status/status.json')
LE = ETC + '/letsencrypt'
CERT = LE + '/live/autodash'
CERTBOT = os.environ.get('AUSSEN_CERTBOT', 'certbot').split()
ACME = os.environ.get('AUSSEN_ACME', '')
DESEC = os.environ.get('AUSSEN_DESEC', 'https://desec.io/api/v1')
DUCK = os.environ.get('AUSSEN_DUCK', 'https://www.duckdns.org/update')
IPDIENSTE = os.environ.get('AUSSEN_IPDIENST', 'https://api.ipify.org https://checkip.amazonaws.com https://ipv4.icanhazip.com').split()
DNS = os.environ.get('AUSSEN_DNS', '')          # nur für Tests: dieser Server beantwortet alles
STRATO = os.environ.get('AUSSEN_STRATO', 'https://dyndns.strato.com/nic/update?hostname=<host>&myip=<ip>')


class Fehler(Exception):
    pass


def lies_json(pfad, standard=None):
    try:
        with open(pfad, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {} if standard is None else standard


def schreib_json(pfad, d, modus=0o600):
    neu = pfad + '.neu'
    with os.fdopen(os.open(neu, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, modus), 'w', encoding='utf-8') as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.chmod(neu, modus)
    os.replace(neu, pfad)


def merken(**werte):
    schreib_json(STATUS, {**lies_json(STATUS), **werte}, 0o644)


def hole(url, daten=None, kopf=None, methode=None, zeit=20):
    r = urllib.request.Request(url, data=daten, headers={'User-Agent': 'AutoDash/1', **(kopf or {})}, method=methode)
    try:
        with urllib.request.urlopen(r, timeout=zeit) as a:
            return a.status, a.read(200000).decode('utf-8', 'replace')
    except urllib.error.HTTPError as x:
        return x.code, x.read(2000).decode('utf-8', 'replace')
    except (OSError, ValueError) as x:
        raise Fehler(f'{urllib.parse.urlsplit(url).hostname} antwortet nicht ({getattr(x, "reason", x)})')


# ── DNS direkt fragen ────────────────────────────────────
# Der Router merkt sich auch "gibt es nicht", oft eine Stunde lang. Deshalb geht
# die Frage an die Server, die für die Domain zuständig sind.
TYP = {'A': 1, 'NS': 2, 'CNAME': 5, 'TXT': 16, 'AAAA': 28}


def _name(b, p):
    teile, ende, n = [], None, 0
    while b[p]:
        if b[p] >= 192:
            ende = ende or p + 2
            p = (b[p] & 63) << 8 | b[p + 1]
            n += 1
            if n > 20:
                raise ValueError('Schleife')
            continue
        teile.append(b[p + 1:p + 1 + b[p]].decode('ascii', 'replace'))
        p += 1 + b[p]
    return '.'.join(teile).lower(), ende or p + 1


def dns(server, name, typ, port=53):
    kennung = random.randrange(65536)
    frage = struct.pack('>HHHHHH', kennung, 0x0100, 1, 0, 0, 0) + b''.join(bytes([len(t)]) + t.encode('idna') for t in name.strip('.').split('.')) + struct.pack('>BHH', 0, TYP[typ], 1)
    fam = socket.AF_INET6 if ':' in server else socket.AF_INET
    for versuch in range(3):
        with socket.socket(fam, socket.SOCK_DGRAM) as s:
            s.settimeout(3)
            try:
                s.connect((server, port))
                s.send(frage)
                b = s.recv(4096)
                if struct.unpack('>H', b[:2])[0] == kennung:
                    break
            except OSError:
                pass
    else:
        raise Fehler(f'Der DNS-Server {server} antwortet nicht')
    p, r = 12, []
    for _ in range(struct.unpack('>H', b[4:6])[0]):
        p = _name(b, p)[1] + 4
    for _ in range(struct.unpack('>H', b[6:8])[0]):
        _, p = _name(b, p)
        t, _, _, l = struct.unpack('>HHIH', b[p:p + 10])
        p += 10
        if t == TYP[typ]:
            d = b[p:p + l]
            if typ == 'A': r.append(str(ipaddress.IPv4Address(d)))
            elif typ == 'AAAA': r.append(str(ipaddress.IPv6Address(d)))
            elif typ == 'TXT':
                w, i = b'', 0
                while i < l:
                    w += d[i + 1:i + 1 + d[i]]
                    i += 1 + d[i]
                r.append(w.decode('utf-8', 'replace'))
            else: r.append(_name(b, p)[0])
        p += l
    return r


def _resolver():
    try:
        with open('/etc/resolv.conf') as f:
            l = re.findall(r'^\s*nameserver\s+([0-9a-fA-F.:]+)\s*$', f.read(), re.M)
    except OSError:
        l = []
    return l or ['9.9.9.9']


def zustaendig(name):
    """IP-Adressen der Nameserver, die für diesen Namen zuständig sind."""
    teile = name.strip('.').split('.')
    for i in range(len(teile) - 1):
        for r in _resolver():
            try:
                ns = dns(r, '.'.join(teile[i:]), 'NS')
            except Fehler:
                continue
            ips = []
            for n in ns[:4]:
                try:
                    ips.append(socket.getaddrinfo(n, 53, socket.AF_INET, socket.SOCK_DGRAM)[0][4][0])
                except OSError:
                    pass
            if ips:
                return ips
    raise Fehler(f'Für {name} ließ sich kein Nameserver finden')


def frage(name, typ, alle=False):
    if DNS:
        h, p = DNS.split(':')
        return dns(h, name, typ, int(p))
    l, letzter = [], None
    for ip in zustaendig(name):
        try:
            a = dns(ip, name, typ)
        except Fehler as x:
            letzter = x
            continue
        if not alle:
            return a
        l.append(set(a))
    if not l:
        raise letzter or Fehler('Keine Antwort')
    return sorted(set.intersection(*l))


def adressen(name, typ='A', tiefe=0):
    """Folgt CNAMEs über Domaingrenzen hinweg."""
    r = sorted(set(frage(name, typ)))
    if r or tiefe > 4:
        return r
    c = frage(name, 'CNAME')
    return adressen(c[0], typ, tiefe + 1) if c else []


# ── eigene Internetadresse ───────────────────────────────
def eigene_ip():
    for u in IPDIENSTE:
        try:
            c, t = hole(u, zeit=10)
            a = ipaddress.IPv4Address(t.strip())
            if c == 200:
                return str(a)
        except (Fehler, ValueError):
            pass
    raise Fehler('Die Internetadresse deines Anschlusses ließ sich nicht ermitteln')


def router_ip():
    """Adresse, die der Router selbst hat. Ist sie privat, fehlt eine eigene IPv4-Adresse."""
    try:
        with open('/proc/net/route') as f:
            gw = next(z.split()[2] for z in f if z.split()[1] == '00000000')
        gw = socket.inet_ntoa(struct.pack('<L', int(gw, 16)))
        for port, pfad in ((49000, '/igdupnp/control/WANIPConn1'), (49000, '/igd2upnp/control/WANIPConn1')):
            k = b'<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:GetExternalIPAddress xmlns:u="urn:schemas-upnp-org:service:WANIPConnection:1"/></s:Body></s:Envelope>'
            c, t = hole(f'http://{gw}:{port}{pfad}', k, {'Content-Type': 'text/xml', 'SOAPAction': '"urn:schemas-upnp-org:service:WANIPConnection:1#GetExternalIPAddress"'}, zeit=4)
            m = re.search(r'<NewExternalIPAddress>([\d.]+)<', t)
            if m:
                return m[1]
    except (OSError, StopIteration, ValueError, Fehler):
        pass
    return ''


# ── DynDNS ───────────────────────────────────────────────
def dyndns_melden(k, ip):
    d = k['dyndns']
    if d['art'] == 'duckdns':
        c, t = hole(DUCK + '?' + urllib.parse.urlencode({'domains': k['host'].split('.')[-3], 'token': d['token'], 'ip': ip}))
        if c != 200 or not t.startswith('OK'):
            raise Fehler('DuckDNS hat abgelehnt. Stimmen Name und Schlüssel?')
        return
    url = (d.get('url') or STRATO).replace('<host>', urllib.parse.quote(k['host'])).replace('<ip>', ip)
    kopf = {'Authorization': 'Basic ' + base64.b64encode(f"{d.get('user', '')}:{d.get('passwort', '')}".encode()).decode()} if d.get('user') else {}
    c, t = hole(url, kopf=kopf)
    a = t.strip().split()[0].lower() if t.strip() else ''
    if a in ('good', 'nochg'):
        return
    if c in (401, 403) or a == 'badauth':
        raise Fehler('Der Anbieter hat die Anmeldung abgelehnt. Prüfe Benutzer und DynDNS-Passwort.')
    if a in ('nohost', 'notfqdn', '!yours', '!donator'):
        raise Fehler(f"Der Anbieter kennt {k['host']} nicht oder DynDNS ist dafür nicht eingeschaltet.")
    if a == 'abuse':
        raise Fehler('Der Anbieter hat Aktualisierungen vorübergehend gesperrt, weil es zu viele waren. Warte eine Stunde.')
    if d['art'] == 'url' and c == 200 and a != '911':
        return   # andere Anbieter antworten mit eigenen Texten
    raise Fehler(f'Der Anbieter meldet: {c} {t.strip()[:80]}')


def dyndns(k, zwingen=False):
    if k['dyndns']['art'] == 'keins':
        return
    s = lies_json(STATUS)
    # Nach einer Ablehnung nicht alle fünf Minuten weiterklopfen, sonst sperrt der Anbieter
    if not zwingen and s.get('dyndns_fehler') and time.time() - s.get('dyndns_versuch', 0) < 3600:
        return
    ip = eigene_ip()
    if not zwingen and s.get('ip') == ip and not s.get('dyndns_fehler') and time.time() - s.get('dyndns_zeit', 0) < 20 * 86400:
        return
    try:
        dyndns_melden(k, ip)
    except Fehler as x:
        merken(dyndns_fehler=str(x), dyndns_versuch=int(time.time()))
        raise
    merken(ip=ip, dyndns_zeit=int(time.time()), dyndns_fehler='', dyndns_versuch=int(time.time()))


# ── Prüfwert für das Zertifikat ──────────────────────────
def pruefziel(z):
    """Name, auf den der CNAME-Eintrag zeigen muss."""
    return '_acme-challenge.' + z['zone']


def pruefwert(z, wert):
    if z['art'] == 'duckdns':
        c, t = hole(DUCK + '?' + urllib.parse.urlencode({'domains': z['zone'].split('.')[0], 'token': z['token'], 'txt': wert or 'leer', **({} if wert else {'clear': 'true'})}))
        if c != 200 or not t.startswith('OK'):
            raise Fehler('DuckDNS hat abgelehnt. Stimmen Name und Schlüssel?')
        return
    ttl = desec_pruefen(z)
    c, t = hole(f"{DESEC}/domains/{z['zone']}/rrsets/", json.dumps([{'subname': '_acme-challenge', 'type': 'TXT', 'ttl': ttl, 'records': [f'"{wert}"'] if wert else []}]).encode(),
                {'Authorization': 'Token ' + z['token'], 'Content-Type': 'application/json'}, 'PATCH')
    if c != 200:
        raise Fehler(f'deSEC meldet: {c} {t[:120]}')


def desec_pruefen(z):
    c, t = hole(f"{DESEC}/domains/{z['zone']}/", kopf={'Authorization': 'Token ' + z['token']})
    if c in (401, 403):
        raise Fehler('deSEC kennt diesen Schlüssel nicht. Kopiere ihn noch einmal vollständig.')
    if c == 404:
        raise Fehler(f"In deinem deSEC-Konto gibt es {z['zone']} nicht.")
    if c == 429:
        raise Fehler('deSEC bremst gerade. Warte eine Minute und versuch es noch einmal.')
    if c != 200:
        raise Fehler(f'deSEC meldet Fehler {c}')
    return max(60, int(json.loads(t).get('minimum_ttl', 3600)))


def eintragen(k, wert):
    z = k['zertifikat']
    pruefwert(z, wert)
    ende = time.time() + 240
    while time.time() < ende:
        try:
            if wert in frage(pruefziel(z), 'TXT', alle=True):
                return
        except Fehler:
            pass
        time.sleep(1 if DNS else 8)
    raise Fehler('Der Prüfwert ist beim DNS-Dienst nicht angekommen')


# ── Zertifikat ───────────────────────────────────────────
def ablauf():
    """Ablaufzeit des Zertifikats, 0 wenn es keins gibt."""
    p = subprocess.run(['openssl', 'x509', '-in', CERT + '/fullchain.pem', '-noout', '-enddate'], capture_output=True, text=True, env={**os.environ, 'LC_ALL': 'C'})
    m = re.search(r'notAfter=(.+)', p.stdout)
    return int(ssl.cert_time_to_seconds(m[1].strip())) if m else 0


def certbot(k, melden=print):
    """Holt oder erneuert. Certbot lässt ein noch lange gültiges Zertifikat in Ruhe."""
    selbst = f'{sys.executable} -I {HIER}/pflege.py '
    z = k['zertifikat']
    cmd = [*CERTBOT, 'certonly', '--non-interactive', '--agree-tos', '--register-unsafely-without-email', '--cert-name', 'autodash', '-d', k['host'], '--keep-until-expiring', '--renew-with-new-domains',
           '--config-dir', LE, '--work-dir', ETC + '/arbeit', '--logs-dir', ETC + '/protokoll', '--max-log-backups', '5']
    cmd += ['--standalone', '--preferred-challenges', 'http'] if z['art'] == 'http' else ['--manual', '--preferred-challenges', 'dns', '--manual-auth-hook', selbst + 'eintragen', '--manual-cleanup-hook', selbst + 'austragen']
    if ACME:
        cmd += ['--server', ACME]
    vorher = os.path.realpath(CERT + '/fullchain.pem')
    p = subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', env={**os.environ, 'LC_ALL': 'C.UTF-8'})
    for zeile in p.stdout.splitlines():
        melden(zeile)
    bis = ablauf()
    if p.returncode or not bis:
        m = re.search(r'(?:AutoDash: |Detail: )(.+)', p.stdout)
        grund = m[1].strip()[:250] if m else 'Certbot ist fehlgeschlagen, Einzelheiten stehen im Protokoll'
        merken(zert_fehler=grund, zert_bis=bis)
        raise Fehler('Das Zertifikat ließ sich nicht holen: ' + grund)
    merken(zert_fehler='', zert_bis=bis)
    return os.path.realpath(CERT + '/fullchain.pem') != vorher


def nginx_neu_laden():
    if os.path.isdir('/run/systemd/system'):
        subprocess.run(['systemctl', 'reload', 'autodash-aussen.service'], check=False)
    else:
        subprocess.run(['nginx', '-c', ETC + '/nginx.conf', '-s', 'reload'], check=False)


if __name__ == '__main__':
    was, k = (sys.argv + [''])[1], lies_json(KONFIG)
    try:
        if was == 'dyndns':
            dyndns(k)
        elif was == 'zertifikat':
            certbot(k) and nginx_neu_laden()
        elif was == 'eintragen':
            eintragen(k, os.environ['CERTBOT_VALIDATION'])
        elif was == 'austragen':
            pruefwert(k['zertifikat'], '')
        else:
            raise SystemExit(__doc__)
    except Fehler as x:
        raise SystemExit('AutoDash: ' + str(x))

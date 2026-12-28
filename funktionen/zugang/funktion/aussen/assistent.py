"""AutoDash von unterwegs nutzen: Assistent für die Einrichtung.

Läuft nur während der Einrichtung, mit Administratorrechten und nur mit der
Standardbibliothek. Jeder Zugriff braucht den Code aus start.sh. Er beendet sich
am Ende oder nach einer Stunde ohne Bedienung.

Was er einrichtet, steht in ETC, LIB und den Diensten autodash-aussen*. FHEM
und vorhandene Webserver ändert er nicht.
"""
import base64, hmac, http.cookies, importlib.util, ipaddress, json, os, pwd, re, shutil, socket, ssl
import subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HIER = os.path.dirname(os.path.abspath(__file__))


def modul(name):
    spec = importlib.util.spec_from_file_location(name, f'{HIER}/programm/{name}.py')
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


sys.dont_write_bytecode = True
P, A = modul('pflege'), modul('anmeldung')
Fehler = P.Fehler
VERSION = 1            # steht auch in modules/screens/aussen.js
CODE = os.environ.get('AUSSEN_CODE', '')
PORT = int(os.environ.get('AUSSEN_PORT', '8098'))
ETC, LIB, NUTZER = P.ETC, '/usr/local/lib/autodash-aussen', 'autodash-aussen'
SYSTEMD = '/etc/systemd/system/'
DIENSTE = ['autodash-aussen-anmeldung.service', 'autodash-aussen.service', 'autodash-aussen-dyndns.timer', 'autodash-aussen-zertifikat.timer']
DOMAIN = r'(?=.{4,200}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]'


def lies(pfad):
    try:
        with open(pfad, encoding='utf-8', errors='replace') as f:
            return f.read()
    except OSError:
        return ''


def schreib(pfad, t, modus=0o644):
    with os.fdopen(os.open(pfad + '.neu', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, modus), 'w', encoding='utf-8') as f:
        f.write(t)
    os.chmod(pfad + '.neu', modus)
    os.replace(pfad + '.neu', pfad)


def systemd():
    return os.path.isdir('/run/systemd/system')


def konfig():
    return P.lies_json(P.KONFIG)


def lan_ip():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(('192.0.2.1', 9))
            return s.getsockname()[0]
        except OSError:
            return ''


def belegt(p):
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(('127.0.0.1', p)) == 0


# ── FHEM auf diesem Server ───────────────────────────────
def dashboard():
    u = urllib.parse.urlsplit(os.environ.get('AUSSEN_DASHBOARD', ''))
    if u.scheme in ('http', 'https') and u.port and re.fullmatch(r'/[\w./-]+', u.path) and '..' not in u.path:
        return {'https': u.scheme == 'https', 'port': u.port, 'pfad': u.path if u.path.endswith('/') else u.path + '/'}
    return konfig().get('fhem')


OFFEN = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=ssl._create_unverified_context()))


def fhem(f, pfad, daten=None):
    """Nur auf diesem Rechner, deshalb ohne Prüfung des Zertifikats."""
    return OFFEN.open(f"{'https' if f['https'] else 'http'}://127.0.0.1:{f['port']}{pfad}", daten, timeout=15)


def fhem_stand(f):
    try:
        with fhem(f, f['pfad'] + 'index.html') as a:
            return 'ok' if b'AutoDash' in a.read(5000) else 'fremd'
    except urllib.error.HTTPError as x:
        return 'passwort' if x.code == 401 else 'fremd'
    except OSError:
        return 'aus'


def pruefen():
    o = dict(re.findall(r'^(\w+)="?([^"\n]*)"?$', lies('/etc/os-release'), re.M))
    f, k = dashboard(), konfig()
    st = fhem_stand(f) if f else 'fehlt'
    try:
        ip = P.eigene_ip()
    except Fehler:
        ip = ''
    r = P.router_ip() if ip else ''
    eigen = not r or r == ip
    punkte = [
        {'t': 'Betriebssystem', 'w': o.get('PRETTY_NAME', 'unbekannt'), 'ok': 'debian' in (o.get('ID', '') + ' ' + o.get('ID_LIKE', '')).split(), 'h': 'Unterstützt werden Raspberry Pi OS, Debian und Ubuntu.'},
        {'t': 'AutoDash', 'w': {'ok': 'Gefunden', 'passwort': 'Gefunden, FHEM hat ein eigenes Passwort', 'aus': 'FHEM antwortet nicht', 'fehlt': 'Adresse fehlt', 'fremd': 'Nicht gefunden'}[st], 'ok': st in ('ok', 'passwort'),
         'h': 'Starte den Befehl so, wie er in AutoDash unter Von unterwegs nutzen steht.'},
        {'t': 'Internet', 'w': f'Verbunden, deine Adresse ist {ip}' if ip else 'Keine Verbindung', 'ok': bool(ip), 'h': 'Prüfe die Netzwerkverbindung des Servers.'},
    ]
    if ip and not eigen:
        punkte.append({'t': 'Anschluss', 'w': 'Keine eigene IPv4-Adresse', 'ok': False, 'h': f'Dein Router hat die Adresse {r}, im Internet erscheint aber {ip}. Bei so einem Anschluss (DS-Lite) kommen Anfragen von außen nicht an. Dein Anbieter kann oft auf eine eigene IPv4-Adresse umstellen.'})
    d = {}
    if k:
        # Geheimes bleibt auf dem Server, die Seite erfährt nur, dass es da ist
        d = {'host': k['host'], 'port': k['port'], 'dyndns': {x: k['dyndns'].get(x, '') for x in ('art', 'user', 'url')}, 'zertifikat': {x: k['zertifikat'].get(x, '') for x in ('art', 'zone')}}
    return {'punkte': punkte, 'bereit': all(p['ok'] for p in punkte), 'ip': ip, 'lan': lan_ip(), 'fport': f['port'] if f else '', 'da': d, 'aus': zustand_aus() if k else False, 'lauf': LAUF['aktiv'] or LAUF['fertig'] or bool(LAUF['fehler'])}


# ── Eingaben ─────────────────────────────────────────────
def zeichen(t, was, laenge=200):
    t = str(t or '').strip()
    if len(t) > laenge or re.search(r'[\x00-\x1f\x7f]', t):
        raise Fehler(f'{was} enthält unerlaubte Zeichen.')
    return t


def eingaben(d, bis='alles'):
    """Prüft die Angaben. Leere Geheimnisse übernimmt es aus der vorhandenen Einrichtung."""
    alt = konfig()
    host = zeichen(d.get('host'), 'Die Adresse').lower().rstrip('.')
    if not re.fullmatch(DOMAIN, host):
        raise Fehler('Die Adresse ist unvollständig. Richtig ist zum Beispiel smart.beispiel.de, ohne https davor.')
    x = d.get('dyndns') or {}
    art = x.get('art')
    if art not in ('strato', 'url', 'duckdns', 'keins'):
        raise Fehler('Wähle, wer deine Adresse aktuell hält.')
    a = alt.get('dyndns', {}) if alt.get('dyndns', {}).get('art') == art and alt.get('host') == host else {}
    dy = {'art': art}
    if art == 'duckdns':
        if not re.fullmatch(r'[a-z0-9-]+\.duckdns\.org', host):
            raise Fehler('Eine DuckDNS-Adresse sieht so aus: mein-zuhause.duckdns.org')
        dy['token'] = zeichen(x.get('token'), 'Der Schlüssel') or a.get('token', '')
        if not re.fullmatch(r'[0-9a-f-]{36}', dy['token']):
            raise Fehler('Der DuckDNS-Schlüssel ist unvollständig. Er steht oben auf der Seite von DuckDNS bei „token“.')
    elif art != 'keins':
        dy['user'] = zeichen(x.get('user'), 'Der Benutzer')
        dy['passwort'] = str(x.get('passwort') or '')[:200] or a.get('passwort', '')
        if art == 'url':
            dy['url'] = zeichen(x.get('url'), 'Die Update-Adresse', 600)
            if not dy['url'].startswith('https://') or '<ip>' not in dy['url']:
                raise Fehler('Die Update-Adresse muss mit https:// beginnen und <ip> enthalten.')
        elif not dy['user'] or not dy['passwort']:
            raise Fehler('Benutzer und DynDNS-Passwort fehlen.')
    if not dashboard():
        raise Fehler('Die Adresse von AutoDash fehlt. Starte den Befehl so, wie er in AutoDash steht.')
    k = {'version': VERSION, 'host': host, 'dyndns': dy, 'fhem': dashboard()}
    if bis == 'adresse':
        return k
    x = d.get('zertifikat') or {}
    if art == 'duckdns':
        k['zertifikat'] = {'art': 'duckdns', 'zone': host, 'token': dy['token']}
    elif x.get('art') == 'http':
        k['zertifikat'] = {'art': 'http'}
    elif x.get('art') in ('desec', 'duckdns'):
        z = zeichen(x.get('zone'), 'Der Name').lower().strip('.')
        endung = '.dedyn.io' if x['art'] == 'desec' else '.duckdns.org'
        if '.' not in z:
            z += endung
        a = alt.get('zertifikat', {})
        t = zeichen(x.get('token'), 'Der Schlüssel') or (a.get('token', '') if a.get('art') == x['art'] and a.get('zone') == z else '')
        if not re.fullmatch(DOMAIN, z) or (x['art'] == 'duckdns' and not re.fullmatch(r'[a-z0-9-]+\.duckdns\.org', z)):
            raise Fehler('Der Name beim Prüfdienst stimmt nicht.')
        if not re.fullmatch(r'[\w-]{20,100}', t):
            raise Fehler('Der Schlüssel des Prüfdienstes fehlt oder ist unvollständig.')
        k['zertifikat'] = {'art': x['art'], 'zone': z, 'token': t}
    else:
        raise Fehler('Wähle, wie das Zertifikat geprüft wird.')
    if bis == 'zertifikat':
        return k
    try:
        k['port'] = int(d.get('port'))
    except (TypeError, ValueError):
        raise Fehler('Der Port fehlt.')
    if k['port'] != 443 and not 1024 <= k['port'] <= 65535:
        raise Fehler('Nimm 443 oder einen Port zwischen 1024 und 65535.')
    if k['port'] in (PORT, k['fhem']['port']) or (k['port'] != alt.get('port') and belegt(k['port'])):
        raise Fehler(f"Port {k['port']} ist auf diesem Server schon belegt.")
    if not d.get('bedingungen'):
        raise Fehler('Ohne die Bedingungen von Let’s Encrypt gibt es kein Zertifikat.')
    pw = d.get('passwort') or ''
    if pw or not alt:
        if not A.name_ok(d.get('name')):
            raise Fehler('Der Name darf nur Buchstaben, Ziffern, Leerzeichen, Punkt und Bindestrich enthalten.')
        if not A.pw_ok(pw):
            raise Fehler(f'Das Passwort braucht mindestens {A.MIN_PW} Zeichen.')
        k['_person'] = (d['name'], pw)
    return k


def adresse_testen(d):
    k = eingaben(d, 'adresse')
    ip = P.eigene_ip()
    if k['dyndns']['art'] != 'keins':
        P.dyndns_melden(k, ip)
    ende = time.time() + (0 if k['dyndns']['art'] == 'keins' else 45)
    while True:
        try:
            ist = P.adressen(k['host'])
        except Fehler:
            ist = []
        if ip in ist or time.time() > ende:
            break
        time.sleep(4)
    if ip not in ist:
        weg = 'Der Anbieter hat die neue Adresse angenommen, sie ist aber noch nicht sichtbar. Warte ein paar Minuten und prüfe erneut.' if k['dyndns']['art'] != 'keins' else ''
        raise Fehler(weg or (f"{k['host']} zeigt auf {', '.join(ist)}, dein Anschluss hat aber {ip}." if ist else f"{k['host']} gibt es im Internet noch nicht. Leg die Adresse zuerst bei deinem Anbieter an."))
    try:
        v6 = P.adressen(k['host'], 'AAAA')
    except Fehler:
        v6 = []
    return {'ip': ip, 'v6': v6}


def eintrag_testen(d):
    k = eingaben(d, 'zertifikat')
    z = k['zertifikat']
    if z['art'] == 'http':
        return {'ok': True}
    if z['art'] == 'desec':
        P.desec_pruefen(z)
    else:
        P.pruefwert(z, '')
    if z['zone'] == k['host']:
        return {'ok': True}
    name, soll = '_acme-challenge.' + k['host'], P.pruefziel(z)
    ist = P.frage(name, 'CNAME')
    if ist != [soll]:
        raise Fehler(f'Der Eintrag zeigt noch auf {ist[0]} statt auf {soll}.' if ist else f'Den Eintrag {name} gibt es noch nicht. Nach dem Speichern kann es ein paar Minuten dauern.')
    return {'ok': True}


# ── Dateien, die der Assistent schreibt ──────────────────
def nginx_conf(k):
    m = re.search(r'nginx/(\d+)\.(\d+)\.(\d+)', subprocess.run(['nginx', '-v'], capture_output=True, text=True).stderr)
    neu = bool(m) and tuple(map(int, m.groups())) >= (1, 25, 1)
    p, f, sock = k['port'], k['fhem'], 'http://unix:' + A.SOCKET + ':'
    v6 = os.path.exists('/proc/net/if_inet6')
    listen = lambda extra: ''.join(f'    listen {a}{p} ssl{"" if neu else " http2"}{extra};\n' for a in ['', *(['[::]:'] if v6 else [])]) + ('    http2 on;\n' if neu else '')
    tls = f'    ssl_certificate {P.CERT}/fullchain.pem;\n    ssl_certificate_key {P.CERT}/privkey.pem;\n'
    ziel = f"{'https' if f['https'] else 'http'}://127.0.0.1:{f['port']}"
    kopf = '''add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy same-origin always;
    add_header X-Frame-Options SAMEORIGIN always;
    add_header Strict-Transport-Security "max-age=15552000" always;'''
    return f'''# Von AutoDash erzeugt. Änderungen überschreibt der Assistent.
user www-data;
worker_processes auto;
pid /run/autodash-aussen-nginx.pid;
error_log stderr error;
events {{ worker_connections 1024; }}
http {{
  include /etc/nginx/mime.types;
  default_type application/octet-stream;
  server_tokens off;
  access_log off;
  client_body_temp_path /var/lib/autodash-aussen-nginx/body;
  proxy_temp_path /var/lib/autodash-aussen-nginx/proxy;
  fastcgi_temp_path /var/lib/autodash-aussen-nginx/f; uwsgi_temp_path /var/lib/autodash-aussen-nginx/u; scgi_temp_path /var/lib/autodash-aussen-nginx/s;
  ssl_protocols TLSv1.2 TLSv1.3;
  ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305;
  ssl_session_tickets off;
  ssl_session_cache shared:aussen:2m;
  client_header_timeout 15s;
  client_body_timeout 60s;
  limit_req_zone $binary_remote_addr zone=anmelden:2m rate=30r/m;
  limit_conn_zone $binary_remote_addr zone=verbindungen:2m;
  gzip on; gzip_types text/css application/javascript application/json text/javascript;
  map $http_upgrade $aussen_verbindung {{ default upgrade; "" ""; }}
  map $http_accept $aussen_seite {{ default 0; "~text/html" 1; }}

  # Falscher Name oder nur die IP-Adresse: Verbindung ohne Antwort schließen
  server {{
{listen(' default_server')}    server_name _;
{tls}    return 444;
  }}
  server {{
{listen('')}    server_name {k['host']};
{tls}    {kopf}
    error_page 497 =301 https://$host:{p}$request_uri;
    limit_conn verbindungen 60;
    client_max_body_size 40m;

    # Gilt für alles, was weiter unten nicht ausdrücklich ausgenommen ist
    auth_request /_aussen_pruefen;
    error_page 401 = @anmelden;
    error_page 403 = @aus;

    location = /_aussen_pruefen {{
      internal;
      auth_request off;
      proxy_pass {sock}/pruefen;
      proxy_pass_request_body off;
      proxy_set_header Content-Length "";
      proxy_set_header X-Real-IP $remote_addr;
    }}
    location @anmelden {{
      auth_request off;
      {kopf}
      add_header X-AutoDash-Anmeldung 1 always;
      if ($aussen_seite) {{ return 302 /_aussen/; }}
      return 401;
    }}
    location @aus {{
      auth_request off;
      {kopf}
      add_header X-AutoDash-Anmeldung 1 always;
      if ($aussen_seite) {{ return 302 /_aussen/; }}
      return 403;
    }}
    location /_aussen/ {{
      auth_request off;
      gzip off;
      client_max_body_size 16k;
      proxy_pass {sock};
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_set_header Host $http_host;
      proxy_set_header X-Real-IP $remote_addr;
    }}
    location = /_aussen/anmelden {{
      auth_request off;
      limit_req zone=anmelden burst=10 nodelay;
      limit_req_status 429;
      client_max_body_size 16k;
      proxy_pass {sock};
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_set_header Host $http_host;
      proxy_set_header X-Real-IP $remote_addr;
    }}
    location = / {{ return 302 {f['pfad']}index.html; }}
    location / {{
      proxy_pass {ziel};
      proxy_http_version 1.1;
      proxy_set_header Host $http_host;
      proxy_set_header Cookie "";
      proxy_set_header X-Forwarded-For $remote_addr;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $aussen_verbindung;
      proxy_buffering off;
      proxy_read_timeout 1h;
      proxy_ssl_verify off;
    }}
  }}
}}
'''


def einheiten():
    hart = 'NoNewPrivileges=yes\nPrivateTmp=yes\nPrivateDevices=yes\nProtectHome=yes\nProtectKernelTunables=yes\nProtectKernelModules=yes\nProtectControlGroups=yes\nRestrictSUIDSGID=yes\nLockPersonality=yes\n'
    py = f'/usr/bin/python3 -I {LIB}/'
    return {
        'autodash-aussen-anmeldung.service': f'''[Unit]
Description=AutoDash von unterwegs: Anmeldung

[Service]
User={NUTZER}
Group=www-data
UMask=0007
RuntimeDirectory=autodash-aussen
RuntimeDirectoryMode=0750
StateDirectory=autodash-aussen
StateDirectoryMode=0700
ExecStart={py}anmeldung.py
Restart=always
RestartSec=2
{hart}ProtectSystem=strict
RestrictAddressFamilies=AF_UNIX
MemoryMax=300M

[Install]
WantedBy=multi-user.target
''',
        'autodash-aussen.service': f'''[Unit]
Description=AutoDash von unterwegs: verschlüsselter Eingang
After=network-online.target autodash-aussen-anmeldung.service
Wants=network-online.target autodash-aussen-anmeldung.service

[Service]
StateDirectory=autodash-aussen-nginx
ExecStart=/usr/sbin/nginx -c {ETC}/nginx.conf -g "daemon off;"
ExecReload=/bin/kill -HUP $MAINPID
Restart=always
RestartSec=5
{hart}ProtectSystem=full

[Install]
WantedBy=multi-user.target
''',
        'autodash-aussen-dyndns.service': f'''[Unit]
Description=AutoDash von unterwegs: Internetadresse melden
After=network-online.target

[Service]
Type=oneshot
StateDirectory=autodash-aussen-status
ExecStart={py}pflege.py dyndns
{hart}ProtectSystem=strict
''',
        'autodash-aussen-dyndns.timer': '''[Unit]
Description=AutoDash von unterwegs: Internetadresse melden

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min
AccuracySec=30s

[Install]
WantedBy=timers.target
''',
        'autodash-aussen-zertifikat.service': f'''[Unit]
Description=AutoDash von unterwegs: Zertifikat erneuern
After=network-online.target

[Service]
Type=oneshot
StateDirectory=autodash-aussen-status
ExecStart={py}pflege.py zertifikat
''',
        'autodash-aussen-zertifikat.timer': '''[Unit]
Description=AutoDash von unterwegs: Zertifikat erneuern

[Timer]
OnCalendar=daily
RandomizedDelaySec=6h
Persistent=true

[Install]
WantedBy=timers.target
''',
    }


# ── Einrichten ───────────────────────────────────────────
LAUF = {'aktiv': False, 'fertig': False, 'fehler': '', 'schritte': [], 'log': [], 'ziel': ''}


def log(z):
    LAUF['log'] = (LAUF['log'] + [z.rstrip()])[-400:]


def rufe(*cmd, fehler='', egal=False):
    log('$ ' + ' '.join(cmd))
    p = subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', env={**os.environ, 'DEBIAN_FRONTEND': 'noninteractive', 'LC_ALL': 'C.UTF-8', 'AUSSEN_CODE': ''})
    for z in p.stdout.splitlines():
        log(z)
    if p.returncode and not egal:
        raise Fehler(fehler)
    return p.returncode


def s_programme(k):
    fehlt = [n for n in ('nginx', 'certbot') if not shutil.which(n)]
    if not fehlt:
        return
    # Ein frisch installiertes nginx soll nicht von selbst mit seiner Beispielseite starten
    sperre, eigen = '/usr/sbin/policy-rc.d', False
    try:
        if 'nginx' in fehlt and not os.path.exists(sperre):
            schreib(sperre, '#!/bin/sh\nexit 101\n', 0o755)
            eigen = True
        rufe('apt-get', '-o', 'DPkg::Lock::Timeout=300', 'update', fehler='Die Paketlisten ließen sich nicht laden')
        rufe('apt-get', '-o', 'DPkg::Lock::Timeout=300', '-y', 'install', *fehlt, fehler='Die Programme ließen sich nicht installieren')
    finally:
        eigen and os.remove(sperre)
    if 'nginx' in fehlt and systemd():
        rufe('systemctl', 'disable', '--now', 'nginx', egal=True)


def s_dateien(k):
    os.makedirs(ETC, exist_ok=True)
    os.chmod(ETC, 0o700)
    os.makedirs(os.path.dirname(P.STATUS), exist_ok=True)
    os.makedirs('/var/lib/autodash-aussen-nginx', exist_ok=True)
    neu = LIB + '.neu'
    shutil.rmtree(neu, ignore_errors=True)
    shutil.copytree(HIER + '/programm', neu, ignore=shutil.ignore_patterns('__pycache__'))
    for w, _, dateien in os.walk(neu):
        os.chown(w, 0, 0); os.chmod(w, 0o755)
        for d in dateien:
            os.chown(f'{w}/{d}', 0, 0); os.chmod(f'{w}/{d}', 0o644)
    shutil.rmtree(LIB, ignore_errors=True)
    os.rename(neu, LIB)
    try:
        pwd.getpwnam(NUTZER)
    except KeyError:
        rufe('useradd', '--system', '--no-create-home', '--shell', '/usr/sbin/nologin', NUTZER, fehler='Der Benutzer für die Anmeldung ließ sich nicht anlegen')
    P.schreib_json(P.KONFIG, {x: v for x, v in k.items() if x[0] != '_'})


def s_adresse(k):
    P.dyndns(k, zwingen=True)


def s_zertifikat(k):
    P.certbot(k, log)


def daten_aendern(fn):
    """Personen und Schalter ändern, während der Anmeldedienst steht."""
    dienst('stop', DIENSTE[0])
    o = os.path.dirname(A.DATEN)
    os.makedirs(o, exist_ok=True)
    u, g = pwd.getpwnam(NUTZER).pw_uid, __import__('grp').getgrnam('www-data').gr_gid
    os.chown(o, u, g); os.chmod(o, 0o700)
    d = A.Daten(A.DATEN)
    fn(d.d, d)
    d.sichern()
    os.chown(A.DATEN, u, g)
    dienst('start', DIENSTE[0])


def zustand_aus():
    return bool(P.lies_json(A.DATEN).get('aus'))


def s_anmeldung(k):
    if systemd():
        for n, t in einheiten().items():
            schreib(SYSTEMD + n, t)
        rufe('systemctl', 'daemon-reload', fehler='systemd hat die Dienste nicht angenommen')

    def neu(d, o):
        if k.get('_person'):
            n, pw = k['_person']
            alt = next((x for x in d['personen'] if x.lower() == n.lower()), None)
            alt and d['personen'].pop(alt)
            d['personen'][n] = A.person(pw, True)
            d['sitzungen'] = {i: s for i, s in d['sitzungen'].items() if s['name'] not in (n, alt)}
        d['aus'] = False
    daten_aendern(neu)


PROZESSE = {}


def dienst(was, name):
    if systemd():
        return rufe('systemctl', was, name, fehler=f'{name} ließ sich nicht starten', egal=was == 'stop')
    # Ohne systemd (Container, Test) laufen die Dienste direkt
    if name == DIENSTE[0]:
        p = PROZESSE.pop(name, None)
        if p:
            p.terminate(); p.wait()
        subprocess.run(['pkill', '-f', LIB + '/[a]nmeldung.py'])
        if was != 'stop':
            u = pwd.getpwnam(NUTZER).pw_uid
            os.makedirs(os.path.dirname(A.SOCKET), exist_ok=True)
            shutil.chown(os.path.dirname(A.SOCKET), NUTZER, 'www-data'); os.chmod(os.path.dirname(A.SOCKET), 0o750)
            PROZESSE[name] = subprocess.Popen(['setpriv', f'--reuid={u}', '--regid=www-data', '--clear-groups', sys.executable, '-I', LIB + '/anmeldung.py'], start_new_session=True)
    elif name == DIENSTE[1]:
        subprocess.run(['nginx', '-c', ETC + '/nginx.conf', '-s', 'stop'], capture_output=True)
        time.sleep(.5)
        if was != 'stop' and subprocess.run(['nginx', '-c', ETC + '/nginx.conf']).returncode:
            raise Fehler('Der Eingang ließ sich nicht starten')


def s_eingang(k):
    alt = lies(ETC + '/nginx.conf')
    schreib(ETC + '/nginx.conf', nginx_conf(k), 0o600)
    if rufe('nginx', '-t', '-c', ETC + '/nginx.conf', egal=True):
        alt and schreib(ETC + '/nginx.conf', alt, 0o600)
        raise Fehler('Die Einstellungen des Eingangs sind fehlerhaft')
    if systemd():
        for n in DIENSTE:
            rufe('systemctl', 'enable', n, fehler=f'{n} ließ sich nicht für den Autostart einrichten')
        dienst('start', DIENSTE[2]); dienst('start', DIENSTE[3])
    dienst('restart', DIENSTE[1])


class Verbindung:
    """HTTPS zu unserem Eingang, wahlweise an eine bestimmte IP-Adresse, immer mit geprüftem Zertifikat."""

    def __init__(self, k, ip):
        self.k, self.ip, self.keks = k, ip, ''
        self.ctx = ssl.create_default_context(cafile=os.environ.get('AUSSEN_CA') or None)

    def hole(self, pfad, daten=None, kopf=()):
        k = self.k
        ort = k['host'] + ('' if k['port'] == 443 else f":{k['port']}")
        with socket.create_connection((self.ip, k['port']), 8) as roh, self.ctx.wrap_socket(roh, server_hostname=k['host']) as s:
            b = json.dumps(daten).encode() if daten is not None else b''
            z = [f"{'POST' if daten is not None else 'GET'} {pfad} HTTP/1.1", 'Host: ' + ort, 'Connection: close', 'Accept: */*', 'Accept-Encoding: identity', *kopf]
            if self.keks: z.append('Cookie: ' + self.keks)
            if daten is not None: z += ['Content-Type: application/json', 'X-AutoDash: 1', f'Content-Length: {len(b)}']
            s.sendall(('\r\n'.join(z) + '\r\n\r\n').encode() + b)
            r = b''
            while len(r) < 400000:
                x = s.recv(65536)
                if not x: break
                r += x
        k_, _, rumpf = r.partition(b'\r\n\r\n')
        t = k_.decode('latin1')
        m = re.search(r'^set-cookie: ([^;]+)', t, re.M | re.I)
        if m: self.keks = m[1]
        return int(t.split()[1]), t, rumpf


GEHEIM = ['/fhem', '/fhem/', '/fhem?cmd=version&XHR=1', '//fhem', '/_aussen/../fhem?cmd=version', '/_aussen/%2e%2e/fhem', '/_aussen_pruefen']


def verschlossen(v, k):
    """Kommt ohne Anmeldung irgendetwas von FHEM heraus?"""
    for p in [k['fhem']['pfad'] + 'index.html', k['fhem']['pfad'] + 'core.js', '/' + k['fhem']['pfad'].split('/')[1] + '?XHR=1', *GEHEIM]:
        c, kopf, rumpf = v.hole(p)
        if c == 200 or b'BUILD_VERSION' in rumpf or 'X-FHEM' in kopf:
            return p
    return ''


def s_pruefung(k):
    for _ in range(20):
        try:
            v = Verbindung(k, '127.0.0.1')
            c, _, _ = v.hole('/_aussen/stand')
            if c == 200:
                break
        except ssl.SSLCertVerificationError as x:
            raise Fehler(f'Das Zertifikat passt nicht: {x.verify_message}')
        except OSError:
            pass
        time.sleep(.5)
    else:
        raise Fehler('Der Eingang antwortet nicht')
    offen = verschlossen(v, k)
    if offen:
        dienst('stop', DIENSTE[1])
        raise Fehler(f'Ohne Anmeldung war {offen} erreichbar. Der Eingang ist deshalb wieder abgeschaltet.')
    if k.get('_person'):
        n, pw = k['_person']
        c, _, r = v.hole('/_aussen/anmelden', {'name': n, 'passwort': pw})
        if c != 200:
            raise Fehler('Die Anmeldung klappt nicht: ' + r.decode('utf-8', 'replace')[:100])
        c, _, r = v.hole(k['fhem']['pfad'] + 'index.html')
        v.hole('/_aussen/abmelden', {})
        if not (c == 200 and b'AutoDash' in r) and not (c == 401 and fhem_stand(k['fhem']) == 'passwort'):
            raise Fehler(f'Nach der Anmeldung kommt AutoDash nicht (Fehler {c})')
    # AutoDash soll die Adresse kennen. Hat FHEM ein Passwort, geht es auch ohne.
    merke_in_fhem(k, {'adresse': adresse(k), 'version': VERSION})


def adresse(k):
    return f"https://{k['host']}" + ('' if k['port'] == 443 else f":{k['port']}") + '/'


def merke_in_fhem(k, d):
    try:
        f = k['fhem']
        web = '/' + f['pfad'].split('/')[1]
        with fhem(f, web + '?XHR=1') as a:
            t = a.headers.get('X-FHEM-csrfToken', '')
        cmd = f'setreading AutoDash_Config aussen {json.dumps(d)}' if d else 'deletereading AutoDash_Config aussen'
        for c in (cmd, 'save'):
            fhem(f, web, urllib.parse.urlencode({'cmd': c, 'XHR': '1', 'fwcsrf': t}).encode()).close()
    except OSError as x:
        log(f'AutoDash kennt die Adresse noch nicht: {x}')


SCHRITTE = [('Programme installieren', s_programme), ('Dateien ablegen', s_dateien), ('Adresse melden', s_adresse), ('Zertifikat holen', s_zertifikat), ('Anmeldung einrichten', s_anmeldung), ('Eingang starten', s_eingang), ('Schutz prüfen', s_pruefung)]
SPERRE, GEWAEHLT = threading.Lock(), {}


def einrichten(k):
    try:
        for i, (_, fn) in enumerate(SCHRITTE):
            LAUF['schritte'][i]['stand'] = 'laeuft'
            fn(k)
            LAUF['schritte'][i]['stand'] = 'fertig'
        LAUF['fertig'] = True
        GEWAEHLT.clear()
    except Exception as x:
        LAUF['schritte'][i]['stand'] = 'fehler'
        LAUF['fehler'] = str(x) if isinstance(x, Fehler) else f'Unerwarteter Fehler: {type(x).__name__} {x}'
    LAUF['aktiv'] = False


def starten(d):
    with SPERRE:
        if LAUF['aktiv']:
            raise Fehler('Die Einrichtung läuft schon')
        k = GEWAEHLT['k'] if d.get('nochmal') and GEWAEHLT else eingaben(d)
        GEWAEHLT['k'] = k
        LAUF.update(aktiv=True, fertig=False, fehler='', log=[], ziel=adresse(k), port=k['port'], schritte=[{'t': t, 'stand': ''} for t, _ in SCHRITTE])
        threading.Thread(target=einrichten, args=(k,), daemon=True).start()


# ── Prüfung über die Internetadresse ─────────────────────
def von_aussen():
    k = konfig()
    if not k:
        raise Fehler('Noch nichts eingerichtet')
    ip, l = P.eigene_ip(), []
    punkt = lambda ok, t, s: l.append({'ok': ok, 't': t, 's': s})
    try:
        ist = P.adressen(k['host'])
    except Fehler as x:
        ist = []
    punkt(ip in ist, 'Adresse', f"{k['host']} zeigt auf deinen Anschluss" if ip in ist else f"{k['host']} zeigt auf {', '.join(ist) or 'nichts'}, dein Anschluss hat {ip}")
    grund = ''
    try:
        v = Verbindung(k, ip)
        v.hole('/_aussen/stand')
        punkt(True, 'Verbindung', f"Der Router leitet Port {k['port']} an diesen Server weiter")
        bis = P.ablauf()
        punkt(True, 'Verschlüsselung', 'Zertifikat gültig bis ' + time.strftime('%d.%m.%Y', time.localtime(bis)))
        offen = verschlossen(v, k)
        punkt(not offen, 'Anmeldung', 'Ohne Anmeldung kommt niemand hinein' if not offen else f'{offen} ist ohne Anmeldung erreichbar')
    except ssl.SSLError:
        grund = 'fremd'
        punkt(False, 'Verbindung', f"Auf Port {k['port']} antwortet ein anderes Gerät, nicht dieser Server")
    except OSError:
        grund = 'zu'
        punkt(False, 'Verbindung', f"Auf Port {k['port']} kommt nichts an")
    p = k['fhem']['port']
    try:
        with socket.create_connection((ip, p), 4) as s:
            s.sendall(b'GET /fhem HTTP/1.0\r\n\r\n')
            offen = b'HTTP/' in s.recv(200)
    except OSError:
        offen = False
    punkt(not offen, 'FHEM selbst', f'Port {p} ist im Router nicht offen' if not offen else f'Port {p} ist im Router freigegeben! Damit ist FHEM ohne Anmeldung offen. Lösche diese Freigabe sofort.')
    try:
        v6 = P.adressen(k['host'], 'AAAA')
    except Fehler:
        v6 = []
    if v6:
        punkt(False, 'IPv6', f"{k['host']} hat zusätzlich die IPv6-Adresse {v6[0]}. Gehört sie nicht zu diesem Server, landen manche Geräte woanders. Lösch den AAAA-Eintrag bei deinem Anbieter.")
    return {'punkte': l, 'ok': all(x['ok'] for x in l), 'grund': grund, 'adresse': adresse(k), 'port': k['port'], 'fhemport': p, 'lan': lan_ip()}


def schalten(ein):
    def f(d, o):
        d['aus'] = not ein
        d['sitzungen'] = {} if not ein else d['sitzungen']
        o.ereignis('ein' if ein else 'aus', '', 'zuhause')
    daten_aendern(f)
    return {'ok': True}


def entfernen():
    k = konfig()
    for n in reversed(DIENSTE):
        dienst('stop', n)
        systemd() and rufe('systemctl', 'disable', n, egal=True)
    for n in einheiten():
        os.path.exists(SYSTEMD + n) and os.remove(SYSTEMD + n)
    systemd() and rufe('systemctl', 'daemon-reload', egal=True)
    for o in (LIB, ETC, os.path.dirname(A.DATEN), os.path.dirname(P.STATUS), '/var/lib/autodash-aussen-nginx'):
        shutil.rmtree(o, ignore_errors=True)
    rufe('userdel', NUTZER, egal=True)
    k and merke_in_fhem(k, None)
    return {'ok': True, 'port': k.get('port')}


# ── Webdienst ────────────────────────────────────────────
ZULETZT, FALSCH = [time.time()], {}


class Dienst(BaseHTTPRequestHandler):
    server_version, sys_version, timeout = 'AutoDash', '', 300

    def log_message(self, *a):
        pass

    def antwort(self, code, inhalt, typ='application/json', kopf=()):
        b = inhalt if isinstance(inhalt, bytes) else json.dumps(inhalt, ensure_ascii=False).encode()
        self.send_response(code)
        for x, v in [('Content-Type', typ + '; charset=utf-8'), ('Content-Length', str(len(b))), ('Cache-Control', 'no-store'), ('X-Frame-Options', 'DENY'), ('Referrer-Policy', 'no-referrer'), ('X-Content-Type-Options', 'nosniff'), *kopf]:
            self.send_header(x, v)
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
        return 'aussen_code' in c and self.passt(c['aussen_code'].value)

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        if u.path == '/':
            code = urllib.parse.parse_qs(u.query).get('code', [''])[0].strip().lower()
            if code and self.passt(code):
                return self.antwort(303, b'', 'text/plain', [('Location', '/'), ('Set-Cookie', f'aussen_code={code}; HttpOnly; SameSite=Strict; Path=/')])
            return self.antwort(200, lies(HIER + '/assistent.html').replace('"__ANGEMELDET__"', 'true' if self.erlaubt() else 'false').encode(), 'text/html')
        if not self.erlaubt():
            return self.antwort(403, {'fehler': 'Der Code fehlt'})
        ZULETZT[0] = time.time()
        if u.path == '/api/pruefen':
            return self.antwort(200, pruefen())
        if u.path == '/api/stand':
            return self.antwort(200, LAUF)
        self.antwort(404, {'fehler': 'Unbekannt'})

    def do_POST(self):
        if not self.erlaubt() or self.headers.get('X-AutoDash') != '1':
            return self.antwort(403, {'fehler': 'Der Code fehlt'})
        ZULETZT[0] = time.time()
        try:
            n = int(self.headers.get('Content-Length', 0))
            d = json.loads(self.rfile.read(n)) if 0 < n < 20000 else {}
            if self.path not in ('/api/stand', '/api/start') and LAUF['aktiv']:
                raise Fehler('Die Einrichtung läuft noch')
            if self.path == '/api/start':
                starten(d)
                return self.antwort(200, {'ok': True})
            if self.path == '/api/ende':
                self.antwort(200, {'ok': True})
                threading.Timer(1, lambda: os._exit(0)).start()
                return
            t = {'/api/adresse': lambda: adresse_testen(d), '/api/eintrag': lambda: eintrag_testen(d), '/api/aussen': von_aussen, '/api/ein': lambda: schalten(True), '/api/aus': lambda: schalten(False), '/api/entfernen': entfernen}.get(self.path)
            if not t:
                return self.antwort(404, {'fehler': 'Unbekannt'})
            self.antwort(200, t())
        except Fehler as x:
            self.antwort(400, {'fehler': str(x)})
        except (ValueError, AttributeError, TypeError):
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

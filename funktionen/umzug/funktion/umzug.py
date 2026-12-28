"""Zieht FHEM samt AutoDash auf einen anderen Server um. FHEM ruft das Programm auf (als Benutzer fhem):
  umzug.py schluessel  <Ordner>              gibt einen Einmal-Schlüssel aus, mit dem der Browser Passwörter verschlüsselt
  umzug.py pruefen     <Ordner>              liest <Ordner>/eingabe, meldet sich auf beiden Servern an
  umzug.py vorbereiten <Ordner> <Container>  Container ("neu": legt einen an), Programme, Probekopie und Perl-Module; FHEM läuft dabei weiter
  umzug.py umschalten  <Ordner> <0|1>        übergibt an wechsel.py; 1: Adresse des alten Servers übernehmen
  umzug.py abbrechen   <Ordner>              räumt auf beiden Servern auf
Passwörter bleiben nur bis zum Ende von "pruefen" im Speicher. Danach gilt auf dem neuen Server ein eigener
Schlüssel, und auf dem alten wartet ein Dienst mit Administratorrechten auf das Umschalten. Beides verschwindet
am Ende wieder. Der Fortschritt steht in <Ordner>/status, das Ergebnis der Prüfung in <Ordner>/plan.
"""
import base64
import fcntl
import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import time

HIER = os.path.dirname(os.path.abspath(__file__))
MARKE = 'autodash-umzug'
GRUND = ['perl', 'ca-certificates', 'openssh-client', 'python3', 'tar', 'gzip', 'tzdata', 'libdevice-serialport-perl', 'libio-socket-ssl-perl',
         'libwww-perl', 'libjson-perl', 'libjson-xs-perl', 'libxml-simple-perl', 'libtimedate-perl', 'libcrypt-rijndael-perl', 'libcrypt-cbc-perl']
NICHT = ['./backup', './restoreDir', './autodash-auto', './autodash-umzug']
UNIT = '''[Unit]
Description=FHEM
Wants=network-online.target
After=network-online.target

[Service]
Type=forking
User=fhem
Group=dialout
WorkingDirectory={ordner}
ExecStart=/usr/bin/perl fhem.pl fhem.cfg
Restart=always

[Install]
WantedBy=multi-user.target
'''


class Fehler(Exception):
    pass


def status(schritt, text='', **mehr):
    with open('status.neu', 'w', encoding='utf-8') as f:
        json.dump({'schritt': schritt, 'text': text, 'zeit': int(time.time()), **mehr}, f)
    os.replace('status.neu', 'status')


def lies(name):
    with open(name, encoding='utf-8') as f:
        return json.load(f)


def schreib(name, d):
    with open(name, 'w', encoding='utf-8') as f:
        json.dump(d, f)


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


class Rechner:
    """Ein Server, auf dem Befehle laufen. root=True: mit Administratorrechten."""

    def __init__(self, name, adresse, nutzer, passwort=None, schluessel=None):
        m = re.fullmatch(r'\[?([A-Za-z0-9][\w.:-]*?)\]?(?::(\d{2,5}))?', adresse.strip()) if adresse.count(':') < 2 else None
        if not m or not re.fullmatch(r'[a-z_][\w.-]*', nutzer):
            raise Fehler(f'{name}: Adresse oder Benutzer sind nicht gültig.')
        self.name, self.host, self.port, self.nutzer = name, m[1], m[2] or '22', nutzer
        self.passwort, self.schluessel, self.sudo = passwort, schluessel, None

    def ssh(self):
        o = ['ssh', '-T', '-p', self.port, '-o', 'ConnectTimeout=12', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'LogLevel=ERROR',
             '-o', 'UserKnownHostsFile=' + os.path.abspath('bekannt'), '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'ServerAliveInterval=15']
        if self.schluessel:
            o += ['-i', os.path.abspath(self.schluessel), '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes']
        else:
            o += ['-o', 'PubkeyAuthentication=no', '-o', 'PreferredAuthentications=password,keyboard-interactive', '-o', 'NumberOfPasswordPrompts=1']
        return o + [f'{self.nutzer}@{self.host}']

    def umgebung(self):
        e = dict(os.environ, LC_ALL='C')
        if not self.schluessel:
            e.update(SSH_ASKPASS=os.path.abspath('frage'), SSH_ASKPASS_REQUIRE='force', DISPLAY=':0', AUTODASH_PW=self.passwort)
        return e

    def tu(self, skript, root=True, davor=(), frist=120, was=None):
        """Führt ein Shell-Skript aus; es geht über die Standardeingabe, nichts davon steht in der Prozessliste."""
        vor = ''
        if root and self.nutzer != 'root':
            if self.sudo is None:
                self.sudo = 'frei' if subprocess.run([*self.ssh(), 'sudo -n true'], env=self.umgebung(), capture_output=True, timeout=40).returncode == 0 else 'passwort'
            if self.sudo == 'frei':
                b = ['sudo', '-n', *davor, 'bash', '-s']
            else:
                b, vor = ['sudo', '-k', '-S', '-p', '', *davor, 'bash', '-s'], (self.passwort or '') + '\n'
        else:
            b = [*davor, 'bash', '-s']
        try:
            r = subprocess.run([*self.ssh(), shlex.join(b)], input=vor + skript, env=self.umgebung(), capture_output=True, text=True, timeout=frist)
        except subprocess.TimeoutExpired as e:
            raise Fehler(f'{self.name} antwortet nicht mehr.') from e
        if r.returncode:
            t = r.stderr.strip()
            if r.returncode == 255 or 'Permission denied (' in t:
                if 'Permission denied' in t or 'Too many auth' in t:
                    raise Fehler(f'{self.name}: Benutzer oder Passwort stimmen nicht, oder der Server lässt keine Anmeldung mit Passwort zu.')
                if 'refused' in t:
                    raise Fehler(f'{self.name}: Dort läuft kein SSH.')
                raise Fehler(f'{self.name} ist unter {self.host} nicht erreichbar.')
            if re.search(r'sudo: (command )?not found', t):
                raise Fehler(f'{self.name}: Dort fehlt sudo. Melde dich an der Konsole des Servers als root an und gib ein: apt install sudo && /usr/sbin/usermod -aG sudo {self.nutzer}')
            if 'incorrect password' in t or 'a password is required' in t or 'not in the sudoers' in t:
                raise Fehler(f'{self.name}: „{self.nutzer}“ hat dort keine Administratorrechte (sudo).')
            raise Fehler(f'{was or self.name}: {(t or r.stdout.strip() or "unbekannter Fehler")[-400:]}')
        return r.stdout


def davor(plan):
    return ['pct', 'exec', str(plan['ct']), '--'] if plan['art'] == 'proxmox' else []


def ziel(plan):
    z = plan['ziel']
    r = Rechner('Neuer Server', f"{z['host']}:{z['port']}", z['nutzer'], schluessel='schluessel')
    r.sudo = 'frei'
    return r


def hier(*b):
    return subprocess.run(b, capture_output=True, text=True).stdout


def schluessel():
    os.umask(0o077)
    subprocess.run(['openssl', 'genrsa', '-out', 'einmal.pem', '2048'], check=True, capture_output=True)
    print(hier('openssl', 'rsa', '-in', 'einmal.pem', '-noout', '-modulus').strip().split('=')[1])


def eingabe():
    with open('eingabe', encoding='utf-8') as f:
        teile = f.read().split()
    os.remove('eingabe')
    t = b''
    for x in teile:
        r = subprocess.run(['openssl', 'pkeyutl', '-decrypt', '-inkey', 'einmal.pem'], input=bytes.fromhex(x), capture_output=True)
        if r.returncode:
            raise Fehler('Die Eingaben kamen nicht richtig an. Versuch es noch einmal.')
        t += r.stdout
    os.remove('einmal.pem')
    return json.loads(t)


def alter_server(fhem):
    """Alles, was sich ohne Administratorrechte über den laufenden Server sagen lässt."""
    route = hier('ip', '-4', 'route', 'show', 'default').split()
    a = {'gw': '', 'ip': '', 'netz': '', 'sticks': [], 'fehlt': [], 'ordner': fhem['ordner'], 'port': fhem['port']}
    if 'dev' in route:
        a['gw'] = route[route.index('via') + 1] if 'via' in route else ''
        m = re.search(r'inet ([\d.]+)/(\d+)', hier('ip', '-4', '-o', 'addr', 'show', 'dev', route[route.index('dev') + 1], 'scope', 'global'))
        if m:
            a['ip'], a['netz'] = m[1], m[2]
    for d in fhem['geraete']:
        p = d['pfad']
        (a['sticks'] if os.path.exists(p) else a['fehlt']).append(d)
    a['name'] = os.uname().nodename
    a['groesse'] = int((hier('du', '-sk', *(f'--exclude={x}' for x in NICHT), a['ordner']).split() or ['0'])[0]) * 1024
    m = re.search(r'/([\w@.-]+\.service)', open('/proc/%d/cgroup' % fhem['pid'], encoding='utf-8').read()) if os.path.exists('/proc/%d/cgroup' % fhem['pid']) else None
    a['dienst'] = m[1] if m else ''
    return a


def pruefen():
    status('anmelden')
    e = eingabe()
    alt = alter_server(e['fhem'])
    if not re.fullmatch(r'/[\w./-]+', alt['ordner']) or alt['ordner'].count('/') < 1 or alt['ordner'] in ('/', '/opt', '/home', '/usr', '/etc', '/var'):
        raise Fehler(f"FHEM liegt in einem ungewöhnlichen Ordner ({alt['ordner']}), damit geht der Umzug nicht.")
    with open(os.open('frage', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o700), 'w') as f:
        f.write('#!/bin/sh\nprintf "%s\\n" "$AUTODASH_PW"\n')
    for n in ('schluessel', 'schluessel.pub', 'bekannt'):
        if os.path.exists(n):
            os.remove(n)
    subprocess.run(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-C', MARKE, '-f', 'schluessel'], check=True, capture_output=True)
    pub = open('schluessel.pub', encoding='utf-8').read().strip()

    # Alter Server: ein Dienst mit Administratorrechten, der auf das Umschalten wartet
    a = Rechner('Alter Server', e['alt'].get('adresse') or '127.0.0.1', e['alt']['nutzer'], e['alt']['passwort'])
    if a.tu('id -un', root=False).strip() != a.nutzer:
        raise Fehler('Alter Server: Die Anmeldung hat nicht geklappt.')
    if a.tu('cat /etc/machine-id', root=False).strip() != open('/etc/machine-id', encoding='utf-8').read().strip():
        raise Fehler('Alter Server: Unter dieser Adresse läuft ein anderer Rechner. Lass das Feld leer.')
    dienst = alt['dienst'] or (a.tu('systemctl show -p Id --value fhem.service; systemctl is-active fhem.service || true').split() + ['', ''])[0]
    if not re.fullmatch(r'[\w@.-]+\.service', dienst):
        raise Fehler('Alter Server: FHEM läuft dort nicht als Dienst, damit kann AutoDash es nicht anhalten.')
    alt['dienst'] = dienst
    oben = os.path.dirname(os.path.dirname(HIER))  # …/erweiterungen/umzug
    if not oben.startswith(alt['ordner'] + '/') or not re.fullmatch(r'[\w./-]+', oben):
        raise Fehler('AutoDash liegt nicht im Ordner von FHEM, damit geht der Umzug nicht.')
    teil = {}
    for n in ('wechsel.py', 'abschluss.sh'):
        with open(os.path.join(HIER, n), 'rb') as f:
            teil[n] = base64.b64encode(f.read()).decode()
    ordner = os.getcwd()
    a.tu(f'''set -e
Z=/usr/local/lib/{MARKE}; mkdir -p $Z; chmod 755 $Z
echo {teil['wechsel.py']} | base64 -d >$Z/wechsel.py
echo {teil['abschluss.sh']} | base64 -d >$Z/abschluss.sh
cat >$Z/fest.json <<'AUTODASH_ENDE'
{json.dumps({'ordner': alt['ordner'], 'arbeit': ordner, 'dienst': dienst, 'web': oben[len(alt['ordner']) + 1:], 'nutzer': os.getuid(), 'nicht': NICHT})}
AUTODASH_ENDE
cat >/etc/systemd/system/{MARKE}.service <<'AUTODASH_ENDE'
[Unit]
Description=AutoDash: Umzug von FHEM

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 -I /usr/local/lib/{MARKE}/wechsel.py
AUTODASH_ENDE
cat >/etc/systemd/system/{MARKE}.path <<'AUTODASH_ENDE'
[Unit]
Description=AutoDash: wartet auf das Umschalten

[Path]
PathExists={ordner}/los

[Install]
WantedBy=multi-user.target
AUTODASH_ENDE
rm -f {shlex.quote(ordner)}/los
systemctl daemon-reload
systemctl enable --now {MARKE}.path
''', was='Alter Server')

    # Neuer Server
    status('neu')
    n = Rechner('Neuer Server', e['neu']['adresse'], e['neu']['nutzer'], e['neu']['passwort'])
    if n.tu('cat /etc/machine-id', root=False).strip() == open('/etc/machine-id', encoding='utf-8').read().strip():
        raise Fehler('Neuer Server: Das ist derselbe Rechner wie der alte.')
    proxmox = n.tu('command -v pct || true').strip()
    von = f'from="{alt["ip"]}" ' if alt['ip'] and not e['neu']['adresse'].startswith('127.') else ''
    n.tu(f'''set -e
H=$(getent passwd {n.nutzer} | cut -d: -f6); mkdir -p "$H/.ssh"; F="$H/.ssh/authorized_keys"; touch "$F"
T=$(mktemp); grep -v ' {MARKE}$' "$F" >$T || true; [ -z "$(tail -c1 $T)" ] || echo >>$T; echo {shlex.quote(von + pub)} >>$T; cat $T >"$F"; rm $T
[ {n.nutzer} = root ] || {{ chown -R {n.nutzer}: "$H/.ssh"; chmod 700 "$H/.ssh"; chmod 600 "$F"; echo '{n.nutzer} ALL=(ALL) NOPASSWD: ALL' >/etc/sudoers.d/{MARKE}; chmod 440 /etc/sudoers.d/{MARKE}; }}
''', was='Neuer Server')
    plan = {'alt': alt, 'ziel': {'host': n.host, 'port': n.port, 'nutzer': n.nutzer}, 'art': 'proxmox' if proxmox else 'direkt', 'ct': 0, 'container': []}
    schreib('plan', plan)
    k = ziel(plan)
    try:
        k.tu('true')
    except Fehler as x:
        raise Fehler('Neuer Server: Die Anmeldung mit Schlüssel ist dort gesperrt. ' + str(x)) from x
    if proxmox:
        for z in k.tu("pct list | tail -n +2; true").splitlines():
            t = z.split()
            if t and t[0].isdigit():
                plan['container'].append({'id': int(t[0]), 'laeuft': t[1] == 'running', 'name': t[-1]})
    else:
        plan['name'] = k.tu('cat /etc/hostname').strip()
    schreib('plan', plan)
    status('angemeldet')


def kopie(plan, wohin):
    """Packt FHEM ein und schickt es gleich hinüber, ohne Zwischendatei."""
    z = ziel(plan)
    fern = shlex.join([*([] if z.nutzer == 'root' else ['sudo', '-n']), *davor(plan), 'tar', '-xzf', '-', '-C', wohin])
    t = subprocess.Popen(['tar', '-C', plan['alt']['ordner'], *(f'--exclude={x}' for x in NICHT), '--warning=no-file-changed', '--warning=no-file-removed', '-czf', '-', '.'],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    s = subprocess.run([*z.ssh(), fern], stdin=t.stdout, env=z.umgebung(), capture_output=True, text=True)
    t.stdout.close()
    err = t.stderr.read().decode(errors='replace')
    if t.wait() > 1:
        raise Fehler('FHEM ließ sich nicht einpacken: ' + err.strip()[-300:])
    if s.returncode:
        raise Fehler('Die Übertragung ist abgebrochen: ' + s.stderr.strip()[-300:])


def container_anlegen(z, groesse):
    """Leeres Proxmox: Debian-Vorlage laden und daraus einen Container für FHEM machen."""
    status('container')
    platz = max(8, int(groesse * 4 / 1e9) + 5)
    aus = z.tu(f'''set -e
platz(){{ pvesm status --content $1 --enabled 1 | awk 'NR>1 && $3=="active"{{print $6,$1}}' | sort -rn | head -1 | cut -d' ' -f2; }}
R=$(platz rootdir); V=$(platz vztmpl)
[ -n "$R" ] || {{ echo "Proxmox hat keinen Speicher für Container." >&2; exit 1; }}
[ -n "$V" ] || {{ echo "Proxmox hat keinen Speicher für Container-Vorlagen." >&2; exit 1; }}
T=$(pveam list $V | grep -o 'debian-13-standard[^ ]*' | sort -V | tail -1)
if [ -z "$T" ]; then
  pveam update >/dev/null || true
  T=$(pveam available --section system | grep -o 'debian-13-standard[^ ]*' | sort -V | tail -1)
  [ -n "$T" ] || {{ echo "Die Vorlage für Debian 13 ist nicht zu bekommen. Hat der Proxmox-Server Internet?" >&2; exit 1; }}
  pveam download $V $T >/dev/null
fi
B=vmbr0; [ -d /sys/class/net/$B ] || B=$(ls -d /sys/class/net/*/bridge 2>/dev/null | head -1 | cut -d/ -f5)
[ -n "$B" ] || {{ echo "Proxmox hat keine Netzwerkbrücke." >&2; exit 1; }}
I=$(pvesh get /cluster/nextid | tr -d '"')
pct create $I $V:vztmpl/$T --hostname fhem --ostype debian --unprivileged 1 --features nesting=1 --cores 2 --memory 1024 --swap 512 \\
  --rootfs $R:{platz} --net0 name=eth0,bridge=$B,ip=dhcp,type=veth --onboot 1 --description {MARKE} >/dev/null
pct start $I >/dev/null || {{ pct destroy $I >/dev/null 2>&1 || true; exit 1; }}
echo "CT $I"
''', frist=1800, was='Der Container ließ sich nicht anlegen')
    nr = int(re.search(r'^CT (\d+)$', aus, re.M)[1])
    return {'id': nr, 'laeuft': True, 'name': 'fhem'}


def vorbereiten(ct):
    plan = lies('plan')
    alt, z = plan['alt'], ziel(plan)
    if ct == 'neu' and plan.get('angelegt'):  # zweiter Versuch: den schon angelegten nehmen
        ct = str(plan['ct'])
    if plan['art'] == 'proxmox' and ct == 'neu':
        c = container_anlegen(z, alt['groesse'])
        plan['container'].append(c)
        plan['ct'], plan['angelegt'], ct = c['id'], True, str(c['id'])
        schreib('plan', plan)
        z.tu('H=$(grep -rhoE "https?://[^/ ]+" /etc/apt/sources.list /etc/apt/sources.list.d 2>/dev/null | head -1 | cut -d/ -f3); for i in $(seq 1 30); do getent hosts "${H:-deb.debian.org}" >/dev/null && exit 0; sleep 2; done; echo "Der neue Container kommt nicht ins Internet. Prüf in Proxmox sein Netzwerk." >&2; exit 1',
             davor=davor(plan), was='Netzwerk')
    if plan['art'] == 'proxmox':
        c = next((x for x in plan['container'] if str(x['id']) == ct), None)
        if not c:
            raise Fehler('Diesen Container gibt es nicht.')
        plan['ct'] = c['id']
        if 'running' not in z.tu(f'pct status {c["id"]}'):
            z.tu(f'pct start {c["id"]} && sleep 5', was='Der Container ließ sich nicht starten')
    v, o = davor(plan), alt['ordner']
    status('programme')
    os_ = z.tu('. /etc/os-release; echo "$ID $ID_LIKE|$PRETTY_NAME"; df -Pk /opt | tail -1 | awk \'{print $4}\'; command -v apt-get || true; systemctl show -p FragmentPath --value fhem.service 2>/dev/null || true', davor=v).splitlines()
    if 'debian' not in os_[0] or not any('apt-get' in x for x in os_[2:]):
        raise Fehler(f"Auf dem neuen Server läuft {os_[0].split('|')[-1]}. Der Umzug braucht Debian, Ubuntu oder Raspberry Pi OS.")
    plan['system'] = os_[0].split('|')[-1]
    if int(os_[1]) * 1024 < alt['groesse'] * 2.3 + 6e8:
        raise Fehler(f"Auf dem neuen Server ist zu wenig Platz: frei {int(os_[1]) // 1048576} GB, FHEM braucht {alt['groesse'] / 1e9:.1f} GB in zwei Fassungen.")

    # Perl-Module: die, die FHEM gerade geladen hat, mit dem Paket, aus dem sie hier stammen
    module = [m for m in lies('module') if re.fullmatch(r'[\w/]+\.pm', m['n']) and m['p'].startswith('/')]
    pakete, zu = set(GRUND), {}
    for i in range(0, len(module), 200):
        for zeile in hier('dpkg', '-S', *(m['p'] for m in module[i:i + 200])).splitlines():
            p, _, pfad = zeile.partition(': ')
            zu[pfad] = p.split(',')[0].split(':')[0]
    pakete |= {p for p in zu.values() if re.fullmatch(r'lib[a-z0-9.+-]+-perl', p)}
    pakete |= {p for p in hier('apt-mark', 'showmanual').split() if re.fullmatch(r'lib[a-z0-9.+-]+-perl', p)}
    zone = os.path.realpath('/etc/localtime').partition('/zoneinfo/')[2]
    apt = 'export DEBIAN_FRONTEND=noninteractive LC_ALL=C; A="apt-get -qq -y -o DPkg::Lock::Timeout=300"\n'
    z.tu(apt + '$A update >/dev/null', davor=v, frist=600, was='Der neue Server kommt nicht an seine Programmquellen. Hat er Internet?')
    z.tu(apt + f'''set -e
L=; for p in {' '.join(sorted(pakete))}; do apt-cache show $p >/dev/null 2>&1 && L="$L $p" || true; done
$A install --no-install-recommends $L >/dev/null
[ -z {shlex.quote(zone)} ] || {{ ln -sf /usr/share/zoneinfo/{shlex.quote(zone)} /etc/localtime; echo {shlex.quote(zone)} >/etc/timezone; }}
getent passwd fhem >/dev/null || useradd --system --home {shlex.quote(o)} --no-create-home --shell /bin/false -g dialout fhem
usermod -a -G dialout,tty fhem 2>/dev/null || true
systemctl disable --now fhem.service >/dev/null 2>&1 || true
''', davor=v, frist=1800, was='Die Programme ließen sich nicht installieren')
    namen = [m['n'] for m in module]
    pruef = "perl -e 'for(@ARGV){my $m=$_;eval{local $SIG{__WARN__}=sub{};local $SIG{__DIE__};require $m;1} or print \"$m\\n\"}' "
    fehlt = z.tu(pruef + ' '.join(namen), davor=v, frist=300).split() if namen else []
    if fehlt:  # von Hand installierte Module: gibt es ein Paket mit passendem Namen?
        z.tu(apt + 'for p in ' + ' '.join('lib' + n[:-3].replace('/', '-').replace('_', '-').lower() + '-perl' for n in fehlt)
             + '; do apt-cache show $p >/dev/null 2>&1 && $A install --no-install-recommends $p >/dev/null 2>&1 || true; done', davor=v, frist=900)
        fehlt = z.tu(pruef + ' '.join(fehlt), davor=v, frist=300).split()
    plan['module'] = [n[:-3].replace('/', '::') for n in fehlt]

    status('kopieren')
    beginn = time.time()
    z.tu(f'set -e; rm -rf {o}.umzug; mkdir -p {o}.umzug', davor=v)
    kopie(plan, o + '.umzug')
    plan['dauer'] = int(time.time() - beginn)
    unit = subprocess.run(['systemctl', 'cat', alt['dienst']], capture_output=True, text=True).stdout
    da = z.tu(f'''set -e
[ -f {o}.umzug/fhem.pl ] && [ -f {o}.umzug/fhem.cfg ]
U=$(systemctl show -p FragmentPath --value fhem.service 2>/dev/null || true)
if [ -z "$U" ] || ! grep -q 'WorkingDirectory={o}/\\?$' "$U" 2>/dev/null; then cat >/etc/systemd/system/fhem.service <<'AUTODASH_ENDE'
{UNIT.format(ordner=o)}
AUTODASH_ENDE
systemctl daemon-reload; systemctl disable fhem.service >/dev/null 2>&1 || true; fi
grep -c '^define ' {o}/fhem.cfg 2>/dev/null || true
''', davor=v, was='Die Probekopie ist unvollständig').split()
    plan['schonda'] = int(da[-1]) if da and da[-1].isdigit() else 0
    plan['hinweise'] = hinweise(alt, unit)
    if plan['art'] == 'proxmox':
        k = z.tu(f'pct config {plan["ct"]}')
        m = re.search(r'^net0: (.+)$', k, re.M)
        plan['ctip'] = (z.tu("ip -4 -o addr show scope global 2>/dev/null | awk '{print $4}' | cut -d/ -f1; true", davor=v).split() or [''])[0]
        plan['uebernahme'] = bool(m and alt['ip'] and alt['gw'] and alt['netz'])
        sticks = z.tu('ls /dev/serial/by-id 2>/dev/null || true').split()
        plan['steckt'] = [s for s in sticks]
    else:
        plan['ctip'], plan['uebernahme'] = ziel(plan).host, False
    schreib('plan', plan)
    status('bereit')


def hinweise(alt, unit):
    h = []
    cfg = open(os.path.join(alt['ordner'], 'fhem.cfg'), encoding='utf-8', errors='replace').read()
    for z in sorted({m.rstrip('.,;') for m in re.findall(r'(?<![\w./])/(?:home|usr/local|media|mnt|srv|root)/[\w./-]+', cfg)})[:8]:
        h.append(f'Deine Konfiguration nutzt {z}. Das liegt außerhalb von FHEM und zieht nicht mit um.')
    if re.search(r'/dev/(ttyAMA|serial0|ttyS|spidev|i2c|gpio)', cfg):
        h.append('Ein Gerät hängt direkt an den Anschlüssen des Raspberry Pi. Das lässt sich nicht umstecken.')
    if re.search(r'/dev/tty(USB|ACM)\d', cfg):
        h.append('Ein Stick ist als ttyUSB oder ttyACM eingetragen. Diese Nummer kann auf dem neuen Server eine andere sein.')
    lauf = hier('systemctl', 'list-units', '--type=service', '--state=running', '--no-legend', '--plain')
    for d, n in (('mosquitto', 'Der MQTT-Server Mosquitto'), ('mariadb', 'Die Datenbank MariaDB'), ('mysql', 'Die Datenbank MySQL'), ('influxdb', 'Die Datenbank InfluxDB'),
                 ('grafana', 'Grafana'), ('homebridge', 'Homebridge'), ('zigbee2mqtt', 'Zigbee2MQTT'), ('autodash-aussen', 'Der Zugang von unterwegs')):
        if re.search(rf'^{d}', lauf, re.M):
            h.append(f'{n} läuft auf dem alten Server als eigenes Programm und zieht nicht mit um.')
    if re.search(r'^EnvironmentFile|^Environment=', unit, re.M):
        h.append('Der FHEM-Dienst hat eigene Einstellungen (Environment). Sie ziehen nicht mit um.')
    return h


def umschalten(uebernahme):
    plan = lies('plan')
    ziel(plan).tu(f'pct status {plan["ct"]} | grep -q running' if plan['art'] == 'proxmox' else 'true', was='Der Container läuft nicht')
    plan['ipmit'] = uebernahme == '1' and plan.get('uebernahme', False)
    schreib('plan', plan)
    status('umschalten')
    with open('los.neu', 'w', encoding='utf-8') as f:
        f.write('los')
    os.replace('los.neu', 'los')
    for _ in range(40):
        time.sleep(0.5)
        if not os.path.exists('los'):
            return
    os.remove('los')
    raise Fehler('Der Dienst auf dem alten Server reagiert nicht. FHEM läuft unverändert weiter.')


def abbrechen():
    if os.path.exists('plan') and os.path.exists('schluessel'):
        plan = lies('plan')
        v, o = davor(plan), plan['alt']['ordner']
        try:
            if plan.get('angelegt'):  # nur den eigenen Container löschen, erkennbar an der Beschreibung
                i = plan['ct']
                ziel(plan).tu(f'pct config {i} | grep -q "^description: {MARKE}" && {{ pct stop {i}; pct destroy {i} --purge 1; }}; true', frist=300)
            elif v[2:3] != ['0']:
                ziel(plan).tu(f'rm -rf {o}.umzug', davor=v)
            ziel(plan).tu(WEG.format(n=plan['ziel']['nutzer']))
        except Fehler:
            pass
    if os.path.exists(f'/etc/systemd/system/{MARKE}.path'):
        with open('los.neu', 'w', encoding='utf-8') as f:
            f.write('weg')
        os.replace('los.neu', 'los')
        time.sleep(3)
    for n in os.listdir('.'):
        if n not in ('laeuft', 'status'):
            os.remove(n)
    status('leer')


# Zugang wieder entfernen. Bei Proxmox ist die Datei ein Verweis, deshalb nur den Inhalt ersetzen.
WEG = '''H=$(getent passwd {n} | cut -d: -f6); F="$H/.ssh/authorized_keys"; T=$(mktemp); grep -v ' ''' + MARKE + '''$' "$F" >$T || true; cat $T >"$F"; rm -f $T
rm -f /etc/sudoers.d/''' + MARKE + '\n'

if __name__ == '__main__':
    # FHEM ignoriert SIGCHLD und vererbt das. Ohne diese Zeile gälte jeder Aufruf als geglückt
    signal.signal(signal.SIGCHLD, signal.SIG_DFL)
    was, arbeit = sys.argv[1:3]
    os.umask(0o077)
    os.chdir(arbeit)
    if was == 'schluessel':
        schluessel()
        sys.exit()
    abkoppeln()
    wache = open('laeuft', 'a+', encoding='utf-8')
    try:
        fcntl.flock(wache, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        sys.exit()
    try:
        {'pruefen': pruefen, 'vorbereiten': vorbereiten, 'umschalten': umschalten, 'abbrechen': abbrechen}[was](*sys.argv[3:])
    except Exception as x:  # noqa: BLE001
        for n in ('eingabe', 'einmal.pem'):
            if os.path.exists(n):
                os.remove(n)
        status('fehler', str(x) if isinstance(x, Fehler) else f'Unerwarteter Fehler: {x!r}'[:400], bei=was)

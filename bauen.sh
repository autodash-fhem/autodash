#!/bin/bash
# Prüft die Quellen und baut alle Pakete nach dist/:
#   grundsystem-vNN.zip, funktion-<id>-<version>.zip, autodash-installer.tar.gz
# Braucht bash, python3, zip und node.
set -euo pipefail
cd "$(dirname "$0")"
# Keine Namen aus einer bestimmten Installation ausliefern (siehe ZIEL.md, Neutral bleiben).
# Die eigenen Suchmuster stehen in .hausnamen, eins je Zeile; die Datei bleibt auf dem eigenen Rechner.
if [[ -s .hausnamen ]] && git grep -nIEf .hausnamen -- . ; then echo 'FEHLER: hausspezifische Namen im Code'; exit 1; fi
feld(){ python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$1" "$2"; }

# Die Version steht an drei Stellen und muss überall gleich sein
V=$(feld grundsystem/paket.json version)
B=$(sed -n "s/.*BUILD_VERSION='\([^']*\)'.*/\1/p" grundsystem/autodash/core.js | head -1)
[[ $B == *-$V ]] || { echo "core.js ($B) passt nicht zu paket.json ($V)"; exit 1; }
grep -oE '\?v=[^"]+' grundsystem/autodash/index.html | while read -r x; do
  [[ $x == "?v=$B" ]] || { echo "index.html: $x statt ?v=$B"; exit 1; }
done
# v111.1 heißt: gleiches Grundsystem, nur neue Module
[[ -z ${1:-} || $1 == "$V" || $1 =~ ^$V\.[0-9]+$ ]] || { echo "Tag $1 passt nicht zur Version $V"; exit 1; }

find grundsystem funktionen -name '*.js' -print0 | xargs -0 -n1 node --check
find grundsystem funktionen -name '*.json' -print0 | xargs -0 -n1 python3 -m json.tool >/dev/null
python3 - installer/server.py funktionen/zugang/funktion/aussen/*.py funktionen/zugang/funktion/aussen/programm/*.py funktionen/auto/funktion/server/*.py funktionen/umzug/funktion/*.py <<'P'
import ast,sys
for f in sys.argv[1:]: ast.parse(open(f).read(),f,feature_version=(3,9))
P
bash -n installer/start.sh; bash -n funktionen/zugang/funktion/aussen/start.sh; bash -n funktionen/auto/funktion/server/start.sh; bash -n funktionen/umzug/funktion/abschluss.sh
find grundsystem -name __pycache__ -prune -exec rm -r {} +
# Die Fassung des Eingangs steht im Assistenten und im Dashboard
[[ $(sed -n 's/^VERSION = \([0-9]*\).*/\1/p' funktionen/zugang/funktion/aussen/assistent.py) == $(sed -n 's/^const AUSSEN_VERSION=\([0-9]*\).*/\1/p' funktionen/zugang/funktion/zugang.js) ]] || { echo "aussen: Fassungen verschieden"; exit 1; }

rm -rf dist; mkdir -p dist
# Das Grundsystem bringt die Funktionen als Angebote mit: AutoDash zeigt sie erst,
# wenn es passende Geräte gibt (Feld "geraete" in paket.json).
# -0: unkomprimiert, damit der Updater auch in älteren Browsern entpacken kann
G=dist/grundsystem; cp -r grundsystem $G; cp LICENSE $G/autodash/LICENSE.txt; mkdir $G/autodash/angebote
for f in funktionen/*/; do
  Z="funktion-$(basename "$f")-$(feld "$f/paket.json" version).zip"
  (cd "$f" && zip -q -0 -D -r -X "../../dist/$Z" .); grep -q '"ruht": true' "$f/paket.json" && rm "dist/$Z" || cp "dist/$Z" $G/autodash/angebote/ # ruht: bleibt im Repo, wird nicht ausgeliefert
done
python3 - $G/autodash/angebote <<'P'
import glob,json,os,sys
EXTRA=('gruppe','icon','farbe','seite','kann','noetig','brauchtModule','bisher','bereich','suche','nurAufWunsch')
l=[]
for p in sorted(glob.glob('funktionen/*/paket.json')):
    j=json.load(open(p))
    if j.get('ruht'): continue
    l.append({k:j[k] for k in('id','titel','version','geraete')}|{'text':j.get('text') or j['hinweise'][0],'neu':j['hinweise'][0],'braucht':j['braucht'],**{x:j[x] for x in EXTRA if x in j},'datei':f"funktion-{j['id']}-{j['version']}.zip"})
json.dump(l,open(os.path.join(sys.argv[1],'index.json'),'w'),ensure_ascii=False,indent=1)
P
# Quelle der Module: auf GitHub der Zweig "pakete" des eigenen Repos, sonst AUTODASH_QUELLE.
# Mit Quelle lädt AutoDash Module bei Bedarf nach, ohne Quelle liegen sie dem Grundsystem bei.
Q=${AUTODASH_QUELLE:-${GITHUB_REPOSITORY:+https://raw.githubusercontent.com/$GITHUB_REPOSITORY/pakete/}}
echo "{\"basis\":\"$Q\"}" > $G/autodash/quelle.json
[[ -z $Q ]] || rm -r $G/autodash/angebote
(cd $G && zip -q -0 -D -r -X "../grundsystem-$V.zip" .)
# Katalog mit allem, was sich laden lässt
python3 - "$V" <<'P'
import glob,json,os,shutil,sys
EXTRA=('gruppe','icon','farbe','seite','kann','noetig','bisher','bereich','suche','nurAufWunsch')
z=lambda d:{'datei':d,'groesse':os.path.getsize('dist/'+d)}
g=json.load(open('grundsystem/paket.json')); os.makedirs('dist/pakete')
k={'format':1,'grundsystem':{'version':sys.argv[1],'titel':g['titel'],'hinweise':g['hinweise'][:8],**z(f'grundsystem-{sys.argv[1]}.zip')},'module':[]}
for p in sorted(glob.glob('funktionen/*/paket.json')):
    j=json.load(open(p))
    if j.get('ruht'): continue
    k['module'].append({**{x:j[x] for x in('id','titel','version','geraete','braucht')},'brauchtModule':j.get('brauchtModule',[]),'text':j.get('text') or j['hinweise'][0],'neu':j['hinweise'][0],**{x:j[x] for x in EXTRA if x in j},**z(f"funktion-{j['id']}-{j['version']}.zip")})
ids={m['id'] for m in k['module']}
for m in k['module']: assert set(m['brauchtModule'])<=ids,(m['id'],m['brauchtModule'])
for x in [k['grundsystem'],*k['module']]: shutil.copy('dist/'+x['datei'],'dist/pakete/')
json.dump(k,open('dist/pakete/katalog.json','w'),ensure_ascii=False,indent=1)
P
P=dist/autodash-installer; mkdir -p $P/installer
cp installer/start.sh installer/LIESMICH.txt $P/; cp installer/server.py installer/index.html $P/installer/
cp -r $G/autodash $P/
tar --owner=0 --group=0 -czf dist/autodash-installer.tar.gz -C dist autodash-installer; rm -rf $P $G
ls -1 dist

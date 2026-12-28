#!/usr/bin/env python3
"""Module veröffentlichen, ohne ein neues Grundsystem freizugeben.

katalog-mischen.py <bisher> <neu>
  bisher  Ordner mit dem veröffentlichten Stand (Zweig "pakete")
  neu     dist/pakete aus bauen.sh; wird zum neuen Stand umgebaut

Das Grundsystem bleibt, wie es zuletzt freigegeben wurde. Module kommen neu dazu, außer sie
brauchen schon ein neueres Grundsystem: Dann bleibt die bisherige Fassung, bis es freigegeben ist.
"""
import json, os, shutil, sys, zipfile

bisher, neu = sys.argv[1:3]
lies = lambda d: json.load(open(os.path.join(d, 'katalog.json'), encoding='utf-8'))
inhalt = lambda p: {n: zipfile.ZipFile(p).read(n) for n in zipfile.ZipFile(p).namelist() if n.startswith('funktion/')}
alt, k = lies(bisher), lies(neu)
frei = int(alt['grundsystem']['version'][1:])
vorher = {m['id']: m for m in alt['module']}
module = []
for m in k['module']:
    v = vorher.get(m['id'])
    if m['braucht'] > frei:
        if v: module.append(v)
        print(f"zurückgehalten: {m['id']} {m['version']} braucht v{m['braucht']}, freigegeben ist v{frei}")
        continue
    if v and v['version'] == m['version'] and inhalt(os.path.join(bisher, v['datei'])) != inhalt(os.path.join(neu, m['datei'])):
        sys.exit(f"{m['id']}: geändert, aber die Version ist noch {m['version']}")
    if v and int(m['version']) < int(v['version']): sys.exit(f"{m['id']}: Version {m['version']} ist älter als die veröffentlichte {v['version']}")
    if not v or v['version'] != m['version']: print(f"neu: {m['id']} {m['version']}")
    module.append(m)
# Nur Module, deren Bedarf auch im Katalog steht
while True:
    ids = {m['id'] for m in module}
    da = [m for m in module if set(m['brauchtModule']) <= ids]
    if len(da) == len(module): break
    module = da
stand = {**k, 'grundsystem': alt['grundsystem'], 'module': module}
for x in [stand['grundsystem'], *module]:
    ziel = os.path.join(neu, x['datei'])
    if x['datei'] == stand['grundsystem']['datei'] or not os.path.exists(ziel) or x is vorher.get(x.get('id')):
        shutil.copy(os.path.join(bisher, x['datei']), ziel)
behalten = {'katalog.json'} | {x['datei'] for x in [stand['grundsystem'], *module]}
for n in os.listdir(neu):
    if n not in behalten: os.remove(os.path.join(neu, n))
for x in [stand['grundsystem'], *module]: x['groesse'] = os.path.getsize(os.path.join(neu, x['datei']))
json.dump(stand, open(os.path.join(neu, 'katalog.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

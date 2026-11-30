"""Export existing NRO data and PNGs. No Unity editor, database, or network required."""
from pathlib import Path
import json
import re
import shutil
import struct
import sys

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parents[1] / 'public/game'
SERVER = ROOT / 'Folder Server/Server/resources'
ZOOM = 2  # Main.cs uses 1024x600 by default; MotherCanvas selects x2 on PC.
sys.path.insert(0, str(ROOT / 'Folder Server/bot-manager'))
from routes import Routes
EXPORTED = set()

def dump(name, data):
    EXPORTED.add(name)
    target = OUT / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

def copy(source, name):
    EXPORTED.add(name)
    target = OUT / name
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists() or target.stat().st_size != source.stat().st_size:
        shutil.copyfile(source, target)

routes = Routes()
OUT.mkdir(parents=True, exist_ok=True)
ui_source = ROOT / f'NroHihi/Assets/Resources/res/x{ZOOM}/mainImage'
for source in ui_source.glob('*.png'):
    copy(source, f'ui/{source.name}')
for name in ('chelthm', 'barmeneb', 'staccato'):
    copy(ROOT / f'NroHihi/Assets/Resources/FontSys/x2/{name}.ttf', f'fonts/{name}.ttf')
npcs = json.loads((ROOT / 'clone test/decoded/npc.json').read_text(encoding='utf-8'))
mobs = json.loads((ROOT / 'clone test/decoded/mob.json').read_text(encoding='utf-8'))
char_source = (ROOT / 'NroHihi/Assets/Scripts/Char.cs').read_text(encoding='utf-8-sig')
char_table = char_source.split('public static int[][][] CharInfo =', 1)[1].split('\n\t};', 1)[0]
triples = re.findall(r'new int\[3\](?:\s*\{\s*(-?\d+),\s*(-?\d+),\s*(-?\d+)\s*\})?', char_table)
poses = [[list(map(int, t)) if t[0] else [0, 0, 0] for t in triples[i:i+4]] for i in range(0, len(triples), 4)]
assert len(poses) == 33, f'Unexpected character table: {len(poses)}'
map_meta = {}
in_maps = False
for line in (ROOT / 'Folder Server/ngocrong-clean.sql').read_text(encoding='utf-8').splitlines():
    if line.startswith('INSERT INTO `map_template`'): in_maps = True; continue
    if line.startswith(('CREATE TABLE', 'INSERT INTO ')): in_maps = False
    if not in_maps: continue
    match = re.match(r"^\((\d+), '((?:''|[^'])*)', '(\[[0-9,]+\])', \d+, \d+,", line)
    if match:
        map_id = int(match[1])
        if map_id not in routes.map_names: continue
        try:
            config = json.loads(match[3].replace(',]', ']'))
        except json.JSONDecodeError:
            print(f'Skipping map {map_id}: malformed source configuration {match[3]}')
            continue
        if len(config) != 5: continue
        map_meta[map_id] = dict(name=match[2].replace("''", "'"), planet=config[1], tile=config[3], bg=config[4],
                              waypoints=routes.maps.get(map_id, []), mobs=routes.map_mobs.get(map_id, []))
        binary = SERVER / 'map' / str(map_id)
        if binary.exists():
            data = binary.read_bytes(); w, h = data[0:2]
            if len(data) >= 2 + w*h:
                dump(f'maps/{map_id}.json', dict(width=w, height=h, tiles=list(data[2:2+w*h]), **map_meta[map_id]))

# Collision flags come from the same tile set table used by the server.
data = (SERVER / 'ThanhBN/map/tile_set_info').read_bytes()
offset = 1; collision = {}
for tileset in range(data[0]):
    groups = data[offset]; offset += 1; flags = {}
    for _ in range(groups):
        mask = struct.unpack_from('>i', data, offset)[0]; offset += 4
        count = data[offset]; offset += 1
        for tile in data[offset:offset+count]: flags[tile] = flags.get(tile, 0) | mask
        offset += count
    collision[tileset+1] = flags

items = {item_id: dict(id=item_id, name=name, icon=routes.item_icon_ids.get(item_id, 0),
                     type=routes.item_types.get(item_id, -1), part=routes.item_parts.get(item_id, -1),
                     description=routes.item_descriptions.get(item_id, '')) for item_id, name in routes.item_names.items()}
skill_icons = {}
for line in (ROOT / 'Folder Server/ngocrong-clean.sql').read_text(encoding='utf-8').splitlines():
    match = re.match(r"^\(\d+, (\d+), '(?:''|[^'])*', \d+, \d+, \d+, (\d+), '", line)
    if match: skill_icons[int(match[1])] = int(match[2])
for skill in routes.skills_by_id.values():
    skill['icon'] = skill_icons.get(skill['template_id'], 539)
dump('catalog.json', dict(assetScale=ZOOM, parts=routes.parts, poses=poses, npcs={n['id']: n for n in npcs},
                         mobs={m['id']: m for m in mobs}, items=items, skills=routes.skills_by_id,
                         options=routes.option_names, maps=map_meta, collision=collision))

needed = {frame[0] for part in routes.parts.values() for frame in part['frames']}
needed.update(routes.item_icon_ids.values())
needed.update(skill_icons.values())
missing = []
for icon_id in sorted(needed):
    source = SERVER / f'normal/image/{ZOOM}/icon/{icon_id}.png'
    if source.exists(): copy(source, f'icons/{icon_id}.png')
    else: missing.append(icon_id)
for source in (SERVER / f'normal/data/{ZOOM}/bg').glob('*.png'):
    copy(source, f'bg/{source.name}')
for source in (SERVER / f'normal/data/{ZOOM}/x{ZOOM}/t').glob('*.png'):
    split = re.fullmatch(r'(\d+)\$(\d+)\.png', source.name)
    name = f't/{split[1]}/t_{int(split[2]):02}.png' if split else f't/{source.name}'
    copy(source, name)
for source in (SERVER / 'normal/monster_data').glob('*.json'):
    mob = json.loads(source.read_text(encoding='utf-8'))
    image = SERVER / f'normal/image/{ZOOM}/monster/{source.stem}.png'
    if not image.exists(): continue
    dump(f'mobs/{source.stem}.json', mob)
    copy(image, f'mobs/{source.stem}.png')

dump('export-report.json', dict(icons=len(needed)-len(missing), missingIcons=missing, parts=len(routes.parts),
                               maps=len(map_meta), zoom=ZOOM, gameImages='Folder Server/Server/resources/normal',
                               uiImages=f'NroHihi/Assets/Resources/res/x{ZOOM}/mainImage',
                               source='PC x2: server game images and original embedded client UI'))
# Only remove obsolete generated images in this task's public output, never source/server data.
assert OUT.resolve() == (Path(__file__).resolve().parents[1] / 'public/game').resolve()
for folder in ('icons', 'mobs', 'bg', 't', 'mainimage', 'mapbackground', 'e', 'ui'):
    for previous in (OUT / folder).rglob('*'):
        if previous.is_file() and previous.suffix in ('.png', '.json') and previous.relative_to(OUT).as_posix() not in EXPORTED:
            previous.unlink()
print(f'Exported {len(routes.parts)} parts, {len(map_meta)} maps, {len(needed)-len(missing)} icons; missing: {len(missing)}')

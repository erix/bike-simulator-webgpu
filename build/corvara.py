# Corvara's main street, built by the Unreal version's generators (read, never changed) on this project's ground
# and road, and written as compact files for the page.  python3 build/corvara.py
import json, math, os, struct, sys, shutil, array
sys.dont_write_bytecode = True
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UE = os.path.dirname(ROOT) + '/bike-simulator-unreal/scripts'
sys.path.insert(0, UE)
from glb import Model
import types
# coarser shutter slats: a slat every 30 cm in place of every 9
source = open(UE + '/houses.py').read()
assert source.count('h / 0.09') == 1
H = sys.modules['houses'] = types.ModuleType('houses')
exec(compile(source.replace('h / 0.09', 'h / 0.3'), UE + '/houses.py', 'exec'), H.__dict__)
import pass_houses
END = 560                                       # metres of road from the start that are the village

world = json.load(open(ROOT + '/data/world.json'))
G = world['grid']
g16 = array.array('H', open(ROOT + '/data/ground.u16', 'rb').read())


def height(x, y):
    u = min(max((x - G['x0']) / G['step'], 0), G['w'] - 1.001); v = min(max((y - G['y0']) / G['step'], 0), G['h'] - 1.001)
    i, j = int(u), int(v); u -= i; v -= j; k = j * G['w'] + i
    a = g16[k] + (g16[k + 1] - g16[k]) * u; b = g16[k + G['w']] + (g16[k + G['w'] + 1] - g16[k + G['w']]) * u
    return (a + (b - a) * v) / 100 + world['lo']


# gen.py copies pictures into its own project when loaded and dresses the whole climb; neither is wanted here
src = open(UE + '/gen.py').read()
for old, new in (("k0, k1 = SUMMIT - 310, SUMMIT - 130", "k0, k1 = 0, 0"),
                 ("    if FIRST:\n        # the sign at the top", "    if False:\n        # the sign at the top"),
                 ("            ribbon(M, 'asphalt', k0, k1, -3.55, 0.045, 3.55, 0.045)\n", ""),
                 ("                    q(3.55, 4.5, 0.045, 0.0, 'gravel'); q(4.5, 5.8, 0.0, -0.55, 'verge')", "                    pass"),
                 ("                    q(3.18, 3.32, 0.052, 0.052, 'paint_line')", "                    pass"),
                 ("                        q(2.28, 2.40, 0.052, 0.052, 'paint_line')", "                        pass"),
                 ("            if not v and int(s) % 6 < 3:", "            if False:"),
                 ("        if k <= END and not in_village(k):", "        if False:"),
                 ("\n\nmain()\n", "\n")):   # main() would write into the Unreal project
    assert src.count(old) == 1, old
    src = src.replace(old, new)
os.environ.pop('CORVARA_LEG', None)
keep, shutil.copy = shutil.copy, lambda *a, **k: None
gen = {'__name__': 'gen', '__file__': UE + '/gen.py'}
exec(compile(src, UE + '/gen.py', 'exec'), gen)
shutil.copy = keep

# this project's road, one sample a metre
P = world['road']
R = []
for s in range(END + 60):
    a, b, t = P[s // 2], P[s // 2 + 1], (s % 2) / 2
    R.append([s, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t])
gen['R'][:] = R
gen['END'] = END - 1
gen['buckets'].clear()
for k, (s, x, y, z) in enumerate(R):
    gen['buckets'].setdefault((int(x // 32), int(y // 32)), []).append(k)
gen['ground'] = height
gen['web']['boards'] = []
pass_houses.roadside = lambda *a: []

mine = []
for h in gen['web']['houses']:
    cx, cy = H.centroid(h['p'])
    d, k = gen['nearest'](cx, cy, 12)
    if d < 120 and 0 <= k < END:
        h['ground'] = [height(x, y) for x, y in h['p']]
        mine.append((h, d, k))
gen['all_houses'][:] = [h for h, d, k in mine]
gen['village_cells'].clear()
for h, d, k in mine:
    cx, cy = H.centroid(h['p'])
    gen['village_cells'].setdefault((int(cx // 32), int(cy // 32)), []).append(h)
gen['village'][:] = [sum(1 for h in gen['houses_near'](R[k][1], R[k][2], 45) if abs(h['p'][0][0] - R[k][1]) < 45 and abs(h['p'][0][1] - R[k][2]) < 45) >= 3 for k in range(0, len(R), 10)]

# lighter balconies and flower boxes: a browser draws these, without Unreal's virtual geometry
H.carved_board = lambda M, mat, f, u, v0, v1, d, width, pattern: M.poly(mat, [f.at(u - width / 2, v0, d), f.at(u + width / 2, v0, d), f.at(u + width / 2, v1, d), f.at(u - width / 2, v1, d)], f.n)
flowers = H.flowers
H.flowers = lambda M, f, u0, u1, v, d, colour, rng, density=1.0: flowers(M, f, u0, u1, v, d, colour, rng, density * 0.3)
# one model for every 100 m of road, so that what is out of sight is not drawn
signs, chunks = [], {}
for h, d, k in mine:
    M = chunks.setdefault(k // 100, Model())
    H.house(M, h, gen['road_fn'], signs, 2 if d < 30 else 1 if d < 80 else 0, 500 + gen['web']['houses'].index(h))

# The laser ground has walls, banks and ditches, and a car that follows them stands on its side or nose.
# A car is parked only where the ground under it is about flat, and leans no more than a real one would.
parked, dropped, draw_car = [], [], gen['car']


def car(M, paint, pos, ang, surface=None):
    c, s = math.cos(ang), math.sin(ang)
    spots = [(a, b) for a in (-2.2, -1.37, 0, 1.37, 2.2) for b in (-0.9, 0, 0.9)]
    z = [height(pos[0] + a * c - b * s, pos[1] + a * s + b * c) for a, b in spots]
    mid = sum(z) / len(z)
    along = sum(a * h for (a, b), h in zip(spots, z)) / sum(a * a for a, b in spots)     # best flat plane through them
    across = sum(b * h for (a, b), h in zip(spots, z)) / sum(b * b for a, b in spots)
    rough = max(abs(h - mid - along * a - across * b) for (a, b), h in zip(spots, z))
    if abs(along) > 0.08 or abs(across) > 0.05 or rough > 0.18:
        return dropped.append(pos)
    parked.append(pos)
    plane = lambda x, y: mid + along * ((x - pos[0]) * c + (y - pos[1]) * s) + across * (-(x - pos[0]) * s + (y - pos[1]) * c)
    draw_car(M, paint, (pos[0], pos[1], mid + 0.1), ang, plane)


gen['car'] = car
got = {}
Model.write = lambda self, path, names=None: got.__setitem__(os.path.basename(path), self)
gen['street'](signs, [], [])


def pack(model, name):
    """positions (float32), normals (int8 x4), uv (float32), indices (uint32) per material, one file."""
    blob, parts = bytearray(), []
    for mat, m in model.m.items():
        if not m.i:
            continue
        seen, index, verts = {}, array.array('I'), []
        for i in m.i:
            p, n, t = m.p[i], m.n[i], m.t[i]
            key = (round(p[0], 3), round(p[1], 3), round(p[2], 2), int(n[0] * 60), int(n[1] * 60), int(n[2] * 60), round(t[0], 2), round(t[1], 2))
            j = seen.get(key)
            if j is None:
                j = seen[key] = len(verts); verts.append((p, n, t))
            index.append(j)
        pos = array.array('f', [c for p, n, t in verts for c in (p[0], p[2], -p[1])])
        nor = array.array('b', [c for p, n, t in verts for c in (round(n[0] * 127), round(n[2] * 127), round(-n[1] * 127), 0)])
        uv = array.array('f', [c for p, n, t in verts for c in t])
        part = {'mat': mat}
        for key, a in (('position', pos), ('normal', nor), ('uv', uv), ('index', index)):
            part[key] = [len(blob), len(a)]; blob += a.tobytes()
        parts.append(part)
    open(f'{ROOT}/assets/corvara/{name}.bin', 'wb').write(blob)
    print(name, 'materials', len(parts), 'triangles', model.tris(), round(len(blob) / 1e6, 1), 'MB')
    return parts


out = {'houses': [pack(M, f'houses{c}') for c, M in sorted(chunks.items())], 'chunks': [f'houses{c}' for c in sorted(chunks)], 'street': pack(got['street.glb'], 'street'), 'signs': signs,
       'footprints': [f"{h['p'][0][0]},{h['p'][0][1]}" for h, d, k in mine]}
json.dump(out, open(ROOT + '/assets/corvara/corvara.json', 'w'), separators=(',', ':'))
print(len(parked), 'cars parked,', len(dropped), 'left out on uneven ground')
print(len(mine), 'houses,', len(signs), 'signs; first', mine[0][0]['p'][0], 'map has', world['buildings'][0]['p'][0])

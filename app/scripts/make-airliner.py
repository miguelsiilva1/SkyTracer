"""Writes public/models/airliner.glb: a low-poly twin-engine airliner at real scale (about 38 m long,
34 m span). It is built with the nose along +X and then turned so the nose lies along +Z and up
along +Y, the forward and up axes CesiumJS expects of a glTF model. Run from the app folder: python3 scripts/make-airliner.py"""
import json, math, struct

parts = []  # (positions, normals, indices, material)


def fuselage(mat, length=38.0, radius=2.0, sides=12):
    """Cylinder along X with a rounded nose and a tail cone that rises to the fin."""
    stations = [(-length / 2, 0.15, 0.9), (-length / 2 + 6, 0.8, 0.35), (-length / 2 + 11, 1.0, 0.0),
                (length / 2 - 7, 1.0, 0.0), (length / 2 - 3, 0.75, -0.15), (length / 2 - 1, 0.4, -0.3),
                (length / 2, 0.05, -0.45)]
    verts, norms, idx = [], [], []
    for x, r, lift in stations:
        for k in range(sides):
            a = 2 * math.pi * k / sides
            y, z = math.sin(a), math.cos(a)
            verts.append((x, radius * (r * y + lift), radius * r * z))
            norms.append((0.0, y, z))
    for s in range(len(stations) - 1):
        for k in range(sides):
            a, b = s * sides + k, s * sides + (k + 1) % sides
            c, d = a + sides, b + sides
            idx += [a, c, b, b, c, d]
    # close both ends
    for s, flip in ((0, True), (len(stations) - 1, False)):
        centre = len(verts)
        x, r, lift = stations[s]
        verts.append((x, radius * lift, 0.0))
        norms.append((-1.0 if flip else 1.0, 0.0, 0.0))
        for k in range(sides):
            a, b = s * sides + k, s * sides + (k + 1) % sides
            idx += [centre, b, a] if flip else [centre, a, b]
    parts.append((verts, norms, idx, mat))


def hexa(p, mat):
    """Solid from 8 corners (0-3 one end, 4-7 the other, same order), flat shaded."""
    verts, norms, idx = [], [], []
    quads = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    centre = [sum(q[k] for q in p) / 8 for k in range(3)]
    for q in quads:
        a, b, c = (p[k] for k in q[:3])
        u = [b[k] - a[k] for k in range(3)]
        v = [c[k] - a[k] for k in range(3)]
        n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        mid = [sum(p[k][d] for k in q) / 4 for d in range(3)]
        if sum(n[d] * (mid[d] - centre[d]) for d in range(3)) < 0:  # make every face point outwards
            q = q[::-1]
            n = [-x for x in n]
        base = len(verts)
        for k in q:
            verts.append(p[k])
            norms.append(tuple(n))
        idx += [base, base + 1, base + 2, base, base + 2, base + 3]
    parts.append((verts, norms, idx, mat))


def surface(x_le, y, chord, thick, span, tip_chord, sweep, rise, mat, side=1, vertical=False):
    """Tapered, swept slab from the root (z = 0) to the tip: a wing, a stabiliser or the fin."""
    def section(x0, c, t, y0, z0):
        if vertical:
            return [(x0, y0, -t / 2), (x0 - c, y0, -t / 2), (x0 - c, y0, t / 2), (x0, y0, t / 2)]
        return [(x0, y0 + t / 2, z0), (x0 - c, y0 + t / 2, z0), (x0 - c, y0 - t / 2, z0), (x0, y0 - t / 2, z0)]
    if vertical:
        root = section(x_le, chord, thick, y, 0)
        tip = section(x_le - sweep, tip_chord, thick * 0.6, y + span, 0)
    else:
        root = section(x_le, chord, thick, y, 0)
        tip = section(x_le - sweep, tip_chord, thick * 0.5, y + rise, side * span)
    hexa(root + tip, mat)


def nacelle(cx, cy, cz, length, radius, mat, sides=10):
    """Engine: a short cylinder along X, a little narrower at the exhaust."""
    verts, norms, idx = [], [], []
    for x, r in ((cx + length / 2, radius), (cx - length / 2, radius * 0.8)):
        for k in range(sides):
            a = 2 * math.pi * k / sides
            verts.append((x, cy + r * math.sin(a), cz + r * math.cos(a)))
            norms.append((0.0, math.sin(a), math.cos(a)))
    for k in range(sides):
        a, b = k, (k + 1) % sides
        idx += [a, b, a + sides, b, b + sides, a + sides]
    for s, flip in ((0, False), (sides, True)):  # intake and exhaust discs
        centre = len(verts)
        verts.append((cx + (length / 2 if s == 0 else -length / 2), cy, cz))
        norms.append((1.0 if s == 0 else -1.0, 0.0, 0.0))
        for k in range(sides):
            a, b = s + k, s + (k + 1) % sides
            idx += [centre, b, a] if not flip else [centre, a, b]
    parts.append((verts, norms, idx, mat))


WHITE, GREY, DARK = 0, 1, 2
fuselage(WHITE)
for side in (1, -1):
    surface(4.5, -1.0, 7.0, 0.7, 17.0, 1.8, 7.5, 1.2, GREY, side)        # wings, swept back with dihedral
    nacelle(4.6, -2.1, side * 5.8, 4.4, 1.05, DARK)                       # engines under the wings
    surface(-12.0, 0.9, 4.2, 0.35, 6.2, 1.6, 3.4, 0.4, GREY, side)       # horizontal stabiliser
surface(-10.5, 1.4, 6.0, 0.45, 6.2, 2.2, 5.0, 0, WHITE, vertical=True)   # fin

materials = [
    {"name": "body", "pbrMetallicRoughness": {"baseColorFactor": [0.95, 0.96, 0.97, 1], "metallicFactor": 0.1, "roughnessFactor": 0.5}},
    {"name": "wing", "pbrMetallicRoughness": {"baseColorFactor": [0.72, 0.75, 0.79, 1], "metallicFactor": 0.3, "roughnessFactor": 0.45}},
    {"name": "engine", "pbrMetallicRoughness": {"baseColorFactor": [0.32, 0.35, 0.39, 1], "metallicFactor": 0.4, "roughnessFactor": 0.4}},
]

# turn the nose from +X to +Z (a rotation about Y keeps the faces' winding)
parts = [([(-z, y, x) for x, y, z in v], [(-z, y, x) for x, y, z in n], i, m) for v, n, i, m in parts]

blob, views, accessors, prims = bytearray(), [], [], []


def add(data: bytes, target):
    while len(blob) % 4:
        blob.append(0)
    views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target})
    blob.extend(data)
    return len(views) - 1


for verts, norms, idx, mat in parts:
    pv = add(b"".join(struct.pack("<3f", *v) for v in verts), 34962)
    nv = add(b"".join(struct.pack("<3f", *(c / (math.sqrt(sum(x * x for x in n)) or 1) for c in n)) for n in norms), 34962)
    iv = add(b"".join(struct.pack("<H", i) for i in idx), 34963)
    mins = [min(v[k] for v in verts) for k in range(3)]
    maxs = [max(v[k] for v in verts) for k in range(3)]
    accessors += [
        {"bufferView": pv, "componentType": 5126, "count": len(verts), "type": "VEC3", "min": mins, "max": maxs},
        {"bufferView": nv, "componentType": 5126, "count": len(norms), "type": "VEC3"},
        {"bufferView": iv, "componentType": 5123, "count": len(idx), "type": "SCALAR"},
    ]
    a = len(accessors)
    prims.append({"attributes": {"POSITION": a - 3, "NORMAL": a - 2}, "indices": a - 1, "material": mat})

while len(blob) % 4:
    blob.append(0)
gltf = {"asset": {"version": "2.0", "generator": "SkyTracer make-airliner.py"}, "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "airliner"}], "meshes": [{"primitives": prims}], "materials": materials,
        "buffers": [{"byteLength": len(blob)}], "bufferViews": views, "accessors": accessors}
js = json.dumps(gltf, separators=(",", ":")).encode()
js += b" " * (-len(js) % 4)
glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob))
glb += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)
open("public/models/airliner.glb", "wb").write(glb)
print(f"public/models/airliner.glb: {len(glb)} bytes")

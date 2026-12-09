"""Writes public/models/airliner.glb: a low-poly twin-engine airliner at real scale (about 38 m long,
34 m span), nose along +X, up along +Y, as glTF expects. Run from the app folder: python3 scripts/make-airliner.py"""
import json, math, struct

parts = []  # (positions, normals, indices, material)


def box(cx, cy, cz, sx, sy, sz, mat, sweep=0.0):
    """Axis-aligned box centred on (cx, cy, cz); sweep moves the +-Z ends back along X (swept wings)."""
    verts, norms, idx = [], [], []
    faces = [((1, 0, 0), [(1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)]),
             ((-1, 0, 0), [(-1, -1, 1), (-1, 1, 1), (-1, 1, -1), (-1, -1, -1)]),
             ((0, 1, 0), [(-1, 1, -1), (-1, 1, 1), (1, 1, 1), (1, 1, -1)]),
             ((0, -1, 0), [(-1, -1, 1), (-1, -1, -1), (1, -1, -1), (1, -1, 1)]),
             ((0, 0, 1), [(-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]),
             ((0, 0, -1), [(1, -1, -1), (-1, -1, -1), (-1, 1, -1), (1, 1, -1)])]
    for n, quad in faces:
        base = len(verts)
        for x, y, z in quad:
            px = cx + x * sx / 2 - sweep * abs(z * sz / 2)
            verts.append((px, cy + y * sy / 2, cz + z * sz / 2))
            norms.append(n)
        idx += [base, base + 1, base + 2, base, base + 2, base + 3]
    parts.append((verts, norms, idx, mat))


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


WHITE, GREY, DARK = 0, 1, 2
fuselage(WHITE)
box(1.5, -0.9, 0, 6.0, 0.45, 34.0, GREY, sweep=0.45)      # wings
box(-3.0, -1.6, 5.8, 4.2, 2.0, 2.0, DARK)                 # engines
box(-3.0, -1.6, -5.8, 4.2, 2.0, 2.0, DARK)
box(-16.0, 1.2, 0, 3.6, 0.3, 12.5, GREY, sweep=0.5)       # horizontal stabiliser
box(-16.2, 4.6, 0, 4.6, 6.6, 0.35, WHITE)                 # fin

materials = [
    {"name": "body", "pbrMetallicRoughness": {"baseColorFactor": [0.95, 0.96, 0.97, 1], "metallicFactor": 0.1, "roughnessFactor": 0.5}},
    {"name": "wing", "pbrMetallicRoughness": {"baseColorFactor": [0.72, 0.75, 0.79, 1], "metallicFactor": 0.3, "roughnessFactor": 0.45}},
    {"name": "engine", "pbrMetallicRoughness": {"baseColorFactor": [0.32, 0.35, 0.39, 1], "metallicFactor": 0.4, "roughnessFactor": 0.4}},
]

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

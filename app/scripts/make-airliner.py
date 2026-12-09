"""Writes public/models/airliner.glb: a twin-engine narrow-body airliner at real scale (about 38 m long,
35 m span), with a smooth fuselage, airfoil-section wings with winglets, engines on pylons, a cockpit
windscreen and the line of cabin windows. It is built with the nose along +X and up along +Y, and then
turned so the nose lies along +Z, the forward axis CesiumJS expects of a glTF model.
Run from the app folder: python3 scripts/make-airliner.py"""
import json, math, struct

parts = []  # Mesh objects


def sub(a, b):
    return [a[k] - b[k] for k in range(3)]


def cross(u, v):
    return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]


def dot(u, v):
    return sum(u[k] * v[k] for k in range(3))


def centroid(points):
    return [sum(p[k] for p in points) / len(points) for k in range(3)]


class Mesh:
    """Triangles of one material; every triangle is turned to face away from a point inside the solid,
    and vertex normals are the area-weighted mean of the faces around them (smooth shading)."""

    def __init__(self, mat):
        self.v, self.i, self.mat = [], [], mat
        parts.append(self)

    def vert(self, p):
        self.v.append(tuple(p))
        return len(self.v) - 1

    def tri(self, a, b, c, inside):
        pa, pb, pc = self.v[a], self.v[b], self.v[c]
        n = cross(sub(pb, pa), sub(pc, pa))
        if dot(n, sub(centroid([pa, pb, pc]), inside)) < 0:
            b, c = c, b
        self.i += [a, b, c]

    def quad(self, a, b, c, d, inside):
        self.tri(a, b, c, inside)
        self.tri(a, c, d, inside)

    def normals(self):
        acc = [[0.0, 0.0, 0.0] for _ in self.v]
        for t in range(0, len(self.i), 3):
            a, b, c = self.i[t:t + 3]
            n = cross(sub(self.v[b], self.v[a]), sub(self.v[c], self.v[a]))
            for k in (a, b, c):
                acc[k] = [acc[k][d] + n[d] for d in range(3)]
        return [[c / (math.sqrt(dot(n, n)) or 1) for c in n] for n in acc]


def loft(rings, mat, start_cap=None, end_cap=None):
    """Skin through rings of points (same count and order), with optional flat caps at both ends."""
    m = Mesh(mat)
    ids = [[m.vert(p) for p in ring] for ring in rings]
    n = len(rings[0])
    for s in range(len(rings) - 1):
        inside = centroid(rings[s] + rings[s + 1])
        for k in range(n):
            m.quad(ids[s][k], ids[s][(k + 1) % n], ids[s + 1][(k + 1) % n], ids[s + 1][k], inside)
    for cap_mat, ring, neighbour in ((start_cap, rings[0], rings[1]), (end_cap, rings[-1], rings[-2])):
        if cap_mat is None:
            continue
        c = Mesh(cap_mat)
        centre = c.vert(centroid(ring))
        edge = [c.vert(p) for p in ring]
        inside = centroid(neighbour)
        for k in range(n):
            c.tri(centre, edge[k], edge[(k + 1) % n], inside)


def box(p, mat):
    """Flat-shaded solid from 8 corners (0-3 one end, 4-7 the other, same order)."""
    m = Mesh(mat)
    inside = centroid(p)
    for q in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
        a, b, c, d = (m.vert(p[k]) for k in q)
        m.quad(a, b, c, d, inside)


# ---------- fuselage ----------
R = 1.98            # cabin radius (m)
NOSE_X, TAIL_X = 19.0, -19.0
NOSE_START, TAIL_START = 12.0, -8.5


def profile(x):
    """Radius and height of the centre of the cross-section at x, in cabin radii."""
    if x > NOSE_START:  # rounded nose, its tip a little below the cabin axis
        t = (x - NOSE_START) / (NOSE_X - NOSE_START)
        return max(0.03, math.sqrt(max(0.0, 1 - t ** 2.2))), -0.22 * t ** 1.5
    if x < TAIL_START:  # the belly sweeps up to the tail cone while the top stays almost level
        t = (TAIL_START - x) / (TAIL_START - TAIL_X)
        top, bottom = 1.0 - 0.25 * t ** 1.3, -1.0 + 1.62 * t ** 1.15
        return max(0.05, (top - bottom) / 2), (top + bottom) / 2
    return 1.0, 0.0


def ring_at(x, sides, scale=1.0, a0=0.0, a1=2 * math.pi, closed=True):
    r, c = profile(x)
    count = sides if closed else sides + 1
    out = []
    for k in range(count):
        a = a0 + (a1 - a0) * k / sides
        out.append((x, R * (r * scale * math.sin(a) + c), R * r * scale * math.cos(a)))
    return out


nose = [NOSE_X - (NOSE_X - NOSE_START) * (1 - f) for f in (1.0, 0.995, 0.98, 0.95, 0.9, 0.82, 0.7, 0.55, 0.38, 0.2, 0.0)]
tail = [TAIL_START - (TAIL_START - TAIL_X) * f for f in (0.12, 0.25, 0.4, 0.55, 0.7, 0.82, 0.92, 1.0)]
stations = nose + [8.0, 0.0, -5.0] + tail
loft([ring_at(x, 28) for x in stations], "body", end_cap="body")


def patch(xs, a0, a1, steps, mat, lift=1.012):
    """A strip lying just outside the fuselage skin, between angles a0 and a1 (0 = side, pi/2 = top)."""
    rings = [ring_at(x, steps, lift, a0, a1, closed=False) for x in xs]
    m = Mesh(mat)
    ids = [[m.vert(p) for p in ring] for ring in rings]
    for s in range(len(rings) - 1):
        r, c = profile((xs[s] + xs[s + 1]) / 2)
        inside = ((xs[s] + xs[s + 1]) / 2, R * c, 0.0)
        for k in range(steps):
            m.quad(ids[s][k], ids[s][k + 1], ids[s + 1][k + 1], ids[s + 1][k], inside)


patch([14.6, 15.0, 15.4, 15.8, 16.1], 0.42, math.pi - 0.42, 12, "glass", 1.02)    # cockpit windscreen
for a in (0.16, math.pi - 0.16):                                                       # cabin windows, both sides
    patch([-9.5, -4.0, 2.0, 8.0, 12.2], a - 0.055, a + 0.055, 1, "glass", 1.006)

# ---------- lifting surfaces (NACA 4-digit thickness) ----------
CHORD_POINTS = (0.0, 0.015, 0.05, 0.12, 0.22, 0.35, 0.5, 0.65, 0.8, 0.92, 1.0)


def half_thickness(x, t):
    return 5 * t * (0.2969 * math.sqrt(x) - 0.126 * x - 0.3516 * x ** 2 + 0.2843 * x ** 3 - 0.1036 * x ** 4)


def airfoil(x_le, y, z, chord, t, vertical=False):
    upper = [(f, half_thickness(f, t) * chord) for f in CHORD_POINTS]
    lower = [(f, -half_thickness(f, t) * chord) for f in reversed(CHORD_POINTS[1:-1])]
    if vertical:  # fin and winglets: thickness across Z
        return [(x_le - f * chord, y, z + h) for f, h in upper + lower]
    return [(x_le - f * chord, y + h, z) for f, h in upper + lower]


def mirror(ring, side):
    return [(x, y, side * z) for x, y, z in ring]


for side in (1, -1):
    # wing: swept 27° with a straight inner trailing edge, 5.5° dihedral, and a winglet
    loft([mirror(airfoil(6.2, -1.2, 0.8, 8.0, 0.15), side),
          mirror(airfoil(3.3, -0.66, 6.4, 4.8, 0.13), side),
          mirror(airfoil(-1.8, 0.33, 16.3, 1.6, 0.11), side)], "wing", end_cap="wing")
    loft([mirror(airfoil(-1.85, 0.3, 16.3, 1.5, 0.1, vertical=True), side),
          mirror(airfoil(-2.7, 1.3, 16.55, 1.1, 0.1, vertical=True), side),
          mirror(airfoil(-3.4, 2.5, 16.75, 0.6, 0.1, vertical=True), side)], "wing", end_cap="wing")
    # horizontal stabiliser
    loft([mirror(airfoil(-12.8, 0.75, 0.4, 4.8, 0.1), side),
          mirror(airfoil(-16.6, 1.25, 6.6, 1.7, 0.09), side)], "wing", end_cap="wing")
    # engine: nacelle with the fan and the exhaust dark, an exhaust cone and a pylon to the wing
    ez, ey, er = side * 5.9, -2.35, 1.15
    shape = ((7.7, 0.86), (7.55, 0.98), (7.1, 1.04), (5.8, 1.04), (4.4, 0.98), (3.3, 0.86), (2.8, 0.74))
    loft([[(x, ey + er * f * math.sin(2 * math.pi * k / 20), ez + er * f * math.cos(2 * math.pi * k / 20))
           for k in range(20)] for x, f in shape], "engine", start_cap="glass", end_cap="glass")
    loft([[(x, ey + r * math.sin(2 * math.pi * k / 12), ez + r * math.cos(2 * math.pi * k / 12))
           for k in range(12)] for x, r in ((2.85, 0.55), (2.2, 0.42), (1.6, 0.06))], "wing", start_cap="wing")
    box([(6.6, -1.35, ez - 0.17), (6.6, -1.35, ez + 0.17), (6.6, -0.95, ez + 0.17), (6.6, -0.95, ez - 0.17),
         (2.4, -1.4, ez - 0.17), (2.4, -1.4, ez + 0.17), (2.4, -0.55, ez + 0.17), (2.4, -0.55, ez - 0.17)], "wing")

# fin, swept 38°
loft([airfoil(-10.2, 1.2, 0.0, 6.8, 0.11, vertical=True),
      airfoil(-15.7, 8.4, 0.0, 2.5, 0.1, vertical=True)], "body", end_cap="body")

MATERIALS = {
    "body": ([0.95, 0.96, 0.97, 1], 0.05, 0.45),
    "wing": ([0.76, 0.79, 0.83, 1], 0.35, 0.4),
    "engine": ([0.86, 0.88, 0.9, 1], 0.3, 0.35),
    "glass": ([0.07, 0.09, 0.12, 1], 0.2, 0.15),
}
names = list(MATERIALS)
materials = [{"name": n, "pbrMetallicRoughness": {"baseColorFactor": c, "metallicFactor": m, "roughnessFactor": r}}
             for n, (c, m, r) in MATERIALS.items()]

blob, views, accessors, prims = bytearray(), [], [], []


def add(data: bytes, target):
    while len(blob) % 4:
        blob.append(0)
    views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target})
    blob.extend(data)
    return len(views) - 1


def turn(p):  # nose from +X to +Z (a rotation about Y keeps the faces' winding)
    x, y, z = p
    return (-z, y, x)


for m in parts:
    verts = [turn(p) for p in m.v]
    norms = [turn(n) for n in m.normals()]
    pv = add(b"".join(struct.pack("<3f", *v) for v in verts), 34962)
    nv = add(b"".join(struct.pack("<3f", *n) for n in norms), 34962)
    iv = add(b"".join(struct.pack("<H", i) for i in m.i), 34963)
    accessors += [
        {"bufferView": pv, "componentType": 5126, "count": len(verts), "type": "VEC3",
         "min": [min(v[k] for v in verts) for k in range(3)], "max": [max(v[k] for v in verts) for k in range(3)]},
        {"bufferView": nv, "componentType": 5126, "count": len(norms), "type": "VEC3"},
        {"bufferView": iv, "componentType": 5123, "count": len(m.i), "type": "SCALAR"},
    ]
    a = len(accessors)
    prims.append({"attributes": {"POSITION": a - 3, "NORMAL": a - 2}, "indices": a - 1, "material": names.index(m.mat)})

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
print(f"public/models/airliner.glb: {len(glb)} bytes, {sum(len(m.i) // 3 for m in parts)} triangles")

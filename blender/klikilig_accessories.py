# Klikilig face accessories, modelled and rendered in Blender.
#
# Every accessory is modelled in FACE UNITS: 1.0 = the width of the face.
# The Blender origin is the accessory's anchor on the face:
#   top   = top of the head          eyes  = midpoint between the eyes
#   nose  = tip of the nose          mouth = centre of the mouth
#   chin  = bottom of the chin
# Image up = +Z, the camera looks along +Y (front view), orthographic, square.
# ortho_scale = SIZE, so the app draws the PNG SIZE face-widths wide, centred on
# the anchor. Keep SIZE / anchor in sync with SPRITES in src/lib/booth/accessories.ts.
#
# Run: Blender 4.2+ -> Scripting -> Open -> Run Script, or headless:
#   blender -b --factory-startup -P blender/klikilig_accessories.py
# Output: <project>/public/accessories/<name>.png (transparent, 512x512)

# ==== CONFIG ====================================================
RES = 512
SAMPLES = 48
ONLY = []          # e.g. ["witch", "koala-nose"]
OUT_DIR = ""       # empty = <this file>/../public/accessories
# ================================================================

import bpy, bmesh, math, random, os
from mathutils import Vector, Matrix

random.seed(7)

def out_dir():
    if OUT_DIR:
        return OUT_DIR
    here = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else os.getcwd()
    return os.path.normpath(os.path.join(here, "..", "public", "accessories"))

# ---------- reset ----------
def reset_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for blk in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.lights, bpy.data.cameras):
        for item in list(blk):
            blk.remove(item)

def hex_to_linear(h, a=1.0):
    h = h.lstrip('#')
    def ch(v):
        v = int(v, 16) / 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (ch(h[0:2]), ch(h[2:4]), ch(h[4:6]), a)

_ALIASES = {"Transmission": ["Transmission Weight", "Transmission"], "Emission": ["Emission Color", "Emission"],
            "Coat": ["Coat Weight", "Clearcoat"], "Sheen": ["Sheen Weight", "Sheen"], "Subsurface": ["Subsurface Weight", "Subsurface"]}
def bsdf_set(b, key, value):
    for name in _ALIASES.get(key, [key]):
        if name in b.inputs:
            b.inputs[name].default_value = value
            return True
    return False

_MATS = {}
def mat(color, rough=0.45, metal=0.0, coat=0.0, emit=0.0, sheen=0.0, alpha=1.0):
    key = (color, rough, metal, coat, emit, sheen, alpha)
    if key in _MATS and _MATS[key].name in bpy.data.materials:
        return _MATS[key]
    m = bpy.data.materials.new(f"M_{color}_{rough}_{metal}")
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    bsdf_set(b, "Base Color", hex_to_linear(color))
    bsdf_set(b, "Roughness", rough)
    bsdf_set(b, "Metallic", metal)
    if coat: bsdf_set(b, "Coat", coat)
    if sheen: bsdf_set(b, "Sheen", sheen)
    if emit:
        bsdf_set(b, "Emission", hex_to_linear(color)); bsdf_set(b, "Emission Strength", emit)
    if alpha < 1.0:
        bsdf_set(b, "Alpha", alpha)
    _MATS[key] = m
    return m

GOLD = lambda: mat("#f2b632", 0.25, 1.0)
SILVER = lambda: mat("#dfe4ea", 0.2, 1.0)
INK = lambda: mat("#1b1416", 0.35, 0.0, coat=0.6)
WHITE = lambda: mat("#fbf7f2", 0.55)

# ---------- mesh helpers ----------
def _ob(name, bm, m, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc; ob.rotation_euler = rot; ob.scale = scale
    if m: me.materials.append(m)
    if smooth:
        for p in me.polygons: p.use_smooth = True
    return ob

def sphere(name, r, loc, m, scale=(1, 1, 1), rot=(0, 0, 0), seg=48):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=r)
    return _ob(name, bm, m, loc, rot, scale)

def cyl(name, r, depth, loc, m, rot=(0, 0, 0), r2=None, seg=64, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    ob = _ob(name, bm, m, loc, rot, scale)
    bev(ob, min(r, depth) * 0.12)
    return ob

def cone(name, r, depth, loc, m, rot=(0, 0, 0), seg=48, tip=0.0, scale=(1, 1, 1)):
    return cyl(name, r, depth, loc, m, rot, r2=tip, seg=seg, scale=scale)

def box(name, size, loc, m, rot=(0, 0, 0), bevel=0.02):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    ob = _ob(name, bm, m, loc, rot, smooth=False)
    if bevel: bev(ob, bevel)
    return ob

def torus(name, R, r, loc, m, rot=(0, 0, 0), seg=64, rseg=20, scale=(1, 1, 1), keep=None):
    bm = bmesh.new()
    for i in range(seg):
        a = 2 * math.pi * i / seg
        for j in range(rseg):
            b = 2 * math.pi * j / rseg
            bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
    bm.verts.ensure_lookup_table()
    for i in range(seg):
        for j in range(rseg):
            v = lambda ii, jj: bm.verts[(ii % seg) * rseg + (jj % rseg)]
            bm.faces.new((v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)))
    if keep:  # keep only part of the ring, e.g. keep=lambda co: co.y > 0
        bmesh.ops.delete(bm, geom=[vv for vv in bm.verts if not keep(vv.co)], context='VERTS')
    return _ob(name, bm, m, loc, rot, scale)

def lathe(name, profile, m, loc=(0, 0, 0), rot=(0, 0, 0), seg=64, scale=(1, 1, 1)):
    """Spin [(radius, z), ...] around Z."""
    bm = bmesh.new()
    rings = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        rings.append([bm.verts.new((rr * math.cos(a), rr * math.sin(a), z)) for rr, z in profile])
    for i in range(seg):
        A, B = rings[i], rings[(i + 1) % seg]
        for k in range(len(profile) - 1):
            bm.faces.new((A[k], B[k], B[k + 1], A[k + 1]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    ob = _ob(name, bm, m, loc, rot, scale)
    s = ob.modifiers.new("Solid", 'SOLIDIFY'); s.thickness = 0.015
    return ob

def extrude2d(name, pts, depth, m, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.02, scale=(1, 1, 1)):
    """Flat shape from 2D points (x, z) extruded along Y (towards the camera)."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, -depth / 2, z)) for x, z in pts]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    moved = [e for e in r["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=Vector((0, depth, 0)), verts=moved)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = _ob(name, bm, m, loc, rot, scale, smooth=False)
    if bevel: bev(ob, bevel, 4)
    return ob

def heart(name, size, loc, m, rot=(0, 0, 0), depth=0.08):
    pts = []
    for i in range(64):
        t = 2 * math.pi * i / 64
        x = 16 * math.sin(t) ** 3
        z = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x / 32 * size, z / 32 * size))
    return extrude2d(name, pts, depth, m, loc, rot, bevel=depth * 0.45)

def star(name, size, loc, m, rot=(0, 0, 0), depth=0.06, points=5, inner=0.45):
    pts = []
    for i in range(points * 2):
        a = math.pi / 2 + math.pi * i / points
        rr = size if i % 2 == 0 else size * inner
        pts.append((math.cos(a) * rr, math.sin(a) * rr))
    return extrude2d(name, pts, depth, m, loc, rot, bevel=depth * 0.35)

def bev(ob, w, segs=3):
    b = ob.modifiers.new("Bevel", 'BEVEL'); b.width = w; b.segments = segs; b.limit_method = 'ANGLE'
    return b

def subsurf(ob, lv=2):
    s = ob.modifiers.new("Sub", 'SUBSURF'); s.levels = lv; s.render_levels = lv

def beads(name, pts, radii, m):
    """A tapered tube made of overlapping spheres (horns, tails, chains)."""
    for i, (p, r) in enumerate(zip(pts, radii)):
        sphere(f"{name}{i}", r, p, m, seg=24)

def arc(p0, p1, bulge, n):
    """Points on a quadratic curve from p0 to p1, bowed by bulge (a vector)."""
    p0, p1, c = Vector(p0), Vector(p1), (Vector(p0) + Vector(p1)) / 2 + Vector(bulge)
    return [((1 - t) ** 2) * p0 + 2 * (1 - t) * t * c + (t ** 2) * p1 for t in [i / (n - 1) for i in range(n)]]

# ---------- camera, lights, render ----------
def setup(size):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.samples = SAMPLES
    try: s.cycles.use_denoising = True
    except AttributeError: pass
    s.render.resolution_x = s.render.resolution_y = RES
    s.render.resolution_percentage = 100
    s.render.film_transparent = True
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    try: s.view_settings.view_transform = 'AgX'
    except TypeError: s.view_settings.view_transform = 'Filmic'
    try: s.view_settings.look = 'AgX - Punchy'
    except TypeError: pass
    w = s.world or bpy.data.worlds.new("World"); s.world = w; w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = hex_to_linear("#fff1ec"); bg.inputs[1].default_value = 0.55
    cd = bpy.data.cameras.new("Cam"); cd.type = 'ORTHO'; cd.ortho_scale = size
    cam = bpy.data.objects.new("Cam", cd); s.collection.objects.link(cam)
    cam.location = (0, -10, 0); cam.rotation_euler = (math.radians(90), 0, 0)
    s.camera = cam
    def area(name, loc, power, size_, color="#ffffff"):
        ld = bpy.data.lights.new(name, 'AREA'); ld.energy = power; ld.size = size_; ld.color = hex_to_linear(color)[:3]
        lo = bpy.data.objects.new(name, ld); s.collection.objects.link(lo); lo.location = loc
        d = Vector((0, 0, 0)) - Vector(loc)
        lo.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    area("Key", (-3, -5, 4), 420, 4)
    area("Fill", (4, -4, 0.5), 160, 5, "#ffe6ee")
    area("Rim", (0, 4, 3), 260, 3, "#fff4dc")

def render(name):
    path = os.path.join(out_dir(), name + ".png")
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("rendered", path)

# ================================================================
# Builders. Each returns nothing; geometry is around the anchor (origin).

# ---- Hats (anchor: top of head; forehead band at about z = -0.14) ----

def chef():
    w = mat("#ffffff", 0.75, sheen=0.6)
    cyl("Band", 0.42, 0.26, (0, 0, 0.0), w)
    for i, (x, z, r) in enumerate([(-0.28, 0.25, 0.24), (0, 0.33, 0.29), (0.28, 0.25, 0.24), (-0.14, 0.45, 0.22), (0.14, 0.45, 0.22)]):
        sphere(f"Puff{i}", r, (x, 0.02, z), w)

def graduation():
    black = mat("#17151c", 0.45, coat=0.3)
    cyl("Cap", 0.38, 0.22, (0, 0, -0.02), black)
    box("Board", (1.0, 1.0, 0.04), (0, 0, 0.12), black, rot=(math.radians(16), 0, 0), bevel=0.01)
    sphere("Button", 0.035, (0, -0.06, 0.135), GOLD())
    pts = arc((0, -0.06, 0.14), (0.46, -0.2, -0.05), (0.12, -0.05, 0.1), 12)
    beads("Cord", pts, [0.012] * len(pts), GOLD())
    cone("Tassel", 0.04, 0.18, (0.46, -0.2, -0.14), mat("#f2b632", 0.7), tip=0.012)

def cowboy():
    felt = mat("#a86f3e", 0.7, sheen=0.4)
    # Tall crown with a soft pinched top (dent in the middle).
    prof = [(0.0, 0.40), (0.08, 0.43), (0.16, 0.49), (0.24, 0.50), (0.30, 0.45), (0.33, 0.32), (0.345, 0.15), (0.355, 0.0), (0.36, -0.06), (0.36, -0.16)]
    lathe("Crown", prof, felt, scale=(1.0, 0.82, 1.0))
    # Brim: curls up at the sides, dips a little at the front and back.
    brim = [(0.3 + (i / 15) * 0.52, -0.07) for i in range(16)]
    ob = lathe("Brim", brim, felt, scale=(1.0, 0.55, 1.0), rot=(math.radians(8), 0, 0))
    for v in ob.data.vertices:
        r = math.hypot(v.co.x, v.co.y)
        t = max(0.0, (r - 0.3) / 0.52)
        side = (v.co.x / r) ** 2 if r > 1e-6 else 0.0
        v.co.z += (t ** 2.2) * (0.34 * side - 0.05 * (1 - side))
    torus("Band", 0.358, 0.035, (0, 0, 0.0), mat("#4a2a18", 0.45), scale=(1.0, 0.82, 1.0))
    sphere("Concho", 0.055, (0, -0.31, 0.0), mat("#e2ddd0", 0.2, 0.95), scale=(1, 0.35, 1))

def beret():
    c = mat("#c0392b", 0.7, sheen=0.6)
    sphere("Beret", 0.5, (0.08, 0, 0.02), c, scale=(1.15, 1.0, 0.36), rot=(0, math.radians(-10), 0))
    cyl("Stem", 0.03, 0.08, (0.06, 0, 0.21), c)


def tiara():
    sil = SILVER()
    torus("Band", 0.42, 0.018, (0, 0, -0.1), sil, rot=(math.radians(14), 0, 0), keep=lambda co: co.y < 0.05)
    for i in range(7):
        a = math.radians(-60 + i * 20)
        x, z = math.sin(a) * 0.42, -0.08 + (0.22 if i == 3 else 0.12 if i in (2, 4) else 0.07)
        cone(f"Spike{i}", 0.035, 0.12 + (0.1 if i == 3 else 0), (x, -math.cos(a) * 0.05 - 0.02, z), sil, tip=0.004)
        sphere(f"Gem{i}", 0.035 if i != 3 else 0.06, (x, -math.cos(a) * 0.08 - 0.04, z - 0.07), mat("#ff5fa2" if i % 2 else "#7fd3ff", 0.05, coat=1.0))

def headphones():
    pink = mat("#ffb3c7", 0.35, coat=0.5)
    torus("Band", 0.56, 0.05, (0, 0, -0.32), pink, rot=(math.radians(90), 0, 0), keep=lambda co: co.y > -0.05)
    for s in (-1, 1):
        cyl(f"Cup{s}", 0.17, 0.12, (s * 0.58, 0, -0.42), pink, rot=(0, math.radians(90), 0))
        cyl(f"Pad{s}", 0.14, 0.06, (s * 0.5, 0, -0.42), WHITE(), rot=(0, math.radians(90), 0))
        heart(f"Heart{s}", 0.09, (s * 0.645, 0, -0.42), mat("#e0314f", 0.3, coat=0.8), rot=(0, 0, math.radians(90 * s)), depth=0.03)

def propeller():
    segs = ["#ffd23d", "#e0314f", "#3fa7ff", "#2fbf71"]
    for i, c in enumerate(segs):
        lathe(f"Dome{i}", [(0.0, 0.3), (0.2, 0.27), (0.36, 0.15), (0.45, -0.12)], mat(c, 0.45), rot=(0, 0, math.radians(90 * i)), seg=16)
    box("Visor", (0.5, 0.35, 0.03), (0, -0.48, -0.12), mat("#3fa7ff", 0.45), rot=(math.radians(-8), 0, 0), bevel=0.06)
    cyl("Stem", 0.02, 0.14, (0, 0, 0.36), SILVER())
    for s in (-1, 1):
        box(f"Blade{s}", (0.32, 0.08, 0.02), (s * 0.17, 0, 0.43), mat("#e0314f", 0.4), rot=(0, math.radians(8 * s), 0), bevel=0.02)

def bucket():
    c = mat("#9fd8b6", 0.75, sheen=0.4)
    lathe("Hat", [(0.0, 0.32), (0.3, 0.3), (0.4, 0.05), (0.46, -0.1), (0.78, -0.26)], c)
    torus("Band", 0.43, 0.025, (0, 0, -0.06), mat("#f4f1de", 0.6), rot=(0, 0, 0), scale=(1, 1, 1))
    for i in range(3):
        sphere(f"Daisy{i}", 0.045, (-0.25 + i * 0.07, -0.38, -0.02 + (i % 2) * 0.04), mat("#ffffff", 0.6))
        sphere(f"DaisyC{i}", 0.02, (-0.25 + i * 0.07, -0.42, -0.02 + (i % 2) * 0.04), mat("#ffd23d", 0.4))

# ---- Animals (anchor: top of head) ----
def ears(name, x, z, w, h, outer, inner, tilt, depth=0.07, pointy=False):
    if pointy:
        cone(f"{name}O", w, h, (x, 0, z), outer, rot=(0, tilt, 0), tip=0.02, scale=(1, 0.35, 1))
        cone(f"{name}I", w * 0.6, h * 0.75, (x, -0.04, z - h * 0.05), inner, rot=(0, tilt, 0), tip=0.02, scale=(1, 0.35, 1))
    else:
        sphere(f"{name}O", 1, (x, 0, z), outer, scale=(w, depth, h), rot=(0, tilt, 0))
        sphere(f"{name}I", 1, (x, -depth * 0.8, z), inner, scale=(w * 0.62, depth * 0.5, h * 0.62), rot=(0, tilt, 0))

def koala():
    g = mat("#9aa3ad", 0.9, sheen=1.0)
    for s in (-1, 1): ears(f"E{s}", s * 0.5, -0.12, 0.27, 0.27, g, mat("#f4c6d0", 0.8, sheen=0.8), 0)

def koala_nose():
    sphere("Nose", 1, (0, -0.05, 0), mat("#2b2326", 0.25, coat=0.8), scale=(0.11, 0.08, 0.15))

def tiger():
    o = mat("#f28c28", 0.8, sheen=0.8)
    for s in (-1, 1):
        ears(f"E{s}", s * 0.36, 0.02, 0.17, 0.17, o, mat("#fff4e6", 0.8), 0)
        sphere(f"Tip{s}", 0.05, (s * 0.36, -0.06, 0.14), mat("#2a1c17", 0.6), scale=(1.4, 0.4, 0.6))

def tiger_nose():
    for s in (-1, 1): sphere(f"Muzzle{s}", 0.11, (s * 0.09, 0, -0.07), mat("#fff8ef", 0.8, sheen=0.8))
    cone("Nose", 0.07, 0.05, (0, -0.1, 0.0), mat("#ff8fab", 0.3, coat=0.6), rot=(math.radians(90), 0, 0), seg=3)
    for s in (-1, 1):
        for k in (-1, 0, 1):
            pts = arc((s * 0.16, -0.1, -0.06 + k * 0.03), (s * 0.42, -0.1, -0.03 + k * 0.07), (0, 0, 0.02), 8)
            beads(f"Wh{s}{k}", pts, [0.006] * 8, mat("#2a1c17", 0.5))

def mouse():
    g = mat("#b8b8c4", 0.85, sheen=1.0)
    for s in (-1, 1): ears(f"E{s}", s * 0.46, 0.06, 0.3, 0.3, g, mat("#ffb3c7", 0.7, sheen=0.6), 0)

def mouse_nose():
    sphere("Nose", 0.06, (0, -0.06, 0), mat("#ff7aa2", 0.3, coat=0.8))
    for s in (-1, 1):
        for k in (-1, 1):
            pts = arc((s * 0.07, -0.08, -0.02), (s * 0.36, -0.08, -0.02 + k * 0.08), (0, 0, 0.01), 8)
            beads(f"Wh{s}{k}", pts, [0.005] * 8, mat("#5b4a55", 0.5))

def deer():
    brown = mat("#7a4a2a", 0.6, coat=0.2)
    for s in (-1, 1):
        main = arc((s * 0.22, 0, -0.04), (s * 0.48, 0, 0.62), (s * 0.18, 0, 0.05), 10)
        beads(f"Ant{s}", main, [0.045 - 0.002 * i for i in range(10)], brown)
        for t, L in ((3, 0.22), (6, 0.18)):
            p = main[t]
            branch = arc(tuple(p), (p.x - s * 0.05, p.y, p.z + L), (s * -0.05, 0, 0.0), 6)
            beads(f"Br{s}{t}", branch, [0.035 - 0.003 * i for i in range(6)], brown)
        ears(f"E{s}", s * 0.48, -0.14, 0.17, 0.09, mat("#c58b5a", 0.8, sheen=0.8), mat("#f6c9c0", 0.8), math.radians(-25 * s))

def deer_nose():
    sphere("Nose", 0.075, (0, -0.06, 0), mat("#2b1a17", 0.15, coat=1.0), scale=(1.1, 1, 0.85))

def frog():
    g = mat("#5cc96b", 0.5, coat=0.6)
    for s in (-1, 1):
        sphere(f"Bump{s}", 0.2, (s * 0.24, 0, -0.02), g)
        sphere(f"Eye{s}", 0.13, (s * 0.24, -0.12, 0.0), mat("#ffffff", 0.2, coat=1.0))
        sphere(f"Pupil{s}", 0.07, (s * 0.24, -0.23, 0.0), mat("#14110f", 0.1, coat=1.0))
        sphere(f"Glint{s}", 0.022, (s * 0.22, -0.29, 0.03), mat("#ffffff", 0.1, emit=2.0))




# ---- Glasses (anchor: between the eyes; eyes ~0.19 to each side) ----
def aviator():
    gold = GOLD()
    lens = mat("#6b4a2a", 0.05, coat=1.0)
    for s in (-1, 1):
        sphere(f"Lens{s}", 1, (s * 0.21, -0.02, -0.02), lens, scale=(0.17, 0.02, 0.15), rot=(0, math.radians(-12 * s), 0))
        torus(f"Rim{s}", 1, 0.07, (s * 0.21, -0.03, -0.02), gold, rot=(math.radians(90), math.radians(-12 * s), 0), scale=(0.175, 0.155, 0.2), seg=48, rseg=10)
        box(f"Arm{s}", (0.14, 0.015, 0.015), (s * 0.43, 0, 0.06), gold, bevel=0.005)
    box("Bridge", (0.1, 0.015, 0.015), (0, -0.03, 0.07), gold, bevel=0.005)
    box("Bridge2", (0.12, 0.015, 0.015), (0, -0.03, 0.115), gold, bevel=0.005)

def cateye():
    frame = mat("#1b1416", 0.3, coat=0.8)
    for s in (-1, 1):
        sphere(f"Frame{s}", 1, (s * 0.21, 0, 0), frame, scale=(0.2, 0.03, 0.13), rot=(0, math.radians(-14 * s), 0))
        cone(f"Wing{s}", 0.06, 0.18, (s * 0.37, 0, 0.09), frame, rot=(0, math.radians(-70 * s), 0), tip=0.01)
        sphere(f"Lens{s}", 1, (s * 0.21, -0.03, -0.005), mat("#c94f7c", 0.05, coat=1.0), scale=(0.16, 0.012, 0.1), rot=(0, math.radians(-14 * s), 0))
        sphere(f"Gem{s}", 0.022, (s * 0.38, -0.05, 0.1), mat("#ffffff", 0.05, coat=1.0, emit=0.6))
    box("Bridge", (0.08, 0.02, 0.025), (0, -0.01, 0.03), frame, bevel=0.008)

def glasses3d():
    w = mat("#f7f7f2", 0.6)
    box("Frame", (0.88, 0.04, 0.3), (0, 0, 0), w, bevel=0.03)
    box("LensL", (0.32, 0.02, 0.19), (-0.2, -0.03, 0), mat("#ff2a3d", 0.1, coat=1.0, emit=0.4), bevel=0.02)
    box("LensR", (0.32, 0.02, 0.19), (0.2, -0.03, 0), mat("#16c8ff", 0.1, coat=1.0, emit=0.4), bevel=0.02)

def goggles():
    strap = mat("#2b2d42", 0.8)
    box("StrapL", (0.3, 0.04, 0.1), (-0.5, 0.02, 0.0), strap, bevel=0.02)
    box("StrapR", (0.3, 0.04, 0.1), (0.5, 0.02, 0.0), strap, bevel=0.02)
    sphere("Frame", 1, (0, 0, 0), mat("#ff4f79", 0.4, coat=0.6), scale=(0.47, 0.12, 0.2))
    lens = bpy.data.materials.new("Mirror"); lens.use_nodes = True
    nt = lens.node_tree; b = nt.nodes.get("Principled BSDF")
    bsdf_set(b, "Metallic", 1.0); bsdf_set(b, "Roughness", 0.08)
    grad = nt.nodes.new("ShaderNodeTexGradient"); tc = nt.nodes.new("ShaderNodeTexCoord")
    ramp = nt.nodes.new("ShaderNodeValToRGB"); e = ramp.color_ramp.elements
    e[0].color = hex_to_linear("#ff6ad5"); e[1].color = hex_to_linear("#2ad4ff")
    nt.links.new(tc.outputs["Generated"], grad.inputs[0]); nt.links.new(grad.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], b.inputs["Base Color"])
    sphere("Lens", 1, (0, -0.06, 0), lens, scale=(0.42, 0.08, 0.16))

def monocle():
    gold = GOLD()
    torus("Ring", 0.15, 0.018, (0.2, -0.04, 0), gold, rot=(math.radians(90), 0, 0))
    cyl("Glass", 0.14, 0.006, (0.2, -0.04, 0), mat("#dff3ff", 0.02, coat=1.0, alpha=0.35), rot=(math.radians(90), 0, 0))
    pts = arc((0.33, -0.04, -0.06), (0.36, -0.04, -0.62), (0.12, 0, 0), 22)
    for i, p in enumerate(pts):
        torus(f"Link{i}", 0.012, 0.004, tuple(p), gold, rot=(0, math.radians(90 if i % 2 else 0), 0), seg=16, rseg=6)

def pixelshades():
    black = mat("#0e0e10", 0.35, coat=0.6)
    rows = ["XXXXXXXXXXXXXXXXXXXX",
            "XXXXXXXXXXXXXXXXXXXX",
            "..XWWXXXX..XWWXXXX..",
            "..XWXXXXX..XWXXXXX..",
            "...XXXXX....XXXXX...",
            "....XXX......XXX...."]
    px = 0.05
    for r, line in enumerate(rows):
        for c, ch in enumerate(line):
            if ch == ".":
                continue
            m = mat("#ffffff", 0.3, emit=0.4) if ch == "W" else black
            box(f"P{r}_{c}", (px, 0.03, px), ((c - 9.5) * px, 0, (1.5 - r) * px + 0.04), m, bevel=0)

# ---- Face ----
def lips():          # anchor: mouth
    red = mat("#d81e4a", 0.18, coat=1.0)
    sphere("Upper", 1, (0, 0, 0.035), red, scale=(0.2, 0.06, 0.05))
    for s in (-1, 1): sphere(f"Bow{s}", 1, (s * 0.06, -0.01, 0.06), red, scale=(0.08, 0.05, 0.04))
    sphere("Lower", 1, (0, 0, -0.04), red, scale=(0.19, 0.06, 0.065))
    sphere("Shine", 1, (0.05, -0.06, -0.035), mat("#ffffff", 0.1, emit=1.5), scale=(0.04, 0.01, 0.015))


def bandaid():       # anchor: nose, sits on the right cheek
    tan = mat("#e8b48a", 0.7)
    g = box("Strip", (0.3, 0.02, 0.1), (0.3, -0.02, -0.06), tan, rot=(0, math.radians(-25), 0), bevel=0.045)
    box("Pad", (0.1, 0.025, 0.07), (0.3, -0.035, -0.06), mat("#f6dcc6", 0.8), rot=(0, math.radians(-25), 0), bevel=0.02)
    for i in range(3):
        for s in (-1, 1):
            a = math.radians(-25)
            dx = s * (0.11 + i * 0.012)
            sphere(f"Dot{s}{i}", 0.008, (0.3 + dx * math.cos(a), -0.04, -0.06 - dx * math.sin(a) + (i - 1) * 0.022), mat("#c98c63", 0.8))

def heartcheeks():   # anchor: nose
    pink = mat("#ff6f9c", 0.2, coat=1.0)
    for s in (-1, 1):
        heart(f"H{s}", 0.13, (s * 0.33, -0.04, -0.1), pink, rot=(0, math.radians(12 * s), 0), depth=0.04)
        sphere(f"Sp{s}", 0.015, (s * 0.31, -0.07, -0.06), mat("#ffffff", 0.1, emit=2.0))

def necklace():      # anchor: chin
    gold = GOLD()
    pts = arc((-0.42, 0, 0.05), (0.42, 0, 0.05), (0, 0, -0.5), 34)
    for i, p in enumerate(pts):
        torus(f"Link{i}", 0.022, 0.008, tuple(p), gold, rot=(0, math.radians(90 if i % 2 else 0), 0), seg=16, rseg=6)
    heart("Pendant", 0.11, (0, -0.02, -0.25), gold, depth=0.03)

def tears():         # anchor: eyes, sparkly happy tears
    blue = mat("#7fd3ff", 0.05, coat=1.0, emit=0.3)
    for s in (-1, 1):
        sphere(f"Drop{s}", 0.045, (s * 0.24, -0.03, -0.17), blue, scale=(1, 1, 1.3))
        cone(f"Tip{s}", 0.043, 0.06, (s * 0.24, -0.03, -0.1), blue, tip=0.0)
    star("Spark", 0.05, (0.36, -0.05, 0.08), mat("#ffe08a", 0.2, emit=1.5))

# name -> (builder, ortho size in face widths)
SPRITES = { "chef": (chef, 1.6), "graduation": (graduation, 1.7), "cowboy": (cowboy, 1.9),
    "beret": (beret, 1.6), "tiara": (tiara, 1.3), "headphones": (headphones, 1.6),
    "propeller": (propeller, 1.5), "bucket": (bucket, 1.8),
    "koala": (koala, 1.6), "koala-nose": (koala_nose, 0.5), "tiger": (tiger, 1.2), "tiger-nose": (tiger_nose, 1.0),
    "mouse": (mouse, 1.6), "mouse-nose": (mouse_nose, 0.9), "deer": (deer, 1.6), "deer-nose": (deer_nose, 0.4),
    "frog": (frog, 1.0),
    "aviator": (aviator, 1.1), "cateye": (cateye, 1.0), "glasses3d": (glasses3d, 1.1), "goggles": (goggles, 1.5),
    "monocle": (monocle, 1.4), "pixelshades": (pixelshades, 1.1),
    "lips": (lips, 0.5), "bandaid": (bandaid, 1.0), "heartcheeks": (heartcheeks, 1.0),
    "necklace": (necklace, 1.1), "tears": (tears, 1.0),
}

def main():
    os.makedirs(out_dir(), exist_ok=True)
    for name, (fn, size) in SPRITES.items():
        if ONLY and name not in ONLY:
            continue
        reset_scene(); _MATS.clear(); setup(size); fn(); render(name)
    print("Klikilig accessories done ->", out_dir())

main()

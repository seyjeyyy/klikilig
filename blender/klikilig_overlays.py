# Klikilig "Light & glass" filter overlays, rendered in Blender.
#
# Renders six 3:4 light overlays on pure black (black = no effect, the app
# screen-blends them on top of the photo) straight into public/overlays/:
#   prism.png    glass prism splitting a light strip into a rainbow streak
#   bokeh.png    out-of-focus fairy lights through a 6-blade aperture
#   flare.png    low sun in the corner with lens ghosts and a streak
#   burn.png     film burn creeping in from the edge
#   rainbow.png  soft rainbow arc
#   stars.png    twinkling four-point sparkles
#
# Run: Blender 4.2+ -> Scripting tab -> Open this file -> Run Script (Alt+P).
# Or headless:  blender -b -P blender/klikilig_overlays.py
# The file must sit in <project>/blender/ so OUT_DIR resolves to public/overlays.

# ==== CONFIG ====================================================
RES = (768, 1024)          # 3:4, same aspect as a booth tile
SAMPLES = 64               # Cycles samples per overlay
ONLY = []                  # e.g. ["bokeh"] to re-render just one
OUT_DIR = ""               # empty = <this file>/../public/overlays
# ================================================================

import bpy, math, random, os
from mathutils import Vector

random.seed(42)

def out_dir():
    if OUT_DIR:
        return OUT_DIR
    here = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else bpy.path.abspath("//")
    if not here or "Text" in here:  # run from the Text editor without saving
        txt = bpy.data.texts.get("klikilig_overlays.py")
        here = os.path.dirname(bpy.path.abspath(txt.filepath)) if txt and txt.filepath else os.getcwd()
    return os.path.normpath(os.path.join(here, "..", "public", "overlays"))

# ---------- scene reset ----------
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

_ALIASES = {"Transmission": ["Transmission Weight", "Transmission"], "Emission": ["Emission Color", "Emission"]}
def bsdf_set(bsdf, key, value):
    for name in _ALIASES.get(key, [key]):
        if name in bsdf.inputs:
            bsdf.inputs[name].default_value = value
            return True
    return False

# ---------- materials ----------
def emit_mat(name, color, strength=5.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    em = nt.nodes.new("ShaderNodeEmission"); out = nt.nodes.new("ShaderNodeOutputMaterial")
    em.inputs[0].default_value = hex_to_linear(color) if isinstance(color, str) else color
    em.inputs[1].default_value = strength
    nt.links.new(em.outputs[0], out.inputs[0])
    return m

def rainbow_mat(name, strength=4.0, axis="X", radial=False, ring=False):
    """Emission driven by a rainbow colour ramp (linear along an axis, or radial)."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord")
    grad = nt.nodes.new("ShaderNodeTexGradient"); grad.gradient_type = 'SPHERICAL' if radial else 'LINEAR'
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    hues = ["#ff2a2a", "#ff9a1f", "#fff23a", "#3dff6a", "#2ab8ff", "#5a3dff", "#c23dff"]
    els[0].position = 0.0; els[0].color = (0, 0, 0, 1)
    els[1].position = 1.0; els[1].color = (0, 0, 0, 1)
    lo, span = (0.02, 0.2) if ring else (0.15, 0.7)   # ring: colours only near the rim (fac ~ 1 - r)
    for i, h in enumerate(hues):
        e = els.new(lo + span * i / (len(hues) - 1)); e.color = hex_to_linear(h)
    if ring:
        e = els.new(lo + span + 0.04); e.color = (0, 0, 0, 1)
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs[1].default_value = strength
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    if axis == "Y" and not radial:
        sep = nt.nodes.new("ShaderNodeSeparateXYZ"); comb = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(tc.outputs["Generated"], sep.inputs[0])
        nt.links.new(sep.outputs["Y"], comb.inputs["X"])
        nt.links.new(comb.outputs[0], grad.inputs[0])
    else:
        nt.links.new(tc.outputs["Generated"] if not radial else tc.outputs["Object"], grad.inputs[0])
    nt.links.new(grad.outputs["Fac"], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], em.inputs[0])
    nt.links.new(em.outputs[0], out.inputs[0])
    return m

def glass_mat(name="Glass"):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    bsdf_set(b, "Base Color", (1, 1, 1, 1)); bsdf_set(b, "Roughness", 0.0)
    bsdf_set(b, "Transmission", 1.0); bsdf_set(b, "IOR", 1.52)
    bsdf_set(b, "Dispersion", 0.6)  # Blender 4.2+ (Cycles) splits light into colours
    return m

def burn_mat():
    """Noise-edged burn: black -> deep red -> orange -> pale yellow, masked to one edge."""
    m = bpy.data.materials.new("Burn"); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 3.0
    noise.inputs["Detail"].default_value = 8.0
    grad = nt.nodes.new("ShaderNodeTexGradient")
    mix = nt.nodes.new("ShaderNodeMath"); mix.operation = 'MULTIPLY_ADD'
    mix.inputs[1].default_value = 0.25
    ramp = nt.nodes.new("ShaderNodeValToRGB"); e = ramp.color_ramp.elements
    e[0].position = 0.86; e[0].color = (0, 0, 0, 1)
    e[1].position = 1.0; e[1].color = hex_to_linear("#fff2c2")
    for p, c in ((0.9, "#7a0c05"), (0.94, "#e0381c"), (0.975, "#ffb13b")):
        n = e.new(p); n.color = hex_to_linear(c)
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs[1].default_value = 1.3
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    inv = nt.nodes.new("ShaderNodeMath"); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0
    nt.links.new(tc.outputs["Generated"], noise.inputs["Vector"])
    nt.links.new(tc.outputs["Generated"], grad.inputs[0])
    nt.links.new(grad.outputs["Fac"], inv.inputs[1])          # 1 at the left edge
    nt.links.new(noise.outputs["Fac"], mix.inputs[0])
    nt.links.new(inv.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], em.inputs[0])
    nt.links.new(em.outputs[0], out.inputs[0])
    return m

# ---------- objects ----------
def link(ob):
    bpy.context.scene.collection.objects.link(ob); return ob

def plane(name, w, h, loc, rot=(0, 0, 0), mat=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-w/2, -h/2, 0), (w/2, -h/2, 0), (w/2, h/2, 0), (-w/2, h/2, 0)], [], [(0, 1, 2, 3)])
    me.uv_layers.new()
    ob = link(bpy.data.objects.new(name, me)); ob.location = loc; ob.rotation_euler = rot
    if mat: me.materials.append(mat)
    return ob

def ico(name, r, loc, mat, subdiv=2):
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me)); ob.location = loc
    me.materials.append(mat)
    for p in me.polygons: p.use_smooth = True
    return ob

def prism_obj(name, size, loc, rot, mat):
    s = size
    verts = []
    for z in (-s * 1.5, s * 1.5):
        for k in range(3):
            a = math.radians(90 + 120 * k)
            verts.append((math.cos(a) * s, math.sin(a) * s, z))
    faces = [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    ob = link(bpy.data.objects.new(name, me)); ob.location = loc; ob.rotation_euler = rot
    me.materials.append(mat)
    return ob

def camera(lens=50, dof_dist=None, fstop=1.2, blades=0):
    cd = bpy.data.cameras.new("Cam"); cd.lens = lens
    cd.sensor_fit = 'VERTICAL'
    if dof_dist is not None:
        cd.dof.use_dof = True; cd.dof.focus_distance = dof_dist
        cd.dof.aperture_fstop = fstop; cd.dof.aperture_blades = blades
    cam = link(bpy.data.objects.new("Cam", cd))
    cam.location = (0, 0, 10); cam.rotation_euler = (0, 0, 0)  # looks down -Z
    bpy.context.scene.camera = cam
    return cam

# ---------- render + compositor (4.2 .. 5.x) ----------
def render_setup():
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.samples = SAMPLES
    try: s.cycles.use_denoising = True
    except AttributeError: pass
    s.render.resolution_x, s.render.resolution_y = RES
    s.render.resolution_percentage = 100
    s.render.film_transparent = False
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGB'
    try: s.view_settings.view_transform = 'Standard'   # keep pure black black
    except TypeError: pass
    w = s.world or bpy.data.worlds.new("World"); s.world = w; w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0, 0, 0, 1); bg.inputs[1].default_value = 0.0

# Blender 5 turned the Glare node's properties into input sockets.
_GLARE_SOCKETS = {"glare_type": "Type", "quality": "Quality", "threshold": "Highlights Threshold",
                  "streaks": "Streaks", "angle_offset": "Streaks Angle", "fade": "Fade",
                  "iterations": "Iterations", "color_modulation": "Color Modulation",
                  "size": "Size", "strength": "Strength", "saturation": "Saturation"}

def _set(node, prop, value):
    if hasattr(node, prop):                      # Blender 4.x property
        try:
            setattr(node, prop, value); return
        except (TypeError, AttributeError):
            pass
    name = _GLARE_SOCKETS.get(prop)
    if not name:
        return
    sock = node.inputs.get(name) or next((i for i in node.inputs if i.identifier == name), None)
    if sock is None:
        return
    if isinstance(value, str):                   # enum "FOG_GLOW" -> menu "Fog Glow"
        value = value.replace("_", " ").title()
    if prop == "size" and isinstance(value, (int, float)) and value > 1:
        value = min(1.0, (value - 1) / 8)        # 4.x size 1..9 -> 5.x factor 0..1
    try:
        sock.default_value = value
    except (TypeError, ValueError):
        pass

def compositor(glares):
    """glares: list of dicts like {"glare_type": "STREAKS", "streaks": 4, "threshold": 0.8}."""
    s = bpy.context.scene
    if hasattr(s, "compositing_node_group"):              # Blender 5.x
        ng = bpy.data.node_groups.new("KlikiligComp", "CompositorNodeTree")
        s.compositing_node_group = ng
        nodes, links = ng.nodes, ng.links
        rl = nodes.new("CompositorNodeRLayers")
        out = nodes.new("NodeGroupOutput")
        ng.interface.new_socket("Image", in_out='OUTPUT', socket_type='NodeSocketColor')
        out_in = out.inputs[0]
    else:                                                  # Blender 4.x
        s.use_nodes = True
        nt = s.node_tree; nt.nodes.clear()
        nodes, links = nt.nodes, nt.links
        rl = nodes.new("CompositorNodeRLayers")
        out = nodes.new("CompositorNodeComposite"); out_in = out.inputs[0]
    prev = rl.outputs[0]
    for g in glares:
        n = nodes.new("CompositorNodeGlare")
        for k, v in g.items(): _set(n, k, v)
        links.new(prev, n.inputs[0]); prev = n.outputs[0]
    links.new(prev, out_in)

def render(name):
    path = os.path.join(out_dir(), name + ".png")
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("rendered", path)

# ================================================================
# Each builder sets up one overlay. Camera at z=10 looking down; the visible
# area at z=0 is ~ 3.6 x 4.8 units with lens 50 (sensor fit vertical).

def build_bokeh():
    camera(lens=50, dof_dist=2.0, fstop=0.9, blades=6)   # focus near: lights far away blur into hexagons
    cols = ["#ffd1e0", "#ffcf8a", "#fff3d6", "#ff9fb8", "#c9b6ff"]
    mats = [emit_mat(f"Bokeh{i}", c, 30) for i, c in enumerate(cols)]
    for i in range(70):
        x, y = random.uniform(-2.6, 2.6), random.uniform(-3.4, 3.4)
        if (x / 2.2) ** 2 + (y / 2.6) ** 2 < 0.45:         # keep faces clear
            y = random.choice((-1, 1)) * random.uniform(2.6, 3.4)
        ico(f"Light{i}", random.uniform(0.02, 0.06), (x, y, random.uniform(-6, -2)), mats[i % len(mats)])
    compositor([{"glare_type": "FOG_GLOW", "quality": "HIGH", "threshold": 1.0, "size": 6, "strength": 0.5}])

def build_prism():
    # Spectrum bands far behind the focus plane: the lens blur makes them soft,
    # like light split by a glass prism held near the camera.
    camera(lens=50, dof_dist=10.0, fstop=0.35)
    plane("Spectrum", 1.0, 9.0, (-1.4, 0, -4), (0, 0, math.radians(-16)), rainbow_mat("SpectrumMat", 1.4))
    plane("Spectrum2", 0.55, 9.0, (2.3, 0, -4), (0, 0, math.radians(14)), rainbow_mat("SpectrumMat2", 0.6))
    compositor([{"glare_type": "FOG_GLOW", "quality": "HIGH", "threshold": 0.6, "size": 7, "strength": 0.6}])

def glow_mat(name, color, strength=1.0, falloff=0.0):
    """Soft radial glow: spherical gradient (1 at centre) -> colour ramp -> emission."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord")
    grad = nt.nodes.new("ShaderNodeTexGradient"); grad.gradient_type = "SPHERICAL"
    ramp = nt.nodes.new("ShaderNodeValToRGB"); e = ramp.color_ramp.elements
    e[0].position = falloff; e[0].color = (0, 0, 0, 1)
    e[1].position = 1.0; e[1].color = hex_to_linear(color)
    ramp.color_ramp.interpolation = "EASE"
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs[1].default_value = strength
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    add = nt.nodes.new("ShaderNodeAddShader")       # additive: overlapping glows sum like real light
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(tc.outputs["Object"], grad.inputs[0])
    nt.links.new(grad.outputs["Fac"], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], em.inputs[0])
    nt.links.new(em.outputs[0], add.inputs[0])
    nt.links.new(tr.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], out.inputs[0])
    return m

def disc(name, r, loc, mat, scale=(1, 1, 1)):
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, radius=1.0, segments=96)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me)); ob.location = loc
    ob.scale = (r * scale[0], r * scale[1], 1)
    me.materials.append(mat)
    return ob

def build_flare():
    # Built from geometry (sun, halo, anamorphic streak, lens ghosts) so it does
    # not depend on compositor glare, which changed a lot in Blender 5.
    camera(lens=50)
    sx, sy = 1.35, 1.95
    disc("Halo", 1.6, (sx, sy, 0.0), glow_mat("HaloMat", "#ff9a3c", 0.45))
    disc("Core", 0.45, (sx, sy, 0.01), glow_mat("CoreMat", "#fff1c9", 2.5, 0.0))
    disc("Streak", 1.0, (sx, sy, 0.02), glow_mat("StreakMat", "#ffd28a", 1.4), scale=(3.2, 0.03, 1))
    ghosts = [(0.35, 0.10, "#ffb36b"), (0.55, 0.06, "#9fe3ff"), (0.8, 0.18, "#ff7aa8"), (1.1, 0.09, "#c9ffb0"), (1.35, 0.25, "#b9a6ff")]
    for i, (t, r, c) in enumerate(ghosts):
        disc(f"Ghost{i}", r, (sx - sx * t * 2, sy - sy * t * 2, 0.03), glow_mat(f"GhostMat{i}", c, 0.5, -0.4))
    compositor([{"glare_type": "FOG_GLOW", "quality": "HIGH", "threshold": 1.0, "size": 0.4, "strength": 0.25}])

def build_burn():
    camera(lens=50)
    plane("Burn", 5.5, 7.0, (0.6, 0, 0), (0, 0, math.radians(-12)), burn_mat())
    compositor([{"glare_type": "FOG_GLOW", "quality": "HIGH", "threshold": 0.5, "size": 8, "strength": 0.6}])

def build_rainbow():
    camera(lens=50, dof_dist=10.0, fstop=0.6)
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, radius=1.0, segments=128)
    me = bpy.data.meshes.new("Arc"); bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new("Arc", me)); ob.location = (0, -0.6, -1.5); ob.scale = (2.6, 2.6, 1)
    me.materials.append(rainbow_mat("ArcMat", 1.0, radial=True, ring=True))
    plane("Mask", 9, 5, (0, -3.1, -0.2), mat=emit_mat("MaskMat", "#000000", 0))
    compositor([{"glare_type": "FOG_GLOW", "quality": "HIGH", "threshold": 0.3, "size": 8, "strength": 0.5}])

def build_stars():
    camera(lens=50)
    m_white, m_gold = emit_mat("StarW", "#ffffff", 40), emit_mat("StarG", "#ffe7a8", 40)
    for i in range(80):
        x = random.uniform(-1.8, 1.8)
        y = 2.4 - (random.random() ** 1.6) * 4.8
        ico(f"Star{i}", random.uniform(0.004, 0.012 if i > 8 else 0.025), (x, y, 0), m_gold if random.random() < 0.3 else m_white, 1)
    compositor([{"glare_type": "STREAKS", "quality": "HIGH", "threshold": 0.9, "streaks": 4, "angle_offset": math.radians(45), "fade": 0.88, "strength": 1.0}])

BUILDERS = {"prism": build_prism, "bokeh": build_bokeh, "flare": build_flare, "burn": build_burn, "rainbow": build_rainbow, "stars": build_stars}

def main():
    os.makedirs(out_dir(), exist_ok=True)
    for name, fn in BUILDERS.items():
        if ONLY and name not in ONLY:
            continue
        reset_scene(); render_setup(); fn(); render(name)
    print("Klikilig overlays done ->", out_dir())

main()

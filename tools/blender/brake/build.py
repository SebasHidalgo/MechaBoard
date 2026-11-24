# Procedural disc brake: $BLENDER_BIN -b -P tools/blender/brake/build.py -- [--stages build,render,bake,export,poster] [--quick]
import argparse
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

# ---------------------------------------------------------------- parameters (metres)
CALIPER_COLOR = "#3B3E42"
ROTOR_DRILLED = False
ROTOR_R_OUT, ROTOR_R_IN = 0.160, 0.100
PLATE_T, VANE_GAP = 0.008, 0.012
VANES, SLOTS = 36, 6
SLOT_W, SLOT_DEPTH = 0.0026, 0.0012
HAT_R, BORE_R, LUGS, PCD, LUG_HOLE_R = 0.086, 0.033, 5, 0.1143, 0.00725
PAD_FRICTION_T, PAD_BACKING_T = 0.010, 0.0055
PISTON_R, PISTON_ANGLE, PISTON_RADIUS = 0.021, 0.20, 0.129
CAL_R0 = 0.13
PIN_ANGLE, PIN_RADIUS = 0.62, 0.112
HEAT_TINT = 0.55
SEGS = {"rotor": 192, "hat": 112, "hub": 96, "shield": 128, "piston": 48, "small": 28, "stud": 18}
TEX = {"rotor": 2048, "caliper": 2048, "hub": 2048}
SEED = 7

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
TEXDIR = os.path.join(ROOT, "assets-src", "textures")
HDRI = os.path.join(ROOT, "assets-src", "hdri", "studio_small_09_2k.hdr")
BAKEDIR = os.path.join(ROOT, "assets-src", "bake", "brake")
RENDERBASE = os.path.join(ROOT, "docs.local", "renders", "brake")
PUBLICDIR = os.path.join(ROOT, "public", "models", "brake")
EXPLODE_JSON = os.path.join(ROOT, "tools", "blender", "brake", "explode.json")

PARTS = [
    "rotor", "rotor_hat", "hub", "dust_shield", "caliper_bracket", "caliper_body",
    "piston_1", "piston_2", "pad_inner", "pad_outer", "pad_outer_worn", "slide_pin_1", "slide_pin_2",
    "pad_clip_1", "pad_clip_2", "brake_hose", "brake_hose_tab",
]
HIDDEN = {"pad_outer_worn"}
# Only these parts get the atlas emissive map; the rest of the atlas uses a plain copy.
EMISSIVE = {"rotor"}
ATLAS = {
    "rotor": ["rotor", "rotor_hat"],
    "caliper": ["caliper_body", "caliper_bracket", "piston_1", "piston_2", "slide_pin_1", "slide_pin_2", "brake_hose", "brake_hose_tab"],
    "hub": ["hub", "dust_shield", "pad_inner", "pad_outer", "pad_outer_worn", "pad_clip_1", "pad_clip_2"],
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--stages", default="build,render,bake,export,poster")
    p.add_argument("--quick", action="store_true")
    p.add_argument("--samples", type=int, default=192)
    p.add_argument("--caliper-color", default=CALIPER_COLOR)
    p.add_argument("--drilled", action="store_true", default=ROTOR_DRILLED)
    p.add_argument("--views", default="front34,side,caliper,exploded")
    p.add_argument("--out", default="", help="render subfolder under docs.local/renders/brake")
    return p.parse_args(argv)


# ---------------------------------------------------------------- geometry helpers
def v2(p):
    return Vector((p[0], p[1]))


def round_poly(pts, radii, segs=4, closed=True):
    out, n = [], len(pts)
    for i in range(n):
        p1 = v2(pts[i])
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        if (not closed and i in (0, n - 1)) or r <= 0:
            out.append(p1)
            continue
        p0, p2 = v2(pts[i - 1]), v2(pts[(i + 1) % n])
        a, b = (p0 - p1), (p2 - p1)
        if a.length < 1e-9 or b.length < 1e-9:
            continue
        la, lb = a.length, b.length
        a.normalize()
        b.normalize()
        ang = math.acos(max(-1.0, min(1.0, a.dot(b))))
        if ang < 1e-4 or ang > math.pi - 1e-3:
            out.append(p1)
            continue
        t = min(r / math.tan(ang / 2), la * 0.49, lb * 0.49)
        re = t * math.tan(ang / 2)
        c = p1 + (a + b).normalized() * (re / math.sin(ang / 2))
        s, e = p1 + a * t, p1 + b * t
        a0 = math.atan2((s - c).y, (s - c).x)
        a1 = math.atan2((e - c).y, (e - c).x)
        da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        for k in range(segs + 1):
            th = a0 + da * k / segs
            out.append(c + Vector((math.cos(th), math.sin(th))) * re)
    return [(p.x, p.y) for p in out]


def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def lathe(name, prof, segs=96, phase=0.0):
    bm = bmesh.new()
    vs = [bm.verts.new((p[0], 0.0, p[1])) for p in prof]
    es = [bm.edges.new((vs[i], vs[(i + 1) % len(vs)])) for i in range(len(vs))]
    bmesh.ops.spin(bm, geom=vs + es, cent=(0, 0, 0), axis=(0, 0, 1), angle=2 * math.pi, steps=segs, use_merge=True)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-8)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if phase:
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(phase, 3, "Z"))
    return mesh_obj(name, bm)


def loft(name, levels):
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z)) for x, y in outline] for outline, z in levels]
    n = len(rings[0])
    bm.faces.new(list(reversed(rings[0])))
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((r0[i], r0[(i + 1) % n], r1[(i + 1) % n], r1[i]))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_obj(name, bm)


def prism(name, outline, z0, z1):
    return loft(name, [(outline, z0), (outline, z1)])


def box(name, u0, u1, v0, v1, w0, w1, step=0.003):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((u0 + (v.co.x + 0.5) * (u1 - u0), v0 + (v.co.y + 0.5) * (v1 - v0), w0 + (v.co.z + 0.5) * (w1 - w0)))
    n = max(1, int((u1 - u0) / step))
    for i in range(1, n):
        u = u0 + (u1 - u0) * i / n
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-7, plane_co=(u, 0, 0), plane_no=(1, 0, 0))
    return mesh_obj(name, bm)


def cyl_prof(r, z0, z1, rr=0.0):
    return round_poly([(0, z0), (r, z0), (r, z1), (0, z1)], [0, rr, rr, 0], 3)


def polar(r, a):
    return (r * math.sin(a), r * math.cos(a))


def move(ob, x=0.0, y=0.0, z=0.0):
    ob.data.transform(Matrix.Translation((x, y, z)))
    return ob


def xform(ob, m):
    ob.data.transform(m)
    return ob


def bend(ob, r0=CAL_R0):
    for v in ob.data.vertices:
        u, r, w = v.co
        th = u / r0
        v.co = (r * math.sin(th), r * math.cos(th), w)
    ob.data.update()
    return ob


def remove(ob):
    me = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    if me and me.users == 0:
        bpy.data.meshes.remove(me)


def apply_mods(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return ob


def join(name, objs):
    mats, bm = [], bmesh.new()
    for o in objs:
        me = o.data.copy()
        me.transform(o.matrix_world)
        local = [m for m in o.data.materials]
        for p in me.polygons:
            m = local[p.material_index] if local else None
            if m not in mats:
                mats.append(m)
            p.material_index = mats.index(m)
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    for o in objs:
        remove(o)
    ob = mesh_obj(name, bm)
    for m in mats:
        ob.data.materials.append(m)
    return ob


def boolean(ob, cutters, op="DIFFERENCE", solver="EXACT"):
    cut = join("_cutter", cutters) if isinstance(cutters, list) else cutters
    m = ob.modifiers.new("bool", "BOOLEAN")
    m.operation, m.object, m.solver = op, cut, solver
    apply_mods(ob)
    remove(cut)
    return ob


def bevel(ob, width, segs=2, angle=50):
    m = ob.modifiers.new("bevel", "BEVEL")
    m.width, m.segments, m.limit_method = width, segs, "ANGLE"
    m.angle_limit = math.radians(angle)
    m.use_clamp_overlap = True
    m.miter_outer = "MITER_ARC"
    return apply_mods(ob)


def remesh(ob, voxel):
    m = ob.modifiers.new("remesh", "REMESH")
    m.mode, m.voxel_size = "VOXEL", voxel
    return apply_mods(ob)


def smooth(ob, factor, reps):
    m = ob.modifiers.new("smooth", "SMOOTH")
    m.factor, m.iterations = factor, reps
    return apply_mods(ob)


def decimate(ob, target_tris):
    tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if tris > target_tris:
        m = ob.modifiers.new("dec", "DECIMATE")
        m.ratio = target_tris / tris
        apply_mods(ob)
    return ob


def shade(ob, angle=35):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    thr = math.radians(angle)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) != 2 or e.calc_face_angle(0.0) > thr)
    bm.to_mesh(ob.data)
    bm.free()
    m = ob.modifiers.new("wn", "WEIGHTED_NORMAL")
    m.mode, m.weight, m.keep_sharp = "FACE_AREA", 50, True
    return apply_mods(ob)


def set_mat(ob, mat):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    return ob


def assign_by(ob, mats, fn):
    ob.data.materials.clear()
    for m in mats:
        ob.data.materials.append(m)
    for p in ob.data.polygons:
        p.material_index = fn(Vector(p.center), Vector(p.normal))
    return ob


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


# ---------------------------------------------------------------- materials
def hex_lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def rgb(*c):
    return tuple(c) + (1.0,)


class NB:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        if self.mat.node_tree is None:
            self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        self.nt.nodes.clear()
        self._cache = {}

    def node(self, t, **kw):
        nd = self.nt.nodes.new(t)
        for k, v in kw.items():
            setattr(nd, k, v)
        return nd

    def set(self, sock, val):
        if isinstance(val, bpy.types.NodeSocket):
            self.nt.links.new(val, sock)
        else:
            sock.default_value = val

    def inp(self, node, name):
        return next(s for s in node.inputs if s.name == name and s.enabled)

    def out(self, node, name):
        return next(s for s in node.outputs if s.name == name and s.enabled)

    def rest(self):
        if "rest" not in self._cache:
            a = self.node("ShaderNodeAttribute", attribute_type="GEOMETRY", attribute_name="rest")
            self._cache["rest"] = a.outputs["Vector"]
        return self._cache["rest"]

    def xyz(self):
        if "xyz" not in self._cache:
            s = self.node("ShaderNodeSeparateXYZ")
            self.set(s.inputs[0], self.rest())
            self._cache["xyz"] = (s.outputs[0], s.outputs[1], s.outputs[2])
        return self._cache["xyz"]

    def radial(self):
        if "r" not in self._cache:
            x, _, z = self.xyz()
            self._cache["r"] = self.math("SQRT", self.math("ADD", self.math("MULTIPLY", x, x), self.math("MULTIPLY", z, z)))
        return self._cache["r"]

    def radial_vec(self):
        if "rv" not in self._cache:
            x, _, z = self.xyz()
            c = self.node("ShaderNodeCombineXYZ")
            self.set(c.inputs[0], x)
            self.set(c.inputs[2], z)
            self._cache["rv"] = c.outputs[0]
        return self._cache["rv"]

    def math(self, op, a, b=None):
        m = self.node("ShaderNodeMath", operation=op)
        self.set(m.inputs[0], a)
        if b is not None:
            self.set(m.inputs[1], b)
        return m.outputs[0]

    def mr(self, val, fmin, fmax, tmin=0.0, tmax=1.0, smooth=False):
        m = self.node("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP" if smooth else "LINEAR", clamp=True)
        self.set(m.inputs["Value"], val)
        m.inputs["From Min"].default_value, m.inputs["From Max"].default_value = fmin, fmax
        m.inputs["To Min"].default_value, m.inputs["To Max"].default_value = tmin, tmax
        return m.outputs["Result"]

    def vscale(self, vec, s):
        m = self.node("ShaderNodeVectorMath", operation="SCALE")
        self.set(m.inputs[0], vec)
        self.set(self.inp(m, "Scale"), s)
        return m.outputs[0]

    def noise(self, scale, detail=2.0, rough=0.5, vec=None, color=False, dist=0.0):
        n = self.node("ShaderNodeTexNoise", noise_dimensions="3D")
        self.set(n.inputs["Vector"], vec if vec is not None else self.rest())
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = scale, detail
        n.inputs["Roughness"].default_value, n.inputs["Distortion"].default_value = rough, dist
        return n.outputs["Color" if color else "Fac"]

    def voronoi(self, scale, vec=None, feature="F1", out="Distance"):
        n = self.node("ShaderNodeTexVoronoi", voronoi_dimensions="3D", feature=feature)
        self.set(n.inputs["Vector"], vec if vec is not None else self.rest())
        n.inputs["Scale"].default_value = scale
        return n.outputs[out]

    def rings(self, scale, distortion=0.0):
        w = self.node("ShaderNodeTexWave", wave_type="RINGS", rings_direction="SPHERICAL", wave_profile="SIN")
        self.set(w.inputs["Vector"], self.radial_vec())
        w.inputs["Scale"].default_value, w.inputs["Distortion"].default_value = scale, distortion
        w.inputs["Detail"].default_value, w.inputs["Detail Scale"].default_value = 2.0, 1.5
        return w.outputs["Fac"]

    def mixc(self, fac, a, b):
        m = self.node("ShaderNodeMix", data_type="RGBA", blend_type="MIX")
        self.set(self.inp(m, "Factor"), fac)
        self.set(m.inputs[6], a)
        self.set(m.inputs[7], b)
        return m.outputs[2]

    def mixf(self, fac, a, b):
        m = self.node("ShaderNodeMix", data_type="FLOAT")
        self.set(m.inputs[0], fac)
        self.set(m.inputs[2], a)
        self.set(m.inputs[3], b)
        return m.outputs[0]

    def img(self, asset, kind, scale=12.0, data=True):
        path = os.path.join(TEXDIR, asset, f"{asset}_2K-JPG_{kind}.jpg")
        im = bpy.data.images.load(path, check_existing=True)
        if data:
            im.colorspace_settings.name = "Non-Color"
        t = self.node("ShaderNodeTexImage", image=im, projection="BOX", projection_blend=0.3)
        self.set(t.inputs["Vector"], self.vscale(self.rest(), scale))
        return t.outputs["Color"]

    def bump(self, height, strength, distance=0.0002, normal=None):
        b = self.node("ShaderNodeBump")
        self.set(b.inputs["Height"], height)
        b.inputs["Strength"].default_value, b.inputs["Distance"].default_value = strength, distance
        if normal is not None:
            self.set(b.inputs["Normal"], normal)
        return b.outputs["Normal"]

    def finish(self, base, rough, metal, normal=None, emask=0.0):
        bsdf = self.node("ShaderNodeBsdfPrincipled")
        out = self.node("ShaderNodeOutputMaterial")
        self.nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
        chans = {}
        for key, val, sock in (("BASE", base, "Base Color"), ("ROUGH", rough, "Roughness"), ("METAL", metal, "Metallic"), ("EMASK", emask, None)):
            rr = self.node("NodeReroute", label=key)
            if isinstance(val, bpy.types.NodeSocket):
                self.nt.links.new(val, rr.inputs[0])
            else:
                src = self.node("ShaderNodeRGB" if key == "BASE" else "ShaderNodeValue")
                src.outputs[0].default_value = val
                self.nt.links.new(src.outputs[0], rr.inputs[0])
            if sock:
                self.nt.links.new(rr.outputs[0], bsdf.inputs[sock])
            chans[key] = rr
        if normal is not None:
            self.nt.links.new(normal, bsdf.inputs["Normal"])
        return self.mat


_MATS = {}


def material(kind, group):
    key = (kind, group)
    if key not in _MATS:
        _MATS[key] = MAT_BUILDERS[kind](NB(f"{kind}.{group}"))
    return _MATS[key]


def m_machined(nb):
    r = nb.radial()
    swept = nb.math("MULTIPLY", nb.mr(r, 0.1030, 0.1045, smooth=True), nb.mr(r, 0.1585, 0.1570, smooth=True))
    lathe = nb.rings(2600.0, 0.4)
    bands = nb.rings(140.0, 2.0)
    grain = nb.noise(900.0, 3.0, 0.6)
    heat = nb.math("MULTIPLY", nb.mr(r, 0.132, 0.158, smooth=True), nb.mr(nb.noise(14.0, 3.0, 0.6), 0.3, 0.7))
    heat_col = nb.mixc(nb.mr(r, 0.140, 0.159), rgb(0.42, 0.35, 0.26), rgb(0.30, 0.29, 0.40))
    steel = nb.mixc(nb.mr(bands, 0.0, 1.0, 0.0, 0.25), rgb(0.47, 0.47, 0.48), rgb(0.40, 0.40, 0.41))
    base = nb.mixc(nb.math("MULTIPLY", heat, HEAT_TINT), steel, heat_col)
    unswept = nb.mixc(nb.noise(30.0, 4.0, 0.6), rgb(0.10, 0.092, 0.085), rgb(0.15, 0.13, 0.115))
    base = nb.mixc(swept, unswept, base)
    rough = nb.math("ADD", nb.mr(bands, 0.0, 1.0, 0.20, 0.30), nb.mr(grain, 0.3, 0.7, -0.03, 0.04))
    rough = nb.mixf(swept, 0.62, rough)
    metal = nb.mixf(swept, 0.55, 1.0)
    height = nb.math("ADD", nb.math("MULTIPLY", lathe, 0.6), nb.math("MULTIPLY", grain, 0.4))
    normal = nb.bump(height, 0.12, 0.00003)
    return nb.finish(base, rough, metal, normal, rotor_emask(nb, 1.0))


def rotor_emask(nb, k):
    r = nb.radial()
    band = nb.math("MULTIPLY", nb.mr(r, 0.100, 0.114, smooth=True), nb.mr(r, 0.161, 0.146, 0.55, 1.0, smooth=True))
    return nb.math("MULTIPLY", band, nb.mr(nb.noise(9.0, 3.0, 0.55), 0.3, 0.7, 0.62 * k, 1.0 * k))


def raw_iron(nb, darken=0.32, rust=0.12):
    col = nb.img("Metal052C", "Color", 9.0, data=False)
    disp = nb.img("Metal052C", "Displacement", 9.0)
    rgh = nb.img("Metal052C", "Roughness", 9.0)
    hsv = nb.node("ShaderNodeHueSaturation")
    nb.set(hsv.inputs["Color"], col)
    hsv.inputs["Saturation"].default_value, hsv.inputs["Value"].default_value = 0.35, darken
    rmask = nb.mr(nb.noise(35.0, 6.0, 0.62), 0.70 - rust, 0.76 - rust * 0.5, smooth=True)
    base = nb.mixc(nb.math("MULTIPLY", rmask, 0.55), hsv.outputs[0], rgb(0.085, 0.045, 0.028))
    rough = nb.mixf(rmask, nb.mr(rgh, 0.0, 1.0, 0.58, 0.82), 0.9)
    metal = nb.mixf(rmask, 0.8, 0.15)
    normal = nb.bump(nb.math("ADD", disp, nb.math("MULTIPLY", nb.noise(600.0, 2.0), 0.3)), 0.45, 0.0004)
    return base, rough, metal, normal


def m_raw_iron(nb):
    base, rough, metal, normal = raw_iron(nb)
    return nb.finish(base, rough, metal, normal, rotor_emask(nb, 0.8))


def m_cast(nb):
    base, rough, metal, normal = raw_iron(nb, 0.26, 0.06)
    return nb.finish(base, rough, metal, normal)


def m_zinc(nb):
    cells = nb.voronoi(260.0, out="Distance")
    mott = nb.noise(40.0, 4.0, 0.6)
    base = nb.mixc(nb.mr(mott, 0.25, 0.75), rgb(0.53, 0.53, 0.51), rgb(0.57, 0.565, 0.53))
    rough = nb.math("ADD", nb.mr(mott, 0.3, 0.7, 0.36, 0.5), nb.mr(cells, 0.0, 0.6, -0.04, 0.04))
    normal = nb.bump(nb.math("ADD", nb.noise(500.0, 3.0), nb.math("MULTIPLY", cells, 0.4)), 0.08, 0.0001)
    return nb.finish(base, rough, 1.0, normal)


def m_bright_zinc(nb):
    mott = nb.noise(60.0, 3.0, 0.6)
    base = nb.mixc(nb.mr(mott, 0.3, 0.7), rgb(0.62, 0.61, 0.57), rgb(0.70, 0.68, 0.62))
    return nb.finish(base, nb.mr(mott, 0.3, 0.7, 0.26, 0.36), 1.0, nb.bump(nb.noise(700.0, 2.0), 0.05, 0.0001))


def m_machined_steel(nb):
    lathe = nb.rings(1800.0, 0.3)
    grain = nb.noise(700.0, 3.0, 0.6)
    base = nb.mixc(nb.mr(grain, 0.3, 0.7), rgb(0.48, 0.48, 0.49), rgb(0.54, 0.54, 0.55))
    return nb.finish(base, nb.mr(grain, 0.3, 0.7, 0.24, 0.34), 1.0, nb.bump(lathe, 0.08, 0.00003))


def m_paint(nb):
    rgh = nb.img("Metal028", "Roughness", 7.0)
    disp = nb.img("Metal028", "Displacement", 7.0)
    peel = nb.noise(1400.0, 2.0, 0.5)
    cast = nb.noise(70.0, 4.0, 0.65)
    base = nb.mixc(nb.mr(cast, 0.3, 0.7, 0.0, 0.18), hex_lin(ARGS.caliper_color), rgb(0.02, 0.02, 0.022))
    rough = nb.math("ADD", nb.mr(rgh, 0.0, 1.0, 0.34, 0.5), nb.mr(cast, 0.3, 0.7, -0.03, 0.05))
    sand = nb.voronoi(2200.0, out="Distance")
    broad = nb.bump(nb.math("ADD", nb.math("MULTIPLY", disp, 0.5), cast), 0.25, 0.0005)
    grain = nb.bump(nb.math("ADD", nb.math("MULTIPLY", sand, 0.8), nb.math("MULTIPLY", peel, 0.5)), 0.32, 0.00012, broad)
    rough = nb.math("ADD", rough, nb.mr(sand, 0.0, 0.8, 0.06, -0.04))
    return nb.finish(base, rough, 0.0, grain)


def m_black_coat(nb):
    rgh = nb.img("Metal028", "Roughness", 6.0)
    disp = nb.img("Metal028", "Displacement", 6.0)
    dust = nb.mr(nb.noise(18.0, 5.0, 0.6), 0.55, 0.75, smooth=True)
    base = nb.mixc(nb.math("MULTIPLY", dust, 0.6), rgb(0.018, 0.018, 0.019), rgb(0.09, 0.075, 0.065))
    rough = nb.mixf(dust, nb.mr(rgh, 0.0, 1.0, 0.42, 0.6), 0.85)
    return nb.finish(base, rough, 0.0, nb.bump(disp, 0.12, 0.0003))


def m_chrome(nb):
    n = nb.noise(120.0, 3.0, 0.5)
    return nb.finish(rgb(0.86, 0.86, 0.87), nb.mr(n, 0.3, 0.7, 0.05, 0.11), 1.0, nb.bump(nb.noise(900.0, 2.0), 0.02, 0.00005))


def m_rubber(nb):
    rgh = nb.img("Rubber004", "Roughness", 14.0)
    disp = nb.img("Rubber004", "Displacement", 14.0)
    base = nb.mixc(nb.mr(nb.noise(50.0, 3.0), 0.3, 0.7), rgb(0.018, 0.018, 0.018), rgb(0.03, 0.029, 0.028))
    return nb.finish(base, nb.mr(rgh, 0.0, 1.0, 0.62, 0.86), 0.0, nb.bump(disp, 0.2, 0.0002))


def m_pad(nb):
    specks = nb.mr(nb.voronoi(1600.0, out="Distance"), 0.0, 0.18, 1.0, 0.0)
    pits = nb.voronoi(900.0, out="Distance")
    grain = nb.noise(400.0, 4.0, 0.65)
    base = nb.mixc(nb.mr(grain, 0.3, 0.7), rgb(0.032, 0.030, 0.028), rgb(0.055, 0.05, 0.045))
    base = nb.mixc(nb.math("MULTIPLY", specks, 0.85), base, rgb(0.32, 0.30, 0.28))
    rough = nb.mixf(specks, 0.86, 0.45)
    metal = nb.mixf(specks, 0.0, 0.8)
    height = nb.math("ADD", nb.math("MULTIPLY", pits, 1.0), nb.math("MULTIPLY", grain, 0.5))
    return nb.finish(base, rough, metal, nb.bump(height, 0.35, 0.0003))


def m_stainless(nb):
    x, y, z = nb.xyz()
    c = nb.node("ShaderNodeCombineXYZ")
    nb.set(c.inputs[0], nb.math("MULTIPLY", x, 1.0))
    nb.set(c.inputs[1], nb.math("MULTIPLY", y, 40.0))
    nb.set(c.inputs[2], nb.math("MULTIPLY", z, 1.0))
    brush = nb.noise(600.0, 3.0, 0.6, vec=c.outputs[0])
    base = nb.mixc(nb.mr(brush, 0.3, 0.7), rgb(0.52, 0.52, 0.53), rgb(0.60, 0.60, 0.61))
    return nb.finish(base, nb.mr(brush, 0.3, 0.7, 0.26, 0.38), 1.0, nb.bump(brush, 0.05, 0.00005))


def m_copper(nb):
    n = nb.noise(80.0, 3.0)
    base = nb.mixc(nb.mr(n, 0.3, 0.7), rgb(0.62, 0.36, 0.24), rgb(0.72, 0.44, 0.30))
    return nb.finish(base, nb.mr(n, 0.3, 0.7, 0.3, 0.45), 1.0)


def m_black_oxide(nb):
    n = nb.noise(90.0, 3.0)
    base = nb.mixc(nb.mr(n, 0.3, 0.7), rgb(0.05, 0.05, 0.05), rgb(0.08, 0.075, 0.07))
    return nb.finish(base, nb.mr(n, 0.3, 0.7, 0.38, 0.5), 0.9, nb.bump(nb.noise(600.0, 2.0), 0.06, 0.0001))


MAT_BUILDERS = {
    "machined": m_machined, "raw_iron": m_raw_iron, "cast": m_cast, "zinc": m_zinc, "bright_zinc": m_bright_zinc,
    "machined_steel": m_machined_steel, "paint": m_paint, "black_coat": m_black_coat, "chrome": m_chrome,
    "rubber": m_rubber, "pad": m_pad, "stainless": m_stainless, "copper": m_copper, "black_oxide": m_black_oxide,
}


# ---------------------------------------------------------------- parts (modelling frame: axle Z, outboard +Z, caliper +Y)
def build_rotor():
    g = "rotor"
    zo = VANE_GAP / 2
    parts = []
    for sgn in (1, -1):
        a, b = sgn * zo, sgn * (zo + PLATE_T)
        z0, z1 = min(a, b), max(a, b)
        prof = round_poly([(ROTOR_R_IN, z0), (ROTOR_R_OUT, z0), (ROTOR_R_OUT, z1), (ROTOR_R_IN, z1)], 0.0008, 3)
        plate = lathe(f"plate{sgn}", prof, SEGS["rotor"])
        cutters = []
        for k in range(SLOTS):
            th0 = k * 2 * math.pi / SLOTS + (0 if sgn > 0 else math.pi / SLOTS)
            pts = []
            for i in range(14):
                t = i / 13
                r = 0.113 + t * 0.037
                pts.append((r, th0 + 0.34 * t))
            out = slot_outline(pts, SLOT_W)
            zf = z1 if sgn > 0 else z0
            zs = (zf - SLOT_DEPTH, zf + 0.004) if sgn > 0 else (zf - 0.004, zf + SLOT_DEPTH)
            cutters.append(prism("slot", out, *zs))
        boolean(plate, cutters)
        if ARGS.drilled:
            holes = []
            for k in range(30):
                r = (0.117, 0.130, 0.143)[k % 3]
                a0 = k * 2 * math.pi / 30 + 0.05
                h = lathe("hole", round_poly([(0, z0 - 0.002), (0.0042, z0 - 0.002), (0.0042, z0 + 0.0002), (0.0035, z0 + 0.0009), (0.0035, z1 - 0.0009), (0.0042, z1 - 0.0002), (0.0042, z1 + 0.002), (0, z1 + 0.002)], 0, 1), SEGS["small"])
                move(h, *polar(r, a0))
                holes.append(h)
            boolean(plate, holes)
        bevel(plate, 0.00025, 2, 55)
        parts.append(plate)
    for k in range(VANES):
        th0 = k * 2 * math.pi / VANES
        pts = []
        for i in range(12):
            t = i / 11
            pts.append((ROTOR_R_IN + 0.0025 + t * 0.0555, th0 + 0.42 * t ** 1.25))
        widths = [0.0042 + 0.0026 * i / 11 for i in range(12)]
        parts.append(prism("vane", slot_outline(pts, widths), -zo - 0.0006, zo + 0.0006))
    rotor = join("rotor", parts)
    mach, raw = material("machined", g), material("raw_iron", g)

    def pick(c, n):
        r = math.hypot(c.x, c.y)
        face = abs(n.z) > 0.95 and abs(c.z) > zo + PLATE_T - 0.0004 and ROTOR_R_IN + 0.0004 < r < ROTOR_R_OUT - 0.0004
        return 0 if face else 1

    assign_by(rotor, [mach, raw], pick)
    return shade(rotor, 40)


def slot_outline(center_polar, width):
    pts = [Vector(polar(r, a)) for r, a in center_polar]
    widths = width if isinstance(width, list) else [width] * len(pts)
    left, right = [], []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        nrm = Vector((-d.y, d.x))
        left.append(p + nrm * widths[i] / 2)
        right.append(p - nrm * widths[i] / 2)
    caps = []
    for end, idx, sgn in ((pts[-1], -1, 1), (pts[0], 0, -1)):
        d = (pts[-1] - pts[-2]).normalized() if idx == -1 else (pts[1] - pts[0]).normalized()
        nrm = Vector((-d.y, d.x))
        w = widths[idx] / 2
        arc = []
        for k in range(1, 6):
            a = math.pi * k / 6
            arc.append(end + nrm * w * math.cos(a) * (1 if sgn > 0 else -1) + d * sgn * w * math.sin(a))
        caps.append(arc)
    poly = left + caps[0] + list(reversed(right)) + caps[1]
    return [(p.x, p.y) for p in poly]


def build_hat():
    g = "rotor"
    pts = [(BORE_R, 0.039), (0.080, 0.039), (0.080, 0.014), (0.090, 0.006), (0.1015, 0.006), (0.1015, 0.014),
           (0.092, 0.014), (HAT_R, 0.020), (HAT_R, 0.046), (BORE_R, 0.046)]
    radii = [0.0008, 0.004, 0.003, 0.002, 0.0004, 0.0004, 0.002, 0.004, 0.002, 0.0008]
    hat = lathe("rotor_hat", round_poly(pts, radii, 4), SEGS["hat"])
    holes = []
    for k in range(LUGS):
        prof = [(0, 0.030), (0.0082, 0.030), (0.0082, 0.0383), (LUG_HOLE_R, 0.0391), (LUG_HOLE_R, 0.0453), (0.0082, 0.0461), (0.0082, 0.055), (0, 0.055)]
        h = lathe("lug", prof, SEGS["small"])
        move(h, *polar(PCD / 2, k * 2 * math.pi / LUGS))
        holes.append(h)
    boolean(hat, holes)
    set_mat(hat, material("zinc", g))
    return shade(hat, 40)


def build_hub():
    g = "hub"
    pts = [(0.020, -0.070), (0.042, -0.070), (0.045, -0.040), (0.047, 0.010), (0.056, 0.022), (0.074, 0.028),
           (0.074, 0.0385), (0.0325, 0.0385), (0.0325, 0.053), (0.024, 0.053), (0.024, 0.040), (0.020, 0.040)]
    radii = [0.001, 0.002, 0.003, 0.006, 0.004, 0.0015, 0.0008, 0.002, 0.0008, 0.0008, 0.001, 0.001]
    body = lathe("hub_body", round_poly(pts, radii, 4), SEGS["hub"])
    scallops = []
    for k in range(LUGS):
        prof = [(0, 0.020), (0.0205, 0.020), (0.0205, 0.0276), (0.0197, 0.0284), (0.0197, 0.0381), (0.0205, 0.0389), (0.0205, 0.045), (0, 0.045)]
        s = lathe("scallop", prof, SEGS["small"])
        move(s, *polar(0.090, k * 2 * math.pi / LUGS + math.pi / LUGS))
        scallops.append(s)
    boolean(body, scallops)
    mach, cast = material("machined_steel", g), material("cast", g)
    assign_by(body, [mach, cast], lambda c, n: 0 if (n.z > 0.95 and c.z > 0.037) or (math.hypot(c.x, c.y) < 0.0335 and c.z > 0.038) else 1)
    cap = lathe("dust_cap", round_poly([(0, 0.050), (0.0245, 0.050), (0.0245, 0.0545), (0.020, 0.0565), (0, 0.0575)], [0, 0, 0.0008, 0.004, 0], 4), SEGS["hub"])
    set_mat(cap, material("bright_zinc", g))
    parts = [body, cap]
    for k in range(LUGS):
        prof = [(0, 0.0215), (0.0085, 0.0215), (0.0085, 0.028), (0.0060, 0.028)]
        z = 0.046
        i = 0
        while z < 0.081:
            prof.append((0.0060 if i % 2 == 0 else 0.0052, z))
            z += 0.00075
            i += 1
        prof += [(0.0055, 0.0825), (0.0045, 0.0845), (0, 0.0845)]
        stud = lathe("stud", prof, SEGS["stud"])
        set_mat(stud, material("bright_zinc", g))
        move(stud, *polar(PCD / 2, k * 2 * math.pi / LUGS))
        parts.append(stud)
    return shade(join("hub", parts), 40)


def offset_sheet(center, t):
    pts = [v2(p) for p in center]
    a, b = [], []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        n = Vector((-d.y, d.x))
        a.append(p + n * t / 2)
        b.append(p - n * t / 2)
    return [(p.x, p.y) for p in a + list(reversed(b))]


def build_shield():
    g = "hub"
    center = [(0.049, -0.047), (0.062, -0.047), (0.072, -0.043), (0.090, -0.036), (0.108, -0.033), (0.113, -0.0305),
              (0.118, -0.033), (0.140, -0.030), (0.150, -0.028), (0.157, -0.0245), (0.159, -0.0195)]
    center = round_poly(center, 0.004, 2, closed=False)
    shield = lathe("dust_shield", offset_sheet(center, 0.0009), SEGS["shield"])
    notch = [polar(0.084, a) for a in np.linspace(-0.9, 0.9, 24)] + [polar(0.25, a) for a in np.linspace(0.9, -0.9, 24)]
    cut = prism("notch", round_poly(notch, [0.006] + [0] * 22 + [0.006] * 2 + [0] * 22 + [0.006], 4), -0.08, 0.0)
    holes = [lathe("hole", cyl_prof(0.0045, -0.06, -0.03), SEGS["small"]) for _ in range(3)]
    for k, h in enumerate(holes):
        move(h, *polar(0.058, math.pi + (k - 1) * 2.0))
    boolean(shield, [cut] + holes)
    bevel(shield, 0.0003, 1, 60)
    set_mat(shield, material("black_coat", g))
    return shade(shield, 40)


def pad_outline(r_in, r_out, a_in, a_out, n=14, corner=0.004):
    inner = [polar(r_in, a) for a in np.linspace(-a_in, a_in, n)]
    outer = [polar(r_out, a) for a in np.linspace(a_out, -a_out, n)]
    radii = [corner] + [0] * (n - 2) + [corner, corner] + [0] * (n - 2) + [corner]
    return round_poly(inner + outer, radii, 3)


def build_pad(name, outboard, friction=PAD_FRICTION_T, clearance=0.0005):
    g = "hub"
    sg = 1 if outboard else -1
    # The face sits on the rotor; a worn pad's backing plate follows it in.
    z_face = sg * (VANE_GAP / 2 + PLATE_T + clearance)
    z_back = z_face + sg * friction
    k = min(1.0, friction / PAD_FRICTION_T)
    full = pad_outline(0.104, 0.154, 0.43, 0.47)
    face = pad_outline(0.104, 0.154, 0.43 - 0.04 * k, 0.47 - 0.04 * k)
    zc = z_face + sg * 0.003 * k
    fr = loft("friction", [(full, z_back), (full, zc), (face, z_face)] if not outboard else [(face, z_face), (full, zc), (full, z_back)])
    gz = sorted((z_face - sg * 0.002, z_face + sg * 0.0075))
    groove = box("groove", -0.00125, 0.00125, 0.09, 0.17, gz[0], gz[1], 1)
    boolean(fr, groove)
    bevel(fr, 0.0005, 1, 30)
    set_mat(fr, material("pad", g))
    a_in, a_out = 0.47, 0.51
    ear = 0.585
    inner = [polar(0.101, a) for a in np.linspace(-a_in, a_in, 14)]
    right = [polar(0.128, 0.492), polar(0.128, ear), polar(0.142, ear), polar(0.142, 0.497)]
    outer = [polar(0.159, a) for a in np.linspace(a_out, -a_out, 14)]
    left = [polar(0.142, -0.497), polar(0.142, -ear), polar(0.128, -ear), polar(0.128, -0.492)]
    poly = inner + right + outer + left
    radii = [0.004] + [0] * 12 + [0.004] + [0.0015, 0.0015, 0.0015, 0.0015] + [0.004] + [0] * 12 + [0.004] + [0.0015] * 4
    z2 = z_back + sg * PAD_BACKING_T
    back = prism("backing", round_poly(poly, radii, 3), min(z_back, z2), max(z_back, z2))
    bevel(back, 0.0004, 1, 50)
    set_mat(back, material("black_coat", g))
    z3 = z2 + sg * 0.0005
    shim = prism("shim", pad_outline(0.105, 0.155, 0.45, 0.48, corner=0.006), min(z2, z3), max(z2, z3))
    set_mat(shim, material("stainless", g))
    return shade(join(name, [fr, back, shim]), 40)


def build_piston(name, angle):
    g = "caliper"
    prof = [(0.0, -0.0605), (PISTON_R, -0.0605), (PISTON_R, -0.0345), (0.0198, -0.0343), (0.0198, -0.0327), (PISTON_R, -0.0325),
            (PISTON_R, -0.0305), (0.0165, -0.0305), (0.0165, -0.046), (0.0, -0.046)]
    radii = [0, 0.002, 0.0003, 0.0003, 0.0003, 0.0003, 0.0008, 0.0006, 0.002, 0]
    p = lathe("piston", round_poly(prof, radii, 3), SEGS["piston"])
    set_mat(p, material("chrome", g))
    boot_pts = [(0.0212, -0.0368), (0.0275, -0.0368), (0.0275, -0.0360), (0.0262, -0.0356), (0.0248, -0.0349), (0.0260, -0.0342),
                (0.0245, -0.0334), (0.0225, -0.0327), (0.0205, -0.0327), (0.0205, -0.0340), (0.0212, -0.0345)]
    boot = lathe("boot", round_poly(boot_pts, 0.0003, 2), SEGS["piston"])
    set_mat(boot, material("rubber", g))
    ob = join(name, [p, boot])
    move(ob, *polar(PISTON_RADIUS, angle))
    return shade(ob, 40)


def build_pin(name, sign):
    g = "caliper"
    head = lathe("head", round_poly([(0, -0.082), (0.0095, -0.082), (0.0095, -0.0745), (0, -0.0745)], [0, 0.0008, 0.0008, 0], 2), 6, math.pi / 6)
    washer = lathe("washer", round_poly([(0, -0.0746), (0.0112, -0.0746), (0.0112, -0.0722), (0, -0.0722)], [0, 0.0005, 0.0005, 0], 2), SEGS["small"])
    shank = lathe("shank", cyl_prof(0.0055, -0.0723, -0.021, 0.0006), SEGS["small"])
    for o in (head, washer, shank):
        set_mat(o, material("bright_zinc", g))
    bp = [(0.0057, -0.0545), (0.0098, -0.0545), (0.0098, -0.0532), (0.0072, -0.0522), (0.0094, -0.0508), (0.0070, -0.0494),
          (0.0092, -0.0480), (0.0070, -0.0466), (0.0088, -0.0452), (0.0088, -0.0436), (0.0057, -0.0436)]
    boot = lathe("pin_boot", round_poly(bp, 0.0004, 2), SEGS["small"])
    set_mat(boot, material("rubber", g))
    ob = join(name, [head, washer, shank, boot])
    move(ob, *polar(PIN_RADIUS, sign * PIN_ANGLE))
    return shade(ob, 40)


def boss(u, v, r, w0, w1, segs=40):
    return move(lathe("boss", cyl_prof(r, w0, w1), segs), u, v)


def radial_lathe(name, prof, u, v, w, segs=32, phase=0.0):
    ob = lathe(name, prof, segs, phase)
    xform(ob, Matrix.Rotation(-math.pi / 2, 4, "X"))
    th = u / CAL_R0
    xform(ob, Matrix.Rotation(-th, 4, "Z"))
    x, y = polar(v, th)
    return move(ob, x, y, w)


def recalc(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def rrect(u0, u1, v0, v1, r, segs=4):
    return round_poly([(u0, v0), (u1, v0), (u1, v1), (u0, v1)], r, segs)


def inset(outline, d):
    cx = sum(p[0] for p in outline) / len(outline)
    cy = sum(p[1] for p in outline) / len(outline)
    out = []
    for x, y in outline:
        dx, dy = x - cx, y - cy
        k = math.hypot(dx, dy)
        out.append((x - dx / k * d, y - dy / k * d))
    return out


def drafted(name, outline, w_face, w_back, draft=0.0015):
    return loft(name, sorted([(outline, w_face), (inset(outline, draft), w_back)], key=lambda l: l[1]))


def along_v(ob):
    xform(ob, Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
    return recalc(ob)


def along_u(ob):
    xform(ob, Matrix(((0, 0, 1, 0), (0, 1, 0, 0), (1, 0, 0, 0), (0, 0, 0, 1))))
    return recalc(ob)


def offset_normals(ob, d):
    m = ob.modifiers.new("disp", "DISPLACE")
    m.direction, m.mid_level, m.strength = "NORMAL", 0.0, d
    return apply_mods(ob)


def fillet(ob, r, voxel):
    # morphological closing: grow, remesh, shrink gives concave fillets of radius r
    offset_normals(ob, r)
    remesh(ob, voxel)
    offset_normals(ob, -r)
    return remesh(ob, voxel)


def capsule(p0, p1, r0, r1, segs=10):
    a, b = v2(p0), v2(p1)
    d = (b - a).normalized()
    n = Vector((-d.y, d.x))
    pts = [a + (n * math.cos(t) - d * math.sin(t)) * r0 for t in np.linspace(0, math.pi, segs + 1)]
    pts += [b + (-n * math.cos(t) + d * math.sin(t)) * r1 for t in np.linspace(0, math.pi, segs + 1)]
    return [(p.x, p.y) for p in pts]


def build_caliper():
    g = "caliper"
    pu = PISTON_ANGLE * CAL_R0
    pin_u = PIN_ANGLE * CAL_R0
    can = round_poly([(0, -0.0815), (0.0262, -0.0815), (0.0285, -0.074), (0.0300, -0.036), (0, -0.036)], [0, 0.007, 0.004, 0, 0], 4)
    lip = round_poly([(0.0226, -0.0365), (0.0292, -0.0365), (0.0292, -0.0334), (0.0226, -0.0334)], 0.0012, 2)
    fist = [(-0.056, 0.187), (0.056, 0.187), (0.057, 0.124), (0.041, 0.112), (0.015, 0.114), (0.012, 0.142), (-0.012, 0.142),
            (-0.015, 0.114), (-0.041, 0.112), (-0.057, 0.124)]
    pos = [
        drafted("housing", rrect(-0.050, 0.050, 0.110, 0.177, 0.014), -0.036, -0.069),
        drafted("fist", round_poly(fist, [0.012, 0.012, 0.010, 0.010, 0.004, 0.006, 0.006, 0.004, 0.010, 0.010], 4), 0.031, 0.046, 0.002),
        drafted("fist_rib", rrect(-0.044, 0.044, 0.160, 0.178, 0.008), 0.045, 0.049, 0.001),
        along_v(loft("bridge", [(rrect(-0.051, 0.051, -0.068, 0.045, 0.012), 0.1625), (rrect(-0.047, 0.047, -0.065, 0.042, 0.011), 0.189)])),
        boss(0.0, 0.166, 0.0105, -0.0815, -0.060),
        drafted("rib", rrect(-0.011, 0.011, 0.104, 0.162, 0.005), -0.060, -0.077, 0.001),
    ]
    for s in (-1, 1):
        pos.append(move(lathe("can", can, 48), s * pu, PISTON_RADIUS))
        pos.append(move(lathe("lip", lip, 48), s * pu, PISTON_RADIUS))
        pos.append(drafted("ear", capsule((s * 0.040, 0.124), (s * pin_u, PIN_RADIUS), 0.013, 0.0115), -0.0555, -0.0705, 0.001))
        pos.append(move(lathe("pin_boss", round_poly([(0, -0.0735), (0.0128, -0.0735), (0.0128, -0.053), (0, -0.053)], [0, 0.002, 0.0015, 0], 3), 40), s * pin_u, PIN_RADIUS))
    b = radial_lathe("bleed_boss", round_poly([(0, 0.0), (0.0078, 0.0), (0.0078, 0.012), (0, 0.012)], [0, 0, 0.0015, 0], 3), 0.034, 0.178, -0.060)
    for o in pos:
        bend(o)
    body = join("caliper_body", pos + [b])
    remesh(body, 0.0010)
    window = bend(along_v(prism("window", rrect(-0.028, 0.028, -0.021, 0.021, 0.008), 0.150, 0.210)))
    boolean(body, window, solver="MANIFOLD")
    remesh(body, 0.0010)
    fillet(body, 0.0035, 0.0009)
    smooth(body, 0.5, 6)
    decimate(body, 22000)
    bores = []
    for s in (-1, 1):
        prof = [(0, -0.0625), (0.0216, -0.0625), (0.0216, -0.0372), (0.0230, -0.0356), (0.0230, -0.020), (0, -0.020)]
        bores.append(move(lathe("bore", prof, 48), *polar(PISTON_RADIUS, s * PISTON_ANGLE)))
    boolean(body, bores)
    set_mat(body, material("paint", g))
    extra = []
    hexp = round_poly([(0, 0.0), (0.0055, 0.0), (0.0055, 0.006), (0, 0.006)], [0, 0.0006, 0.0006, 0], 2)
    extra.append(set_mat(radial_lathe("bleed_hex", hexp, 0.034, 0.1885, -0.060, 6, math.pi / 6), material("bright_zinc", g)))
    nip = round_poly([(0, 0.0), (0.0032, 0.0), (0.0032, 0.004), (0.0026, 0.0075), (0.0026, 0.010), (0, 0.010)], [0, 0, 0.0004, 0.0004, 0.0005, 0], 2)
    extra.append(set_mat(radial_lathe("bleed_nip", nip, 0.034, 0.1945, -0.060, 24), material("bright_zinc", g)))
    capp = round_poly([(0.0, 0.0), (0.0046, 0.0), (0.0046, 0.0085), (0.0035, 0.0105), (0, 0.011)], [0, 0.0006, 0.002, 0.002, 0], 3)
    extra.append(set_mat(radial_lathe("bleed_cap", capp, 0.034, 0.1975, -0.060, 24), material("rubber", g)))
    fx, fy = polar(0.166, 0.0)
    for nm, prof, mat, segs, ph in (
        ("washer1", cyl_prof(0.0088, -0.0825, -0.0810, 0.0004), "copper", 40, 0.0),
        ("washer2", cyl_prof(0.0088, -0.0920, -0.0905, 0.0004), "copper", 40, 0.0),
        ("banjo_bolt", round_poly([(0.0, -0.0995), (0.0078, -0.0995), (0.0078, -0.0920), (0.0, -0.0920)], [0, 0.0008, 0.0008, 0], 2), "bright_zinc", 6, math.pi / 6),
    ):
        extra.append(set_mat(move(lathe(nm, prof, segs, ph), fx, fy), material(mat, g)))
    return shade(join("caliper_body", [body] + extra), 45)


HOSE_A = (0.0, 0.2035, -0.0865)
HOSE_B = (-0.077, 0.2185, -0.0535)


def bent_point(u, v, w):
    th = u / CAL_R0
    return Vector((v * math.sin(th), v * math.cos(th), w)), Vector((math.sin(th), math.cos(th), 0.0))


def sweep(name, pts, r, ring=16):
    bm = bmesh.new()
    n = len(pts)
    tan = [(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(n)]
    ref = Vector((0, 0, 1)) if abs(tan[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = (ref - tan[0] * ref.dot(tan[0])).normalized()
    rings = []
    for i in range(n):
        nrm = (nrm - tan[i] * nrm.dot(tan[i])).normalized()
        bi = tan[i].cross(nrm)
        rings.append([bm.verts.new(pts[i] + (nrm * math.cos(2 * math.pi * k / ring) + bi * math.sin(2 * math.pi * k / ring)) * r) for k in range(ring)])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(ring):
            bm.faces.new((r0[k], r0[(k + 1) % ring], r1[(k + 1) % ring], r1[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_obj(name, bm)


def build_hose():
    g = "caliper"
    fx, fy = polar(0.166, 0.0)
    banjo = round_poly([(0.0, -0.0905), (0.0095, -0.0905), (0.0095, -0.0825), (0.0, -0.0825)], [0, 0.0012, 0.0012, 0], 3)
    parts = [set_mat(move(lathe("banjo", banjo, 40), fx, fy), material("bright_zinc", g))]
    neck = cyl_prof(0.0032, 0.0, 0.016)
    crimp = round_poly([(0, 0.0), (0.0058, 0.0), (0.0062, 0.002), (0.0062, 0.005), (0.0056, 0.006), (0.0056, 0.0075), (0.0062, 0.0085),
                        (0.0062, 0.0115), (0.0056, 0.0125), (0.0056, 0.014), (0.0060, 0.015), (0.0055, 0.0165), (0, 0.0165)],
                       [0, 0, 0.0005, 0.0004, 0.0004, 0.0004, 0.0004, 0.0004, 0.0004, 0.0004, 0.0004, 0.0004, 0], 2)
    u0, v0, w0 = HOSE_A
    parts.append(set_mat(radial_lathe("neck", neck, u0, 0.172, w0, 20), material("bright_zinc", g)))
    parts.append(set_mat(radial_lathe("crimp_a", crimp, u0, v0 - 0.0165, w0, 24), material("bright_zinc", g)))
    u1, v1, w1 = HOSE_B
    parts.append(set_mat(radial_lathe("crimp_b", crimp, u1, v1 - 0.0165, w1, 24), material("bright_zinc", g)))
    body = round_poly([(0, 0.0), (0.0058, 0.0), (0.0058, 0.0145), (0, 0.0145)], [0, 0.0008, 0.0008, 0], 2)
    parts.append(set_mat(radial_lathe("fitting", body, u1, 0.1875, w1, 6, math.pi / 6), material("bright_zinc", g)))
    pa, da = bent_point(u0, v0 - 0.003, w0)
    pb, db = bent_point(u1, v1 - 0.003, w1)
    p1, p2 = pa + da * 0.030, pb + db * 0.030
    pts = []
    for i in range(56):
        t = i / 55
        pts.append(pa * (1 - t) ** 3 + p1 * 3 * (1 - t) ** 2 * t + p2 * 3 * (1 - t) * t ** 2 + pb * t ** 3)
    parts.append(set_mat(sweep("hose", pts, 0.0049, 18), material("rubber", g)))
    return shade(join("brake_hose", parts), 40)


def build_hose_tab():
    # Hose bracket bolted to the caliper bracket's hose lug.
    g = "caliper"
    u1 = HOSE_B[0]
    tab = round_poly([(u1 - 0.008, 0.172), (u1 + 0.008, 0.172), (u1 + 0.007, 0.196), (u1 - 0.007, 0.196)], [0.004, 0.004, 0.003, 0.003], 3)
    t = prism("tab", tab, -0.0497, -0.0477)
    bevel(t, 0.0003, 1, 50)
    parts = [set_mat(bend(t), material("bright_zinc", g))]
    x, y = polar(0.180, u1 / CAL_R0)
    bolt = lathe("tab_bolt", round_poly([(0, -0.0555), (0.0055, -0.0555), (0.0055, -0.0497), (0, -0.0497)], [0, 0.0006, 0.0006, 0], 2), 6, math.pi / 6)
    parts.append(set_mat(move(bolt, x, y), material("black_oxide", g)))
    return shade(join("brake_hose_tab", parts), 40)


def build_clip(name, s):
    g = "hub"
    path = [(s * 0.0600, 0.1452), (s * 0.0640, 0.1433), (s * 0.0792, 0.1433), (s * 0.0792, 0.1267), (s * 0.0640, 0.1267), (s * 0.0600, 0.1248)]
    sheet = offset_sheet(round_poly(path, 0.0010, 3, closed=False), 0.0004)
    parts = [prism("chan", sheet, w0, w1) for w0, w1 in ((-0.0322, -0.0228), (0.0153, 0.0322))]
    strap = [(-0.0275, 0.1436), (-0.0275, 0.1655), (0.0275, 0.1655), (0.0275, 0.1436)]
    for k in range(3):
        pa, pb = v2(strap[k]), v2(strap[k + 1])
        d = (pb - pa).normalized()
        n = Vector((-d.y, d.x)) * 0.003
        e = d * 0.003 if k == 1 else d * 0.0
        o = along_u(prism("band", [tuple(pa - n - e), tuple(pb - n + e), tuple(pb + n + e), tuple(pa + n - e)], 0.0, 0.0004))
        parts.append(move(o, s * 0.0656 - (0.0004 if s > 0 else 0.0)))
    for o in parts:
        bend(o)
    ob = join(name, parts)
    set_mat(ob, material("stainless", g))
    return shade(ob, 40)


def build_bracket():
    g = "caliper"
    pin_u = PIN_ANGLE * CAL_R0
    bolt_u, bolt_v = 0.066, 0.088
    beam = [(-0.094, 0.083), (-0.045, 0.079), (0.045, 0.079), (0.094, 0.083), (0.094, 0.101), (0.045, 0.096), (-0.045, 0.096), (-0.094, 0.101)]
    pos = [drafted("beam", round_poly(beam, [0.006, 0.02, 0.02, 0.006, 0.006, 0.02, 0.02, 0.006], 4), -0.032, -0.047, 0.001)]
    for s in (-1, 1):
        u0, u1 = sorted((s * 0.068, s * 0.086))
        hook = round_poly([(-0.047, 0.1635), (0.0155, 0.1635), (0.0155, 0.117), (0.0355, 0.117), (0.0355, 0.177), (-0.047, 0.177)], [0, 0.004, 0.006, 0.005, 0.011, 0.006], 4)
        arm = [(s * 0.058, 0.084), (s * 0.097, 0.084), (s * 0.088, 0.175), (s * 0.067, 0.175)]
        pos += [
            drafted("arm", round_poly(arm, [0.006, 0.006, 0.005, 0.005], 4), -0.021, -0.047, 0.0012),
            along_u(loft("hook", [(inset(hook, 0.0012), u0), (hook, u0 + 0.002), (hook, u1 - 0.002), (inset(hook, 0.0012), u1)])),
            boss(s * pin_u, PIN_RADIUS, 0.0098, -0.045, -0.021),
            boss(s * bolt_u, bolt_v, 0.0118, -0.050, -0.030),
        ]
    pos.append(drafted("hose_lug", rrect(-0.085, -0.069, 0.165, 0.193, 0.005), -0.047, -0.037, 0.001))
    for o in pos:
        bend(o)
    br = join("caliper_bracket", pos)
    remesh(br, 0.0009)
    fillet(br, 0.003, 0.0008)
    smooth(br, 0.5, 5)
    decimate(br, 12000)
    slots = []
    for s in (-1, 1):
        u0, u1 = sorted((s * 0.066, s * 0.0795))
        # Outboard abutment runs in toward the rotor so worn-pad ears stay in it.
        for w0, w1 in ((-0.0318, -0.0232), (0.0140, 0.0318)):
            slots.append(bend(box("slot", u0, u1, 0.1265, 0.1435, w0, w1, 0.002)))
    boolean(br, slots)
    set_mat(br, material("cast", g))
    bolts = []
    for s in (-1, 1):
        x, y = polar(bolt_v, s * bolt_u / CAL_R0)
        h = lathe("bolt_head", round_poly([(0, -0.0625), (0.0092, -0.0625), (0.0092, -0.0525), (0, -0.0525)], [0, 0.0008, 0.0008, 0], 2), 6, math.pi / 6)
        f = lathe("bolt_flange", round_poly([(0, -0.0526), (0.0122, -0.0526), (0.0122, -0.0502), (0, -0.0502)], [0, 0.0006, 0.0006, 0], 2), SEGS["small"])
        for o in (h, f):
            set_mat(o, material("black_oxide", g))
            move(o, x, y)
            bolts.append(o)
    return shade(join("caliper_bracket", [br] + bolts), 45)


# ---------------------------------------------------------------- assembly, explode
EXPLODE = {
    "slide_pin_1": ((0, 0.85, -0.53), 0.17, (0, 0, -0.06), 1),
    "slide_pin_2": ((0, 0.85, -0.53), 0.17, (0, 0, -0.06), 1),
    "caliper_body": ((0, 0.85, -0.53), 0.17, (0, 0, 0), 1),
    "brake_hose": ((0, 0.85, -0.53), 0.17, (0, 0, 0), 1),
    "piston_1": ((0, 0.85, -0.53), 0.17, (0, 0, 0.045), 1),
    "piston_2": ((0, 0.85, -0.53), 0.17, (0, 0, 0.045), 1),
    "pad_inner": ((0, 1, 0), 0.10, (0, 0, -0.03), 2),
    "pad_outer": ((0, 1, 0), 0.10, (0, 0, 0.045), 2),
    "pad_outer_worn": ((0, 1, 0), 0.10, (0, 0, 0.045), 2),
    "pad_clip_1": ((0, 0.35, -0.94), 0.09, (0, 0, 0), 3),
    "pad_clip_2": ((0, 0.35, -0.94), 0.09, (0, 0, 0), 3),
    "brake_hose_tab": ((0, 0.35, -0.94), 0.09, (0, 0, 0), 3),
    "caliper_bracket": ((0, 0.35, -0.94), 0.09, (0, 0, 0), 3),
    "rotor": ((0, 0, 1), 0.07, (0, 0, 0), 4),
    "rotor_hat": ((0, 0, 1), 0.14, (0, 0, 0), 4),
    "dust_shield": ((0, 0, -1), 0.06, (0, 0, 0), 5),
    "hub": ((0, 0, -1), 0.12, (0, 0, 0), 6),
}


def explode_vectors():
    out = {}
    for name, (d, dist, extra, order) in EXPLODE.items():
        v = Vector(d).normalized() * dist + Vector(extra)
        out[name] = (v, order)
    return out


TO_BLENDER = Matrix.Rotation(math.pi / 2, 4, "X")


def gl_to_blender(v):
    return Vector((v[0], -v[2], v[1]))


def finalize(objs):
    for ob in objs:
        ob.data.transform(TO_BLENDER)
        me = ob.data
        co = np.empty(len(me.vertices) * 3, dtype=np.float32)
        me.vertices.foreach_get("co", co)
        attr = me.attributes.new("rest", "FLOAT_VECTOR", "POINT")
        attr.data.foreach_set("vector", co)
        c3 = co.reshape(-1, 3)
        c = Vector(((c3.min(0) + c3.max(0)) / 2).tolist())
        me.transform(Matrix.Translation(-c))
        ob.location = c
        ob["rest_location"] = list(c)


def write_explode(objs):
    vecs = explode_vectors()
    parts = {}
    for name in PARTS:
        ob = objs[name]
        v, order = vecs[name]
        c = Vector(ob["rest_location"])
        centre = (c.x, c.z, -c.y)
        parts[name] = {
            "direction": [round(x, 5) + 0.0 for x in v.normalized()],
            "distance": round(v.length, 5),
            "order": order,
            "centre": [round(x, 5) + 0.0 for x in centre],
        }
        if name in HIDDEN:
            parts[name]["hidden"] = True
    data = {
        "units": "m",
        "space": "glTF, Y-up; axle along Z, +Z is outboard (wheel side), +Y is up (caliper side)",
        "order": "disassembly sequence; equal numbers move together, assembly is the reverse",
        "parts": parts,
    }
    with open(EXPLODE_JSON, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


def set_exploded(objs, t):
    vecs = explode_vectors()
    for name, ob in objs.items():
        v, _ = vecs[name]
        ob.location = Vector(ob["rest_location"]) + gl_to_blender(v) * t


def build_all():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objs = {
        "rotor": build_rotor(),
        "rotor_hat": build_hat(),
        "hub": build_hub(),
        "dust_shield": build_shield(),
        "caliper_bracket": build_bracket(),
        "caliper_body": build_caliper(),
        "piston_1": build_piston("piston_1", -PISTON_ANGLE),
        "piston_2": build_piston("piston_2", PISTON_ANGLE),
        "pad_inner": build_pad("pad_inner", False),
        "pad_outer": build_pad("pad_outer", True),
        "pad_outer_worn": build_pad("pad_outer_worn", True, 0.0015, 0.0),
        "pad_clip_1": build_clip("pad_clip_1", -1),
        "pad_clip_2": build_clip("pad_clip_2", 1),
        "brake_hose": build_hose(),
        "brake_hose_tab": build_hose_tab(),
        "slide_pin_1": build_pin("slide_pin_1", -1),
        "slide_pin_2": build_pin("slide_pin_2", 1),
    }
    for name, ob in objs.items():
        ob.name = name
        ob.data.name = name
    finalize(list(objs.values()))
    write_explode(objs)
    for name, ob in objs.items():
        print(f"PART {name:16s} tris={tri_count(ob):7d} mats={[m.name for m in ob.data.materials]}")
    print("TOTAL_TRIS", sum(tri_count(o) for o in objs.values()))
    return objs


# ---------------------------------------------------------------- render
def setup_cycles(samples, res):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for t in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = t
            prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type == t
            sc.cycles.device = "GPU"
            break
        except Exception:
            continue
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = "OPENIMAGEDENOISE"
    sc.cycles.max_bounces = 10
    sc.cycles.glossy_bounces = 6
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX"
    for look in ("AgX - Medium High Contrast", "Medium High Contrast"):
        try:
            sc.view_settings.look = look
            break
        except TypeError:
            continue


def setup_world(transparent):
    sc = bpy.context.scene
    w = bpy.data.worlds.get("studio") or bpy.data.worlds.new("studio")
    sc.world = w
    nt = w.node_tree
    nt.nodes.clear()
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(HDRI, check_existing=True)
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Rotation"].default_value = (0, 0, math.radians(200))
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(tc.outputs["Generated"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs[0], env.inputs["Vector"])
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 0.45
    nt.links.new(env.outputs[0], bg.inputs[0])
    dark = nt.nodes.new("ShaderNodeBackground")
    dark.inputs[0].default_value = rgb(0.016, 0.016, 0.017)
    lp = nt.nodes.new("ShaderNodeLightPath")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    nt.links.new(bg.outputs[0], mix.inputs[1])
    nt.links.new(dark.outputs[0], mix.inputs[2])
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(mix.outputs[0], out.inputs[0])
    sc.render.film_transparent = transparent


def add_light(name, loc, target, power, size, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy, ld.size, ld.color = power, size, color
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def setup_lights():
    for o in [o for o in bpy.data.objects if o.type == "LIGHT"]:
        bpy.data.objects.remove(o)
    add_light("key", (-0.9, -1.0, 0.9), (0, 0, 0.03), 38, 0.9, (1.0, 0.97, 0.93))
    add_light("rim", (0.9, 0.7, 0.6), (0, 0, 0.05), 30, 0.5, (0.92, 0.95, 1.0))
    add_light("top", (0.1, -0.2, 1.2), (0, 0, 0.1), 12, 1.2)


def camera(loc, target, lens, fstop=None, focus=None):
    cam = bpy.data.objects.get("cam")
    if not cam:
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
        bpy.context.scene.collection.objects.link(cam)
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    cam.data.sensor_width = 36
    cam.data.clip_start = 0.01
    cam.data.dof.use_dof = fstop is not None
    if fstop:
        cam.data.dof.aperture_fstop = fstop
        cam.data.dof.focus_distance = focus or (Vector(target) - Vector(loc)).length
    bpy.context.scene.camera = cam


VIEWS = {
    "front34": dict(loc=(-0.52, -0.70, 0.30), target=(0.0, 0.0, 0.035), lens=58),
    "side": dict(loc=(0.95, -0.02, 0.06), target=(0.0, 0.0, 0.03), lens=58),
    "caliper": dict(loc=(-0.20, -0.27, 0.36), target=(0.0, 0.0, 0.135), lens=70, fstop=5.6),
    "exploded": dict(loc=(-1.05, -1.0, 0.62), target=(0.0, 0.0, 0.095), lens=52),
    "hose": dict(loc=(-0.36, 0.46, 0.36), target=(-0.05, 0.06, 0.17), lens=60),
    "exploded_hose": dict(loc=(-0.36, 0.60, 0.24), target=(-0.07, 0.11, 0.21), lens=50, exploded=True),
}


def render_views(objs, views, samples, res):
    os.makedirs(RENDERDIR, exist_ok=True)
    setup_cycles(samples, res)
    setup_world(False)
    setup_lights()
    for name in HIDDEN:
        objs[name].hide_render = True
    for v in views:
        if v == "pads":
            render_pads(objs)
            continue
        if v == "worn":
            render_worn(objs)
            continue
        cfg = VIEWS[v]
        set_exploded(objs, 1.0 if v == "exploded" or cfg.get("exploded") else 0.0)
        camera(cfg["loc"], cfg["target"], cfg["lens"], cfg.get("fstop"))
        bpy.context.scene.render.image_settings.file_format = "PNG"
        bpy.context.scene.render.filepath = os.path.join(RENDERDIR, f"{v}.png")
        bpy.ops.render.render(write_still=True)
        print("RENDERED", v)
    set_exploded(objs, 0.0)


def render_pads(objs):
    keep = ("pad_outer", "pad_outer_worn")
    for name, ob in objs.items():
        ob.hide_render = name not in keep
    a, b = objs["pad_outer"], objs["pad_outer_worn"]
    c = Vector(a["rest_location"])
    a.location, b.location = c + Vector((-0.085, 0, 0)), c + Vector((0.085, 0, 0))
    camera(tuple(c + Vector((0.03, 0.30, 0.30))), tuple(c + Vector((0, 0, -0.012))), 40)
    bpy.context.scene.render.filepath = os.path.join(RENDERDIR, "pads-compare.png")
    bpy.ops.render.render(write_still=True)
    for name, ob in objs.items():
        ob.hide_render = name in HIDDEN
        ob.location = Vector(ob["rest_location"])
    print("RENDERED pads")


def render_worn(objs):
    # Worn pad in place, edge-on, so the face-to-rotor contact is visible.
    keep = ("rotor", "rotor_hat", "hub", "dust_shield", "pad_inner", "pad_outer_worn")
    for name, ob in objs.items():
        ob.hide_render = name not in keep
    set_exploded(objs, 0.0)
    camera((0.36, -0.012, 0.205), (0.03, -0.006, 0.135), 85)
    bpy.context.scene.render.filepath = os.path.join(RENDERDIR, "pads-worn.png")
    bpy.ops.render.render(write_still=True)
    for name, ob in objs.items():
        ob.hide_render = name in HIDDEN
    print("RENDERED worn")


def render_poster(objs, samples):
    os.makedirs(PUBLICDIR, exist_ok=True)
    setup_cycles(samples, (1400, 1400))
    setup_world(True)
    setup_lights()
    set_exploded(objs, 0.0)
    for name in HIDDEN:
        objs[name].hide_render = True
    camera((-0.58, -0.70, 0.30), (0.0, 0.0, 0.03), 62)
    s = bpy.context.scene
    s.render.image_settings.file_format = "WEBP"
    s.render.image_settings.color_mode = "RGBA"
    s.render.image_settings.quality = 82
    s.render.filepath = os.path.join(PUBLICDIR, "poster.webp")
    bpy.ops.render.render(write_still=True)
    s.render.image_settings.file_format = "PNG"
    s.render.filepath = os.path.join(RENDERDIR, "poster.png")
    bpy.ops.render.render(write_still=True)


# ---------------------------------------------------------------- bake + export
def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def unwrap(objs):
    select(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.002, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_pass(objs, mats, img, kind):
    sc = bpy.context.scene
    restore = []
    for m in mats:
        nt = m.node_tree
        tgt = nt.nodes.get("BAKE_TARGET") or nt.nodes.new("ShaderNodeTexImage")
        tgt.name = "BAKE_TARGET"
        tgt.image = img
        nt.nodes.active = tgt
        if kind == "normal":
            continue
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        em = nt.nodes.new("ShaderNodeEmission")
        if kind == "ao":
            ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
            ao.only_local = True
            ao.samples = 24
            ao.inputs["Distance"].default_value = 0.02
            nt.links.new(ao.outputs["AO"], em.inputs["Color"])
        else:
            rr = next(n for n in nt.nodes if n.type == "REROUTE" and n.label == kind.upper())
            nt.links.new(rr.outputs[0], em.inputs["Color"])
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        restore.append((nt, em, bsdf, out))
    select(objs)
    sc.cycles.samples = 32 if kind == "ao" else (4 if kind == "normal" else 1)
    sc.render.bake.margin = 16
    sc.render.bake.use_clear = True
    if kind == "normal":
        bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", margin=16, use_clear=True)
    else:
        bpy.ops.object.bake(type="EMIT", margin=16, use_clear=True)
    for nt, em, bsdf, out in restore:
        nt.nodes.remove(em)
        for n in [n for n in nt.nodes if n.type == "AMBIENT_OCCLUSION"]:
            nt.nodes.remove(n)
        nt.links.new(bsdf.outputs[0], out.inputs["Surface"])


def new_image(name, size, data):
    img = bpy.data.images.new(name, size, size, alpha=False)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    return img


def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(-1, 4)


def save(img, path):
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()


def gltf_output_group():
    ng = bpy.data.node_groups.get("glTF Material Output")
    if not ng:
        ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        ng.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return ng


def bake_atlases(objs):
    os.makedirs(BAKEDIR, exist_ok=True)
    setup_cycles(1, (64, 64))
    for ob in objs.values():
        ob.hide_render = False
    result = {}
    for atlas, names in ATLAS.items():
        size = TEX[atlas]
        group = [objs[n] for n in names]
        unwrap(group)
        mats = list({m for o in group for m in o.data.materials})
        imgs = {}
        passes = [("base", False), ("rough", True), ("metal", True), ("ao", True), ("normal", True)]
        if atlas == "rotor":
            passes.append(("emask", True))
        for kind, data in passes:
            img = new_image(f"{atlas}_{kind}", size, data)
            bake_pass(group, mats, img, kind)
            imgs[kind] = img
            print("BAKED", atlas, kind)
        orm = new_image(f"{atlas}_orm", size, True)
        p = np.ones((size * size, 4), dtype=np.float32)
        p[:, 0] = pixels(imgs["ao"])[:, 0] * 0.8 + 0.2
        p[:, 1] = pixels(imgs["rough"])[:, 0]
        p[:, 2] = pixels(imgs["metal"])[:, 0]
        orm.pixels.foreach_set(p.ravel())
        files = {"base": imgs["base"], "orm": orm, "normal": imgs["normal"]}
        if "emask" in imgs:
            files["emissive"] = imgs["emask"]
        for k, img in files.items():
            save(img, os.path.join(BAKEDIR, f"{atlas}_{k}.png"))
        result[atlas] = files
    return result


def atlas_material(atlas, files):
    mat = bpy.data.materials.new(f"brake_{atlas}")
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])

    def tex(img):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        return t

    nt.links.new(tex(files["base"]).outputs[0], bsdf.inputs["Base Color"])
    orm = tex(files["orm"])
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(orm.outputs[0], sep.inputs[0])
    nt.links.new(sep.outputs[1], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs[2], bsdf.inputs["Metallic"])
    grp = nt.nodes.new("ShaderNodeGroup")
    grp.node_tree = gltf_output_group()
    nt.links.new(sep.outputs[0], grp.inputs["Occlusion"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tex(files["normal"]).outputs[0], nm.inputs["Color"])
    nt.links.new(nm.outputs[0], bsdf.inputs["Normal"])
    if "emissive" in files:
        nt.links.new(tex(files["emissive"]).outputs[0], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat


def export(objs, baked):
    for atlas, names in ATLAS.items():
        files = baked[atlas]
        mat = atlas_material(atlas, files)
        plain = atlas_material(f"{atlas}_plain", {k: v for k, v in files.items() if k != "emissive"}) if "emissive" in files else mat
        for n in names:
            me = objs[n].data
            me.materials.clear()
            me.materials.append(mat if n in EMISSIVE else plain)
            for p in me.polygons:
                p.material_index = 0
    for ob in objs.values():
        if "rest" in ob.data.attributes:
            ob.data.attributes.remove(ob.data.attributes["rest"])
        ob.location = Vector(ob["rest_location"])
        for k in list(ob.keys()):
            del ob[k]
    select(list(objs.values()))
    path = os.path.join(BAKEDIR, "brake_raw.glb")
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_image_format="AUTO", export_extras=False, export_attributes=False,
    )
    print("EXPORTED", path)


# ---------------------------------------------------------------- main
ARGS = parse_args()
RENDERDIR = os.path.join(RENDERBASE, ARGS.out) if ARGS.out else RENDERBASE


def main():
    stages = set(ARGS.stages.split(","))
    samples = 48 if ARGS.quick else ARGS.samples
    res = (960, 600) if ARGS.quick else (1600, 1000)
    objs = build_all()
    if "render" in stages:
        render_views(objs, ARGS.views.split(","), samples, res)
    if "poster" in stages:
        render_poster(objs, samples)
    if "bake" in stages or "export" in stages:
        baked = bake_atlases(objs)
        export(objs, baked)


main()

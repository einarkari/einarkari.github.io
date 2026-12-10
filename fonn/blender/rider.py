# Fönn rider kit, modelled in Blender: oversized parka, baggy pants with stacked cuffs, ski boots, gloves,
# helmet with vents, goggles, skis with sidewalls, snowboard, bindings, pole grips.
# Every piece is built in the same local space as the procedural part it replaces in js/skier.js,
# then given baked ambient occlusion (vertex colours) and exported as one GLB.
import sys, math
sys.path.insert(0, '/home/user/blend')
from common import *
import bpy

reset()
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/home/user/blend/out/rider.glb'
PI = math.pi
def gs(a, b, c=None, d=None):
    return math.exp(-(a * a) / (b * b)) if c is None else math.exp(-(a * a) / (c * c) - (b * b) / (d * d))

def crom(pts, t):
    """Catmull-Rom through pts (list of (r, y)) at t in [0,1]"""
    n = len(pts) - 1
    f = min(n - 1e-9, max(0.0, t * n)); i = int(f); u = f - i
    p0 = pts[max(0, i - 1)]; p1 = pts[i]; p2 = pts[min(n, i + 1)]; p3 = pts[min(n, i + 2)]
    return tuple(0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u ** 3) for k in range(2))

def lathe(name, pts, nu, nv, sx=1.0, sz=1.0, disp=None, caps=True):
    """revolve a (r, y) profile; disp(th, y, r) -> extra radius"""
    def fn(u, v):
        r, y = crom(pts, v)
        th = u * 2 * PI
        if disp:
            r = max(0.0005, r + disp(th, y, r))
        return (r * math.sin(th) * sx, y, r * math.cos(th) * sz)
    return surface(name, nu, nv, fn, cap0=caps, cap1=caps, uscale=2, vscale=2)

def angd(a, b):
    d = (a - b + PI) % (2 * PI) - PI
    return d

objs = []

# ------------------------------------------------------------------ parka body (jpart 1)
band_pts = [(0.0005, -0.135), (0.165, -0.142), (0.207, -0.13), (0.218, -0.104), (0.217, -0.06), (0.212, 0.02), (0.21, 0.1), (0.216, 0.19),
            (0.226, 0.28), (0.234, 0.37), (0.236, 0.44), (0.232, 0.5), (0.222, 0.548), (0.2, 0.588), (0.16, 0.622), (0.11, 0.642), (0.0005, 0.65)]
def torso_d(th, y, r):
    x, z = math.sin(th) * r, math.cos(th) * r
    hang = smooth(0.42, 0.05, y) * smooth(-0.14, -0.08, y)          # loose fabric hangs below the chest
    d = 0.0065 * math.sin(th * 7 + 1.7 * nz(x, y, z, 6)) * hang        # long drape folds
    d += 0.004 * nz(x, y * 2.2, z, 22) * (0.4 + hang)                  # small wrinkles everywhere
    d -= 0.008 * gs(y - 0.03, 0.05) * (0.6 + 0.4 * math.cos(th * 2))   # soft cinch at the waist
    d += 0.006 * gs(y + 0.118, 0.01)                                    # drawcord in the hem
    d -= 0.0028 * (gs(angd(th, PI / 2), 0.025) + gs(angd(th, -PI / 2), 0.025)) * smooth(0.6, 0.4, y)  # side seams
    d += 0.0045 * gs(angd(th, 0), 0.05) * smooth(0.62, 0.55, y) * smooth(-0.13, -0.1, y)               # zip placket
    d -= 0.0025 * gs(y - 0.455, 0.006) - 0.0025 * gs(y - 0.33, 0.006)                                   # band seams
    d -= 0.003 * gs(y - 0.5, 0.008) * gs(angd(th, PI), 0.9)                                              # back yoke
    return d
objs.append(lathe('bandTorso', band_pts, 56, 50, 1.16, 0.8, torso_d))

# tall collar (jpart 2): outer wall, rolled top, inner wall
col_pts = [(0.09, 0.0), (0.112, -0.03), (0.122, 0.02), (0.121, 0.08), (0.116, 0.14), (0.113, 0.178), (0.105, 0.193), (0.095, 0.188), (0.09, 0.1), (0.09, 0.0)]
def collar_d(th, y, r):
    x, z = math.sin(th) * r, math.cos(th) * r
    return 0.003 * math.sin(th * 9 + 2 * nz(x, y, z, 12)) * smooth(0.0, 0.12, y) + 0.0015 * nz(x, y, z, 40)
objs.append(lathe('collarTall', col_pts, 40, 22, 1.08, 1.04, collar_d, caps=False))

# ------------------------------------------------------------------ sleeves (y runs shoulder -> elbow, elbow -> wrist)
def sleeve(name, L, r0, r1, elbow_end, wrist=False):
    pts = [(0.0005, -r0 * 0.6), (r0 * 0.7, -r0 * 0.45)]
    for i in range(13):
        t = i / 12
        pts.append((lerp(r0, r1, t), t * L))
    pts += [(r1 * 0.72, L + r1 * 0.45), (0.0005, L + r1 * 0.6)]
    def d(th, y, r):
        x, z = math.sin(th) * r, math.cos(th) * r
        e = smooth(L - 0.13, L, y) if elbow_end == 1 else smooth(0.13, 0.0, y)
        dd = 0.0075 * math.sin(y * 2 * PI / 0.038 + 1.1 * math.sin(th) + 2.0 * nz(x, y, z, 9)) * e        # compression rings at the elbow
        dd += 0.004 * math.sin(th * 4 + y * 14 + 1.5 * nz(x, y, z, 7)) * (1 - e)                         # twisting drape
        dd += 0.0025 * nz(x, y, z, 30)
        if wrist:
            w = smooth(L - 0.09, L - 0.01, y)
            dd += 0.009 * w + 0.006 * math.sin(y * 2 * PI / 0.028 + 0.7 * math.cos(th)) * w         # sleeve bunched over the glove
        return dd
    return lathe(name, pts, 28, 30, 1, 1, d)
objs.append(sleeve('upperArmBand', 0.29, 0.08, 0.074, 1))
objs.append(sleeve('foreArmBand', 0.26, 0.074, 0.069, 0, wrist=True))

def shoulder_fn(u, v):
    th, ph = u * 2 * PI, v * PI
    r = 0.084 * (1 + 0.03 * nz(math.sin(th), math.cos(ph), math.cos(th), 3))
    r -= 0.0025 * gs(angd(th, PI / 2), 0.04) * gs(ph - PI / 2, 0.6)
    return (r * math.sin(ph) * math.sin(th), r * math.cos(ph) * 0.78 - 0.012, r * math.sin(ph) * math.cos(th) * 0.95)
objs.append(surface('shoulderBand', 22, 14, shoulder_fn, cap0=False, cap1=False))

# ------------------------------------------------------------------ baggy pants
def bag_pts(L, r0, r1, over):
    pts = [(0.0005, -over - r0 * 0.35), (r0 * 0.86, -over)]
    for i in range(17):
        t = i / 16
        pts.append((lerp(r0, r1, t), -over * 0.45 + t * (L + over * 0.9)))
    pts += [(r1 * 0.86, L + over), (0.0005, L + over + r1 * 0.35)]
    return pts
def thigh_d(th, y, r):
    x, z = math.sin(th) * r, math.cos(th) * r
    knee = smooth(0.32, 0.47, y)
    d = 0.007 * math.sin(th * 5 + 1.6 * nz(x, y, z, 5)) * (1 - knee) * smooth(-0.02, 0.12, y)     # loose vertical drape
    d += 0.008 * math.sin(y * 2 * PI / 0.05 + 1.3 * math.sin(th + 0.4) + 2 * nz(x, y, z, 8)) * knee  # creases behind the knee
    d += 0.003 * nz(x, y, z, 26)
    d -= 0.0025 * (gs(angd(th, PI / 2), 0.03) + gs(angd(th, -PI / 2), 0.03))                         # outseam / inseam
    d += 0.004 * gs(angd(th, 0), 0.07) * smooth(0.0, 0.1, y) * smooth(0.4, 0.3, y)                  # front crease
    d += 0.006 * gs(angd(th, PI / 2.6), 0.25) * gs(y - 0.2, 0.06)                                    # cargo pocket bulge
    return d
objs.append(lathe('thighBag', bag_pts(0.46, 0.114, 0.106, 0.05), 32, 34, 1, 1, thigh_d))
def shin_d(th, y, r):
    x, z = math.sin(th) * r, math.cos(th) * r
    stack = smooth(0.24, 0.43, y)
    d = 0.013 * stack * (0.5 + 0.5 * math.sin(y * 2 * PI / 0.048 + 1.2 * math.sin(th * 2) + 2.2 * nz(x, y, z, 6)))  # fabric stacking on the boot
    d += 0.0065 * math.sin(th * 4 + 1.5 * nz(x, y, z, 5)) * (1 - stack)
    d += 0.007 * math.sin(y * 2 * PI / 0.045 + math.cos(th)) * smooth(0.1, 0.0, y)                                  # knee creases
    d += 0.003 * nz(x, y, z, 26)
    return d
objs.append(lathe('shinBag', bag_pts(0.43, 0.098, 0.114, 0.045), 32, 40, 1, 1, shin_d))
cuff_pts = [(0.1, 0.17), (0.108, 0.11), (0.116, 0.04), (0.124, -0.03), (0.121, -0.044), (0.098, -0.03)]
def pcuff_d(th, y, r):
    x, z = math.sin(th) * r, math.cos(th) * r
    return 0.008 * math.sin(y * 2 * PI / 0.05 + 1.4 * math.sin(th * 2) + 2 * nz(x, y, z, 7)) * smooth(0.17, 0.05, y) + 0.003 * nz(x, y, z, 24) \
        + 0.006 * math.sin(th * 3 + 0.5) * smooth(0.0, -0.04, y)
objs.append(lathe('pantCuffBag', cuff_pts, 32, 12, 1, 1, pcuff_d, caps=False))

def pelvis_fn(u, v):
    th, ph = u * 2 * PI, v * PI
    x, y, z = math.sin(ph) * math.sin(th), math.cos(ph), math.sin(ph) * math.cos(th)
    r = 0.15 * (1 + 0.025 * nz(x, y, z, 4))
    r -= 0.004 * gs(angd(th, PI), 0.03) * smooth(0.3, 0.7, v)  # seat seam
    r += 0.006 * math.sin(th * 6 + 3 * y) * smooth(0.55, 0.9, v)  # folds at the crotch
    return (r * x * 1.22, r * y * 0.85, r * z * 0.95)
objs.append(surface('pelvis', 28, 16, pelvis_fn, cap0=False, cap1=False))

# ------------------------------------------------------------------ gloves (voxel-remeshed fist with gauntlet)
def tube_path(name, path, rad, nu=12):
    """a tube along a polyline path in three space"""
    from mathutils import Vector as V
    P = [V(p) for p in path]
    def fn(u, v):
        f = v * (len(P) - 1); i = min(len(P) - 2, int(f)); t = f - i
        c = P[i].lerp(P[i + 1], t)
        tg = (P[i + 1] - P[i]).normalized()
        a = tg.cross(V((0, 0, 1)) if abs(tg.z) < 0.9 else V((1, 0, 0))).normalized()
        b = tg.cross(a)
        th = u * 2 * PI
        rr = rad(v) if callable(rad) else rad
        q = c + (a * math.cos(th) + b * math.sin(th)) * rr
        return (q.x, q.y, q.z)
    return surface(name, nu, max(4, len(P) * 2), fn)

def glove(name, mirror):
    parts = []
    palm = surface(name + '_palm', 24, 16, lambda u, v: (
        0.03 * math.sin(u * 2 * PI) * (1 - 0.15 * v), 0.0 + v * 0.085, 0.048 * math.cos(u * 2 * PI) * (0.92 + 0.1 * math.sin(v * PI))))
    parts.append(palm)
    for k, z in enumerate((-0.034, -0.012, 0.011, 0.033)):
        L = 1 - 0.1 * abs(k - 1.5)
        path = []
        for i in range(9):
            a = i / 8 * PI * 1.15
            path.append((0.01 - 0.024 * L * (1 - math.cos(a)) + 0.012 * math.sin(a) * 0, 0.085 + 0.024 * L * math.sin(a), z))
        parts.append(tube_path(name + f'_f{k}', path, lambda v: 0.0125 * (1 - 0.12 * v), 12))
    thumb = [(-0.02, 0.025, 0.044), (-0.035, 0.05, 0.05), (-0.04, 0.072, 0.036), (-0.036, 0.085, 0.016)]
    parts.append(tube_path(name + '_th', thumb, 0.0135, 12))
    gaunt = surface(name + '_g', 28, 10, lambda u, v: (
        (0.05 + 0.008 * v) * math.sin(u * 2 * PI), -0.055 + v * 0.07, (0.058 + 0.006 * v) * math.cos(u * 2 * PI)))
    parts.append(gaunt)
    ob = join(parts, name)
    mod(ob, 'REMESH', mode='VOXEL', voxel_size=0.0032, adaptivity=0.0)
    mod(ob, 'SMOOTH', factor=0.6, iterations=4)
    apply_all(ob)
    # stitching seams and a knuckle panel: small grooves pressed into the surface
    me = ob.data
    for vtx in me.vertices:
        bx, by, bz = vtx.co  # blender coords: x, -z, y
        x, y, z = bx, bz, -by
        g = 0.0018 * gs(y - 0.0, 0.003) + 0.0012 * gs(x - 0.028, 0.003) * smooth(0.02, 0.05, y)
        vtx.co = vtx.co - vtx.normal * g
    mod(ob, 'DECIMATE', ratio=0.06)
    apply_all(ob)
    if mirror:
        ob.scale.x = -1
        bpy.context.view_layer.objects.active = ob
        with bpy.context.temp_override(active_object=ob, selected_editable_objects=[ob], object=ob):
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        fix_normals(ob)
    for p in ob.data.polygons: p.use_smooth = True
    return ob
objs.append(glove('gloveL', False))
objs.append(glove('gloveR', True))

# gauntlet cuff over the glove, in the jacket's second colour (replaces the plain cuff ring)
def cuff_fn(u, v):
    th = u * 2 * PI
    r = 0.052 + 0.004 * math.sin(v * PI) + 0.0025 * math.sin(th * 6 + v * 3)
    if 0.7 < v: r -= 0.004 * smooth(0.7, 1, v)
    return (r * math.sin(th), v * 0.07 - 0.005, r * math.cos(th) * 1.04)
objs.append(surface('cuff', 32, 10, cuff_fn))

# ------------------------------------------------------------------ ski boot (shell remeshed as one piece, dark sole and buckles)
def boot():
    parts = []
    # lower shell: superellipse sections along the foot
    def low(u, v):
        z = lerp(-0.13, 0.175, v)
        th = u * 2 * PI
        w = 0.058 * (1 - 0.35 * smooth(0.7, 1.0, v)) * (1 - 0.15 * smooth(0.25, 0.0, v))
        h = lerp(0.105, 0.055, smooth(0.35, 0.95, v)) * (1 - 0.3 * smooth(0.12, 0.0, v))
        c, s = math.cos(th), math.sin(th)
        ex = 0.55
        x = w * math.copysign(abs(s) ** ex, s)
        y = h * 0.5 + h * 0.5 * math.copysign(abs(c) ** ex, c)
        return (x, y + 0.02, z)
    parts.append(surface('b_low', 32, 28, low))
    # cuff: leans forward, wraps the shin
    def cuff(u, v):
        th = u * 2 * PI
        y = lerp(0.06, 0.225, v)
        lean = (y - 0.06) * 0.28
        return (0.064 * math.sin(th) * (1 + 0.05 * v), y, -0.015 + lean + 0.078 * math.cos(th))
    parts.append(surface('b_cuff', 32, 14, cuff))
    # tongue
    parts.append(surface('b_tongue', 16, 10, lambda u, v: (0.04 * math.sin(u * 2 * PI), lerp(0.08, 0.2, v), 0.05 + (lerp(0.08, 0.2, v) - 0.06) * 0.3 + 0.018 * math.cos(u * 2 * PI))))
    ob = join(parts, 'boot')
    mod(ob, 'REMESH', mode='VOXEL', voxel_size=0.004, adaptivity=0.0)
    mod(ob, 'SMOOTH', factor=0.5, iterations=3)
    mod(ob, 'DECIMATE', ratio=0.05)
    apply_all(ob)
    dark = []
    # sole with lugs
    def sole(u, v):
        z = lerp(-0.14, 0.185, v)
        th = u * 2 * PI
        w = 0.064 * (1 - 0.3 * smooth(0.75, 1.0, v)) * (1 - 0.12 * smooth(0.2, 0.0, v))
        c, s = math.cos(th), math.sin(th)
        return (w * math.copysign(abs(s) ** 0.4, s), 0.012 + 0.012 * math.copysign(abs(c) ** 0.4, c), z)
    dark.append(surface('b_sole', 24, 20, sole))
    # buckles: three over the instep and cuff, plus the power strap
    for i, (y, z, ang) in enumerate(((0.1, 0.05, 0.9), (0.14, 0.0, 0.5), (0.185, 0.0, 0.2))):
        bpy.ops.mesh.primitive_cube_add(size=1)
        b = bpy.context.active_object; b.name = f'b_buckle{i}'
        b.scale = (0.012, 0.03, 0.008)
        b.location = T((-0.072, y, z))
        b.rotation_euler = (ang * 0.3, 0, 0)
        mod(b, 'BEVEL', width=0.002, segments=2)
        apply_all(b)
        dark.append(b)
    strap = surface('b_strap', 32, 3, lambda u, v: (0.07 * math.sin(u * 2 * PI), 0.205 + v * 0.028, 0.035 + 0.083 * math.cos(u * 2 * PI)), cap0=False, cap1=False)
    dark.append(strap)
    d = join(dark, 'boot_dark')
    mats = [material('boot', (0.8, 0.82, 0.85, 1), 0.45), material('sole', (0.1, 0.1, 0.12, 1), 0.9)]
    ob.data.materials.append(mats[0]); d.data.materials.append(mats[1])
    for p in ob.data.polygons: p.use_smooth = True
    return join([ob, d], 'boot')
objs.append(boot())

# ------------------------------------------------------------------ helmet: shell with thickness, vents, rim
def helmet():
    def edge(th):
        f = smooth(1.3, 0.9, abs(angd(th, 0)))           # front: up at the brow for the goggles
        back = gs(angd(th, PI), 0.9)
        return lerp(0.63 * PI + 0.05 * back, 1.292, f)
    def fn(u, v):
        th = u * 2 * PI
        ph = max(0.0001, v * edge(th))
        r = 0.128
        x, y, z = r * math.sin(ph) * math.sin(th), r * math.cos(ph), r * math.sin(ph) * math.cos(th)
        # sculpted ridges either side of the centre line
        ridge = 0.0025 * (gs(angd(th, 0.35), 0.08) + gs(angd(th, -0.35), 0.08)) * smooth(0.2, 0.6, v) * smooth(1.0, 0.7, v)
        k = 1 + ridge / r
        return (x * k, (y * 1.02) * k + 0.02, (z * 1.12) * k - 0.005)
    sh = surface('helmet', 48, 18, fn, cap0=True, cap1=False)
    mod(sh, 'SOLIDIFY', thickness=0.011, offset=-1, use_rim=True)
    mod(sh, 'BEVEL', width=0.0025, segments=2, limit_method='ANGLE')
    apply_all(sh)
    # vents: slots pressed into the shell with booleans
    for i, (x, zc) in enumerate(((-0.045, 0.02), (0, 0.03), (0.045, 0.02), (-0.03, -0.06), (0.03, -0.06))):
        bpy.ops.mesh.primitive_cube_add(size=1)
        c = bpy.context.active_object
        c.scale = (0.011, 0.075 if i < 3 else 0.04, 0.03)
        c.location = T((x, 0.152, zc))
        c.rotation_euler = (0.25 if i < 3 else -0.5, 0, 0)
        m = mod(sh, 'BOOLEAN', operation='DIFFERENCE', object=c, solver='EXACT')
        apply_all(sh)
        bpy.data.objects.remove(c)
    for p in sh.data.polygons: p.use_smooth = True
    mod(sh, 'WEIGHTED_NORMAL', keep_sharp=True)
    apply_all(sh)
    # goggle clip at the back
    bpy.ops.mesh.primitive_cube_add(size=1)
    clip = bpy.context.active_object
    clip.scale = (0.03, 0.006, 0.02); clip.location = T((0, 0.02, -0.148))
    mod(clip, 'BEVEL', width=0.002, segments=2); apply_all(clip)
    return join([sh, clip], 'helmet')
objs.append(helmet())

# ------------------------------------------------------------------ goggles: frame band with nose cut, toric lens, strap
def nose(th):
    return 0.024 * gs(angd(th, 0), 0.22)
def gog_frame():
    def fn(u, v):
        th = -1.22 + u * 2.44
        ylo, yhi = -0.042 + nose(th), 0.042
        ends = smooth(1.22, 1.08, abs(th))
        mid = (ylo + yhi) / 2; half = (yhi - ylo) / 2 * (0.6 + 0.4 * ends)
        y = mid + (v * 2 - 1) * half
        r = 0.126 + 0.003 * math.cos((v * 2 - 1) * PI / 2)
        return (r * math.sin(th), y, r * math.cos(th) * 1.1)
    verts, faces = [], []
    nu, nv = 40, 6
    for j in range(nv + 1):
        for i in range(nu + 1):
            verts.append(fn(i / nu, j / nv))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append((a, a + 1, a + nu + 2, a + nu + 1))
    ob = mesh_from('gogFrame', verts, faces)
    # cut the lens window: drop the faces in the middle so the lens shows, keep a frame border
    import bmesh as B
    bm = B.new(); bm.from_mesh(ob.data)
    kill = []
    for f in bm.faces:
        c = f.calc_center_median()
        x, y, z = c.x, c.z, -c.y
        th = math.atan2(x, z / 1.1)
        if abs(th) < 1.08 and -0.03 + nose(th) < y < 0.03:
            kill.append(f)
    B.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(ob.data); bm.free()
    mod(ob, 'SOLIDIFY', thickness=0.009, offset=0)
    mod(ob, 'SUBSURF', levels=1)
    apply_all(ob)
    for p in ob.data.polygons: p.use_smooth = True
    return ob
objs.append(gog_frame())
def lens_fn(u, v):
    th = -1.12 + u * 2.24
    ylo = -0.035 + nose(th) * 0.95
    y = lerp(ylo, 0.035, v)
    r = 0.131 + 0.004 * math.cos(y / 0.035 * PI / 2)  # curved top to bottom as well (toric)
    return (r * math.sin(th), y, r * math.cos(th) * 1.12)
lv, lf, nu, nv = [], [], 32, 6
for j in range(nv + 1):
    for i in range(nu + 1):
        lv.append(lens_fn(i / nu, j / nv))
for j in range(nv):
    for i in range(nu):
        a = j * (nu + 1) + i
        lf.append((a, a + nu + 1, a + nu + 2, a + 1))
objs.append(mesh_from('gogLens', lv, lf))
strap = surface('strap', 40, 2, lambda u, v: ((0.131 + 0.001 * math.sin(v * PI)) * math.sin(u * 2 * PI), -0.017 + v * 0.034, (0.131 + 0.001 * math.sin(v * PI)) * math.cos(u * 2 * PI) * 1.1), cap0=False, cap1=False)
mod(strap, 'SOLIDIFY', thickness=0.003, offset=1); apply_all(strap)
objs.append(strap)

# ------------------------------------------------------------------ skis and board: real sidecut, sidewalls, thickness, steel edges
def plank(name, L, waist, tipW, rise, thick):
    N = 96
    half = L / 2
    secs = []
    for i in range(N + 1):
        z = -half + L * i / N
        a = abs(z) / half
        w = waist + (tipW - waist) * a * a
        cap = half - 0.13 * (L / 1.78)
        if abs(z) > cap:
            q = (abs(z) - cap) / (half - cap); w *= math.sqrt(max(0.02, 1 - q * q))
        r = max(0, (abs(z) - (half - 0.32 * L / 1.78)) / (0.32 * L / 1.78))
        y = rise * r * r
        t = thick * (0.45 + 0.55 * (1 - a ** 2.2))
        secs.append((z, w, y, t, (z + half) / L))
    verts, faces, uvs, fm = [], [], [], []
    # per section: 0 base L, 1 base R, 2 edge R top, 3 side top R, 4 top crown, 5 side top L, 6 edge L top
    for (z, w, y, t, vv) in secs:
        e = 0.0018
        verts += [(w / 2, y, z), (-w / 2, y, z), (-w / 2, y + e, z), (-w / 2 + t * 0.35, y + t, z), (0, y + t + 0.0015, z), (w / 2 - t * 0.35, y + t, z), (w / 2, y + e, z)]
    K = 7
    for i in range(N):
        a, b = i * K, (i + 1) * K
        v0, v1 = secs[i][4], secs[i + 1][4]
        ring = [(0, 1, 1, (0, 1)), (1, 2, 1, (0, 1)), (2, 3, 1, (0, 1)), (3, 4, 0, (0.0, 0.5)), (4, 5, 0, (0.5, 1.0)), (5, 6, 1, (0, 1)), (6, 0, 1, (0, 1))]
        for (p, q, m, (u0, u1)) in ring:
            faces.append((a + p, b + p, b + q, a + q))
            # top: u runs across (0 at +x side... matches the canvas skin), base: flat
            if m == 0:
                uvs.append(((1 - u0, v0), (1 - u0, v1), (1 - u1, v1), (1 - u1, v0)))
            else:
                uvs.append(((0, v0), (0, v1), (1, v1), (1, v0)))
            fm.append(m)
    ob = mesh_from(name, verts, faces, uvs, mats=[material(name + '_top', rough=0.3), material(name + '_base', (0.08, 0.08, 0.09, 1), 0.5)], face_mat=fm)
    # sharp edges stay sharp: flat shading on base / sidewalls, smooth on the crowned top
    for p in ob.data.polygons:
        p.use_smooth = p.material_index == 0
    return ob
objs.append(plank('ski', 1.78, 0.1, 0.13, 0.075, 0.019))
objs.append(plank('board', 1.52, 0.245, 0.29, 0.05, 0.013))

def box(name, size, loc, rot=(0, 0, 0), bevel=0.003):
    bpy.ops.mesh.primitive_cube_add(size=1)
    b = bpy.context.active_object; b.name = name
    b.scale = (size[0], size[2], size[1])
    b.location = T(loc)
    b.rotation_euler = (rot[0], rot[2], rot[1])
    if bevel: mod(b, 'BEVEL', width=bevel, segments=2)
    apply_all(b)
    return b

def binding():
    p = [box('bd_plate', (0.07, 0.012, 0.36), (0, 0.022, 0)),
         box('bd_toe', (0.072, 0.045, 0.06), (0, 0.045, 0.2), bevel=0.008),
         box('bd_toecup', (0.08, 0.012, 0.03), (0, 0.07, 0.175)),
         box('bd_heel', (0.07, 0.062, 0.085), (0, 0.05, -0.19), bevel=0.01),
         box('bd_lever', (0.04, 0.012, 0.09), (0, 0.085, -0.22), rot=(0.35, 0, 0)),
         box('bd_brakeL', (0.008, 0.008, 0.1), (0.045, 0.02, -0.13), rot=(0.4, 0, 0)),
         box('bd_brakeR', (0.008, 0.008, 0.1), (-0.045, 0.02, -0.13), rot=(0.4, 0, 0))]
    return join(p, 'binding')
objs.append(binding())

def binding_b():
    p = [box('bb_base', (0.21, 0.012, 0.12), (0, 0.022, 0), bevel=0.004),
         box('bb_high', (0.012, 0.15, 0.11), (0.11, 0.1, 0), rot=(0, 0, 0.22), bevel=0.004)]
    # straps arc over the boot
    for nm, xc, hgt in (('ank', 0.03, 0.1), ('toe', -0.075, 0.065)):
        s = surface('bb_' + nm, 6, 18, lambda u, v, xc=xc, hgt=hgt: (
            xc + 0.022 * math.sin(u * 2 * PI), 0.03 + hgt * math.sin(v * PI) + 0.004 * math.cos(u * 2 * PI), -0.062 + 0.124 * v), cap0=False, cap1=False)
        p.append(s)
    return join(p, 'bindingB')
objs.append(binding_b())

# pole grip with finger grooves and a top knob, and a basket with spokes
def grip_fn(u, v):
    th = u * 2 * PI
    y = lerp(-0.11, 0.035, v)
    r = 0.0155 + 0.0018 * math.sin((y + 0.11) * 2 * PI / 0.024) * smooth(-0.09, -0.04, y) * smooth(0.0, -0.02, y)
    r += 0.006 * smooth(0.0, 0.03, y) * smooth(0.035, 0.025, y)
    return (r * math.sin(th), y, r * math.cos(th) * 1.15)
objs.append(surface('grip', 20, 24, grip_fn))
def basket():
    ring = surface('bk_ring', 28, 6, lambda u, v: ((0.043 + 0.004 * math.cos(v * 2 * PI)) * math.sin(u * 2 * PI), -1.02 + 0.004 * math.sin(v * 2 * PI), (0.043 + 0.004 * math.cos(v * 2 * PI)) * math.cos(u * 2 * PI)), cap0=False, cap1=False)
    hub = surface('bk_hub', 16, 4, lambda u, v: ((0.014 - 0.006 * v) * math.sin(u * 2 * PI), -1.03 + 0.03 * v, (0.014 - 0.006 * v) * math.cos(u * 2 * PI)))
    sp = [box(f'bk_s{i}', (0.004, 0.003, 0.04), (math.sin(i * PI / 2) * 0.025, -1.02, math.cos(i * PI / 2) * 0.025), rot=(0, i * PI / 2, 0), bevel=0) for i in range(4)]
    return join([ring, hub] + sp, 'basket')
objs.append(basket())


# ------------------------------------------------------------------ head: a sculpted face with a real nose (bridge, tip, wings, nostrils)
def smax(a, b, k):
    h = max(0.0, min(1.0, 0.5 + 0.5 * (b - a) / k))
    return lerp(a, b, h) + k * h * (1 - h)
def smin(a, b, k):
    return -smax(-a, -b, k)
def nose_z(x, y):
    """the front of the nose as a height field: None where there is no nose"""
    if y > 0.036 or y < -0.04: return None
    t = (0.036 - y) / 0.066                       # 0 at the bridge top, 1 under the tip
    zc = 0.0905 + 0.026 * smooth(0.0, 0.85, t) ** 1.1 - 0.02 * smooth(0.86, 1.0, t)   # profile: slopes out to the tip, tucks under
    w = 0.0065 + 0.007 * smooth(0.3, 0.9, t) + 0.003 * gs(t - 0.88, 0.07)               # narrow bridge, wider tip
    u = x / w
    if abs(u) > 1.6: return None
    z = zc - 0.006 * u * u - 0.002 * gs(u, 0.35) * 0 
    return z
def head_fn(u, v):
    th, ph = u * 2 * PI, v * PI
    dx, dy, dz = math.sin(ph) * math.sin(th), math.cos(ph), math.sin(ph) * math.cos(th)
    x, y, z = dx * 0.1 * 0.92, dy * 0.1 * 1.08, dz * 0.1
    front = max(0.0, dz) ** 1.5
    low = max(0.0, -dy)
    # skull and jaw: narrower, squarer lower face, flatter sides, chin forward
    x *= 1 - 0.13 * low
    z *= 1 - 0.1 * low * (1 - front)
    ax = abs(x)
    z += 0.012 * gs(x, y + 0.085, 0.024, 0.016) * front                                     # chin
    z += 0.007 * gs(ax - 0.044, y + 0.012, 0.02, 0.016) * front                              # cheekbones
    z += 0.006 * gs(ax - 0.03, y - 0.045, 0.024, 0.008) * front                              # brow ridge
    z -= 0.007 * gs(ax - 0.03, y - 0.018, 0.015, 0.011) * front                              # eye sockets
    z -= 0.003 * gs(x, y - 0.03, 0.006, 0.01) * front                                         # dip between the brows
    z += 0.0085 * gs(ax - 0.0292, y - 0.0285, 0.0125, 0.0042) * front                          # upper eyelids over the eyeballs
    z += 0.0045 * gs(ax - 0.0292, y - 0.0085, 0.0115, 0.0028) * front                          # lower lids
    # lips: upper lip with a philtrum, fuller lower lip, mouth line, corners tucked in
    z += 0.006 * gs(x, y + 0.052, 0.019, 0.0045) * front * (1 - 0.35 * gs(x, y + 0.046, 0.003, 0.004))
    z += 0.0065 * gs(x, y + 0.063, 0.017, 0.005) * front
    z -= 0.0035 * gs(x, y + 0.0575, 0.02, 0.0012) * front
    z -= 0.004 * gs(ax - 0.024, y + 0.058, 0.004, 0.006) * front
    z -= 0.004 * gs(x, y + 0.073, 0.018, 0.004) * front                                      # under the lower lip
    z += 0.0025 * gs(x, y + 0.042, 0.004, 0.005) * front                                     # philtrum ridges (soft)
    # nose: blended onto the face with a smooth max so it grows out of it
    if dz > 0.3:
        nzv = nose_z(x, y)
        if nzv is not None:
            z = smax(z, nzv, 0.006)
        # nostril wings and the nostrils
        for sx in (-1, 1):
            z = smax(z, 0.0965 + 0.008 * gs(x - sx * 0.0125, y + 0.027, 0.006, 0.0055) - 0.03 * (1 - gs(x - sx * 0.0125, y + 0.027, 0.006, 0.0055)), 0.004)
        z -= 0.0035 * (gs(x - 0.0068, y + 0.0335, 0.0028, 0.0018) + gs(x + 0.0068, y + 0.0335, 0.0028, 0.0018))
    # ears
    ear = gs(ax - 0.09, y + 0.005, 0.012, 0.026) * (1 - front)
    x += math.copysign(0.013 * ear, x)
    return (x, y, z)
hd = surface('head', 80, 60, head_fn, cap0=False, cap1=False)
hd.data.materials.append(material('skin', (0.8, 0.6, 0.5, 1), 0.55))
objs.append(hd)
def skin_col(x, y, z):
    front = max(0.0, z / 0.1) ** 1.5
    ax = abs(x)
    cheek = gs(ax - 0.045, y + 0.02, 0.024, 0.02) * front + 0.7 * gs(x, y + 0.02, 0.012, 0.014) * front * (1 if z > 0.1 else 0)
    lip = (gs(x, y + 0.052, 0.018, 0.0045) + gs(x, y + 0.063, 0.016, 0.005)) * front
    nostril = (gs(x - 0.0068, y + 0.0335, 0.003, 0.002) + gs(x + 0.0068, y + 0.0335, 0.003, 0.002)) * front
    brow = gs(ax - 0.031 + (y - 0.046) * 0.25, y - 0.047, 0.016, 0.0032) * front
    stubble = smooth(-0.048, -0.075, y) * front * (1 - min(1, lip * 1.5))
    lid = gs(ax - 0.03, y - 0.026, 0.016, 0.005) * front
    r = 1 - 0.03 * cheek - 0.2 * lip - 0.6 * nostril - 0.72 * brow - 0.1 * stubble - 0.1 * lid
    g = 1 - 0.17 * cheek - 0.42 * lip - 0.65 * nostril - 0.76 * brow - 0.1 * stubble - 0.14 * lid
    b = 1 - 0.15 * cheek - 0.36 * lip - 0.65 * nostril - 0.78 * brow - 0.08 * stubble - 0.13 * lid
    return (max(0, r), max(0, g), max(0, b))

# ------------------------------------------------------------------ bake AO and export
bake_ao([o for o in objs if o.name not in ('gogLens',)], samples=32, dist=0.12)
# the face: painted skin (flushed cheeks, lips, brows, nostrils) times the baked occlusion
me = hd.data; ca = me.color_attributes['Col']
for poly in me.polygons:
    for li in poly.loop_indices:
        co = me.vertices[me.loops[li].vertex_index].co
        c = skin_col(co.x, co.z, -co.y)
        ao = ca.data[li].color
        ca.data[li].color = (c[0] * (0.35 + 0.65 * ao[0]), c[1] * (0.35 + 0.65 * ao[1]), c[2] * (0.35 + 0.65 * ao[2]), 1)
import os; os.makedirs(os.path.dirname(OUT), exist_ok=True)
for o in objs:
    print(o.name, len(o.data.polygons))
export_glb(OUT, objs)
print('wrote', OUT)

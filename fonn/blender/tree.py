# Fönn snowy conifers, built in Blender.
# 1) Model two spruce branches needle by needle with snow clumps (metaballs) and render them top-down in Cycles
#    under a white sky (albedo with baked occlusion, transparent background) into a branch atlas.
# 2) Build the near-distance spruce and fir from whorls of folded branch cards plus a tapered trunk,
#    matching the outline of the procedural far trees in js/world.js, and export both in one GLB.
import sys, math, random, os
sys.path.insert(0, '/home/user/blend')
from common import *
import bpy, numpy as np

OUTDIR = '/home/user/blend/out'
os.makedirs(OUTDIR, exist_ok=True)
PI = math.pi

# ------------------------------------------------------------------ 1. branch atlas
def branch_scene(seed, snow_amt):
    reset()
    R = random.Random(seed)
    verts, faces, cols = [], [], []
    def needle(p, d, L, col):
        # a needle: two crossed thin triangles from p along d
        d = Vector(d).normalized()
        a = d.cross(Vector((0, 0, 1)))
        if a.length < 1e-4: a = Vector((1, 0, 0))
        a.normalize(); b = d.cross(a)
        for side in (a, b):
            i = len(verts)
            verts.extend([p + side * 0.0035, p - side * 0.0035, p + d * L])
            faces.append((i, i + 1, i + 2))
            cols.extend([col * 0.55, col * 0.55, col])
    twigs = []  # (start, end, radius)
    # main stem with a gentle curve, side twigs alternating, shortening to the tip
    pts = [Vector((x, 0.04 * math.sin(x * 1.7 + seed), 0)) for x in np.linspace(0, 2.0, 30)]
    for i in range(len(pts) - 1):
        twigs.append((pts[i], pts[i + 1], 0.016 * (1 - i / 32) + 0.004))
    x = 0.12; side = 1
    while x < 1.88:
        base = Vector((x, 0.04 * math.sin(x * 1.7 + seed), 0))
        L = (0.42 * (1 - x / 2.15) + 0.1) * (0.8 + 0.4 * R.random())
        ang = side * (0.62 + 0.25 * R.random())
        d = Vector((math.cos(ang), math.sin(ang), 0))
        n = 8
        p = base
        for k in range(n):
            dd = d.copy(); dd.rotate(__import__('mathutils').Euler((0, 0, -side * 0.06 * k)))
            q = p + dd * (L / n)
            twigs.append((p, q, 0.006 * (1 - k / n) + 0.002))
            # tertiary twigs
            if k in (2, 4) and L > 0.25:
                for s2 in (1, -1):
                    a2 = ang + s2 * 0.8
                    d2 = Vector((math.cos(a2), math.sin(a2), 0))
                    p2 = q
                    for j in range(4):
                        q2 = p2 + d2 * (L * 0.32 / 4)
                        twigs.append((p2, q2, 0.002))
                        p2 = q2
            p = q
        x += 0.09 + 0.05 * R.random(); side = -side
    # needles all round each twig, swept forward, fewer on the underside of the card
    for (a, b, r) in twigs:
        seg = b - a; L = seg.length; d = seg.normalized()
        steps = max(1, int(L / 0.011))
        for s in range(steps):
            p = a + seg * ((s + R.random()) / steps)
            for k in range(7):
                th = k / 7 * 2 * PI + R.random() * 0.6
                up = Vector((0, 0, 1)); side_v = d.cross(up).normalized()
                radial = side_v * math.cos(th) + up * math.sin(th) * 0.7
                nd = (radial * 0.85 + d * 0.65).normalized()
                g = 0.75 + 0.5 * R.random()
                tipc = Vector((0.05, 0.16, 0.08)) * g if R.random() > 0.15 else Vector((0.09, 0.24, 0.11)) * g
                needle(p + radial * r, nd, 0.05 + 0.025 * R.random(), tipc)
    me = bpy.data.meshes.new('needles')
    me.from_pydata([tuple(v) for v in verts], [], faces)
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i, c in enumerate(cols):
        ca.data[i].color = (c.x, c.y, c.z, 1)
    ob = bpy.data.objects.new('needles', me); bpy.context.scene.collection.objects.link(ob)
    mn = bpy.data.materials.new('needle'); mn.use_nodes = True
    nt = mn.node_tree; bs = nt.nodes['Principled BSDF']
    at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'Col'
    nt.links.new(at.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = 0.7
    me.materials.append(mn)
    # twigs as cylinders
    tv, tf = [], []
    for (a, b, r) in twigs:
        d = (b - a).normalized(); u = d.cross(Vector((0, 0, 1))).normalized(); w = d.cross(u)
        i0 = len(tv)
        for e in (a, b):
            for k in range(5):
                th = k / 5 * 2 * PI
                tv.append(tuple(e + (u * math.cos(th) + w * math.sin(th)) * r))
        for k in range(5):
            tf.append((i0 + k, i0 + (k + 1) % 5, i0 + 5 + (k + 1) % 5, i0 + 5 + k))
    tm = bpy.data.meshes.new('twigs'); tm.from_pydata(tv, [], tf)
    to = bpy.data.objects.new('twigs', tm); bpy.context.scene.collection.objects.link(to)
    tm.materials.append(material('bark', (0.16, 0.09, 0.05, 1), 0.8))
    # snow: metaball clumps lying along the top of the stem and twigs
    if snow_amt > 0:
        mb = bpy.data.metaballs.new('snow'); mb.resolution = 0.012; mb.render_resolution = 0.01; mb.threshold = 0.6
        so = bpy.data.objects.new('snow', mb); bpy.context.scene.collection.objects.link(so)
        for (a, b, r) in twigs[::2]:
            if R.random() > snow_amt: continue
            c = (a + b) / 2
            e = mb.elements.new(); e.type = 'ELLIPSOID'
            e.co = (c.x, c.y, c.z + 0.015); e.radius = 0.03 + 0.025 * R.random()
            d = (b - a); e.rotation = __import__('mathutils').Euler((0, 0, math.atan2(d.y, d.x))).to_quaternion()
            e.size_x, e.size_y, e.size_z = 1.6, 0.7, 0.4
        ms = bpy.data.materials.new('snowm'); ms.use_nodes = True
        b2 = ms.node_tree.nodes['Principled BSDF']
        b2.inputs['Base Color'].default_value = (0.86, 0.9, 0.96, 1)
        b2.inputs['Roughness'].default_value = 0.6
        mb.materials.append(ms)
    # render top-down, white sky, transparent film
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.device = 'CPU'
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x, sc.render.resolution_y = 1024, 448
    w = bpy.data.worlds.new('w'); w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (1, 1, 1, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.75
    sc.world = w
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 2.04
    co = bpy.data.objects.new('cam', cam); co.location = (1.0, 0, 4); sc.collection.objects.link(co); sc.camera = co
    # a soft sun from above so needles on top read lighter than the shaded ones under the snow
    sun = bpy.data.lights.new('s', 'SUN'); sun.energy = 2.2; so2 = bpy.data.objects.new('sun', sun); so2.rotation_euler = (0.7, 0.35, 0); sc.collection.objects.link(so2)
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    path = f'{OUTDIR}/branch_{seed}.png'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path

if '--trees-only' not in sys.argv:
    A = branch_scene(3, 0.6)
    B = branch_scene(8, 0.22)
    from PIL import Image, ImageFilter
    atlas = Image.new('RGBA', (1024, 1024), (40, 60, 45, 0))
    atlas.paste(Image.open(A), (0, 0)); atlas.paste(Image.open(B), (0, 448))
    bark = Image.open('/home/user/blend/tex/bark.jpg').convert('RGBA').resize((128, 128))
    for x in range(0, 1024, 128): atlas.paste(bark, (x, 896))
    # bleed the leaf colour into the transparent pixels so mipmaps don't go dark at the edges
    a = np.asarray(atlas).astype(np.float32)
    rgb, al = a[..., :3], a[..., 3:] / 255
    wsum = np.asarray(Image.fromarray((al[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(8))).astype(np.float32)[..., None] / 255
    pre = np.asarray(Image.fromarray((rgb * al).astype(np.uint8)).filter(ImageFilter.GaussianBlur(8))).astype(np.float32)
    rgb2 = np.where(al > 0.02, rgb, np.clip(pre / np.maximum(wsum, 0.02), 0, 255))
    out = np.concatenate([rgb2, a[..., 3:]], -1).astype(np.uint8)
    out[896:, :, 3] = 255
    Image.fromarray(out, 'RGBA').save(f'{OUTDIR}/tree_atlas.png')

# ------------------------------------------------------------------ 2. tree meshes (three space)
def tree(name, fir):
    R = random.Random(97 + fir * 31)
    V, F, UV = [], [], []
    def quad(a, b, c, d, ua, ub, uc, ud):
        i = len(V); V.extend([a, b, c, d]); F.append((i, i + 1, i + 2, i + 3)); UV.append((ua, ub, uc, ud))
    top, base = (8.4, 1.0) if fir else (9.8, 1.25)
    # trunk, UVs in the bark strip at the bottom of the atlas
    seg, rows = 7, 4
    tv0 = len(V)
    for j in range(rows):
        y0, y1 = (top - 0.6) * j / rows, (top - 0.6) * (j + 1) / rows
        r0, r1 = lerp(0.22, 0.06, j / rows), lerp(0.22, 0.06, (j + 1) / rows)
        for k in range(seg):
            t0, t1 = k / seg * 2 * PI, (k + 1) / seg * 2 * PI
            P = lambda r, t, y: (r * math.sin(t), y, r * math.cos(t))
            quad(P(r0, t0, y0), P(r0, t1, y0), P(r1, t1, y1), P(r1, t0, y1),
                 (k / seg, 0.0), ((k + 1) / seg, 0.0), ((k + 1) / seg, 0.12), (k / seg, 0.12))
    layers = 10 if fir else 12
    nb = 11 if fir else 10
    spacing = (top - base) / (layers + 0.8)
    NL = (layers + 3) * 2
    for i in range(NL):
        yb = base + i * (top - base - 0.3) / NL
        tt = (yb - base) / (top - base)
        rOut = 0.3 + (2.75 if fir else 2.45) * (1 - tt) ** (0.85 if fir else 1.05) * ((1 - 0.15 * tt * tt) if fir else 1)
        n = max(4, int(nb * (1 - 0.45 * tt) * 0.8))
        rot = R.random() * 2 * PI
        for b in range(n):
            ang = rot + b / n * 2 * PI + R.uniform(-0.15, 0.15)
            L = rOut * R.uniform(0.85, 1.12)
            W = L * 0.62
            droop = (0.5 if fir else 0.38) * L
            rise = (0.04 if fir else 0.16) * L
            var = 0 if (R.random() < 0.6 - 0.3 * tt) else 1  # heavier snow on the lower, flatter branches
            v0, v1 = (1 - 440 / 1024, 1 - 8 / 1024) if var == 0 else (1 - 884 / 1024, 1 - 456 / 1024)
            # long axis: out from the trunk, curving down at the tip; the card folds up along its middle (a shallow V)
            dx, dz = math.sin(ang), math.cos(ang)
            sx, sz = math.cos(ang), -math.sin(ang)
            S = 3
            pts = []
            for s in range(S + 1):
                f = s / S
                r = 0.12 + L * f
                y = yb + rise * f - droop * f * f
                pts.append((r, y, f))
            for s in range(S):
                (ra, ya, fa), (rb, yb2, fb) = pts[s], pts[s + 1]
                wa, wb = W * (0.35 + 0.65 * math.sin(min(1, fa * 1.6 + 0.2) * PI / 2)), W * (0.35 + 0.65 * math.sin(min(1, fb * 1.6 + 0.2) * PI / 2))
                fold = 0.18
                C = lambda r, y: (dx * r, y, dz * r)
                E = lambda r, y, w, sgn: (dx * r + sx * w * 0.5 * sgn, y - abs(w) * fold * 0.5, dz * r + sz * w * 0.5 * sgn)
                vm = (v0 + v1) / 2
                # left half and right half of the card
                quad(E(ra, ya, wa, 1), E(rb, yb2, wb, 1), C(rb, yb2), C(ra, ya), (fa, v1), (fb, v1), (fb, vm), (fa, vm))
                quad(C(ra, ya), C(rb, yb2), E(rb, yb2, wb, -1), E(ra, ya, wa, -1), (fa, vm), (fb, vm), (fb, v0), (fa, v0))
                # a second, narrower card rolled steeply about the branch: side twigs hanging down give the branch depth
                roll = 1.05 * (1 if b % 2 else -1)
                cr, srl = math.cos(roll), math.sin(roll)
                K = lambda r, y, w, sgn: (dx * r + sx * w * 0.5 * sgn * cr, y - w * 0.5 * sgn * srl - 0.04, dz * r + sz * w * 0.5 * sgn * cr)
                wa2, wb2 = wa * 0.7, wb * 0.7
                quad(K(ra, ya, wa2, 1), K(rb, yb2, wb2, 1), K(rb, yb2, wb2, -1), K(ra, ya, wa2, -1), (fa, v1), (fb, v1), (fb, v0), (fa, v0))
    # leader at the top: two crossed upright cards
    for a in (0, PI / 2):
        dx, dz = math.cos(a) * 0.3, math.sin(a) * 0.3
        quad((-dx, top - 1.0, -dz), (dx, top - 1.0, dz), (dx, top + 0.7, dz), (-dx, top + 0.7, -dz), (0, 0.55), (0, 0.95), (1, 0.95), (1, 0.55))
    ob = mesh_from(name, V, F, UV)
    return ob

objs = [tree('spruce', 0), tree('fir', 1)]
for o in objs:
    print(o.name, len(o.data.polygons))
export_glb(f'{OUTDIR}/trees.glb', objs)
print('done')

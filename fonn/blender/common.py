# Shared helpers for building Fönn assets in Blender (bpy as a module, headless).
# Geometry is written in three.js space (x left, y up, z forward) and converted to Blender space (z up),
# so the glTF exporter (+Y up) hands three.js back the same coordinates.
import bpy, bmesh, math
from mathutils import Vector, noise

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def T(p):  # three -> blender
    return (p[0], -p[2], p[1])

def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

def lerp(a, b, t):
    return a + (b - a) * t

def nz(x, y, z, s=1.0):
    return noise.noise(Vector((x * s, y * s, z * s)))

def mesh_from(name, verts, faces, uvs=None, smooth_shade=True, mats=None, face_mat=None):
    """verts in three space; uvs: list per face of per-corner (u,v); face_mat: material index per face"""
    me = bpy.data.meshes.new(name)
    me.from_pydata([T(v) for v in verts], [], faces)
    me.update()
    if uvs is not None:
        uvl = me.uv_layers.new(name='UVMap')
        for poly, fu in zip(me.polygons, uvs):
            for li, uv in zip(poly.loop_indices, fu):
                uvl.data[li].uv = uv
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if mats:
        for m in mats:
            ob.data.materials.append(m)
        if face_mat:
            for poly, mi in zip(me.polygons, face_mat):
                poly.material_index = mi
    for p in me.polygons:
        p.use_smooth = smooth_shade
    return ob

def surface(name, nu, nv, fn, cap0=True, cap1=True, uscale=1.0, vscale=1.0, **kw):
    """a closed-around tube: fn(u in [0,1), v in [0,1]) -> three-space point.
    Rows v=0..nv, columns u=0..nu-1 wrap around. Caps are fans to the ring centres."""
    verts, faces, uvs = [], [], []
    for j in range(nv + 1):
        for i in range(nu):
            verts.append(fn(i / nu, j / nv))
    idx = lambda i, j: j * nu + (i % nu)
    for j in range(nv):
        for i in range(nu):
            faces.append((idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)))
            u0, u1 = i / nu * uscale, (i + 1) / nu * uscale
            v0, v1 = j / nv * vscale, (j + 1) / nv * vscale
            uvs.append(((u0, v0), (u1, v0), (u1, v1), (u0, v1)))
    for cap, j, flip in ((cap0, 0, True), (cap1, nv, False)):
        if not cap:
            continue
        ring = [verts[idx(i, j)] for i in range(nu)]
        c = [sum(p[k] for p in ring) / nu for k in range(3)]
        ci = len(verts)
        verts.append(tuple(c))
        for i in range(nu):
            f = (idx(i, j), idx(i + 1, j), ci)
            faces.append(tuple(reversed(f)) if flip else f)
            uvs.append(((i / nu * uscale, j / nv * vscale),) * 3)
    ob = mesh_from(name, verts, faces, uvs, **kw)
    fix_normals(ob)
    return ob

def fix_normals(ob):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data); bm.free()

def mod(ob, kind, **kw):
    m = ob.modifiers.new(kind.lower(), kind)
    for k, v in kw.items():
        setattr(m, k, v)
    return m

def apply_all(ob):
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers):
        with bpy.context.temp_override(object=ob, active_object=ob):
            bpy.ops.object.modifier_apply(modifier=m.name)

def join(obs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    with bpy.context.temp_override(active_object=obs[0], selected_editable_objects=obs, selected_objects=obs):
        bpy.ops.object.join()
    obs[0].name = name; obs[0].data.name = name
    return obs[0]

def material(name, color=(0.8, 0.8, 0.8, 1), rough=0.6, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = color
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m

def bake_ao(obs, samples=48, dist=0.25):
    """bake ambient occlusion into a 'Col' colour attribute on each object (Cycles, CPU)"""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.world = sc.world or bpy.data.worlds.new('w')
    sc.world.light_settings.distance = dist
    for ob in obs:
        if not ob.data.materials:
            ob.data.materials.append(material(ob.name + '_m'))
        ob.data.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
        ob.data.color_attributes.active_color_name = 'Col'
    every = list(bpy.context.scene.objects)
    for ob in obs:
        for o in every: o.hide_render = o is not ob   # bake each piece on its own: they all sit at the origin
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        with bpy.context.temp_override(active_object=ob, selected_objects=[ob], object=ob):
            bpy.ops.object.bake(type='AO', target='VERTEX_COLORS', margin=0)
    for o in every: o.hide_render = False

def export_glb(path, obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_normals=True, export_texcoords=True,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_materials='PLACEHOLDER', export_draco_mesh_compression_enable=False)

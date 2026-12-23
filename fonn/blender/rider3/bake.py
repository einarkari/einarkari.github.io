# v/bin/python t/bake.py in.glb out.glb tris texsize  ; decimate + new UVs + bake colour, normal, roughness from the full mesh
import bpy, sys, math
src,dst,T,S=sys.argv[-4],sys.argv[-3],int(sys.argv[-2]),int(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
o=[x for x in bpy.data.objects if x.type=='MESH'][0]; bpy.context.view_layer.objects.active=o; o.select_set(True)
for x in list(bpy.data.objects):
    if x is not o: x.select_set(False)
if o.parent: 
    m=o.matrix_world.copy(); o.parent=None; o.matrix_world=m
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
if '-headcut' in sys.argv or 'head' in src:
    import bmesh; bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm,geom=[v for v in bm.verts if v.co.z<-.8],context='VERTS'); bm.to_mesh(o.data); bm.free()
low=o.copy(); low.data=o.data.copy(); bpy.context.collection.objects.link(low)
bpy.ops.object.select_all(action='DESELECT'); low.select_set(True); bpy.context.view_layer.objects.active=low
import bmesh
for nme in ('custom_normal','sharp_edge','sharp_face'):
    if nme in low.data.attributes: low.data.attributes.remove(low.data.attributes[nme])
while low.data.uv_layers: low.data.uv_layers.remove(low.data.uv_layers[0])
bm=bmesh.new(); bm.from_mesh(low.data); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5); bm.to_mesh(low.data); bm.free()
if 'helmet' in src or 'beanie' in src:
    r=low.modifiers.new('r','REMESH'); r.mode='VOXEL'; r.voxel_size=.014 if 'helmet' in src else .018; r.adaptivity=0; bpy.ops.object.modifier_apply(modifier='r')
n=sum(len(p.vertices)-2 for p in low.data.polygons)
d=low.modifiers.new('d','DECIMATE'); d.ratio=T/n
bpy.ops.object.modifier_apply(modifier='d')
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); low.data.uv_layers.new(name='UVMap'); bpy.ops.uv.smart_project(angle_limit=math.radians(72),island_margin=.004,area_weight=.3); bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()
print('tris',n,'->',sum(len(p.vertices)-2 for p in low.data.polygons))
sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=1; sc.cycles.device='CPU'; sc.render.bake.margin=6
mat=bpy.data.materials.new('m'); mat.use_nodes=True; low.data.materials.clear(); low.data.materials.append(mat); nt=mat.node_tree; bs=nt.nodes['Principled BSDF']
hm=o.data.materials[0]; hn=hm.node_tree; hb=[x for x in hn.nodes if x.type=='BSDF_PRINCIPLED'][0]
hb.inputs['Metallic'].default_value=0
for l in list(hn.links):
    if l.to_socket==hb.inputs['Metallic']: hn.links.remove(l)
hm.use_backface_culling=False
def bake(kind,name,cs,**k):
    im=bpy.data.images.new(name,S,S); im.colorspace_settings.name=cs; t=nt.nodes.new('ShaderNodeTexImage'); t.image=im; nt.nodes.active=t; t.select=True
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active=low
    ext=max(o.dimensions)*(.03 if 'helmet' in src else .02); bpy.ops.object.bake(type=kind,use_selected_to_active=True,cage_extrusion=ext,max_ray_distance=ext*2.5,**k); im.pack(); return t
sc.render.bake.use_pass_direct=False; sc.render.bake.use_pass_indirect=False; sc.render.bake.use_pass_color=True
c=bake('DIFFUSE','c','sRGB',pass_filter={'COLOR'}); r=bake('ROUGHNESS','r','Non-Color'); nn=bake('NORMAL','n','Non-Color')
nt.links.new(c.outputs[0],bs.inputs['Base Color']); nt.links.new(r.outputs[0],bs.inputs['Roughness']); nm=nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(nn.outputs[0],nm.inputs['Color']); nt.links.new(nm.outputs[0],bs.inputs['Normal'])
bpy.ops.object.select_all(action='DESELECT'); low.select_set(True); bpy.ops.export_scene.gltf(filepath=dst,use_selection=True,export_image_format='AUTO')

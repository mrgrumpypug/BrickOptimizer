"""Reproduce the included illustrations in a fresh headless Blender 5.3 process.

Run scripts/example.py first. Then, from the project root, launch Blender with
-b --factory-startup --disable-autoexec --python-exit-code 1 -P scripts/render.py
"""
from math import cos, sin, tau
from pathlib import Path
import json
import sys
import bpy
from mathutils import Vector

if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Run only in an empty factory-startup background session.")

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output" / "models"
ART = ROOT / "assets"
ART.mkdir(exist_ok=True)
colors = {
    0:"19212e", 1:"0963ae", 2:"329747", 3:"009da2", 4:"e32920", 14:"ffb20e",
    15:"fffdf5",19:"f4ca89",25:"f46824",27:"9fca2b",28:"b4b969",33:"3ba7cb",46:"ffb816",
    70:"8e4e32",71:"adb5bf",72:"535e6c",288:"136842",321:"139dda"
}

def rgb(hex_value):
    def linear(v):
        return v/12.92 if v<.04045 else ((v+.055)/1.055)**2.4
    return tuple(linear(int(hex_value[i:i+2],16)/255) for i in [0,2,4])+(1,)

scene=bpy.context.scene
for ob in list(scene.objects):
    bpy.data.objects.remove(ob,do_unlink=True)
scene.unit_settings.system="METRIC"
scene.unit_settings.scale_length=1
collection=bpy.data.collections.new("ASSET_Harbor")
scene.collection.children.link(collection)
def link(ob):
    collection.objects.link(ob)
    return ob

def material(code):
    mat=bpy.data.materials.new("M_Color_"+str(code))
    mat.diffuse_color=rgb(colors[code])
    if not mat.node_tree:
        mat.use_nodes=True
    node=next(n for n in mat.node_tree.nodes if n.type=="BSDF_PRINCIPLED")
    node.inputs["Base Color"].default_value=mat.diffuse_color
    node.inputs["Roughness"].default_value=.27
    node.inputs["IOR"].default_value=1.48
    node.inputs["Coat Weight"].default_value=.19
    if code in {33,46}:
        node.inputs["Transmission Weight"].default_value=.28
    if code==46:
        node.inputs["Emission Color"].default_value=rgb("ffad03")
        node.inputs["Emission Strength"].default_value=.65
    return mat

def build(slug):
    blocks=json.loads((OUT/(slug+".json")).read_text())
    indices=sorted(set(int(b["color"]) for b in blocks))
    vertices,polys,materials=[],[],[]
    halfx=max(b["x"]+b["w"] for b in blocks)/2
    halfy=max(b["y"]+b["d"] for b in blocks)/2
    bases={(i,j,b["z"]) for b in blocks for i in range(b["x"],b["x"]+b["w"])
           for j in range(b["y"],b["y"]+b["d"])}
    def extrusion(points,bottom,top,mat):
        start=len(vertices)
        n=len(points)
        for k in [bottom,top]:
            vertices.extend([((x-halfx)*.008,(y-halfy)*.008,k*.0032) for x,y in points])
        polys.append(list(reversed(range(start,start+n))))
        polys.append(list(range(start+n,start+n*2)))
        for i in range(n):
            a=start+i
            b=start+(i+1)%n
            polys.append([a,b,b+n,a+n])
        materials.extend([mat]*(n+2))
    for block in blocks:
        x,y,z,w,d,h=(block[k] for k in ("x","y","z","w","d","h"))
        mat=indices.index(int(block["color"]))
        a,b,c,e=x+.009,y+.009,x+w-.009,y+d-.009
        extrusion([(a,b),(c,b),(c,e),(a,e)],z,z+h-.02,mat)
        for i in range(x,x+w):
            for j in range(y,y+d):
                if (i,j,z+h) not in bases:
                    pts=[(i+.5+.30*cos(k*tau/32),j+.5+.30*sin(k*tau/32)) for k in range(32)]
                    extrusion(pts,z+h-.10,z+h+.52,mat)
    mesh=bpy.data.meshes.new("SM_"+slug)
    mesh.from_pydata(vertices,[],polys)
    for code in indices:
        mesh.materials.append(material(code))
    mesh.polygons.foreach_set("material_index",materials)
    mesh.update()
    body=link(bpy.data.objects.new("SM_"+slug,mesh))
    bevel=body.modifiers.new("Edge highlights","BEVEL")
    bevel.width=.00015
    bevel.segments=3
    bevel.limit_method="ANGLE"
    bevel.angle_limit=.4
    bevel.harden_normals=True
    normal=body.modifiers.new("Flat faces","WEIGHTED_NORMAL")
    normal.keep_sharp=True
    bpy.context.view_layer.update()
    final=body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    print(slug, "triangles", len(final.data.loop_triangles), "materials",len(indices),"dimensions",list(body.dimensions))
    return body

scene.render.engine="CYCLES"
prefs=bpy.context.preferences.addons["cycles"].preferences
for backend in ["OPTIX","CUDA","HIP","METAL"]:
    try:
        prefs.compute_device_type=backend
        prefs.get_devices()
        if any(d.type==backend for d in prefs.devices):
            for device in prefs.devices:
                device.use=device.type==backend
            scene.cycles.device="GPU"
            print("Using",backend)
            break
    except (TypeError,RuntimeError):
        continue
scene.render.film_transparent=True
scene.render.resolution_percentage=100
scene.cycles.samples=256
scene.cycles.adaptive_threshold=.012
scene.cycles.use_denoising=True
scene.cycles.max_bounces=7
scene.cycles.sample_clamp_indirect=3
scene.view_settings.view_transform="Khronos PBR Neutral"
scene.world=bpy.data.worlds.new("M_Softbox")
scene.world.color=(.5,.57,.65)

cam=link(bpy.data.objects.new("Camera_Product",bpy.data.cameras.new("Product")))
scene.camera=cam
cam.data.type="ORTHO"
cam.data.clip_start=.01
cam.data.clip_end=12
direction=Vector((.56,-1,.59)).normalized()
camera_rotation=(-direction).to_track_quat("-Z","Y")
cam.rotation_euler=camera_rotation.to_euler()

def area(name,pt,size,power,color):
    data=bpy.data.lights.new(name,"AREA")
    source=link(bpy.data.objects.new(name,data))
    source.location=pt
    source.rotation_euler=(Vector((0,0,.06))-source.location).to_track_quat("-Z","Y").to_euler()
    data.energy=power
    data.shape="DISK"
    data.size=size
    data.color=color

area("Key",(-.2,-.26,.42),.30,4.0,(1,.96,.91))
area("Fill",(.45,-.08,.24),.4,1.3,(.81,.9,1))
area("Rim",(.06,.3,.38),.25,3.8,(1,.99,.96))

def render(slug):
    body=build(slug)
    corners=[camera_rotation.inverted() @ v.co for v in body.data.vertices]
    low=Vector(tuple(min(v[i] for v in corners) for i in range(3)))
    high=Vector(tuple(max(v[i] for v in corners) for i in range(3)))
    extent=high-low
    center=camera_rotation @ ((low+high)*.5)
    cam.location=center+direction*.75
    cam.data.ortho_scale=max(extent.x,extent.y)*1.045
    r=scene.render
    res=1050 if slug=="harbor-light" else 450
    r.resolution_x=round(res*extent.x/max(extent.x,extent.y))
    r.resolution_y=round(res*extent.y/max(extent.x,extent.y))
    r.image_settings.file_format="WEBP"
    r.image_settings.color_mode="RGBA"
    r.image_settings.quality=93
    r.filepath=str(ART/(slug+".webp"))
    if bpy.ops.render.render(write_still=True)!={'FINISHED'}:
        raise RuntimeError("Failed to render "+slug)
    r.image_settings.file_format="PNG"
    bpy.data.images["Render Result"].save_render(str(OUT/(slug+".png")),scene=scene)
    if "--review" in sys.argv:
        bpy.data.orphans_purge(do_recursive=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT/(slug+".blend")),copy=True)
    bpy.data.objects.remove(body,do_unlink=True)
    bpy.data.orphans_purge(do_recursive=True)

for name in ["harbor-light","560523","89520","74123"]:
    render(name)

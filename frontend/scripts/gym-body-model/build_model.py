"""Builds the Gym page's 3D body model (a raw GLB) from the Z-Anatomy Blender file.

Run inside Blender's Python (the `bpy` module, see README.md). Not part of CI and not a repo dependency.

    BLEND=/src/Z-Anatomy/Startup.blend OUT=/out/body.raw.glb REPORT=/out/report.json python build_model.py

What it does:
  1. Opens Z-Anatomy's Startup.blend (CC BY-SA 4.0, built on BodyParts3D, CC BY-SA 2.1 Japan).
  2. Keeps the skeletal muscles that are visible from outside or that carry one of the 25 muscle ids of the
     Gym page, one node per source muscle (left and right, every head kept apart), named `<id>__<part>_<l|r>`.
  3. Keeps a few muscles of the face and arm that carry no id as `body__*` (neutral), and merges the skeleton
     into a handful of `body__*` context nodes.
  4. Decimates every node (collapse) to a triangle budget, bakes world coordinates (metres, Y up, front is +Z),
     smooths the shading and writes one GLB. The next step (optimize.sh) quantises the geometry.

The mapping table below is the one place that says which source muscle belongs to which id.
"""

import json
import math
import os
import re

import bpy
import bmesh  # noqa: E402 (the bmesh module exists once bpy is imported)
import numpy as np

BLEND = os.environ.get("BLEND", "/src/Z-Anatomy/Startup.blend")
OUT = os.environ.get("OUT", "/out/body.raw.glb")
REPORT = os.environ.get("REPORT", "/out/report.json")
# Share of the source triangles a muscle keeps, with a floor and a ceiling per node.
MUSCLE_SHARE = float(os.environ.get("MUSCLE_SHARE", "0.20"))
MUSCLE_MIN = int(os.environ.get("MUSCLE_MIN", "90"))
MUSCLE_MAX = int(os.environ.get("MUSCLE_MAX", "1500"))
# The torso is what is read closely (abs, flanks, chest, back), so it gets a larger share of the triangles.
TORSO_SHARE = float(os.environ.get("TORSO_SHARE", "0.5"))
TORSO_MAX = int(os.environ.get("TORSO_MAX", "6000"))
TORSO_IDS = {"chest", "upper_chest", "abs", "obliques", "serratus", "lats"}
# (share, ceiling) for the ids that are not the default: the shoulders and upper back a little more, what is hidden or small less.
ID_BUDGET = {
    "front_delts": (0.3, 3000),
    "side_delts": (0.3, 3000),
    "rear_delts": (0.3, 3000),
    "traps": (0.25, 2800),
    "upper_back": (0.3, 2800),
    "lower_back": (0.1, 1400),
    "forearms": (0.12, 1100),
    "neck": (0.15, 900),
}
# Edges steeper than this (degrees between two faces) stay crisp; the rest is smooth shaded.
SHARP_ANGLE = float(os.environ.get("SHARP_ANGLE", "48"))
BONE_TRIS = {  # triangle budget of each merged skeleton node (halved per side for the limbs and the pelvis)
    "skull": 2600,
    "spine": 3000,
    "ribcage": 9000,
    "pelvis": 1000,
    "arm_bones": 1100,
    "leg_bones": 1100,
}
# Rectus abdominis: the source is one smooth belly per side. The tendinous intersections are cut into it as grooves
# (z in metres, Blender's frame) and the belly is split there into separate nodes, one per segment and side.
RECTUS_INTERSECTIONS = [1.200, 1.140, 1.080, 1.025]
GROOVE_WIDTH = 0.0042
GROOVE_DEPTH = 0.0060
PILLOW = 0.0040

# id -> patterns (full match on the lower-cased source name without side, brackets and the word "muscle").
RULES = [
    ("upper_chest", [r"clavicular head of pectoralis major"]),
    ("chest", [r"sternocostal head of pectoralis major", r"abdominal part of pectoralis major"]),
    ("front_delts", [r"clavicular part of deltoid"]),
    ("side_delts", [r"acromial part of deltoid"]),
    ("rear_delts", [r"scapular spinal part of deltoid"]),
    ("rotator_cuff", [r"supraspinatus", r"infraspinatus", r"subscapularis", r"teres minor"]),
    ("triceps", [r"(long|lateral|medial) head of triceps brachii", r"anconeus"]),
    ("biceps", [r"(long|short) head of biceps brachii", r"brachialis"]),
    (
        "forearms",
        [
            r"brachioradialis",
            r"extensor carpi radialis (longus|brevis)",
            r"(humeral|ulnar) head of extensor carpi ulnaris",
            r"extensor digitorum",
            r"extensor digiti minimi",
            r"extensor indicis",
            r"extensor pollicis (longus|brevis)",
            r"abductor pollicis longus",
            r"flexor carpi radialis",
            r"(humeral|ulnar) head of flexor carpi ulnaris",
            r"palmaris longus",
            r"(humero-ulnar|radial) head of flexor digitorum superficialis",
            r"flexor digitorum profundus",
            r"flexor pollicis longus",
            r"(superficial|deep) head of pronator teres",
            r"pronator quadratus",
            r"supinator",
        ],
    ),
    ("lats", [r"latissimus dorsi", r"teres major"]),
    ("upper_back", [r"rhomboid (major|minor)"]),
    ("traps", [r"(descending|transverse|ascending) part of trapezius"]),
    (
        "lower_back",
        [
            r"iliocostalis (lumborum|thoracis)",
            r"longissimus thoracis",
            r"spinalis thoracis",
            r"multifidus (lumborum|thoracis)",
            r"quadratus lumborum",
        ],
    ),
    (
        "neck",
        [
            r"sternocleidomastoid",
            r"splenius (capitis|colli)",
            r"scalenus (anterior|medius|posterior)",
            r"levator scapulae",
            r"sternohyoid",
            r"omohyoid",
        ],
    ),
    ("abs", [r"rectus abdominis", r"pyramidalis"]),
    ("obliques", [r"external abdominal oblique"]),
    ("serratus", [r"serratus anterior"]),
    ("glutes", [r"gluteus maximus"]),
    ("abductors", [r"gluteus medius", r"gluteus minimus", r"tensor fasciae latae"]),
    ("hip_flexors", [r"iliacus", r"psoas major", r"sartorius"]),
    ("quads", [r"rectus femoris", r"vastus (lateralis|medialis|intermedius)"]),
    ("hamstrings", [r"(long|short) head of biceps femoris", r"semitendinosus", r"semimembranosus"]),
    ("calves", [r"(lateral|medial) head of gastrocnemius", r"soleus", r"calcaneal tendon", r"fibularis (longus|brevis)"]),
    ("adductors", [r"adductor (longus|brevis|magnus)", r"gracilis", r"pectineus"]),
    ("shins", [r"tibialis anterior", r"extensor digitorum longus", r"extensor hallucis longus", r"fibularis tertius"]),
]

# Muscles with no id: kept as neutral body so the figure reads as a person.
NEUTRAL = [
    r"frontalis",
    r"temporalis",
    r"superficial part of masseter",
    r"orbicularis oris",
    r"orbital part of orbicularis oculi",
    r"zygomaticus major",
    r"coracobrachialis",
    r"pectoralis minor",
    r"serratus posterior inferior",
    r"external intercostals",
    r"diaphragm",
    r"linea alba",
    r"iliotibial tract",
    r"popliteus",
    r"tibialis posterior",
    r"flexor digitorum longus",
    r"flexor hallucis longus",
    r"plantaris",
    r"obturator internus",
    r"piriformis",
    r"quadratus femoris",
    r"superior gemellus",
    r"inferior gemellus",
]
NEUTRAL_TRIS = {"iliotibial tract": 700, "external intercostals": 1100, "diaphragm": 600}

BONE_GROUPS = [
    ("skull", r"(frontal|parietal|occipital|temporal|sphenoid|ethmoid|zygomatic|nasal|palatine|lacrimal|maxilla)( bone)?|mandible|vomer|inferior nasal concha bone"),
    ("spine", r"vertebra c\d|vertebra t\d+|vertebra l\d|atlas \(c1\)|axis \(c2\)|sacrum|coccyx"),
    ("ribcage", r"(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) rib|costal cartilage of .* rib|body of sternum|manubrium of sternum|xiphoid process"),
    ("pelvis", r"hip bone"),
    (
        "arm_bones",
        r"clavicle|scapula|humerus|radius|ulna|.*metacarpal bone|.* phalanx of .* finger of hand|scaphoid bone|lunate bone|triquetral bone|pisiform bone|trapezium bone|trapezoid bone|capitate bone|hamate bone",
    ),
    (
        "leg_bones",
        r"femur|patella|tibia|fibula|calcaneus|talus|cuboid bone|navicular bone|.* cuneiform bone|.*metatarsal bone|.* phalanx of .* finger of foot|sesamoid bones of foot",
    ),
]


def normal_name(name):
    base = re.sub(r"\.[lr]$", "", name)
    base = base.replace("(", "").replace(")", "")
    base = re.sub(r"\s+muscle$", "", base.strip(), flags=re.I)
    return base.strip().lower()


def side_of(name):
    m = re.search(r"\.([lr])$", name)
    return m.group(1) if m else ""


def slug(text):
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def in_collection(obj, prefix):
    return any(c.name.startswith(prefix) for c in obj.users_collection)


def triangles(mesh):
    mesh.calc_loop_triangles()
    return len(mesh.loop_triangles)


def world_mesh(obj, depsgraph):
    evaluated = obj.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(evaluated, depsgraph=depsgraph)
    mesh.transform(obj.matrix_world)
    return mesh


def rectus_edges(depsgraph):
    """Per side: (z samples, the rectus' lateral edge |x| at each), to cut the oblique aponeurosis away in front of it."""
    edges = {}
    for side in ("l", "r"):
        obj = bpy.data.objects.get(f"Rectus abdominis muscle.{side}")
        if obj is None:
            continue
        mesh = world_mesh(obj, depsgraph)
        co = np.array([tuple(v.co) for v in mesh.vertices])
        bins = np.arange(co[:, 2].min(), co[:, 2].max(), 0.01)
        zs, xs = [], []
        for z0 in bins:
            m = (co[:, 2] >= z0) & (co[:, 2] < z0 + 0.01)
            if m.any():
                zs.append(z0 + 0.005)
                xs.append(np.abs(co[m][:, 0]).max())
        bpy.data.meshes.remove(mesh)
        edges[side] = (np.array(zs), np.array(xs))
    return edges


def cut_aponeurosis(mesh, edge):
    """Drops the faces of the external oblique that lie in front of the rectus (its aponeurosis), keeping the muscular part beside it."""
    zs, xs = edge
    bm = bmesh.new()
    bm.from_mesh(mesh)
    doomed = []
    for face in bm.faces:
        c = face.calc_center_median()
        if zs[0] - 0.02 <= c.z <= zs[-1] + 0.03 and c.y < -0.03 and abs(c.x) < float(np.interp(c.z, zs, xs)) + 0.003:
            doomed.append(face)
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def grooved_segments(mesh):
    """The rectus as [(segment number, mesh)]: grooves at the intersections, a slight pillow between them, cut apart there."""
    mesh.calc_loop_triangles()
    normals = [v.normal.copy() for v in mesh.vertices]
    top = max(v.co.z for v in mesh.vertices)
    bottom = min(v.co.z for v in mesh.vertices)
    bounds = [top] + RECTUS_INTERSECTIONS + [bottom]
    for vertex, normal in zip(mesh.vertices, normals):
        z = vertex.co.z
        groove = max(math.exp(-(((z - zi) / GROOVE_WIDTH) ** 2)) for zi in RECTUS_INTERSECTIONS)
        i = min(len(bounds) - 2, sum(1 for zi in RECTUS_INTERSECTIONS if z < zi))
        t = min(1.0, max(0.0, (bounds[i] - z) / (bounds[i] - bounds[i + 1])))
        push = (PILLOW * math.sin(math.pi * t) ** 0.6 - GROOVE_DEPTH * groove) * max(0.0, -normal.y)
        vertex.co = vertex.co + normal * push
    parts = {}
    for poly in mesh.polygons:
        z = sum(mesh.vertices[i].co.z for i in poly.vertices) / len(poly.vertices)
        segment = sum(1 for zi in RECTUS_INTERSECTIONS if z < zi) + 1
        parts.setdefault(segment, []).append(poly.vertices[:])
    out = []
    for segment, faces in sorted(parts.items()):
        used = sorted({i for f in faces for i in f})
        remap = {old: new for new, old in enumerate(used)}
        piece = bpy.data.meshes.new(f"rectus_{segment}")
        piece.from_pydata([tuple(mesh.vertices[i].co) for i in used], [], [tuple(remap[i] for i in f) for f in faces])
        piece.update()
        out.append((segment, piece))
    bpy.data.meshes.remove(mesh)
    return out


def crisp_edges(mesh):
    """Smooth shading with the steep edges (grooves, slip borders) kept sharp, so the exporter splits normals there."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    limit = math.radians(SHARP_ANGLE)
    for edge in bm.edges:
        if len(edge.link_faces) == 2 and edge.calc_face_angle(0.0) > limit:
            edge.smooth = False
    for face in bm.faces:
        face.smooth = True
    bm.to_mesh(mesh)
    bm.free()


def decimated(mesh, target, name):
    """A new object holding `mesh` collapsed to about `target` triangles."""
    have = triangles(mesh)
    ratio = 1.0 if have <= target else max(0.005, target / have)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if ratio < 1.0:
        mod = obj.modifiers.new("decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.update()
        out = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        obj.modifiers.clear()
        obj.data = out
    crisp_edges(obj.data)
    return obj


def main():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    report = {"muscles": [], "neutral": [], "bones": [], "skipped_muscles": []}
    made = []

    muscle_objects = [o for o in bpy.data.objects if o.type == "MESH" and in_collection(o, "4: Muscular system") and not re.search(r"\.[jgtis]$", o.name)]
    edges = rectus_edges(depsgraph)
    compiled = [(muscle_id, [re.compile(p) for p in patterns]) for muscle_id, patterns in RULES]
    neutral_re = [re.compile(p) for p in NEUTRAL]
    for obj in sorted(muscle_objects, key=lambda o: o.name):
        base = normal_name(obj.name)
        side = side_of(obj.name)
        target_id = next((mid for mid, pats in compiled if any(p.fullmatch(base) for p in pats)), None)
        neutral = target_id is None and any(p.fullmatch(base) for p in neutral_re)
        if target_id is None and not neutral:
            continue
        mesh = world_mesh(obj, depsgraph)
        if base == "external abdominal oblique" and side in edges:
            mesh = cut_aponeurosis(mesh, edges[side])
        if base == "rectus abdominis":
            for segment, piece in grooved_segments(mesh):
                node = f"abs__rectus_{segment}_{side}"
                new = decimated(piece, min(TORSO_MAX, max(MUSCLE_MIN, int(triangles(piece) * TORSO_SHARE))), node)
                made.append(new)
                report["muscles"].append({"node": node, "source": obj.name, "source_tris": triangles(piece), "tris": triangles(new.data)})
            continue
        have = triangles(mesh)
        if neutral:
            key = next(k for k in NEUTRAL_TRIS if base == k) if base in NEUTRAL_TRIS else None
            budget = NEUTRAL_TRIS.get(key, min(MUSCLE_MAX, max(MUSCLE_MIN, int(have * MUSCLE_SHARE * 0.6))))
            node = f"body__{slug(base)}" + (f"_{side}" if side else "")
        else:
            share, cap = (TORSO_SHARE, TORSO_MAX) if target_id in TORSO_IDS else ID_BUDGET.get(target_id, (MUSCLE_SHARE, MUSCLE_MAX))
            budget = min(cap, max(MUSCLE_MIN, int(have * share)))
            node = f"{target_id}__{slug(base)}" + (f"_{side}" if side else "")
        new = decimated(mesh, budget, node)
        made.append(new)
        report["neutral" if neutral else "muscles"].append({"node": node, "source": obj.name, "source_tris": have, "tris": triangles(new.data)})

    # The skeleton: one merged node per group (and side for the limbs).
    bone_objects = [o for o in bpy.data.objects if o.type == "MESH" and in_collection(o, "1: Skeletal system") and not re.search(r"\.[jgtis]$", o.name) and len(o.data.vertices) > 40]
    groups = {}
    for obj in bone_objects:
        base = normal_name(obj.name)
        side = side_of(obj.name)
        for group, pattern in BONE_GROUPS:
            if re.fullmatch(pattern, base):
                if group == "skull" and "tooth" in base:
                    break
                key = (group, side if group in ("arm_bones", "leg_bones", "pelvis") else "")
                groups.setdefault(key, []).append(obj)
                break
    for (group, side), objs in sorted(groups.items()):
        merged = bpy.data.meshes.new(f"merge_{group}_{side}")
        verts, faces = [], []
        for obj in objs:
            mesh = world_mesh(obj, depsgraph)
            offset = len(verts)
            verts.extend([tuple(v.co) for v in mesh.vertices])
            faces.extend([tuple(i + offset for i in p.vertices) for p in mesh.polygons])
            bpy.data.meshes.remove(mesh)
        merged.from_pydata(verts, [], faces)
        merged.update()
        budget = BONE_TRIS[group] // (2 if side else 1)
        node = f"body__{group}" + (f"_{side}" if side else "")
        new = decimated(merged, budget, node)
        made.append(new)
        report["bones"].append({"node": node, "sources": len(objs), "source_tris": triangles(merged), "tris": triangles(new.data)})

    # Z-up, -Y front (Blender) -> the exporter's Y-up, +Z front. Select exactly the new objects.
    bpy.ops.object.select_all(action="DESELECT")
    for obj in made:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = made[0]
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_normals=True,
        export_texcoords=False,
        export_materials="NONE",
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
    )
    totals = {k: sum(i["tris"] for i in report[k]) for k in ("muscles", "neutral", "bones")}
    report["totals"] = totals
    with open(REPORT, "w") as handle:
        json.dump(report, handle, indent=1)
    print("TOTAL", totals, "nodes", len(made))


main()

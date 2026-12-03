# The Gym page's 3D body model

`frontend/public/models/gym-body.glb` is built from open anatomy data by the scripts in this folder. Nothing here runs in
CI and nothing here is a dependency of the site: the GLB is a committed static file, and these scripts only say how it
was made and how to make it again (for example to change which muscle belongs to which id).

## Source and licence

- **Z-Anatomy**, "the libre 3D atlas of anatomy" (https://github.com/Z-Anatomy/Models-of-human-anatomy, file
  `Z-Anatomy.zip`, inside it `Startup.blend`), licensed **Creative Commons Attribution-ShareAlike 4.0 International**.
- Z-Anatomy is itself built on **BodyParts3D** (Kousaku OKUBO et al., The Database Center for Life Science), licensed
  **Creative Commons Attribution-ShareAlike 2.1 Japan**.
- The derived model is distributed under the same licence (share-alike). The licence, the attribution and the list of
  changes are in `frontend/public/models/gym-body.LICENSE.txt`, beside the model, and must stay with it.
- Only the skeleton and skeletal muscles are used. The parts of Z-Anatomy that its own licence file lists as taken from
  other, more restrictive sources (the inner ear, the kidney) are not in the model.

## What the model is

One binary glTF, one mesh node per source muscle, named `<id>__<part>_<l|r>` (`chest__sternocostal_head_l`):

- `<id>` is one of the 25 muscle ids of the Gym page. Left and right and every head are separate nodes of the same id.
- `body__*` nodes carry no id: the skeleton merged into a few context nodes (`body__skull`, `body__spine`,
  `body__ribcage`, `body__pelvis_l`, `body__arm_bones_l`, `body__leg_bones_l`, ...) and a few muscles that have no
  id (the face, the deep hip rotators, the iliotibial tract, the pectoralis minor, ...).
- Metres, Y up, the front on +Z, the person's left on +X, the feet on y = 0.
- Geometry only: no materials, no textures (the page colours each node from its tokens), quantised with
  `KHR_mesh_quantization`, which three reads natively (no WebAssembly decoder, so the page's Content-Security-Policy
  needs nothing extra).

The mapping from a Z-Anatomy muscle to an id is the `RULES` table at the top of `build_model.py`; the page's own mapping
is only the node name (`src/components/dashboards/Gym/Body3D/bodyNodes.ts`).

## Rebuilding

```sh
# 1. Source (CC BY-SA, official host); keep it outside the repo and never run anything from it.
mkdir -p /tmp/zanat && cd /tmp/zanat
curl -L -o Z-Anatomy.zip https://github.com/Z-Anatomy/Models-of-human-anatomy/raw/master/Z-Anatomy.zip
unzip -q Z-Anatomy.zip 'Z-Anatomy/Startup.blend'

# 2. Blender as a Python module, in a scratch image.
docker build -t gym-body-bpy frontend/scripts/gym-body-model

# 3. The raw GLB and a report of every node (source, triangles). Blender keeps its add-on scripts disabled.
mkdir -p /tmp/gym-body-out
docker run --rm -e SHARP_ANGLE=55 \
  -v /tmp/gym-body-out:/out -v "$PWD/frontend/scripts/gym-body-model":/scripts -v /tmp/zanat:/src \
  gym-body-bpy python /scripts/build_model.py

# 4. Quantise and put it where the site serves it.
frontend/scripts/gym-body-model/optimize.sh /tmp/gym-body-out/body.raw.glb frontend/public/models/gym-body.glb
```

`MUSCLE_SHARE`/`MUSCLE_MAX` set the share of each muscle's triangles that is kept and its ceiling per node, `TORSO_SHARE`/`TORSO_MAX`
the larger share of the torso muscles (abs, obliques, serratus, chest, lats), `ID_BUDGET` the other per-id budgets, `SHARP_ANGLE` the
angle (degrees) above which an edge stays crisp; the skeleton has fixed budgets in `BONE_TRIS`. The committed model was built with the
defaults and `SHARP_ANGLE=55`.

Two things are done to the source on the way, both in `build_model.py`: the external oblique's aponeurosis, which in Z-Anatomy
lies in front of the rectus abdominis and hid it, is cut away (`cut_aponeurosis`), and each rectus abdominis, one smooth belly in
the source, gets grooves at four tendinous intersections and is split there into separate nodes (`abs__rectus_<n>_<l|r>`,
`grooved_segments`).

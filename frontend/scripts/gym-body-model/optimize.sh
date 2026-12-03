#!/usr/bin/env bash
# Quantises the raw GLB written by build_model.py (KHR_mesh_quantization: 16-bit positions, 8-bit normals), which
# three's GLTFLoader reads natively. No Draco and no meshopt on purpose: both need a WebAssembly decoder, and the
# site's Content-Security-Policy has no 'wasm-unsafe-eval'.
#
#   optimize.sh body.raw.glb gym-body.glb
set -euo pipefail
in="${1:?usage: optimize.sh in.glb out.glb}"
out="${2:?usage: optimize.sh in.glb out.glb}"
# Installed on the fly outside the repo; it is a build tool, not a dependency of the site.
npx --yes @gltf-transform/cli@4.5.1 quantize "$in" "$out"

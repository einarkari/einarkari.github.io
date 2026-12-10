# Fönn 3D assets (Blender)

These scripts build the game's 3D assets with Blender run headless as a Python module (`pip install bpy`, Blender 5.3).

- `rider.py` → `models/rider.glb`: the rider's parka, baggy pants, gloves, ski boots, helmet, goggles, skis, snowboard, bindings, pole grips and baskets. Each piece is modelled in the same local space as the shape it replaces in `js/skier.js`, with ambient occlusion baked into vertex colours.
- `tree.py` → `models/trees.glb` and `tex/branches.png`: two spruce branches modelled needle by needle with snow, rendered top-down in Cycles into a card atlas, then a spruce and a fir built from whorls of those cards.
- `textures.py` → `tex/*.jpg`: makes the Higgsfield photos tile and derives normal maps from them.
- `common.py`: shared helpers.

After building, shrink the GLBs with `npx gltf-transform quantize in.glb out.glb` (the game reads quantized meshes). Paths in the scripts point at the working folders used when they were made; change them to suit.

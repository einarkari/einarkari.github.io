#!/bin/sh
# all models: out/*.glb, then into the game
cd /home/user/rider
v/bin/python t/bake.py raw/helmet.glb raw2/helmet.glb 7000 1024 2>&1 | grep -E "Error" &
printf '%s\n' "raw/bodyA.glb out/band.glb 22000" "raw/bodyB.glb out/shell.glb 22000" "raw/bodyC.glb out/puffy.glb 22000" "raw/bodyA.glb out/band-lo.glb 13000" "raw/bodyB.glb out/shell-lo.glb 13000" "raw/bodyC.glb out/puffy-lo.glb 13000" | xargs -P 3 -L1 node t/body.mjs | grep "glb \|rror"
wait
node t/gear.mjs out/gear.glb out/heads.glb | grep "glb \|rror" & node t/gear.mjs out/gear-lo.glb out/heads-lo.glb .45 | grep "glb \|rror" & wait
cp out/*.glb /home/user/einarkari.github.io/fonn/models/rider/

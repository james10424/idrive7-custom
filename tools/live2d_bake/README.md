# Miku bake

Turns a Live2D model you own into the frames Custom HUD's **Miku** layout draws on the windshield, standing in the bottom right corner. It runs on your own computer. Nothing of your model goes in this repo or the app: the frames stay with you and go to your car only.

## What you need

- A Live2D model (Cubism 3 or newer: a `.model3.json` with its `.moc3` and textures), one you are allowed to use this way.
- **Cubism Core** for the web: download the Cubism SDK for Web from [live2d.com](https://www.live2d.com/en/sdk/download/web/) (you accept Live2D's license there) and use its `Core/live2dcubismcore.min.js`.
- Node.js and a browser.

## Bake

1. Copy [`example.json`](example.json) next to your model and adjust it (every field is described at the top of `page.js`). As it is, it uses Live2D's standard parameter names, which most models have, so many models bake with it unchanged: a 200 px figure, blinking and smiling, leaning with its body and head, the braking and happy faces at the ends of the lean. A parameter your model doesn't have is skipped, with a note in the bake log. What you will most likely change:
   - `tails`: the part ids of long hair or ribbons to swing in their own sprite (find them on the inspect page). Leave it empty and the hair simply leans with her.
   - `lean.left` and `lean.right`: your model's own expressions for braking and pulling away hard (its `.exp3.json` files show which parameters they set).
   - `params`: toggles to set on every frame, such as an outfit.
   - `heightPx`, `anchor`, `headY`, `waist`: her size, the point between her feet, her face and waist (by default 15% and 40% down the figure).
   - `close`: the close-up she zooms into when the car stops. `centre` and `height` frame her head and chest in model units (read them off `?inspect`; example.json's are RetrynowMiku's), `pivot` is her neck, `expressions` the `.exp3.json` files that blend on as she zooms in (RetrynowMiku: `["Blush.exp3.json", "Yandere.exp3.json"]`, hands on her cheeks). `size` and `window` are the HUD window she fills; leave them as they are for the Miku layout. Leave `close` out and she just stands.
   - `close.only: true`: the close-up all the time, no standing figure and no zoom (she's hard to make out at HUD distance). Then `inSteps` (6) frames bring `expressions` on (Yandere's hands rising to her cheeks, Blush) when the car stops or an indicator goes on, `close.lean` (`poses`, one each step each way, left to right without upright; `left`, `right`, `face` as `lean`) is what she does while driving, without the expressions, and `turnSteps` (up to 17) with `turnPoses` the turn toward the indicator, with them. The in-steps, sway and turn are one close-up atlas up to 2048x2048 (`close.etc2`), the lean an atlas of its own on the same grid (`lean.etc2`), and `close.idle` (`period`, `poses`, up to 80) her stopped loop in a third (`idle.etc2`; past 40 frames, an even number, the even frames there and the odd in a fourth, `idle2.etc2`, of the same size, `close.idle.split`); the HUD draws them on one layer (21 texture reads, 4411 tokens; the app picks the frames and their head slides, so the head shifts aren't uniforms and set no limit). `close.blink` (`rate`, `closure`: her eyes' closure, 0 open .. 1 shut, sampled `rate` times a second) is a recording's eye closure: the app plays its first blink every 3 to 5 s at random and as her head starts to turn, through the half shut and shut crops; without it, a made-up blink on the same timing. RetrynowMiku's eyes follow the recordings: open and looking as recorded (`params` holds the idle clip's at 0.8 s for the upright frames, `frames.half` half that), the blink from wave_turn_17_14.json. RetrynowMiku's: 15 in-steps and 10 turn steps each way 2048x1684, 19 lean steps each way 2048x1888 (the most a lean atlas holds), an 80-frame idle loop in two 2048x1800 atlases (full): 14.0 MiB in all. At most, in 2048x2048 atlases: in-steps plus 2 x turn steps about 45 (more turn steps also take crop rows: 6 in-steps left room for 15 each way), 19 lean steps each way, 40 idle frames.
2. Start the bake page:

   ```bash
   node tools/live2d_bake/serve.js --model <model>.model3.json --core <sdk>/Core/live2dcubismcore.min.js --config <bake>.json --out <folder>
   ```

3. Open `http://localhost:8095/?inspect` to see the model with a grid in model units, and every part on its own with its id. Use it to fill in the config.
4. Open `http://localhost:8095/` to bake. It writes `atlas.json`, `atlas.rgba` and `preview.png` to the folder, and the server then compresses the atlases to ETC2: `atlas.etc2` (with `atlas.json`, what the car loads; about 20 s more for both atlases).
5. Copy them to the car: see [Deploy to the car](#deploy-to-the-car).

`http://localhost:8095/play` is a playground: a checkbox per expression and a slider per face and body parameter, to try them before writing the config. With `--home play` the server opens on it (its root is the playground, the bake page moves to `/bake`), for a launcher that only opens a server's root. With `--models <folder>` (as well as or instead of `--model`), the playground and the replay page get a Model dropdown with every `.model3.json` up to three folders down; switching keeps the replay's clip. `--out` is only needed to bake.

## Record motion from VTube Studio

To bake animation from your own face tracking, record the model's parameters from VTube Studio while you act it out:

```bash
node tools/live2d_bake/vts_record.js 192.168.1.20 --out <folder>/wave.json
```

The first argument is VTube Studio's address: the IP of the computer it runs on (`:port` if not 8001). Without it, it asks (Enter for this computer). It connects to its API (in VTube Studio's settings, turn on Start API; port 8001), and the first time asks for access: click Allow in VTube Studio's popup. Then it records, about 30 times a second (`--fps`), until you press Enter, and writes the clip: the parameters' ranges, their names, and one row of values per frame with its time. Ctrl+C quits without saving.

Keep the clips next to your model, not in this repo.

To watch a clip on the model, open `http://localhost:8095/replay` (or start the server with `--home replay`) and drop the clip anywhere on the page, or pick it on the right. Play, pause, scrub, step frame by frame (Space and the arrow keys), slow it down, loop it. The recorded values include VTube Studio's physics (hair, ribbons). The bake has none of its own (the HUD's shader swings the twin tails), so the page has a switch to show the clip with or without it: off keeps only what you acted, face and body, with the physics outputs (from the model's `.physics3.json`) at their defaults.

### An idle loop from a clip

To make her idle loop (`close.idle`) from a recording, pick a stretch that loops: one that starts and ends in about the same pose. Then:

```bash
node tools/live2d_bake/clip_idle.js <clip.json> <from s> <to s> <bake config.json> <new config.json>
```

It writes a copy of the config with the new loop: her rest pose plus how far the clip moved from its start, as 80 poses (`--poses`), with what's left over at the end taken off evenly so the loop closes, each value kept in its parameter's range. It takes the same parameters as the config's current idle (head, gaze, breath, hair, twin tails: not the eyes' openness, so a blink in the clip is left out; the app blinks her on its own), and plays the loop 1.15 times as fast as recorded, as the first one (`--speed`). RetrynowMiku's: `wave_2026-11-15_12-55.json` from 1.92 to 7.51 s, 80 poses over 4.86 s. For Miku Live2D, turn the new config into the app's pose file with `live_pose.js` (the main README, "New poses"); for Miku Bake, bake it.

### The turn and the lean from a clip

Record a clip turning (or leaning) one way, holding, coming back, then the other way. Then, with the times of each way's stretch (from her rest just before she moves to where she settles, in seconds):

```bash
node tools/live2d_bake/clip_chain.js turn <clip.json> <left from> <left to> <right from> <right to> <bake config.json> <new config.json>
node tools/live2d_bake/clip_chain.js lean <clip.json> <left from> <left to> <right from> <right to> <bake config.json> <new config.json>
```

It writes a copy of the config with the new `close.turnPoses` (or `close.lean.poses`): each pose her rest pose plus how far the clip moved from the stretch's start, kept in the model's range (a recording swings past its ±30 deg), as many steps each way as the config has now (`--steps`), spaced evenly along the path her head takes (its turn, nod and tilt together). It takes the config's current chain's parameters; `--add ParamBodyAngleX,ParamBodyAngleY,ParamBodyAngleZ` adds the body's, when the clip turns it too. Remade from RetrynowMiku's first turn clip it comes within 0.8 deg of her hand-made turn. RetrynowMiku's second takes: `turn wave_turn_2026-11-15_01-12.json 0.5 1.6 8.9 10.2` and `lean wave_lean_2026-11-15_01-03.json 0.4 2.4 4.95 7.05`, with the body's angles.

For the turn, `--hold <left from>,<left to>,<right from>,<right to>` also takes how she moves while she holds it (`close.turnHold`): a stretch of each way's hold, as offsets from its start, which Miku Live2D plays on top of the full turn, scaled by how far she's turned, from when she starts to turn. When a stretch's ends meet (each head angle back within 20% of its range over it, at least 5 deg) it loops, what's left at the end taken off evenly; otherwise it plays forward then back. Her gaze is calmed in the holds (recorded eyes flick): averaged over 0.4 s (`--hold-gaze-smooth`) with 35% of its movement kept (`--hold-gaze`), so her eyes drift a little while her head moves as recorded. End a hold before she starts to look back for the return. RetrynowMiku's: `--hold 1.9,5.8,11.53,14.68`: the left, a slow nod up and back over 7.8 s; the right, a 3.15 s loop bobbing between 6.5 deg down and 2 up.

## Deploy to the car

### Where the HUD looks

Custom HUD reads the frames from one fixed folder, `miku/`, inside its own data folder, and nowhere else:

```
<Custom HUD's app folder>/data/miku/atlas.json
<Custom HUD's app folder>/data/miku/atlas.etc2
<Custom HUD's app folder>/data/miku/close.etc2
```

The files must be there, under exactly those names, straight from the same bake (`atlas.etc2` and `close.etc2` must be exactly the ETC2 size of the width x height `atlas.json` says: a byte a pixel). They are ETC2 RGBA, which the cluster's GPU draws compressed, so they take a quarter of the pixel memory RGBA would; that needs cluster-render 0.5.9 or later on the car. `close.etc2` is the close-up's own atlas; a bake without `close` has none, and she just stands. `preview.png`, `close.png` and the `.rgba` files are only for you and are not needed on the car. The app folder is `/var/opt/public/oap/oap_<id>/` on the car (OAP picks the id at install), so its data folder is `/var/opt/public/oap/oap_<id>/data/`.

### What you need

- Custom HUD installed on the car from the Store.
- SSH access to the car as root, from the computer you baked on.

### Steps

1. From the repo folder, run:

   ```bash
   ./scripts/deploy.sh root@<car> --miku <folder>
   ```

   `<folder>` is the bake's `--out` folder, the one with `atlas.json` and `atlas.etc2` in it. The script checks both files are there and the JSON is valid, finds Custom HUD's folder on the car (it looks for the `package.json` that names `custom_hud`), creates `data/miku/`, copies the files in (`close.etc2` too when `atlas.json` has a close-up; an older bake's `.rgba` files on the car are removed) and gives them to the app's own user.

2. Make the app load them. It reads the frames only when it builds the layout, and does not watch the folder, so on the center screen open **Custom HUD**, pick another layout, then **Miku** again (or restart the app).

3. Check the app page's status row. With the frames loaded it says "HUD on", "Miku layout", "2 layers" and about "1.5 MiB" of pixels (it depends on the bake). The app's log has lines like `miku frames: 14 of 144x278, tails, 1024x564 ETC2 asset and its 1024x3 tables, 0.6 MiB of pixel memory` and `miku close-up: 3 zoom steps, 7 poses of 249x278, 1024x972 ETC2 asset, 0.9 MiB of pixel memory`.

### By hand

Without the script, the same thing over SSH:

```bash
ssh root@<car> 'grep -l "\"name\": \"custom_hud\"" /var/opt/public/oap/oap_*/source/package.json'
```

That prints `.../oap_<id>/source/package.json`; the app folder is `/var/opt/public/oap/oap_<id>`. Then:

```bash
ssh root@<car> 'mkdir -p /var/opt/public/oap/oap_<id>/data/miku'
```

```bash
scp <folder>/atlas.json <folder>/atlas.etc2 <folder>/close.etc2 root@<car>:/var/opt/public/oap/oap_<id>/data/miku/
```

```bash
ssh root@<car> 'chown -R "$(stat -c %u:%g /var/opt/public/oap/oap_<id>/data)" /var/opt/public/oap/oap_<id>/data/miku'
```

### The forward/back lean

Custom HUD dropped its **Miku lean** setting in 0.1.19 (the lean didn't read clearly enough), so the app always loads `data/miku/`. The bake still makes a forward/back lean: deployed with `--miku` in place of the sideways one, the HUD draws it (its `leanAxis` keeps her arms from swinging out). It's a bake from a copy of your config with `"axis": "fb"` in `lean`, and `lean.params` tipping her back, away from you, at a full lean right (pulling away, as if pressed into a seat), for example `{ "ParamBodyAngleY": 10, "ParamAngleY": 30, "ParamEyeBallY": -0.6 }` (negated, she leans toward you when braking). Bake it to its own `--out` folder. A `data/miku-fb/` left on the car from Custom HUD 0.1.18 does nothing now; take it off with:

```bash
./scripts/remove-miku.sh root@<car> --miku-fb
```

The bake draws these frames in perspective too, so the lean reads in depth: above the waist her upper body gets shorter as she tips out of the screen, its top narrower leaning back and wider leaning toward you. `"perspective": { "widen": 0.14, "shorten": 0.1 }` in `lean` sets how much (0 for none). The bake log has "head drop per lean angle": it should be largest at the left end (her head going down as she leans toward you, braking). If the right end is larger, flip the signs.

### Updating or removing

- **New bake:** run the deploy again (it overwrites both files), then switch layouts again. The app sees the new files and replaces the old image.
- **Remove her:** delete `data/miku/` on the car (`./scripts/remove-miku.sh root@<car> --miku`). Miku then draws nothing.
- **Reinstalling or updating Custom HUD** from the Store keeps its data folder, as far as we know; if Miku says the frames are missing after an update, deploy again.

### When it doesn't show

The status row says why, after "Miku:":

| Status row | Meaning |
| --- | --- |
| `no baked frames in .../data/miku` | The folder or `atlas.etc2` is missing: deploy again. "in ETC2 (an older bake" means only an older bake's `atlas.rgba` is there: bake again with the current tools/live2d_bake and deploy. |
| `refused asset ...: ... format ... (ETC2 needs cluster-render 0.5.9 or later)` | The car's cluster-render is older than 0.5.9 and can't take the ETC2 atlases: update it from the Store. |
| `atlas.json: ...` or `Unexpected ...` | The JSON is not from this bake tool, or was cut short: deploy again. |
| `atlas.etc2 is N bytes, ... ETC2 needs M` | The two files don't belong together (one from an older bake): deploy both again. |
| `atlas WxH is over 1024 px a side` | A bake from an older tools/live2d_bake: bake again and deploy it. The app won't upload it (a precaution, see [What the cluster can take](#what-the-cluster-can-take)). |
| `atlas asset refused` | cluster-render had no room: another app is using most of its pixel memory. |
| `refused asset ... the service's pixel memory is full` (log), she never zooms in | The close-up (0.9 MiB) didn't fit next to the other apps' images. Upstream cluster-render has 16 MiB for every app together, Grand National on the cluster uses 7.5; our fork's `pixel_mib` (32) makes room. Without it she just stands. |

Nothing shows during route guidance either: that's on purpose, BMW's turn map uses her corner.

### On the bench

The bench's app data folder is `bench/.data/custom_hud/`, so copy the two files to `bench/.data/custom_hud/miku/` and press **Restart apps**. The bench data folder is ignored by git.

Not yet checked on a car: the app folder path (from the Store's docs) and SSH as root. `scripts/deploy.sh` says so too.

## Miku Live2D's stand-in

Miku Live2D (live2d-render) waits 2 minutes after the KOMBI comes up before she draws. Meanwhile the layout's `miku_loop` widget plays her idle loop, baked from live2d-render itself (`--bake`, in Docker as on the bench) with the poses Custom HUD sends when the car stands still: 159 frames at 20 fps (live Miku's default rate) over her 7.94 s idle, physics settled over two loops first so the loop closes, each her whole 324x278 picture 1:1, in four ETC2 atlases of 6 x 7 cells (14.0 MiB of pixel memory). It reacts to nothing. Live Miku starts her idle where the loop is, and on the move eases from it into her driving pose. Its frames go up only if live Miku hasn't begun drawing 5 s after the HUD builds the layout, and once she draws they're dropped until the app starts again.

    node tools/live2d_bake/idle_loop.js [<out dir>]     (default bench/.data/custom_hud/miku-loop, the bench's)
    ./scripts/deploy.sh root@$CAR_IP --miku-loop bench/.data/custom_hud/miku-loop

Needs the bench's Live2D setup (the glue built, the model in `bench/.data/live2d-models`) and Docker. `scripts/remove-miku.sh root@$CAR_IP --miku-loop` takes it off the car. Without it nothing shows while she waits.

## What it makes

Two images, at most 1024 px a side, each written as `.rgba` (for you) and `.etc2` (for the car).

`atlas.etc2`: her upright with eyes open, half shut and shut and with a smile, the same standing pose at 11 lean angles from a full lean left (braking face) to a full lean right (happy face), the twin tails on their own, and (with `arms` in the config) each arm on its own, which the HUD swings up from the shoulder to point toward the indicator. The angles are close enough that the HUD blends between neighbours without a double image. The face frames differ from upright only around her head, so each keeps just that crop; the HUD draws the upright frame round it.

`close.etc2` (with `close`): the close-up, every frame drawn at the size it shows on the HUD (249x278), so nothing is scaled up. Three zoom steps on the way in (the camera a quarter, half and three quarters of the way from the window to her head and chest, the expressions as far on), then the close-up itself swaying left, upright and right (`sway`), and turning her head left and right at half and full (`turn`), each pose with its eyes half shut and shut as crops round her eyes. The bake measures how far the sway turns her head about `pivot` and how far each turn moves it, so the HUD can line neighbouring poses up while it blends them.

The model itself is never changed.

With RetrynowMiku the atlases are 1024x564 and 1024x972 (0.6 MiB with the standing shader's small RGBA table asset, and 0.9 MiB of pixel memory, compressed: cluster-render charges an ETC2 texture's bytes once, an RGBA one's twice; 4.4 and 7.6 as RGBA). Heights are rounded up to whole 4x4 ETC2 blocks. On the car the GPU animates these: blinks, breathing, the lean as on a bus, the tails following her head and streaming out with speed, and the close-up when the car stops.

## What the cluster can take

The HUD is drawn by the instrument cluster's own GPU (the KOMBI), and it has a limit on how big a shader can be. Past it, the KOMBI restarts about 2 s after the HUD appears. That blanks the cluster for a few seconds. After two restarts in a row, cluster-render's guard turns the HUD off until you reset it.

What we found on a 2020 M340i (cluster-render 0.4.5, Nov 9 2026):

- **The shader is the limit, not the image.** Custom HUD 0.1.9 to 0.1.15 all restarted the KOMBI, even with the atlas cut from 1024x1128 to 1024x564, below the 1024x846 that had run fine. Cutting the shader's uniforms from 55 vectors to 29 and removing its loops (0.1.14) wasn't enough either.
- **The parts ran alone but not together.** With the "Miku parts" setting (0.1.15), every subset held: no legs, no glances or dozing, and only the lean. All of her at once (legs plus glances and dozing) restarted it straight away.
- **What runs now (0.1.16):** the lean with its faces, blinks and the smile, breathing, the arms, the tails, glances and dozing. The legs as their own bending sprites are gone; her legs are part of the body frames again.
- **Since 0.1.21 (not yet on the car):** the glances and dozing are gone; the close-up is a second layer with its own shader (14 reads, 3438 tokens), and the standing one reads 16 (3313 tokens). Each is well under what held, since the limits are per shader (Custom Cluster 0.1.43's split M theme showed that).

- **What sets the crash apart is the texture reads.** Counted as the GPU compiler sees them (every function inlined into `main`, so a sprite drawn 6 times counts 6 reads), 0.1.15 with all parts made **38** reads of the atlas and 0.1.16 makes **32**. Size alone isn't it: Custom Cluster's Sport shader is bigger than the one that crashed (7835 tokens against 7008) and runs, but reads no textures.

**Caught on the bench:** [tools/shader_budget.js](../shader_budget.js) measures every effect shader. The bench refuses a layer at 38 reads or more ("shader 38 texture reads ...: 38 reads restarted the instrument cluster"), and logs a warning over 32 reads or over Sport's size, which no shader has tried on the car. `node tools/shader_budget.js` lists every shader in shared/shaders.js, the Miku parts included, and exits 1 if one reaches the crash mark. Where the limit really sits between 32 and 38 is unknown. It also counts uniform-array lookup steps (a loop picking one element of a uniform array, unrolled): 0.1.31's head-shift lookups restarted the KOMBI at 56 steps, so it refuses 48 or more; Miku's close-up-only shader has none since 0.1.33 (the app sends the picks).

So treat today's shader as about the ceiling. Anything new needs code taken out first, for example per-pixel maths moved into the app and sent as a few uniforms. Put it behind the "Miku parts" setting so the car can test it without a new release.

We still refuse an atlas over 1024 px a side, in the bake and in the app. It cost nothing to keep, though the 1024x1128 crash was most likely the shader too.

**If the cluster restarts:** park, and on the car's center screen set Custom HUD's layout to Off. Then, as root on the car:

```bash
cat /var/opt/cluster-render/state/guard.txt
```

```bash
rm -f /var/opt/cluster-render/state/guard.txt && systemctl restart cluster-render.service
```

The first shows whether the guard has turned the HUD off (`hud 0x323 ...` with 2 strikes); the second clears it. `cluster-render guard-reset` does the same, but the command isn't on the car's PATH: run `/var/opt/cluster-render/current/cluster-render -c /var/opt/cluster-render/current/cluster-render.conf guard-reset`. Copy cluster-render's log for a look: `scp root@<car>:/var/opt/cluster-render/log/cluster-render.log .`

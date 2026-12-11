#!/usr/bin/env node
"use strict";
/**
 * Miku Live2D's stand-in: her idle loop as live Miku draws it when stopped (expressions on, upright, no blink),
 * baked into frames for the "miku_loop" widget, which plays them while live2d-render waits for the KOMBI.
 *
 * The frames come from live2d-render itself (native/live2d-render, --bake: the real program, its Cubism glue and
 * physics on a frame clock, in Docker on Mesa's software renderer), fed the very messages Custom HUD's miku_live
 * widget sends when the car stands still, so a frame of the loop looks as she does at that point of her idle.
 * Physics runs two loops first and the third is kept, so the loop closes. Each 4:2:0 frame is turned back into RGB
 * (black where she isn't: the HUD shows black as nothing), shrunk to the cell (CELL) and packed into ETC2 atlases
 * of COLS x ROWS cells, at most 4 (the four textures one layer has held on the car).
 *
 *   node tools/live2d_bake/idle_loop.js [<out dir>]     (default bench/.data/custom_hud/miku-loop)
 *   node tools/live2d_bake/idle_loop.js --video [<out dir>]
 *       the KOMBI drop test 3 instead: the loop at 30 fps as live2d-render's own 4:2:0 frames, unchanged, in idle30.yuv
 *       (one frame after another, W x H x 1.5 bytes each) and idle30.json, for the video_probe widget's "play" (layout
 *       miku_probe_loop), pushed with scripts/deploy.sh root@$CAR_IP --miku-video <out dir>
 *
 * Needs the bench's Live2D setup: the glue built (cd native/live2d-render && make glue SDK=...), the model in
 * bench/.data/live2d-models (node bench/live2d.js <model3.json>), Docker. Push to the car with
 * scripts/deploy.sh root@$CAR_IP --miku-loop <out dir>. The frames never go in this repo: the art is its owner's.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
const DIR = path.join(ROOT, "native", "live2d-render");
const MODELS = path.join(ROOT, "bench", ".data", "live2d-models");
const LAYOUT = path.join(ROOT, "apps", "custom_hud", "hud", "layouts", "miku_live2d.json");
const POSE_DIR = path.join(ROOT, "apps", "custom_hud", "hud");
const MODEL_ON_CAR = "/var/opt/live2d-render/models/RetrynowMiku/RetrynowMiku.model3.json";
// a cell: her whole 324x278 picture, 1:1, in whole ETC2 blocks (2 empty rows under her); 6 x 7 cells an atlas
// (1944 x 1960, under the 2048 the KOMBI has drawn), 42 frames
const CELL = [324, 280];
const COLS = 6,
  ROWS = 7,
  MAX_ATLASES = 4;
// live Miku's own rate (miku_live's LIVE_FPS, the liveFps setting's default): 159 frames over her 7.94 s idle
const FPS = 20;
const WARM_LOOPS = 2; // physics settles over these; the next loop is kept

const VIDEO = process.argv.includes("--video");
const out = path.resolve(process.argv.slice(2).find((a) => a !== "--video") || path.join(ROOT, "bench", ".data", "custom_hud", "miku-loop"));
const etc2 = require("../etc2");
// the widget's hud/ data comes packed in the app; here nothing is read from it
const HUD_DATA = path.join(ROOT, "shared", "hud_data.js");
require.cache[HUD_DATA] = /** @type {*} */ ({ id: HUD_DATA, filename: HUD_DATA, loaded: true, exports: { json: () => ({}), buffer: () => null } });
const live = require("../../shared/widgets/miku_live");
const { rigOf, parseValues } = require("../../shared/widgets/miku_live/pose");

const layout = JSON.parse(fs.readFileSync(LAYOUT, "utf8"));
const widget = layout.widgets.find((w) => w.type === "miku_live");
const config = JSON.parse(fs.readFileSync(path.join(POSE_DIR, widget.pose), "utf8"));
const period = config.close.idle.period;
const W = Math.floor(widget.w / 4) * 4,
  H = Math.floor(widget.h / 2) * 2;
const fps = VIDEO ? 30 : FPS,
  frames = Math.round(period * fps),
  step = (period * 1000) / frames; // ms a frame, so the loop is a whole number of them
if (!VIDEO && frames > COLS * ROWS * MAX_ATLASES) throw new Error(frames + " frames, more than " + MAX_ATLASES + " atlases hold");

/** A HUD standing still: no g, no indicator, no slope. */
const hud = {
  car: { data: () => ({ speed: 0, gLong: 0, gLat: 0 }) },
  _raw: (/** @type {string} */ k) => (k === "speed" ? 0 : null),
  _turnSide: () => 0,
  setting: () => undefined,
  target: "hud",
  log: { info() {}, warn() {}, trace() {}, detail() {}, dump() {} },
};

/**
 * live2d-render --bake on a file of messages, in Docker.
 * @param {string} file
 * @returns {{ stdout: Buffer, stderr: string }}
 */
function bake(file) {
  const image = spawnSync("make", ["-s", "-C", DIR, "image"], { encoding: "utf8" });
  if (image.status !== 0) throw new Error("live2d-render's Docker image: " + image.stderr);
  const bin = fs.existsSync(path.join(DIR, "build", "target", "live2d-render")) ? "/w/build/target/live2d-render" : "/w/prebuilt/live2d-render";
  const r = spawnSync(
    "docker",
    ["run", "--rm", "--platform", "linux/amd64", "-v", DIR + ":/w:ro", "-v", MODELS + ":/var/opt/live2d-render/models:ro",
      "-v", path.dirname(file) + ":/in:ro", image.stdout.trim(),
      "/lib64/ld-linux-x86-64.so.2", bin, "--software", "--sdk", "/w/build/sdk", "--state", "/tmp/state", "--bake", "/in/" + path.basename(file)],
    { maxBuffer: 1 << 30 },
  );
  const stderr = String(r.stderr);
  if (r.status !== 0) throw new Error("live2d-render --bake failed:\n" + stderr);
  return { stdout: r.stdout, stderr };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "miku-loop-"));
const open = Object.assign(live.test.openMessage(hud, { w: widget, config }), { model: MODEL_ON_CAR, fps, core: 1 });

// 1. her defaults (the rig's rest), from an open alone
fs.writeFileSync(path.join(tmp, "open.jsonl"), JSON.stringify(open) + "\n");
const opened = bake(path.join(tmp, "open.jsonl")).stderr.split("\n").map((l) => /^reply (\{.*"opened".*\})$/.exec(l)).find(Boolean);
if (!opened) throw new Error("live2d-render didn't open the model");
const rig = rigOf(config, config.expressions || {}, parseValues(JSON.parse(opened[1]).defaults));

// 2. the messages: what the widget sends each frame, standing still with the expressions on, eyes open
/** @type {*} */
const state = { w: widget, config, rig, sent: {}, zoom: 1, zoomT: 1, stillMs: 1e9, idleMs: 0, blinkNext: 1e15, blinkAt: -1e12 };
const lines = [JSON.stringify(open)];
state.live = { connected: true, send: (/** @type {*} */ m) => lines.push(JSON.stringify(m)) };
const total = (WARM_LOOPS + 1) * frames;
let t0 = 1e6;
state.at = state.idleAt = t0;
for (let k = 0; k < total; k++) {
  live.update(hud, state, t0 + k * step, k === 0);
  lines.push(JSON.stringify({ t: "tick", n: 1 }));
}
fs.writeFileSync(path.join(tmp, "loop.jsonl"), lines.join("\n") + "\n");
console.log("baking " + total + " frames (" + WARM_LOOPS + " loops to settle her physics, then " + frames + " kept), " + W + "x" + H + " ...");
const raw = bake(path.join(tmp, "loop.jsonl")).stdout;
const size = W * H * 1.5;
if (raw.length !== total * size) throw new Error("got " + raw.length + " bytes, expected " + total * size);
if (VIDEO) {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "idle30.yuv"), raw.subarray(WARM_LOOPS * frames * size));
  fs.writeFileSync(
    path.join(out, "idle30.json"),
    JSON.stringify({ _about: "KOMBI drop test 3 (tools/live2d_bake/idle_loop.js --video): live Miku's idle loop as live2d-render's 4:2:0 frames",
      period, frames, fps, w: W, h: H, frameBytes: size }, null, 1) + "\n",
  );
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("wrote " + out + "/idle30.yuv: " + frames + " frames at 30 fps, " + ((frames * size) / 1048576).toFixed(1) + " MiB");
  process.exit(0);
}

// her picture in the cell: shrunk to fit when the cell is smaller, else 1:1 at its top left, the rest black
const PIC = [Math.min(W, CELL[0]), Math.min(H, CELL[1])];

/**
 * A 4:2:0 frame (BT.601, studio range, as live2d-render writes it) to RGBA in a cell (PIC, box filter).
 * @param {Buffer} f
 * @returns {Uint8Array} CELL RGBA
 */
function toCell(f) {
  const rgb = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const Y = f[y * W + x] - 16,
        uvRow = W * H + (y >> 1) * W,
        U = f[uvRow + (x >> 1)] - 128,
        V = f[uvRow + W / 2 + (x >> 1)] - 128;
      const i = (y * W + x) * 3;
      rgb[i] = 1.164 * Y + 1.596 * V;
      rgb[i + 1] = 1.164 * Y - 0.392 * U - 0.813 * V;
      rgb[i + 2] = 1.164 * Y + 2.017 * U;
    }
  const [cw, ch] = PIC,
    o = new Uint8Array(CELL[0] * CELL[1] * 4);
  for (let p = 3; p < o.length; p += 4) o[p] = 255;
  for (let cy = 0; cy < ch; cy++)
    for (let cx = 0; cx < cw; cx++) {
      const x0 = (cx * W) / cw, x1 = ((cx + 1) * W) / cw, y0 = (cy * H) / ch, y1 = ((cy + 1) * H) / ch;
      const sum = [0, 0, 0];
      let wsum = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++)
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const wgt = (Math.min(x + 1, x1) - Math.max(x, x0)) * (Math.min(y + 1, y1) - Math.max(y, y0));
          const i = (y * W + x) * 3;
          sum[0] += rgb[i] * wgt;
          sum[1] += rgb[i + 1] * wgt;
          sum[2] += rgb[i + 2] * wgt;
          wsum += wgt;
        }
      const p = (cy * CELL[0] + cx) * 4;
      for (let c = 0; c < 3; c++) o[p + c] = Math.max(0, Math.min(255, Math.round(sum[c] / wsum)));
      o[p + 3] = 255;
    }
  return o;
}

// 3. the kept loop into atlases
const per = COLS * ROWS,
  count = Math.ceil(frames / per);
/** @type {{ rgba: Uint8Array, w: number, h: number }[]} */
const atlases = [];
for (let a = 0; a < count; a++) {
  const n = Math.min(per, frames - a * per),
    rows = Math.ceil(n / COLS),
    aw = COLS * CELL[0],
    ah = rows * CELL[1],
    rgba = new Uint8Array(aw * ah * 4);
  for (let j = 0; j < n; j++) {
    const k = a * per + j,
      cell = toCell(raw.subarray((WARM_LOOPS * frames + k) * size, (WARM_LOOPS * frames + k + 1) * size)),
      ox = (j % COLS) * CELL[0],
      oy = Math.floor(j / COLS) * CELL[1];
    for (let y = 0; y < CELL[1]; y++) rgba.set(cell.subarray(y * CELL[0] * 4, (y + 1) * CELL[0] * 4), ((oy + y) * aw + ox) * 4);
  }
  atlases.push({ rgba, w: aw, h: ah });
}
console.log("encoding " + count + " ETC2 atlases ...");
etc2.encodeMany(atlases).then((outs) => {
  fs.mkdirSync(out, { recursive: true });
  fs.readdirSync(out).filter((f) => /^loop\d\.etc2$/.test(f)).forEach((f) => fs.unlinkSync(path.join(out, f)));
  outs.forEach((buf, a) => fs.writeFileSync(path.join(out, "loop" + a + ".etc2"), buf));
  const info = {
    _about: "Miku Live2D's stand-in (tools/live2d_bake/idle_loop.js): live Miku's idle loop, " + frames + " frames over " + period + " s, from live2d-render",
    period,
    frames,
    cell: CELL,
    content: PIC,
    cols: COLS,
    rows: ROWS,
    atlases: atlases.map((a) => [a.w, a.h]),
    picture: [W, H],
  };
  fs.writeFileSync(path.join(out, "loop.json"), JSON.stringify(info, null, 1) + "\n");
  fs.rmSync(tmp, { recursive: true, force: true });
  const mib = outs.reduce((s, b) => s + b.length, 0) / 1048576;
  console.log("wrote " + out + ": " + frames + " frames in " + count + " atlases, " + mib.toFixed(1) + " MiB");
});

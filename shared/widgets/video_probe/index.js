"use strict";
/**
 * video_probe: tests for the KOMBI drops (Nov 15 to Dec 11 2026, the KOMBI's E10603 "Ethernet: communication fault
 * due to control unit reset"). Every drop had live Miku's video layer in the HUD scene, four of them before she had
 * sent a frame; baked Miku, with no video layer, never dropped. This makes the same video layer on a connection of
 * its own (as live2d-render has): her size (324x278: an R8 4:2:0 atlas 324x417) at her place.
 *
 * Empty (layout miku_probe): hidden and never fed. A drop means the layer itself is enough.
 * Fed ("feed": true, layout miku_probe_feed): synthetic frames at her rate and size, about her bandwidth (30 fps,
 * FEED_ROWS of the atlas new noise each frame: about 100 KB a frame, 3 MB/s, as hers on the car), from FEED_DELAY_MS
 * after the layout loads (live Miku waits for the display too). Drawn at FEED_OPACITY, on top: cluster-render writes
 * only a video it counts as seen (opacity above 0), and 1% noise doesn't show. A drop means the amount of video is
 * enough, whatever the picture; none points at something of live Miku's own.
 * Played ("play": true, layout miku_probe_loop, no baked Miku): her idle loop at 30 fps, live2d-render's own 4:2:0
 * frames baked off the car (tools/live2d_bake/idle_loop.js --video, pushed by scripts/deploy.sh --miku-video to the
 * app's data/miku-loop/idle30.yuv), shown as live Miku is, from FEED_DELAY_MS on: her picture and bandwidth, no
 * live2d-render. A drop means the video of her is enough; none points at live2d-render (or its timing).
 */
const fs = require("fs");
const path = require("path");
const { ClusterRender } = require("../../cluster_render_client.js");

/** @typedef {import("../../engine/app").App} App */
/** @typedef {import("../../engine/app").Widget} Widget */
/** @typedef {import("../../engine/app").WidgetState} WidgetState */
/**
 * @typedef {WidgetState & { probe?: ?ClusterRender, probeRef?: number, feedTimer?: ?NodeJS.Timer,
 *   startTimer?: ?NodeJS.Timer, logTimer?: ?NodeJS.Timer, fd?: ?number }} ProbeState
 */

const FEED_DELAY_MS = 30000;
const FEED_OPACITY = 0.01;
const FEED_ROWS = 0.75; // the share of the atlas's rows given new noise each frame
const LOG_MS = 60000;
const VIDEO_DIR = "miku-loop"; // in the app's data folder: idle30.json, idle30.yuv


/**
 * Noise to copy frames from: random bytes, twice the atlas so any offset has a whole frame after it.
 * @param {number} n
 * @returns {Buffer}
 */
function noise(n) {
  const b = Buffer.allocUnsafe(n * 2);
  let x = 0x9e3779b9;
  for (let i = 0; i < b.length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    b[i] = x & 0xff;
  }
  return b;
}

module.exports = {
  type: "video_probe",
  fields: ["x", "y", "w", "h"],
  docs: `A video layer at the widget's rect (w rounded down to a multiple of 4, h to 2) on a connection of its own: the
KOMBI drop tests. Without "feed": hidden and never sent a frame (layout miku_probe). "feed": true: synthetic noise
frames at about live Miku's bandwidth, drawn at 1% opacity on top, from 30 s after it loads (layout miku_probe_feed).
"play": true: her idle loop video (data/miku-loop/idle30.yuv, tools/live2d_bake/idle_loop.js --video) at full opacity
(layout miku_probe_loop). Optional "fps" (30).`,
  external: true,

  /**
   * @param {App} hud
   * @param {Widget} w
   * @param {ProbeState} state
   */
  create(hud, w, state) {
    const anyW = /** @type {*} */ (w);
    const play = !!anyW.play;
    const feed = !!anyW.feed || play;
    const fps = Math.max(1, Math.min(30, Number(anyW.fps) || 30));
    const c = new ClusterRender(hud.ctx.spec.id + "_probe", hud.socketPath);
    const vw = Math.floor(w.w / 4) * 4,
      vh = Math.floor(w.h / 2) * 2;
    state.probe = c;
    const ref = c.video({
      target: hud.target,
      klass: "content",
      x: w.x,
      y: w.y,
      z: feed && !play ? 100 : w.z || 0,
      w: vw,
      h: vh,
      visible: feed && !play, // her loop shows once it plays, as live Miku's layer does
      opacity: feed && !play ? FEED_OPACITY : 1,
      vw,
      vh,
      fps,
    });
    state.probeRef = ref;
    c.connect();
    if (!feed) {
      hud.log.info("video probe: a hidden " + vw + "x" + vh + " video layer, never fed (ref " + ref + ")");
      return;
    }
    const n = c.frameBytes(ref);
    /** @type {?{ frames: number, fd: number }} */
    let video = null;
    if (play) {
      const dir = path.join(hud.ctx.dataDir || ".", VIDEO_DIR);
      try {
        const info = JSON.parse(fs.readFileSync(path.join(dir, "idle30.json"), "utf8"));
        if (info.w !== vw || info.h !== vh || info.frameBytes !== n) throw new Error("its frames are " + info.w + "x" + info.h + ", the layer " + vw + "x" + vh);
        const fd = fs.openSync(path.join(dir, "idle30.yuv"), "r");
        if (fs.fstatSync(fd).size < info.frames * n) throw new Error("idle30.yuv is shorter than " + info.frames + " frames");
        video = { frames: info.frames, fd };
        state.fd = fd;
      } catch (err) {
        hud.log.warn("video probe: no idle loop video in data/" + VIDEO_DIR + " (" + ((err && err.message) || err) +
          "): push it with scripts/deploy.sh --miku-video; nothing played");
        c.set(ref, { visible: false });
        return;
      }
      hud.log.info("video probe: her idle loop, " + video.frames + " frames of " + vw + "x" + vh + ", played at " + fps +
        " fps from " + FEED_DELAY_MS / 1000 + " s on (ref " + ref + ")");
    } else hud.log.info(
      "video probe: a " + vw + "x" + vh + " video layer at " + FEED_OPACITY * 100 + "% opacity, fed noise at " + fps +
        " fps from " + FEED_DELAY_MS / 1000 + " s on (ref " + ref + ")",
    );
    const src = video ? Buffer.alloc(0) : noise(n);
    const atlas = Buffer.alloc(n);
    const rowBytes = vw; // the atlas is vw bytes wide (Y rows, then the U and V rows)
    const rows = Math.floor(n / rowBytes);
    const changed = Math.max(1, Math.round(rows * FEED_ROWS));
    let frame = 0,
      sent = 0,
      bytes = 0,
      missed = 0;
    const tick = () => {
      if (video) {
        fs.readSync(video.fd, atlas, 0, n, (frame % video.frames) * n);
      } else {
        // a band of FEED_ROWS of the rows, moving down a row a frame, gets noise from a new offset: whole blocks change
        const first = frame % rows;
        const off = ((frame * 7919) % n) | 0;
        for (let i = 0; i < changed; i++) {
          const r = (first + i) % rows;
          src.copy(atlas, r * rowBytes, (off + i * rowBytes) % n, ((off + i * rowBytes) % n) + rowBytes);
        }
      }
      frame++;
      if (c.frame(ref, atlas)) {
        sent++;
        bytes += video ? n : changed * rowBytes;
      } else missed++;
    };
    state.startTimer = setTimeout(() => {
      state.startTimer = null;
      hud.log.info("video probe: feeding starts");
      tick();
      if (video) c.set(ref, { visible: true });
      state.feedTimer = setInterval(tick, Math.round(1000 / fps));
    }, FEED_DELAY_MS);
    state.logTimer = setInterval(() => {
      hud.log.info(
        "video probe: " + sent + " frames in the last " + LOG_MS / 1000 + " s, about " +
          Math.round(bytes / 1024 / (LOG_MS / 1000)) + " KB/s " + (video ? "given (cluster-render writes what changed)" : "changed") + ", " + missed + " not taken (not connected)",
      );
      sent = bytes = missed = 0;
    }, LOG_MS);
  },

  update() {},

  /**
   * @param {App} hud
   * @param {ProbeState} state
   */
  gone(hud, state) {
    if (state.startTimer) clearTimeout(state.startTimer);
    if (state.feedTimer) clearInterval(state.feedTimer);
    if (state.logTimer) clearInterval(state.logTimer);
    state.startTimer = state.feedTimer = state.logTimer = null;
    if (state.fd != null) {
      try {
        fs.closeSync(state.fd);
      } catch (err) {
        /* closed */
      }
      state.fd = null;
    }
    if (!state.probe) return;
    state.probe.close();
    state.probe = null;
    hud.log.info("video probe: gone");
  },
};

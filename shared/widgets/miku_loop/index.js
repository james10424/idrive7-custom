"use strict";
/**
 * The "miku_loop" widget: Miku Live2D's stand-in while live2d-render waits for the KOMBI (2 minutes after the
 * display service comes up). Live Miku's idle loop baked from live2d-render itself (tools/live2d_bake/idle_loop.js:
 * stopped, the expressions on, settled physics), played at the bake's rate in a loop and reacting to nothing. Its
 * clock is shared (hud.mikuLoopPhase), so live Miku starts her idle where the stand-in is and the handoff doesn't
 * jump. With "untilLive" it hides once live Miku is drawing (hud.liveDrawing) and shows again if she stops.
 */
const fs = require("fs");
const path = require("path");

/** @typedef {import("../../engine/app").Widget} Widget */
/** @typedef {import("../../engine/app").WidgetState} WidgetState */
/** @typedef {import("../../engine/app").App} HudApp */
/**
 * @typedef {object} LoopInfo data/miku-loop/loop.json
 * @property {number} period s
 * @property {number} frames
 * @property {number[]} cell [w, h] px
 * @property {number[]} [content] [w, h] px: her picture in the cell, from its top left (default the whole cell)
 * @property {number} cols cells a row
 * @property {number} rows rows an atlas (a full one)
 * @property {number[][]} atlases each [w, h]
 */
/**
 * @typedef {object} MikuLoopState
 * @property {?LoopInfo} [info]
 * @property {number} [frameSent] the frame the layer shows
 * @property {number} [atlasSent] its atlas (u_s goes with a change)
 * @property {boolean} [liveHidden] hidden while live Miku draws
 */

const DOCS = `effect layer; Miku Live2D's stand-in until live Miku draws: her idle loop baked by tools/live2d_bake/idle_loop.js
(from live2d-render, frames on the car in the app's data/miku-loop/ by scripts/deploy.sh --miku-loop; never in this
repo), played in a loop at the widget's rect, reacting to nothing. "untilLive": true hides it while the layout's
live Miku (miku_live) is drawing. Without the frames it draws nothing (logged)`;

const DIR = "miku-loop";
const MAX_ATLASES = 4; // four textures in one layer held on the car (Custom HUD 0.1.35)
const TICK_MS = 16; // the frame is checked this often (frames come every ~33 ms)
const ETC2_MEM_BYTES = 1; // etc2rgba: a byte a pixel

// GLSL ES 1.00: one of four atlases, the frame's cell picked by the app (u_f: atlas, cell's u0, v0, 1 when there)
const SHADER = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform sampler2D u_a0;
uniform sampler2D u_a1;
uniform sampler2D u_a2;
uniform sampler2D u_a3;
uniform vec4 u_f;
uniform vec4 u_s;
void main() {
  if (u_f.w < 0.5) { gl_FragColor = vec4(0.0); return; }
  vec2 uv = u_f.yz + v_uv * u_s.xy;
  vec4 c;
  if (u_f.x < 0.5) c = texture2D(u_a0, uv);
  else if (u_f.x < 1.5) c = texture2D(u_a1, uv);
  else if (u_f.x < 2.5) c = texture2D(u_a2, uv);
  else c = texture2D(u_a3, uv);
  gl_FragColor = c;
}
`;

/**
 * The bake's description, checked, or null (logged).
 * @param {HudApp} hud
 * @param {Widget} widget
 * @returns {?{ info: LoopInfo, dir: string }}
 */
function infoOf(hud, widget) {
  const dir = path.join(hud.ctx.dataDir || ".", DIR);
  try {
    const info = JSON.parse(fs.readFileSync(path.join(dir, "loop.json"), "utf8"));
    if (!(info.period > 0) || !(info.frames > 0) || !Array.isArray(info.cell) || !(info.cols > 0) || !(info.rows > 0) || !Array.isArray(info.atlases))
      throw new Error("loop.json: needs period, frames, cell, cols, rows, atlases");
    if (!info.atlases.length || info.atlases.length > MAX_ATLASES) throw new Error("loop.json: 1 to " + MAX_ATLASES + " atlases");
    return { info, dir };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    hud.log.warn('widget "' + widget.id + '": no stand-in frames (' + DIR + "/: " + msg.replace(/^ENOENT.*/, "not there") + ")");
    return null;
  }
}

/**
 * The atlases on a connection, uploaded once and kept across rebuilds.
 * @param {HudApp} hud
 * @param {{ info: LoopInfo, dir: string }} found
 * @param {number} ci
 * @returns {?*}
 */
function atlasesOf(hud, found, ci) {
  const key = ci + ":miku-loop";
  if (hud.atlases.has(key)) return hud.atlases.get(key);
  const client = hud._clientAt(ci),
    /** @type {Record<string, *>} */
    kept = { c: client, ci, bytes: 0, refs: [] };
  for (let a = 0; a < found.info.atlases.length; a++) {
    const [w, h] = found.info.atlases[a],
      file = path.join(found.dir, "loop" + a + ".etc2"),
      art = fs.readFileSync(file);
    if (art.length !== (w / 4) * (h / 4) * 16) throw new Error("loop" + a + ".etc2 is " + art.length + " bytes, not " + w + "x" + h + " ETC2");
    const ref = client.asset({ target: hud.target, format: "etc2rgba", w, h, sampling: "bilinear" });
    if (!ref) throw new Error("atlas " + a + " refused (" + w + "x" + h + " ETC2)");
    client.pixels(ref, null, art);
    kept["a" + a + "Ref"] = ref;
    kept.refs.push(ref);
    kept.bytes += w * h * ETC2_MEM_BYTES;
  }
  hud.atlases.set(key, kept);
  hud.log.info(
    "miku stand-in: " + found.info.frames + " frames over " + found.info.period + " s, " + found.info.atlases.length +
      " ETC2 atlases, " + (kept.bytes / 1048576).toFixed(1) + " MiB of pixel memory",
  );
  return kept;
}

/**
 * Where the stand-in is in its loop, s, at now; the same clock for every stand-in and for live Miku's handoff.
 * @param {HudApp} hud
 * @param {LoopInfo} info
 * @param {number} now
 * @returns {number}
 */
function phaseOf(hud, info, now) {
  const h = /** @type {*} */ (hud);
  if (!h.mikuLoopT0) h.mikuLoopT0 = now;
  return (((now - h.mikuLoopT0) / 1000) % info.period + info.period) % info.period;
}

module.exports = {
  type: "miku_loop",
  fields: [],
  docs: DOCS,
  /**
   * @param {HudApp} hud
   * @param {Widget} widget
   * @param {number} ci
   * @returns {?string}
   */
  shader(hud, widget, ci) {
    const found = infoOf(hud, widget);
    if (!found) return null;
    try {
      atlasesOf(hud, found, ci);
    } catch (err) {
      hud.log.warn('widget "' + widget.id + '": ' + (err instanceof Error ? err.message : err));
      return null;
    }
    return SHADER;
  },
  shaders: { "miku stand-in": SHADER },
  /**
   * @param {HudApp} hud
   * @param {Widget} widget
   * @param {WidgetState & MikuLoopState} state
   */
  create(hud, widget, state) {
    const found = infoOf(hud, widget);
    const kept = found && hud.atlases.get(state.ci + ":miku-loop");
    if (!found || !kept) return;
    state.info = found.info;
    kept.refs.forEach((/** @type {number} */ ref, /** @type {number} */ a) => state.c.bind(state.ref, "u_a" + a, ref));
    // a missing atlas's sampler reads the first (never picked)
    for (let a = kept.refs.length; a < MAX_ATLASES; a++) state.c.bind(state.ref, "u_a" + a, kept.refs[0]);
    // live Miku asks where the loop is, to start her idle there
    const info = found.info;
    /** @type {*} */ (hud).mikuLoopPhase = (/** @type {number} */ now) => phaseOf(hud, info, now);
    state.timer = setInterval(() => hud._guard("widget " + widget.id, () => hud._update(state, Date.now(), false)), TICK_MS);
  },
  /**
   * The frame now, and hidden while live Miku draws ("untilLive").
   * @param {HudApp} hud
   * @param {WidgetState & MikuLoopState} state
   * @param {number} now
   * @param {boolean} force
   */
  update(hud, state, now, force) {
    const info = state.info;
    if (!info) return;
    if (state.w.untilLive) {
      const hide = !!(/** @type {*} */ (hud).liveDrawing);
      if (hide !== !!state.liveHidden) {
        state.liveHidden = hide;
        state.c.set(state.ref, { visible: !hide });
        hud.log.info("miku: the stand-in " + (hide ? "hidden, live Miku is drawing" : "shown until live Miku draws"));
      }
      if (hide) return;
    }
    const k = Math.min(info.frames - 1, Math.floor((phaseOf(hud, info, now) / info.period) * info.frames));
    if (!force && k === state.frameSent) return;
    state.frameSent = k;
    const per = info.cols * info.rows,
      a = Math.min(info.atlases.length - 1, Math.floor(k / per)),
      j = k - a * per,
      [aw, ah] = info.atlases[a];
    // half a texel in from her picture's edges, so bilinear sampling never reads the next cell or the cell's padding
    const u0 = ((j % info.cols) * info.cell[0] + 0.5) / aw,
      v0 = (Math.floor(j / info.cols) * info.cell[1] + 0.5) / ah;
    if (force || a !== state.atlasSent) {
      state.atlasSent = a;
      const [pw, ph] = Array.isArray(info.content) ? info.content : info.cell;
      state.c.uniform(state.ref, "u_s", [(pw - 1) / aw, (ph - 1) / ah, 0, 0]);
    }
    state.c.uniform(state.ref, "u_f", [a, u0, v0, 1]);
  },
  /** @param {HudApp} hud @param {WidgetState & MikuLoopState} state */
  gone(hud, state) {
    /** @type {*} */ (hud).mikuLoopPhase = null;
  },
};

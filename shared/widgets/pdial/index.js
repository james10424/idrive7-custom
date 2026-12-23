"use strict";
/**
 * The "pdial" widget: an effect layer. One round dial of the Phantom theme (pdial.glsl): the face, or with
 * "needleOnly" its needles and hub on a layer of their own over the numbers.
 */
const { isNum } = require("../../engine/util");
const { MI_PER_KM } = require("../../car/consts");
const PDIAL = require("./shader");

const NEEDLE_TICK_MS = 33; // the needles move on their own timer at 30 Hz, not the 20 Hz tick
const NEEDLE_TAU_MS = 170; // a needle eases toward its reading: settled in about 0.5 s ("tau" on a scale: its own)
const NEEDLE_STEPS = 1000; // the needles are resent only in steps of 1/1000 of their scale
const NEEDLE_SNAP = 0.0005; // within this of the reading (half a step) a needle is there
const MAX_EASE_DT_MS = 500; // a longer gap between updates eases as if it were this long
const HUB_FRAC = 0.16; // the hub's radius of the bezel's, when "dial" gives none
const DEG = Math.PI / 180;

/** @typedef {import("../../engine/app").Widget} Widget */
/** @typedef {import("../../engine/app").WidgetState} WidgetState */
/** @typedef {import("../../engine/app").App} HudApp */
/**
 * One scale of a dial.
 * @typedef {object} DialScale
 * @property {string} signal what its needle reads (_raw)
 * @property {number[]} range [value at the start, at the end]
 * @property {number} [mid] the value at the scale's middle, each half linear
 * @property {number[]} [rangeUs] the range with US speed units ("unit": "speed")
 * @property {string} [unit] "speed": the signal is km/h, shown in mph with US units
 * @property {number} start degrees, clockwise from 12 o'clock
 * @property {number} sweep degrees, negative = anticlockwise
 * @property {number} major the long marks' spaces
 * @property {number} [majorUs] with US speed units
 * @property {number} [minor] short spaces in each (1)
 * @property {number} [step] pdiallabels: a number every this many
 * @property {number} [stepUs]
 * @property {number} [tau] the needle's easing, ms
 * @property {number} [engineSweep] ms: the needle's slow sweep when the engine starts or stops
 */
/**
 * This type's own state on its WidgetState.
 * @typedef {object} PdialState
 * @property {number[]} [ez] the eased needles
 * @property {boolean} [running] the engine, at the last update
 * @property {{ at: number, from: number }[]} [sweep] a needle's engine sweep under way: its start and where from
 */

/** @type {(define: string) => string} the shader with one pass's #define */
const variant = (define) => PDIAL.replace("#endif\nvarying", "#endif\n#define " + define + "\nvarying");
const NEEDLE = variant("NEEDLE_LAYER");

/**
 * Whether a scale shows in US units now.
 * @param {HudApp} hud
 * @param {DialScale} scale
 * @returns {boolean}
 */
function usNow(hud, scale) {
  return scale.unit === "speed" && hud._us("speed");
}

/**
 * A scale's range in the unit shown now.
 * @param {HudApp} hud
 * @param {DialScale} scale
 * @returns {number[]}
 */
function rangeNow(hud, scale) {
  return (usNow(hud, scale) && scale.rangeUs) || scale.range || [0, 1];
}

/**
 * A scale's reading as a fraction of its range, 0 without one (the needle at rest).
 * @param {HudApp} hud
 * @param {DialScale} scale
 * @returns {number}
 */
function fracNow(hud, scale) {
  const raw = hud._raw(scale.signal);
  if (!isNum(raw)) return 0;
  const range = rangeNow(hud, scale),
    value = usNow(hud, scale) ? raw * MI_PER_KM : raw;
  // "mid": the value at the scale's middle, each half linear (Grand National's oil: 110 C between 50 and 150)
  const frac =
    isNum(scale.mid) && !usNow(hud, scale)
      ? value <= scale.mid
        ? (0.5 * (value - range[0])) / (scale.mid - range[0])
        : 0.5 + (0.5 * (value - scale.mid)) / (range[1] - scale.mid)
      : (value - range[0]) / (range[1] - range[0]);
  return Math.min(1, Math.max(0, frac));
}

const DOCS = `effect layer; one round dial of the Phantom theme (pdial/pdial.glsl): "dial" [centre x, y, bezel radius, hub radius] in target px and "scales", one or two of { signal, range [lo, hi], mid (the value at the scale's middle, each half linear), start, sweep (degrees, clockwise from 12 o'clock; a negative sweep runs anticlockwise), major (the long marks' spaces), minor (short spaces in each), tau (the needle's easing in ms, 170), engineSweep (ms: when the engine starts or stops the needle crosses to its new reading in one slow sweep of this long, starting and settling very gently, in place of the easing) }; "unit": "speed" on a scale reads a km/h signal in mph with US units, over "rangeUs" with "majorUs" long spaces. Draws the black face, the chrome bezel and each scale's lit ring and marks; with "needleOnly": true the needles and the hub alone, see-through, for a layer over the numbers. A signal without a reading rests its needle at the scale's start.`;

module.exports = {
  type: "pdial",
  fields: ["dial", "scales"],
  docs: DOCS,
  usNow,
  rangeNow,
  /**
   * @param {HudApp} hud
   * @param {Widget} widget
   * @returns {string}
   */
  shader(hud, widget) {
    return widget.needleOnly ? NEEDLE : PDIAL;
  },
  shaders: { pdial: PDIAL, pdialNeedle: NEEDLE },
  /**
   * A face baked into the layout's backdrop (engine/backdrop.js): its marks differ with US speed units.
   * @param {HudApp} hud
   * @param {Widget} widget
   * @returns {string}
   */
  backdropVariant(hud, widget) {
    return (widget.scales || []).some((/** @type {DialScale} */ scale) => usNow(hud, scale)) ? "us" : "";
  },
  /**
   * @param {HudApp} hud
   * @param {Widget} widget
   * @param {WidgetState} state
   */
  create(hud, widget, state) {
    const client = state.c,
      ref = state.ref,
      dial = widget.dial;
    client.uniform(ref, "u_size", [widget.w, widget.h]);
    client.uniform(ref, "u_c", [
      dial[0] - widget.x,
      dial[1] - widget.y,
      dial[2],
      isNum(dial[3]) ? dial[3] : dial[2] * HUB_FRAC,
    ]);
    [0, 1].forEach((i) => {
      /** @type {DialScale | undefined} */
      const scale = widget.scales[i];
      client.uniform(
        ref,
        i ? "u_s2" : "u_s1",
        scale
          ? [
              scale.start * DEG,
              scale.sweep * DEG,
              (usNow(hud, scale) && scale.majorUs) || scale.major || 1,
              scale.minor || 1,
            ]
          : [0, 0, 1, 1],
      );
    });
    if (!widget.needleOnly) return;
    client.uniform(ref, "u_val", [0, 0]);
    // on the 20 Hz tick a sweeping needle visibly steps (60 Hz was tried in 0.1.106: more than it needs); a message still goes up only when a needle moves a step
    state.timer = setInterval(
      () =>
        hud._guard("widget " + widget.id, () => {
          if (!state.c.ready || hud._offScreen()) return;
          if (hud._freshData) hud._freshData();
          hud._update(state, Date.now(), false);
        }),
      NEEDLE_TICK_MS,
    );
  },
  /**
   * @param {HudApp} hud
   * @param {WidgetState & PdialState} state
   * @param {number} now
   * @param {boolean} force
   */
  update(hud, state, now, force) {
    const widget = state.w;
    if (!widget.needleOnly) return; // the face never changes
    // the needles ease toward their readings (1 - exp(-dt / tau), the same at any tick rate), down to their rest
    // when a reading goes and up from it at the start
    const dt = state.at ? Math.min(MAX_EASE_DT_MS, now - state.at) : 0;
    state.at = now;
    const ez = state.ez || (state.ez = [0, 0]);
    // the engine starting or stopping: a reading that jumps with it (the power reserve, 0 to 100) crosses in one
    // slow sweep, gentle at both ends, in place of the quick easing
    const rpm = hud._raw("rpm"),
      running = isNum(rpm) && rpm > 0,
      turned = state.running !== undefined && running !== state.running;
    state.running = running;
    const sweep = state.sweep || (state.sweep = []);
    const vals = [0, 1].map((i) => {
      /** @type {DialScale | undefined} */
      const scale = widget.scales[i];
      if (!scale) return 0;
      const target = fracNow(hud, scale);
      if (turned && scale.engineSweep) sweep[i] = { at: now, from: ez[i] };
      if (sweep[i]) {
        const x = (now - sweep[i].at) / scale.engineSweep;
        if (x < 1) {
          // smootherstep: no speed and no acceleration at either end, so it starts and settles without a kick
          ez[i] = sweep[i].from + (target - sweep[i].from) * x * x * x * (x * (x * 6 - 15) + 10);
          return Math.round(ez[i] * NEEDLE_STEPS) / NEEDLE_STEPS;
        }
        delete sweep[i];
      }
      ez[i] += (target - ez[i]) * (1 - Math.exp(-dt / (scale.tau || NEEDLE_TAU_MS)));
      if (Math.abs(ez[i] - target) < NEEDLE_SNAP) ez[i] = target; // there: the messages stop once it settles
      return Math.round(ez[i] * NEEDLE_STEPS) / NEEDLE_STEPS;
    });
    const key = vals.join("|");
    if (!force && key === state.last) return;
    state.last = key;
    state.c.uniform(state.ref, "u_val", vals);
  },
};

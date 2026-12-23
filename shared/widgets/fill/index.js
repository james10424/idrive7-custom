"use strict";
/**
 * The "fill" widget: an effect layer.
 */
const { color } = require("../../hud_themes");
const { rgba } = require("../../engine/util");
const FILL = require("./shader");
// "base": true in a layout with a baked backdrop (engine/backdrop.js): the bench's bake draws the plain fill under
// the backdrop widgets; the car draws the baked backdrop alone
const LIVE = FILL.replace("varying vec2 v_uv;\n", "#define FILL_LIVE\nvarying vec2 v_uv;\n");

/** @typedef {import("../../engine/app").Widget} Widget */
/** @typedef {import("../../engine/app").WidgetState} WidgetState */
/** @typedef {import("../../engine/app").App} HudApp */

/**
 * Whether the widget draws the baked backdrop: a base, the layout's backdrop loaded, not the bench's bake.
 * @param {HudApp} hud
 * @param {Widget} widget
 * @returns {boolean}
 */
const live = (hud, widget) => !!(widget.base && hud.backdrop && !hud.backdrop.bake && hud.backdrop.ref);

const DOCS = `effect layer; a solid colour (role "color", default "bg") over the whole widget, with an optional see-through "hole": [x, y, w, h] in target px, cut only while the bool setting "holeWhen" is on (the cluster's map window), shrunk by "holeInset" px on every side (6) with "holeRadius" px corners (28), so BMW's own cluster doesn't peek out at the window's corners. Opaque fill hides BMW's gauges under it. "base": true makes it the base layer of a layout with "backdrop": true: on the car it draws the baked backdrop (itself and every widget marked "backdrop": true, baked on the bench into one ETC2 image) and nothing else.`;

module.exports = {
  type: "fill",
  fields: [],
  docs: DOCS,
  /**
   * @param {HudApp} hud
   * @param {Widget} widget
   * @returns {string}
   */
  shader(hud, widget) {
    return live(hud, widget) ? LIVE : FILL;
  },
  shaders: { fill: FILL, fillLive: LIVE },
  BAKE: FILL,
  /**
   * @param {HudApp} hud
   * @param {Widget} widget
   * @param {WidgetState} state
   */
  create(hud, widget, state) {
    const client = state.c,
      ref = state.ref,
      theme = hud.theme;
    if (live(hud, widget)) return client.bind(ref, "u_back", /** @type {number} */ (hud.backdrop.ref));
    client.uniform(ref, "u_size", [widget.w, widget.h]);
    client.uniform(ref, "u_color", rgba(color(theme, widget.color || "bg")));
    client.uniform(ref, "u_hole", hud._hole(widget));
    client.uniform(ref, "u_holeR", [hud._holeRadius(widget)]);
  },
  /**
   * @param {HudApp} hud
   * @param {WidgetState} state
   * @param {number} now
   * @param {boolean} force
   */
  update(hud, state, now, force) {},
};

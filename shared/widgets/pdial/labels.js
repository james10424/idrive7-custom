"use strict";
/**
 * The "pdiallabels" widget: an image layer (pixels). The numbers round one scale of a pdial dial.
 */
const { color } = require("../../hud_themes");
const textRaster = require("../../hud_text");
const { usNow, rangeNow } = require("./index");

const DEG = Math.PI / 180;

/** @typedef {import("../../engine/app").Widget} Widget */
/** @typedef {import("../../engine/app").WidgetState} WidgetState */
/** @typedef {import("../../engine/app").App} HudApp */

const DOCS = `image layer; the numbers round a pdial scale: "dial" [centre x, y, the numbers' radius] in target px and "scale", the pdial's own scale entry (range, start, sweep, unit, rangeUs) plus "step" (a number every this many; "stepUs" with US speed units), each number's middle on its mark's ray; "font", "color" (fg). Painted once a build (a unit change rebuilds), only the numbers' own rectangles uploaded.`;

/**
 * Paints the scale's numbers, each centred on its mark's ray at the dial's label radius.
 * @param {HudApp} hud
 * @param {WidgetState} state
 * @returns {void}
 */
function paint(hud, state) {
  const widget = state.w,
    scale = widget.scale,
    font = widget.font,
    range = rangeNow(hud, scale),
    step = (usNow(hud, scale) && scale.stepUs) || scale.step,
    cell = textRaster.loadFont(font).metrics.cellHeight,
    rgba = color(hud.theme, widget.color || "fg");
  const rects = [],
    parts = [];
  for (let value = range[0]; value <= range[1] + 1e-6; value += step) {
    const label = String(Math.round(value)),
      angle = (scale.start + (scale.sweep * (value - range[0])) / (range[1] - range[0])) * DEG,
      labelW = textRaster.measure(label, font, 0) + 2;
    const x = Math.round(widget.dial[0] + widget.dial[2] * Math.sin(angle) - labelW / 2 - widget.x),
      y = Math.round(widget.dial[1] - widget.dial[2] * Math.cos(angle) - cell / 2 - widget.y);
    if (x < 0 || y < 0 || x + labelW > widget.w || y + cell > widget.h) continue; // outside its box: not drawn
    rects.push({ x, y, w: labelW, h: cell });
    parts.push(textRaster.drawText(labelW, cell, label, { font, color: rgba, x: 1 }));
  }
  if (rects.length) hud._blit(state, rects, Buffer.concat(parts));
}

module.exports = {
  type: "pdiallabels",
  fields: ["font", "dial", "scale"],
  docs: DOCS,
  /**
   * Baked into the layout's backdrop (engine/backdrop.js): other numbers with US speed units.
   * @param {HudApp} hud
   * @param {Widget} widget
   * @returns {string}
   */
  backdropVariant(hud, widget) {
    return widget.scale && usNow(hud, widget.scale) ? "us" : "";
  },
  image: true,
  /**
   * @param {HudApp} hud
   * @param {Widget} widget
   * @param {WidgetState} state
   */
  create(hud, widget, state) {
    paint(hud, state);
  },
  /**
   * @param {HudApp} hud
   * @param {WidgetState} state
   * @param {number} now
   * @param {boolean} force
   */
  update(hud, state, now, force) {},
};

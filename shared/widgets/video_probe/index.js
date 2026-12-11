"use strict";
/**
 * video_probe: a test for the KOMBI drops (Nov 15 to Dec 11 2026, the KOMBI's E10603 "Ethernet: communication fault
 * due to control unit reset"). Every drop had live Miku's video layer in the HUD scene, four of them before she had
 * sent a frame; baked Miku, with no video layer, never dropped. This makes the same video layer and never feeds it:
 * its own connection to cluster-render (as live2d-render has), a video layer of her size (324x278: an R8 4:2:0 atlas
 * 324x417) at her place, hidden, no frames. With baked Miku drawn beside it (layout miku_probe), a drop means the
 * layer itself is enough; none over several car starts points at what she sends into it.
 */
const { ClusterRender } = require("../../cluster_render_client.js");

/** @typedef {import("../../engine/app").App} App */
/** @typedef {import("../../engine/app").Widget} Widget */
/** @typedef {import("../../engine/app").WidgetState} WidgetState */
/** @typedef {WidgetState & { probe?: ?ClusterRender, probeRef?: number }} ProbeState */

module.exports = {
  type: "video_probe",
  fields: ["x", "y", "w", "h"],
  docs: `A hidden, empty video layer at the widget's rect (w rounded down to a multiple of 4, h to 2), on a connection of
its own, never sent a frame: the KOMBI drop test (layout miku_probe). Optional "fps" (30).`,
  external: true,

  /**
   * @param {App} hud
   * @param {Widget} w
   * @param {ProbeState} state
   */
  create(hud, w, state) {
    const anyW = /** @type {*} */ (w);
    const c = new ClusterRender(hud.ctx.spec.id + "_probe", hud.socketPath);
    const vw = Math.floor(w.w / 4) * 4,
      vh = Math.floor(w.h / 2) * 2;
    state.probe = c;
    state.probeRef = c.video({
      target: hud.target,
      klass: "content",
      x: w.x,
      y: w.y,
      z: w.z || 0,
      w: vw,
      h: vh,
      visible: false,
      vw,
      vh,
      fps: Number(anyW.fps) || 30,
    });
    c.connect();
    hud.log.info("video probe: a hidden " + vw + "x" + vh + " video layer, never fed (ref " + state.probeRef + ")");
  },

  update() {},

  /**
   * @param {App} hud
   * @param {ProbeState} state
   */
  gone(hud, state) {
    if (!state.probe) return;
    state.probe.close();
    state.probe = null;
    hud.log.info("video probe: gone");
  },
};

#!/usr/bin/env node
"use strict";
/**
 * Tests kit/runtime/kombi-reset.js off the car: a fake clock and a stand-in Diag.
 *   node tools/kombi_reset_test.js
 */
const { create, GAP_MS } = require("../kit/runtime/kombi-reset");

let failures = 0;
const ok = (name, cond) => {
  console.log((cond ? "ok   " : "FAIL ") + name);
  if (!cond) failures++;
};
const log = { info() {}, warn() {} };

/** @param {?number[]} reply what the KOMBI answers */
function rig(reply) {
  let t = 1000000;
  const sent = [];
  const diag = {
    p: {},
    init() { return this; },
    physical(target, sid, data) {
      sent.push([target, sid].concat(data));
      return Promise.resolve(reply);
    },
  };
  const r = create({ signals: {} }, log, { now: () => t, diag });
  return { r, sent, at: (ms) => { t += ms; } };
}

(async () => {
  let g = rig([0x51, 0x01]);
  ok("first press: armed, nothing sent", /press again/.test(await g.r.press()) && g.sent.length === 0);
  g.at(6000);
  ok("second press 6 s later: armed again, nothing sent", /press again/.test(await g.r.press()) && g.sent.length === 0);
  g.at(2000);
  const text = await g.r.press();
  ok("second press within 5 s: 11 01 to 0x60 only", /restarting/.test(text) && g.sent.length === 1 &&
    g.sent[0].join(",") === [0x60, 0x11, 0x01].join(","));
  g.at(1000);
  await g.r.press();
  ok("again within a minute: refused", /once a minute/.test(await g.r.press()) && g.sent.length === 1);
  g.at(GAP_MS);
  await g.r.press();
  ok("a minute later: sent again", /restarting/.test(await g.r.press()) && g.sent.length === 2);

  g = rig([0x7f, 0x11, 0x22]);
  await g.r.press();
  ok("refused by the KOMBI: says so with its reply", /refused the restart \(7F 11 22\)/.test(await g.r.press()));

  g = rig(null);
  await g.r.press();
  ok("no answer: said as possibly restarting", /no answer/.test(await g.r.press()) && g.sent.length === 1);

  console.log(failures ? "FAILED" : "all passed");
  process.exit(failures ? 1 : 0);
})();

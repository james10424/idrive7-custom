#!/usr/bin/env node
"use strict";
/**
 * Makes a recorded drive the apps' demo drive: trims data/drives/drive.json from the car (config.driveRecord,
 * shared/car/drive_record.js) and writes it to apps/custom_cluster/hud/drives/demo.json and
 * apps/custom_hud/hud/drives/demo.json, where kit/runtime/replay.js plays it in a loop.
 *
 *   node tools/drive_demo.js <drive.json>                   summary: length, top speed, per-minute speed and g
 *   node tools/drive_demo.js <drive.json> <from s> <to s>   writes the demo from that stretch
 *   node tools/drive_demo.js --remove                       back to the made-up demo drive
 *
 * Record on the car with the center screen's Record drive (switch it off, or switch the car off, to save), then
 * pull the drive:
 *   scp "root@$CAR_IP:/var/opt/public/oap/<the cluster app>/data/drives/drive.json" .   (oap/ + any folder)
 *
 * The loop restarts from the first row, so pick a stretch that starts and ends at a standstill (the summary marks
 * them). Anything identifying (the start time, the car's type line) is left out of the demo.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUTS = ["custom_cluster", "custom_hud"].map((app) => path.join(ROOT, "apps", app, "hud", "drives", "demo.json"));
const STOP_KMH = 1;

const args = process.argv.slice(2);
if (args[0] === "--remove") {
  OUTS.forEach((f) => {
    if (fs.existsSync(f)) fs.unlinkSync(f);
    console.log("removed " + path.relative(ROOT, f));
  });
  process.exit(0);
}
if (!args[0]) {
  console.error("usage: node tools/drive_demo.js <drive.json> [<from s> <to s>] | --remove");
  process.exit(1);
}
const rec = JSON.parse(fs.readFileSync(args[0], "utf8"));
const col = (name) => rec.fields.indexOf(name);
const T = 0,
  SPEED = col("speed"),
  GLONG = col("gLong"),
  GLAT = col("gLat");
const rows = rec.rows;
const lastS = rows[rows.length - 1][T] / 1000;

if (args.length < 3) {
  let top = 0;
  rows.forEach((r) => (top = Math.max(top, r[SPEED] || 0)));
  console.log(rec.start + ": " + rows.length + " rows, " + lastS.toFixed(0) + " s, top " + top.toFixed(0) + " km/h");
  console.log("  from s   km/h max   g long min/max   g lat max   standstill at s");
  for (let m = 0; m * 60 < lastS; m++) {
    const part = rows.filter((r) => r[T] >= m * 60000 && r[T] < (m + 1) * 60000);
    const max = (i) => Math.max.apply(null, part.map((r) => Math.abs(r[i] || 0)));
    const stops = [];
    part.forEach((r, k) => {
      const prev = k ? part[k - 1] : null;
      if ((r[SPEED] || 0) < STOP_KMH && (!prev || (prev[SPEED] || 0) >= STOP_KMH)) stops.push(Math.round(r[T] / 1000));
    });
    console.log(
      "  " + String(m * 60).padStart(6) + "   " + max(SPEED).toFixed(0).padStart(8) + "   " +
        (Math.min.apply(null, part.map((r) => r[GLONG] || 0)).toFixed(2) + "/" +
          Math.max.apply(null, part.map((r) => r[GLONG] || 0)).toFixed(2)).padStart(14) + "   " +
        max(GLAT).toFixed(2).padStart(9) + "   " + stops.join(" "),
    );
  }
  process.exit(0);
}

const from = Number(args[1]) * 1000,
  to = Number(args[2]) * 1000;
const part = rows.filter((r) => r[T] >= from && r[T] <= to);
if (part.length < 2) {
  console.error("nothing between " + args[1] + " and " + args[2] + " s (the drive runs 0.." + lastS.toFixed(0) + " s)");
  process.exit(1);
}
const t0 = part[0][T];
const demo = { v: rec.v, hz: rec.hz, fields: rec.fields, rows: part.map((r) => [r[T] - t0].concat(r.slice(1))) };
const ends = [part[0][SPEED], part[part.length - 1][SPEED]];
if (ends.some((v) => (v || 0) >= STOP_KMH))
  console.log("note: the stretch starts at " + (ends[0] || 0).toFixed(0) + " km/h and ends at " + (ends[1] || 0).toFixed(0) +
    " km/h: the loop will jump");
const text = JSON.stringify(demo);
OUTS.forEach((f) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  console.log("wrote " + path.relative(ROOT, f) + ": " + part.length + " rows, " + ((to - from) / 1000).toFixed(0) + " s, " +
    (text.length / 1024).toFixed(0) + " KiB");
});

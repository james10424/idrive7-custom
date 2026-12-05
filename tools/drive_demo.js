#!/usr/bin/env node
"use strict";
/**
 * Makes a recorded drive the apps' demo drive: trims data/drives/drive.json from the car (config.driveRecord,
 * shared/car/drive_record.js) and writes it to apps/custom_cluster/hud/drives/demo.json and
 * apps/custom_hud/hud/drives/demo.json, where kit/runtime/replay.js plays it in a loop.
 *
 *   node tools/drive_demo.js <drive.json>                   summary: length, top speed, per-minute speed and g
 *   node tools/drive_demo.js <drive.json> <from s> <to s>   writes the demo from that stretch
 *   node tools/drive_demo.js <drive.json> all               writes the whole drive (less the engine-off ends)
 *   node tools/drive_demo.js --remove                       back to the made-up demo drive
 *
 * Record on the car with the center screen's Record drive (switch it off, or switch the car off, to save), then
 * pull the drive:
 *   scp "root@$CAR_IP:/var/opt/public/oap/<the cluster app>/data/drives/drive.json" .   (oap/ + any folder)
 *
 * The loop restarts from the first row, so pick a stretch that starts and ends at a standstill (the summary marks
 * them). Anything identifying (the start time, the car's type line) is left out of the demo.
 *
 * The demo also gets its key events ("events": [{ name, from, to }], ms into the demo), found here: the run to top
 * speed, the hardest braking and pull-away, the sharpest corner, the most boost, the first left and right indicator,
 * and each time the car reverses. The bench (bench/page.html) offers each as a replay beside its 0 -> 100 scenario.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUTS = ["custom_cluster", "custom_hud"].map((app) => path.join(ROOT, "apps", app, "hud", "drives", "demo.json"));
const STOP_KMH = 1;
const EVENT_MAX_MS = 45000; // an event's longest
const ENGINE_OFF_RPM = 1;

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
  GLAT = col("gLat"),
  RPM = col("rpm"),
  OIL = col("oil"),
  BOOST = col("boost"),
  STAGE = col("stage"),
  TURN = col("turn");
const rows = rec.rows;
const lastS = rows[rows.length - 1][T] / 1000;

if (args.length < 3 && args[1] !== "all") {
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

let from = Number(args[1]) * 1000,
  to = Number(args[2]) * 1000;
if (args[1] === "all") {
  // the whole drive, less its ends with the engine off (rpm 0, oil read as 0 there)
  const off = (r) => (r[RPM] || 0) < ENGINE_OFF_RPM || r[OIL] === 0;
  let a = 0,
    b = rows.length - 1;
  while (a < b && off(rows[a])) a++;
  while (b > a && off(rows[b])) b--;
  from = rows[a][T];
  to = rows[b][T];
}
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
demo.events = events(demo.rows);
demo.events.forEach((e) =>
  console.log("  event " + (e.from / 1000).toFixed(0).padStart(5) + ".." + (e.to / 1000).toFixed(0).padEnd(5) + " s  " + e.name),
);
const text = JSON.stringify(demo);
OUTS.forEach((f) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  console.log("wrote " + path.relative(ROOT, f) + ": " + part.length + " rows, " + ((to - from) / 1000).toFixed(0) + " s, " +
    (text.length / 1024).toFixed(0) + " KiB");
});

/**
 * The drive's key events, each a stretch of the demo (ms), in time order.
 * @param {any[][]} rs the demo's rows
 * @returns {{ name: string, from: number, to: number }[]}
 */
function events(rs) {
  const end = rs[rs.length - 1][T];
  /** @type {{ name: string, from: number, to: number }[]} */
  const out = [];
  const add = (name, a, b) => {
    a = Math.max(0, a);
    b = Math.min(end, b, a + EVENT_MAX_MS);
    if (b - a > 2000) out.push({ name, from: Math.round(a), to: Math.round(b) });
  };
  const best = (k, sign) => rs.reduce((m, r) => ((r[k] || 0) * sign > (m[k] || 0) * sign ? r : m), rs[0]);
  const stopBefore = (t) => {
    for (let i = rs.length - 1; i >= 0; i--) if (rs[i][T] <= t && (rs[i][SPEED] || 0) < STOP_KMH) return rs[i][T];
    return 0;
  };
  const top = best(SPEED, 1);
  add("Up to " + Math.round(top[SPEED]) + " km/h", Math.max(stopBefore(top[T]), top[T] - EVENT_MAX_MS + 5000), top[T] + 5000);
  const brake = best(GLONG, -1);
  add("Hardest braking (" + Math.abs(brake[GLONG]).toFixed(2) + " g)", brake[T] - 6000, brake[T] + 4000);
  const pull = best(GLONG, 1);
  add("Hardest pull-away (" + pull[GLONG].toFixed(2) + " g)", pull[T] - 3000, pull[T] + 10000);
  const corner = rs.reduce((m, r) => (Math.abs(r[GLAT] || 0) > Math.abs(m[GLAT] || 0) ? r : m), rs[0]);
  add("Sharpest corner (" + Math.abs(corner[GLAT]).toFixed(2) + " g)", corner[T] - 8000, corner[T] + 8000);
  const boost = best(BOOST, 1);
  if ((boost[BOOST] || 0) > 0) add("Most boost (" + boost[BOOST].toFixed(2) + " bar)", boost[T] - 6000, boost[T] + 6000);
  // the first left and right indicator, from 3 s before it to 3 s after it goes off
  ["L", "R"].forEach((side) => {
    const i = rs.findIndex((r, k) => r[TURN] === side && (!k || rs[k - 1][TURN] !== side));
    if (i < 0) return;
    let j = i;
    while (j < rs.length - 1 && rs[j][TURN] === side) j++;
    add((side === "L" ? "Left" : "Right") + " indicator and turn", rs[i][T] - 3000, rs[j][T] + 3000);
  });
  // each reverse: from 3 s before R until 5 s after it leaves R
  rs.forEach((r, k) => {
    if (r[STAGE] !== "R" || (k && rs[k - 1][STAGE] === "R")) return;
    let j = k;
    while (j < rs.length - 1 && rs[j][STAGE] !== "D" && rs[j][STAGE] !== "P") j++;
    add(rs[j][STAGE] === "P" ? "Reverse and park (P)" : "Reverse, then D", r[T] - 3000, rs[j][T] + 5000);
  });
  return out.sort((a, b) => a.from - b.from);
}

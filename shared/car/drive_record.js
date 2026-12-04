"use strict";
/**
 * Drive recording (config.driveRecord): what the layouts show, 10 times a second, so a real drive can become the
 * demo drive (tools/drive_demo.js trims one into the apps' hud/drives/demo.json; kit/runtime/replay.js plays it).
 *
 * The center screen's "Record drive" (setting recordDrive) starts it; switching it off saves the drive. It also stops
 * and saves when the car goes quiet (no live data for QUIET_MS: the car switched off), when the app stops, and at
 * MAX_MS; each of those switches the setting back off, and it starts off whenever the app starts, so a saved drive
 * stays until Record drive is switched on again. Only the last drive is kept, in data/drives/drive.json (written
 * every WRITE_MS while recording, so a hard power cut loses at most that much). Only live car data is recorded.
 *
 * File: { v: 1, hz, start (ISO), car (statusVehiclePartType as logged), fields: ['t', ...], rows: [[t ms from start,
 * ...], ...] }, numbers rounded to what a gauge can show; null where the car sent nothing.
 */
const fs = require("fs");
const path = require("path");
const { isNum } = require("../engine/util");

const SETTING = "recordDrive";
const SAMPLE_MS = 100; // 10 Hz
const MAX_MS = 60 * 60000; // one drive's longest: an hour, ~2.5 MB
const QUIET_MS = 60000; // no live car data this long while recording: the car is off
const WRITE_MS = 30000;
const FILE = "drive.json";

/** The recorded fields, in file order: [name, decimals]. Strings (stage, program, turn) and 0/1 (brake) as they are. */
const FIELDS = [
  ["speed", 1], // km/h, the car's true speed
  ["hudOver", 1], // km/h, BMW's speedometer over the true speed (functionalLibraryData)
  ["rpm", 0],
  ["gear", 0], // 1.., -1 R, 0 N or P
  ["stage", null], // P R N D
  ["program", null], // D S M
  ["gLong", 3],
  ["gLat", 3],
  ["throttle", 3], // 0..1
  ["brake", null], // the brake lights, 1 / 0
  ["boost", 2], // bar
  ["torque", 0], // Nm at the crank
  ["coolant", 0], // C
  ["oil", 0], // C
  ["fuel", 3], // 0..1 of the tank
  ["range", 0], // km
  ["ambient", 1], // C
  ["volt12", 1], // V
  ["turn", null], // the indicators: L, R, LR or ""
];

/** @type {(v: *, d: ?number) => *} */
const round = (v, d) => {
  if (d === null) return v === undefined ? null : v;
  if (!isNum(v)) return null;
  const k = Math.pow(10, d);
  return Math.round(v * k) / k;
};

class DriveRecord {
  /**
   * @param {*} app the HUD app (its _raw, car, values, ctx.settings)
   * @param {string} dataDir
   */
  constructor(app, dataDir) {
    this.app = app;
    this.settings = app.ctx.settings;
    this.dir = path.join(dataDir || ".", "drives");
    this.file = path.join(this.dir, FILE);
    /** @type {any[][]} */
    this.rows = [];
    this.on = false;
    this.start = 0;
    this.wroteAt = 0;
    this.dirty = false;
    if (this.settings.get(SETTING)) this.settings.set(SETTING, false); // off whenever the app starts
    this.timer = setInterval(() => {
      try {
        this._sample();
      } catch (err) {
        app.log.warn("drive record: " + ((err && err.message) || err));
      }
    }, SAMPLE_MS);
  }

  /** @returns {void} */
  _sample() {
    const app = this.app,
      now = Date.now();
    const want = !!this.settings.get(SETTING);
    if (want && !this.on) {
      this.on = true;
      this.start = now;
      this.rows = [];
      this.dirty = false;
      app.log.info("drive record: started (Record drive off saves it to data/drives/" + FILE + ")");
    } else if (!want && this.on) this._stop(now, "Record drive switched off");
    if (!this.on) return;
    const data = app.car.data();
    if (data.demo || now - (app.car.lastCar || 0) > QUIET_MS) {
      this._stop(now, data.demo ? "demo data on" : "the car went quiet (off)");
      return;
    }
    if (now - this.start >= MAX_MS) {
      this._stop(now, MAX_MS / 60000 + " min reached");
      return;
    }
    const throttle = app._throttle();
    /** @type {Record<string, *>} */
    const v = {
      speed: data.speed,
      hudOver: app.hudOver,
      rpm: data.rpm,
      gear: data.gearGuessed ? null : data.gear,
      stage: data.stage,
      program: data.program,
      gLong: data.gLong,
      gLat: data.gLat,
      throttle: isNum(throttle) ? throttle / 100 : null,
      brake: app.brakeOn === null || app.brakeOn === undefined ? null : app.brakeOn ? 1 : 0,
      boost: app._boost(),
      torque: data.torque,
      coolant: data.coolant,
      oil: data.oil,
      fuel: app._raw("fuel"),
      range: app._raw("range"),
      ambient: app._raw("ambient"),
      volt12: app._volt12(),
      turn: app.turn,
    };
    this.rows.push([now - this.start].concat(FIELDS.map(([name, d]) => round(v[name], d))));
    this.dirty = true;
    if (now - this.wroteAt >= WRITE_MS) this._write(now);
  }

  /**
   * Saves the drive and switches Record drive off.
   * @param {number} now
   * @param {string} why
   * @returns {void}
   */
  _stop(now, why) {
    this.on = false;
    if (this.dirty) this._write(now);
    this.app.log.info(
      "drive record: saved (" + why + "), " + this.rows.length + " rows, " + Math.round((now - this.start) / 1000) +
        " s in data/drives/" + FILE,
    );
    if (this.settings.get(SETTING)) this.settings.set(SETTING, false);
  }

  /**
   * @param {number} now
   * @returns {void}
   */
  _write(now) {
    this.wroteAt = now;
    this.dirty = false;
    if (!this.rows.length) return;
    const rec = {
      v: 1,
      hz: 1000 / SAMPLE_MS,
      start: new Date(this.start).toISOString(),
      car: this.app.partTypeLine || null,
      fields: ["t"].concat(FIELDS.map((f) => f[0])),
      rows: this.rows,
    };
    try {
      fs.mkdirSync(this.dir);
    } catch (err) {
      // already there
    }
    try {
      // only the last drive: written beside it, then moved over it
      fs.writeFileSync(this.file + ".tmp", JSON.stringify(rec));
      fs.renameSync(this.file + ".tmp", this.file);
    } catch (err) {
      this.app.log.warn("drive record: " + ((err && err.message) || err));
    }
  }

  /** The app stopping (the car shutting down): saves a drive in progress. @returns {void} */
  stop() {
    clearInterval(this.timer);
    if (this.on) this._stop(Date.now(), "the app stopped");
  }
}

module.exports = { DriveRecord, FIELDS };

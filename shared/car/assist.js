"use strict";
/**
 * Driver assistance (what BMW's HUD shows of ACC, DCC, STA) and the car ahead.
 * Methods of HudApp (engine/app.js adds them to its prototype).
 */
const {
  ACC_BARS,
  ACC_SYM,
  AHEAD2_Q,
  AHEAD_Q,
  FRESH_MS,
  LDM_COLOR,
  LDM_SYM,
  REL_TAU_MS,
  STANDSTILL_KMH,
  STA_WHEEL,
  enumNum,
} = require("./consts");
const { isNum } = require("../engine/util");

const AHEAD_LOG_MS = 1000; // the car ahead's raw messages: logged at most this often per kind
const ACC_SET_NONE = 65535; // cruiseCtrlSpeedHUD: no set speed
const REL_MIN_DT_MS = 200; // the gap's rate: worked out over at least this long
const KMH_PER_MS = 3.6;
const REL_JUMP_KMH = 100; // the gap's rate past this is another car ahead (one cutting in or revealed), not a speed
const REL_STEP_KMH_S = 50; // the gap's rate changing faster than this a second is another car ahead too (two cars braking hard change it ~70)
const CLOSING_KMH = 10; // config.acc.closingKmh when unset
const GAP2_UNAVAILABLE = 255; // GapVehicleDrivingAhead's gap: the catalog's default, no data (a car without the sensor)
const HUD_SPEED_NONE = 1000; // functionalLibraryData speed at or above this: not a speed
const HUD_SPEED_LOG_MS = 30000; // the HUD speed's log line, at most this often
/** @type {(kmh: number) => number} the most a speedometer reads over at this true speed (km/h) */
const HUD_OVERREAD_MAX = (kmh) => 3 + kmh * 0.1;
const SENSOR_FRESH_MS = 5000; // the distance sensor counts as there this long after its last message

module.exports = /** @satisfies {ThisType<import("../engine/app").App>} */ ({
  /**
   * The speed BMW's HUD and speedometer show (functionalLibraryData speed, whole km/h and mph): a little above the
   * car's true speed (Vehicle2 statusCarSpeed2), as speedometers must read. Ours read 1 or 2 below BMW's (Dec 4
   * 2026). Each reading's overread (shown minus true, km/h) is kept, so _raw("speedShown") is the true speed plus it:
   * as smooth as the true speed, and matching BMW's digits. An overread outside 0..HUD_OVERREAD_MAX (a stale or bad
   * reading) is dropped. Logged every HUD_SPEED_LOG_MS while it changes, to check on the car.
   * @param {*} speed
   * @returns {void}
   */
  _onHudSpeed(speed) {
    const kmh = speed && speed.kmH,
      mph = speed && speed.mlsH;
    if (!isNum(kmh) || kmh >= HUD_SPEED_NONE) return;
    const own = this.car.data().speed;
    if (!isNum(own)) return;
    const over = kmh - own;
    this.hudKmh = kmh;
    this.hudMph = isNum(mph) && mph < HUD_SPEED_NONE ? mph : null;
    this.hudOver = over >= -1 && over <= HUD_OVERREAD_MAX(own) ? Math.max(0, over) : this.hudOver;
    const now = Date.now();
    if (now - (this.hudSpeedLogAt || 0) >= HUD_SPEED_LOG_MS && kmh !== this.hudKmhLogged) {
      this.hudSpeedLogAt = now;
      this.hudKmhLogged = kmh;
      this.log.info(
        "HUD speed " + JSON.stringify(speed) + ", true " + own.toFixed(1) + " km/h, overread " +
          (isNum(this.hudOver) ? this.hudOver.toFixed(1) : "none"),
      );
    }
  },

  /**
   * functionalLibraryData: BMW's HUD shows its driver assistance block while it has the assist symbol (ldmSym
   * with a colour), the ACC car or distance bars, or a lit (not grey) lane-assist wheel.
   * @param {import("./someip").Fields["de.bmw.infotainment.displaydataserver.DisplayDataServer"]["functionalLibraryData"]} msg
   * @returns {void}
   */
  _onAssist(msg) {
    if (!msg || typeof msg !== "object") return;
    this._onHudSpeed(msg.speed);
    const acc = msg.activeCruiseControl || {},
      sta = msg.trafficJamAssist || {};
    const sym = enumNum(msg.ldmSym, LDM_SYM),
      col = enumNum(msg.ldmSymColor, LDM_COLOR);
    const car = enumNum(acc.symbolACC, ACC_SYM),
      bars = enumNum(acc.barsColorACC, ACC_BARS);
    const wheel = enumNum(sta.steeringWheel, STA_WHEEL);
    this.accSetRaw = isNum(msg.cruiseCtrlSpeedHUD)
      ? msg.cruiseCtrlSpeedHUD
      : null;
    const raw = [
      msg.ldmSym,
      msg.ldmSymColor,
      acc.symbolACC,
      acc.barsColorACC,
      sta.steeringWheel,
    ].join(" ");
    if (raw !== this.assistRaw) {
      this.assistRaw = raw;
      this.log.info(
        "driver assistance on the HUD: symbol " +
          msg.ldmSym +
          " " +
          msg.ldmSymColor +
          ", ACC " +
          acc.symbolACC +
          " " +
          acc.barsColorACC +
          ", wheel " +
          sta.steeringWheel,
      );
    }
    this.accOn = !!car || !!bars;
    const active =
      (!!sym && !!col) ||
      !!car ||
      !!bars ||
      (!!wheel && wheel !== STA_WHEEL.LDM_STW_GREY);
    if (active === this.assistActive) return;
    this.assistActive = active;
    this._modeChanged();
  },

  /** The car-ahead messages as sent, when they change (an X3 repeats the same one every second), at most once a second,
   *  for calibrating config.acc against what BMW's HUD shows.
   * @param {string} kind
   * @param {unknown} msg
   * @returns {void}
   */
  _logAhead(kind, msg) {
    const now = Date.now(),
      line = JSON.stringify(msg);
    this.aheadLogged = this.aheadLogged || {};
    this.aheadLogAt = this.aheadLogAt || {};
    if (
      line === this.aheadLogged[kind] ||
      now - (this.aheadLogAt[kind] || 0) < AHEAD_LOG_MS
    )
      return; // each message on its own
    this.aheadLogged[kind] = line;
    this.aheadLogAt[kind] = now;
    // the history only (several a second): written out on an anomaly
    this.log.trace(
      "car ahead raw: " +
        line +
        (isNum(this.accSetRaw) && this.accSetRaw !== ACC_SET_NONE
          ? ", set speed " + this.accSetRaw
          : "") +
        ", speed " +
        this._token("speed"),
    );
  },

  /**
   * raw * factor + offset from config.acc[key].
   * @param {string} key gap, rel or set
   * @param {number} raw
   * @returns {number}
   */
  _accScale(key, raw) {
    const scale = (this.config.acc && this.config.acc[key]) || {};
    return (
      raw * (isNum(scale.factor) ? scale.factor : 1) +
      (isNum(scale.offset) ? scale.offset : 0)
    );
  },

  /**
   * The gap in m: DataFrontVehicle's while it is fresh and available (config.acc.gapFront: its steps are half
   * GapVehicleDrivingAhead's, 370 to 185 for one car on the G20), else GapVehicleDrivingAhead's while a car is measured.
   * @returns {?number}
   */
  _gapM() {
    const front = this._gapFrontM();
    return isNum(front) ? front : this._gap2M();
  },

  /**
   * DataFrontVehicle's gap in m while it is fresh and has a car, else null.
   * @returns {?number}
   */
  _gapFrontM() {
    const ahead = this.ahead;
    return ahead &&
      Date.now() - ahead.at < FRESH_MS &&
      enumNum(ahead.q, AHEAD_Q) !== AHEAD_Q.EVENT_DATA_NOT_AVAILABLE &&
      isNum(ahead.gapX)
      ? this._accScale("gapFront", ahead.gapX)
      : null;
  },

  /**
   * GapVehicleDrivingAhead's gap in m while it is fresh and a car is measured, else null.
   * @returns {?number}
   */
  _gap2M() {
    const now = Date.now(),
      ahead2 = this.ahead2;
    if (
      ahead2 &&
      now - ahead2.at < FRESH_MS &&
      ahead2.measured &&
      isNum(ahead2.gap) &&
      [
        AHEAD2_Q.FUNKTION_MELDET_FEHLER,
        AHEAD2_Q.FUNKTION_NICHT_VERFUEGBAR,
        AHEAD2_Q.SIGNAL_UNBEFUELLT,
      ].indexOf(enumNum(ahead2.q, AHEAD2_Q)) < 0
    )
      return this._accScale("gap", ahead2.gap);
    return null;
  },

  /**
   * Whether the car has a working distance sensor, a car ahead or not: GapVehicleDrivingAhead within SENSOR_FRESH_MS
   * (it comes once a second) with a gap other than GAP2_UNAVAILABLE (255, the catalog's "no data") and a qualifier
   * other than not available / unfilled. 253 and 254 (nothing measured) still count: no car ahead, the sensor is there.
   * @returns {boolean}
   */
  _gapSensor() {
    const ahead2 = this.ahead2;
    return !!ahead2 &&
      Date.now() - ahead2.at < SENSOR_FRESH_MS &&
      isNum(ahead2.raw) &&
      ahead2.raw !== GAP2_UNAVAILABLE &&
      [AHEAD2_Q.FUNKTION_NICHT_VERFUEGBAR, AHEAD2_Q.SIGNAL_UNBEFUELLT].indexOf(enumNum(ahead2.q, AHEAD2_Q)) < 0;
  },

  /**
   * The relative speed from the gap's rate of change (km/h, minus = closing), smoothed over REL_TAU_MS, from one source
   * at a time: src "front" (DataFrontVehicle, while it has a car) or "gap" (GapVehicleDrivingAhead, otherwise; its gap is
   * one byte, so it may not reach as far). Starts again (no value until the source's next gap) on a change of source, on
   * another car ahead (DataFrontVehicle's object id changed: aheadNew; a new element measured), and on a rate past
   * REL_JUMP_KMH or changing faster than REL_STEP_KMH_S, which only a change of car makes; gone without a gap.
   * @param {"front" | "gap"} src the message that came
   * @returns {void}
   */
  _gapRate(src) {
    const now = Date.now(),
      gapM = src === "front" ? this._gapFrontM() : this._gap2M(),
      prev = this.relFromGap,
      fresh = { v: null, gapM: gapM, at: now, src: src };
    if (!isNum(gapM)) {
      if (!prev || prev.src === src) this.relFromGap = null;
      return;
    }
    const newCar = src === "front" ? this.aheadNew : !!(this.ahead2 && this.ahead2.newCar);
    if (src === "front") this.aheadNew = false;
    if (!prev || prev.src !== src || newCar) {
      this.relFromGap = fresh;
      return;
    }
    const dt = now - prev.at;
    if (dt < REL_MIN_DT_MS) return;
    const inst = ((gapM - prev.gapM) / (dt / 1000)) * KMH_PER_MS;
    if (
      Math.abs(inst) > REL_JUMP_KMH ||
      (isNum(prev.v) && Math.abs(inst - prev.v) > REL_STEP_KMH_S * Math.max(1, dt / 1000))
    ) {
      this.relFromGap = fresh;
      return;
    }
    const k = 1 - Math.exp(-dt / REL_TAU_MS);
    this.relFromGap = {
      v: isNum(prev.v) ? prev.v + (inst - prev.v) * k : inst,
      gapM: gapM,
      at: now,
      src: src,
    };
  },

  /**
   * An ACC value: 'gap' m, 'rel' km/h (DataFrontVehicle's speed when sent, else the gap's rate), 'set'; null when missing or stale.
   * @param {string} key gap, rel or set
   * @returns {?number}
   */
  _acc(key) {
    const now = Date.now(),
      ahead = this.ahead;
    if (key === "gap") return this._gapM();
    if (key === "rel") {
      const own = this._raw("speed");
      if (!isNum(own) || own < STANDSTILL_KMH) return null; // standing still: "--" (the gap's rate is only noise then)
      // DataFrontVehicle's speed only once config.acc.rel says how to read it (use: true): following a car slowly on an
      // X3 it read 509, not a relative km/h; until then the gap's rate
      const relCfg = (this.config.acc && this.config.acc.rel) || {};
      if (
        relCfg.use === true &&
        ahead &&
        now - ahead.at < FRESH_MS &&
        enumNum(ahead.q, AHEAD_Q) !== AHEAD_Q.EVENT_DATA_NOT_AVAILABLE &&
        isNum(ahead.speedX)
      )
        return this._accScale("rel", ahead.speedX);
      const fromGap = this.relFromGap;
      return fromGap &&
        isNum(fromGap.v) &&
        now - fromGap.at < FRESH_MS &&
        isNum(this._gapM())
        ? fromGap.v
        : null;
    }
    if (key === "set")
      return this.assistActive &&
        isNum(this.accSetRaw) &&
        this.accSetRaw !== ACC_SET_NONE
        ? this._accScale("set", this.accSetRaw)
        : null;
    return null;
  },

  /**
   * The car ahead getting closer faster than config.acc.closingKmh (10 km/h).
   * @returns {boolean}
   */
  _closing() {
    const rel = this._acc("rel"),
      lim =
        this.config.acc && isNum(this.config.acc.closingKmh)
          ? this.config.acc.closingKmh
          : CLOSING_KMH;
    return isNum(rel) && rel < -lim;
  },
});

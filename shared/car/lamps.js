"use strict";
/**
 * Lamps: the parking brake / Auto Hold, the indicators, cruise, and the gear row's lit slot.
 * Methods of HudApp (engine/app.js adds them to its prototype).
 */
const { REGAL_GEARS, STANDSTILL_KMH } = require("./consts");
const { isNum } = require("../engine/util");

const DEMO_TURN_MS = 6000; // the demo drive's indicator: one phase this long
const DEMO_TURN_PHASES = 4; // off, left, off, right
const BLINK_HALF_MS = 400; // a turn lamp's blink: on and off this long each (1.25 Hz)
const DEMO_CRUISE_MS = 10000; // the demo drive's cruise lamp: one phase this long
const DEMO_CRUISE_PHASES = 3; // lit in the last
const DEMO_HEAT_MS = 14000; // the demo drive's HEAT STR lamp: one phase this long
const DEMO_HEAT_PHASES = 2; // lit in the second
const DEMO_DOOR_MS = 4000; // the demo drive's door lamps: one phase this long
/** @type {string[]} the demo drive's door lamps, one a phase in this order ("" none) */
const DEMO_DOORS = ["", "", "fl", "fr", "rl", "rr", "hood", "trunk"];

module.exports = /** @satisfies {ThisType<import("../engine/app").App>} */ ({
  /** The Grand National lamps. Brake: the brake lights (the demo drive: while slowing). Turn: blinking at 1.25 Hz while the car says
   *  that side (hazards: both); the demo drive blinks left now and then. Cruise: BMW's ACC car or bars up. */
  /** The Grand National left lamp: 'park' (the parking brake set: red PARK BRAKE), 'hold' (Auto Hold holding the car: green AUTO
   *  HOLD) or null. The demo drive: parked in P, holding at a standstill otherwise.
   * @returns {?string}
   */
  _brakeLamp() {
    /** @type {(value: *) => boolean} */
    const known = (value) => value === true || value === false;
    const parkBrake = known(this.parkBrake)
      ? this.parkBrake
      : known(this.parkBrakeVsm)
        ? this.parkBrakeVsm
        : known(this.parkBrakeCds)
          ? this.parkBrakeCds
          : null;
    if (parkBrake === true) return "park";
    if (this.autoHold === "hold") return "hold";
    const data = this.car.data();
    if (
      parkBrake === null &&
      this.autoHold === null &&
      data.demo &&
      isNum(data.speed) &&
      data.speed < STANDSTILL_KMH
    )
      return data.stage === "P" ? "park" : "hold";
    return null;
  },

  /** Which way the indicator points, held while it is on (not blinking): -1 left, 1 right, 0 none or hazards. Always 0
   *  unless config.indicators (the Miku character points that way only then).
   * @returns {number}
   */
  _turnSide() {
    if (this.config.indicators !== true) return 0;
    const now = Date.now();
    // the car's last report, kept until the next: the car sends the indicators when they change, so a signal on for more
    // than a few seconds is still on (a 5 s timeout dropped it, and Miku's close-up turned back to straight ahead)
    let turn = this.turn;
    const rec = this.car.data();
    if (turn === null && rec.demo && typeof rec.turn === "string") turn = rec.turn; // a recorded demo drive's
    else if (turn === null && rec.demo)
      turn =
        Math.floor(now / DEMO_TURN_MS) % DEMO_TURN_PHASES === 1
          ? "L"
          : Math.floor(now / DEMO_TURN_MS) % DEMO_TURN_PHASES === 3
            ? "R"
            : "";
    return turn === "L" ? -1 : turn === "R" ? 1 : 0;
  },

  /**
   * A Grand National turn lamp lit now (blinking at 1.25 Hz).
   * @param {string} side 'L' or 'R'
   * @returns {boolean}
   */
  _turnLit(side) {
    const now = Date.now();
    // the car's last report, kept until the next: the car sends the indicators when they change, so a signal on for more
    // than a few seconds is still on (a 5 s timeout dropped it, and Miku's close-up turned back to straight ahead)
    let turn = this.turn;
    const rec = this.car.data();
    if (turn === null && rec.demo && typeof rec.turn === "string") turn = rec.turn; // a recorded demo drive's
    else if (turn === null && rec.demo)
      turn =
        Math.floor(now / DEMO_TURN_MS) % DEMO_TURN_PHASES === 1 ? "L" : "";
    return (
      !!turn &&
      turn.indexOf(side) >= 0 &&
      Math.floor(now / BLINK_HALF_MS) % 2 === 0
    );
  },

  /**
   * The Grand National CRUISE lamp lit: BMW's ACC car or bars up.
   * @returns {boolean}
   */
  _cruiseLit() {
    return (
      this.accOn ||
      (!!this.car.data().demo &&
        Math.floor(Date.now() / DEMO_CRUISE_MS) % DEMO_CRUISE_PHASES === 2)
    );
  },

  /**
   * The Grand National HEAT STR lamp lit: the heated steering wheel on (SteeringWheelClimate heatingState).
   * @returns {boolean}
   */
  _heatLit() {
    if (this.wheelHeat !== null) return this.wheelHeat;
    return (
      !!this.car.data().demo &&
      Math.floor(Date.now() / DEMO_HEAT_MS) % DEMO_HEAT_PHASES === 1
    );
  },

  /**
   * A Grand National door lamp lit: that one open (DoorsWindowsRoofMirrors, config.lamps). The demo drive opens each in turn.
   * @param {string} which fl fr rl rr hood trunk, or "any" (any of the six)
   * @returns {boolean}
   */
  _doorOpen(which) {
    /** @type {?Record<string, ?boolean>} */
    let doors = this.doors;
    if (!doors && this.car.data().demo) {
      const k = DEMO_DOORS[Math.floor(Date.now() / DEMO_DOOR_MS) % DEMO_DOORS.length];
      doors = k ? { [k]: true } : {};
    }
    if (!doors) return false;
    const d = doors;
    if (which === "any") return Object.keys(d).some((k) => d[k] === true);
    return d[which] === true;
  },

  /**
   * The Grand National gear row's lit slot (REGAL_GEARS: P 0, R 1, N 2, D 3, S and M 4), -1 for none.
   * @returns {number}
   */
  _regalGear() {
    const stage = this._token("stage");
    return Object.prototype.hasOwnProperty.call(REGAL_GEARS, stage)
      ? REGAL_GEARS[stage]
      : -1;
  },
});

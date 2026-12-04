"use strict";
/**
 * The KOMBI's fault memory, read when its display service comes back (config.kombiFaults): read-only UDS 19 over the
 * head unit's diagnostic link (kit/readonly-diag.js, which refuses anything but reads).
 *
 * On Nov 15 and Dec 3 2026 the KOMBI dropped off the car's network (no ARP reply, no answer to the IPsec tunnel's
 * IKE) until the car restarted, and with it the display service: BMW's map and every layer of ours gone. The head
 * unit's journal keeps only minutes and the KOMBI's own log isn't reachable, so its fault memory is the one record
 * from its side: a reset, watchdog or Ethernet fault, with its snapshot (BMW stores mileage and time there).
 *
 * Read 60 s after the app starts (a baseline) and 20 s after the display service is back from "display service not
 * available" (reported by cluster-render on our target). The KOMBI answers 19 02 FF with every code it supports (159
 * on the M340i, Dec 4 2026), nearly all "not tested since cleared" (status 50) or passed (40). Each read logs only the
 * faults (a status with any of FAULT_BITS: failing, pending, confirmed, failed since cleared, warning lamp), each with
 * its status spelled out, and a count of the rest. For a fault not seen before, whose status changed, or failing right
 * now, it also logs its snapshot (19 04 <DTC> FF) and extended data (19 06 <DTC> FF) as raw bytes. What was seen is
 * kept in data/kombi_faults.json, so a car restart doesn't log the same details again.
 */
const fs = require("fs");
const path = require("path");

const KOMBI = 0x60; // the instrument cluster's diagnostic address
const STATUS_MASK = 0xff; // every code it has, whatever its status
const START_MS = 60000; // the baseline read after the app starts
const BACK_MS = 20000; // the read after the display service came back
const DETAILS_MAX = 12; // codes whose snapshot and extended data are asked in one read
const TIMEOUT_MS = 4000;
const DOWN = /display service not available/;
// UDS DTC status bits that mean a fault: testFailed 01, testFailedThisOperationCycle 02, pendingDTC 04, confirmedDTC 08,
// testFailedSinceLastClear 20, warningIndicatorRequested 80 (10 and 40 are only "not tested yet")
const FAULT_BITS = 0xaf;
const STATUS_WORDS = [
  [0x01, "failing now"],
  [0x02, "failed this cycle"],
  [0x04, "pending"],
  [0x08, "confirmed"],
  [0x20, "failed since cleared"],
  [0x80, "warning lamp"],
];

/** @type {(status: number) => string} */
const statusText = (status) =>
  STATUS_WORDS.filter(([bit]) => status & bit)
    .map(([, word]) => word)
    .join(", ");

/** @type {(bytes: number[]) => string} */
const hexBytes = (bytes) => bytes.map((b) => (b < 16 ? "0" : "") + b.toString(16)).join(" ");

class KombiFaults {
  /**
   * @param {*} signals the app's ctx.signals
   * @param {*} log
   * @param {string} dataDir
   */
  constructor(signals, log, dataDir) {
    this.log = log;
    this.file = path.join(dataDir || ".", "kombi_faults.json");
    this.down = false;
    this.downAt = 0;
    this.timer = null;
    this.reading = false;
    /** @type {Record<string, number>} code -> its status when last logged in detail */
    this.seen = {};
    try {
      this.seen = JSON.parse(fs.readFileSync(this.file, "utf8")) || {};
    } catch (err) {
      this.seen = {};
    }
    this.link = null;
    try {
      const { ReadOnlyDiag } = require("../kit/readonly-diag");
      this.parse = require("../kit/diag").parseDtcReply;
      this.link = new ReadOnlyDiag(signals, log);
      this.link.init().catch((err) => log.info("kombi faults: no diagnostic link: " + ((err && err.message) || err)));
    } catch (err) {
      log.info("kombi faults off: " + ((err && err.message) || err));
      return;
    }
    this._later(START_MS, "at start");
  }

  /**
   * Our target's state from cluster-render: a read 20 s after it's back from "display service not available".
   * @param {string} state
   * @param {?string} reason
   * @returns {void}
   */
  display(state, reason) {
    if (DOWN.test(reason || "")) {
      if (!this.down) this.downAt = Date.now();
      this.down = true;
      return;
    }
    if (!this.down) return;
    this.down = false;
    const away = Math.round((Date.now() - this.downAt) / 1000);
    this._later(BACK_MS, "after the display service came back (away " + away + " s, now " + state + ")");
  }

  /**
   * @param {number} ms
   * @param {string} why
   * @returns {void}
   */
  _later(ms, why) {
    if (!this.link) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.read(why).catch((err) => this.log.warn("kombi faults: " + ((err && err.message) || err)));
    }, ms);
  }

  /**
   * One read: every code and its status, then the details of the new or changed ones.
   * @param {string} why
   * @returns {Promise<void>}
   */
  async read(why) {
    if (!this.link || this.reading) return;
    this.reading = true;
    try {
      const params = [0x02, STATUS_MASK];
      const uds = await this._ask(params);
      if (!uds) {
        this.log.info("kombi faults " + why + ": no answer from the KOMBI (0x60)");
        return;
      }
      const list = this.parse(uds, params);
      if (!list.ok) {
        this.log.info("kombi faults " + why + ": refused (" + hexBytes(uds) + ")");
        return;
      }
      const faults = list.dtcs.filter((d) => d.status & FAULT_BITS);
      this.log.info(
        "kombi faults " + why + ": " + faults.length + " of " + list.dtcs.length + " codes" +
          (faults.length
            ? ": " + faults.map((d) => d.code + " status " + hexBytes([d.status]) + " (" + statusText(d.status) + ")").join(", ")
            : "") +
          "; the rest not tested or passed",
      );
      const fresh = faults.filter((d) => this.seen[d.code] !== d.status || d.status & 0x01).slice(0, DETAILS_MAX);
      for (const d of fresh) {
        const code = parseInt(d.code, 16),
          dtc = [(code >> 16) & 0xff, (code >> 8) & 0xff, code & 0xff];
        const snap = await this._ask([0x04].concat(dtc, [0xff]));
        const ext = await this._ask([0x06].concat(dtc, [0xff]));
        this.log.info(
          "kombi fault " + d.code + " status " + hexBytes([d.status]) +
            ": snapshot " + (snap ? hexBytes(snap) : "no answer") +
            "; extended " + (ext ? hexBytes(ext) : "no answer"),
        );
        this.seen[d.code] = d.status;
      }
      const kept = {};
      for (const d of faults) if (this.seen[d.code] !== undefined) kept[d.code] = this.seen[d.code];
      const pruned = Object.keys(this.seen).length !== Object.keys(kept).length;
      this.seen = kept;
      if (fresh.length || pruned) this._save();
    } finally {
      this.reading = false;
    }
  }

  /**
   * One 19 request to the KOMBI: its reply (59 .. or 7F 19 ..), or null.
   * @param {number[]} params the bytes after 0x19
   * @returns {Promise<?number[]>}
   */
  async _ask(params) {
    if (!this.link) return null;
    this.link.wake(KOMBI);
    const uds = await this.link.physical(
      KOMBI,
      0x19,
      params,
      TIMEOUT_MS,
      /** @param {number[]} u */ (u) => (u[0] === 0x59 && u[1] === params[0]) || (u[0] === 0x7f && u[1] === 0x19),
    );
    return uds ? Array.from(uds) : null;
  }

  /** @returns {void} */
  _save() {
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.seen));
    } catch (err) {
      this.log.warn("kombi_faults.json: " + ((err && err.message) || err));
    }
  }

  /** @returns {void} */
  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.link) this.link.cancel();
  }
}

module.exports = { KombiFaults, KOMBI };

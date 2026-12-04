'use strict';
/**
 * replay.js - a recorded drive as the demo drive (Car.setReplay): the same sample(now) as sim.js, played in a loop.
 *
 * The recording is shared/car/drive_record.js's file (trimmed by tools/drive_demo.js): { hz, fields: ['t', ...],
 * rows: [[t ms, ...], ...] }. Numbers are interpolated between rows; strings, the gear and the brake hold the
 * earlier row's. A missing field (null) stays missing, so the app's own made-up value stands in.
 */
const STEP = { gear: 1, brake: 1 };   // numbers that jump, not glide

class Replay {
    constructor(rec) {
        this.fields = rec.fields.slice(1);
        this.rows = rec.rows;
        this.t0 = Date.now();
        this.dur = rec.rows[rec.rows.length - 1][0] + 1000 / (rec.hz || 10);
        this.i = 0;
    }

    /** The recording plays as it was driven; the app's redline doesn't change it. */
    setRedline() {}

    sample(now) {
        now = now || Date.now();
        const t = (now - this.t0) % this.dur, rows = this.rows;
        if (t < rows[this.i][0]) this.i = 0;
        while (this.i < rows.length - 1 && rows[this.i + 1][0] <= t) this.i++;
        const a = rows[this.i], b = rows[Math.min(this.i + 1, rows.length - 1)];
        const f = b[0] > a[0] ? Math.min(1, (t - a[0]) / (b[0] - a[0])) : 0;
        const out = {};
        this.fields.forEach((name, k) => {
            const x = a[k + 1], y = b[k + 1];
            if (x === null || x === undefined) return;
            out[name] = typeof x === 'number' && typeof y === 'number' && !STEP[name] ? x + (y - x) * f : x;
        });
        return out;
    }
}

module.exports = Replay;

'use strict';
/**
 * kombi-reset.js - restarts the instrument cluster (the KOMBI: the dash display with the speedometer and gauges, not
 * the head unit) from an app's menu: UDS 11 01 (ECUReset, hard reset) to the KOMBI's diagnostic address 0x60.
 *
 * The one write this kit allows beside readonly-diag.js's reads: its Diag is private to this module and sends exactly
 * that request to exactly that unit, nothing else. Its use: on Nov 15 and Dec 3 to 11 2026 the KOMBI dropped off the
 * car's network (BMW's map and every layer of ours gone, its gauges still drawn) until the car restarted; a KOMBI
 * reset may bring it back without one (IterioDev's cluster design restarts it the same way, standing).
 *
 * The dash goes dark while the KOMBI restarts, so a press only arms it, and a second press within ARM_MS sends the
 * reset, and only while the car has stood still (speed at most STILL_KMH, read from Vehicle2.statusCarSpeed2) for
 * STILL_MS; with no speed read at all (a bench, or the signal not answering) it refuses. At most once per GAP_MS.
 *
 *   const reset = require('./kit/kombi-reset').create(ctx, log);
 *   ctx.ui.onClick('BTN_KOMBI_RESTART', () => reset.press().then((text) => ctx.ui.text('DETAIL', text)));
 *
 * Needs in app.json "signals": Vehicle2 statusCarSpeed2 "rs" and the InternalTasu proxy (sendTasuRequest,
 * sendTasuResponse), as the apps with kombiFaults have.
 */
const { Diag, hex } = require('./diag');

const KOMBI = 0x60;
const RESET = Object.freeze([0x11, 0x01]);   // ECUReset, hardReset
const STILL_KMH = 0.5;
const STILL_MS = 3000;
const ARM_MS = 5000;
const GAP_MS = 60000;
const REPLY_MS = 3000;

/**
 * @param {*} ctx the app's context (ctx.signals)
 * @param {*} log
 * @param {{ now?: () => number, diag?: *, speed?: boolean }} [opts] tests: a clock, a stand-in Diag, no speed watch
 */
function create(ctx, log, opts) {
    const now = (opts && opts.now) || Date.now;
    let diag = opts && opts.diag ? opts.diag : null;
    let ready = null;
    let speed = null;          // km/h last read
    let stillSince = null;     // when the car last came to a stand (null: moving, or no speed yet)
    let armedAt = -Infinity;
    let lastAt = -Infinity;
    let busy = false;

    /** @param {?number} kmh a speed read (null: none) */
    const onSpeed = (kmh) => {
        speed = kmh;
        if (kmh === null || kmh > STILL_KMH) stillSince = null;
        else if (stillSince === null) stillSince = now();
    };
    if (!(opts && opts.speed === false)) {
        ctx.signals.watch('de.bmw.infotainment.vehicle.Vehicle2', '1', {
            statusCarSpeed2: (v) => {
                const k = v && v.speedVehicleCentreOfGravity;
                onSpeed(typeof k === 'number' && k !== 65535 ? k * 0.015625 : null);
            },
        }, log, { pollMs: 1000 }).then((s) => s && s.error && log.warn('kombi restart: speed: ' + s.error));
    }

    const link = () => {
        if (!ready) {
            if (!diag) {
                diag = new Diag(ctx.signals, log);
                diag.busyMs = 200;
            }
            ready = Promise.resolve(diag.init ? diag.init() : diag);
        }
        return ready;
    };

    /** Why a reset may not go now, or '' when it may. */
    const blocked = () => {
        const t = now();
        if (speed === null) return 'no speed reading, so it stays off';
        if (stillSince === null) return 'only with the car standing still';
        if (t - stillSince < STILL_MS) return 'only once the car has stood still ' + STILL_MS / 1000 + ' s';
        if (t - lastAt < GAP_MS) return 'at most once a minute (again in ' + Math.ceil((GAP_MS - (t - lastAt)) / 1000) + ' s)';
        return '';
    };

    /** A press from the menu; resolves with the text for the status row. */
    async function press() {
        if (busy) return 'Instrument cluster: restarting already';
        const why = blocked();
        if (why) {
            armedAt = -Infinity;
            log.info('kombi restart pressed: refused, ' + why);
            return 'Instrument cluster restart: ' + why;
        }
        const t = now();
        if (t - armedAt > ARM_MS) {
            armedAt = t;
            log.info('kombi restart pressed: armed');
            return 'Instrument cluster restart: press again within ' + ARM_MS / 1000 + ' s (the dash goes dark for a while)';
        }
        armedAt = -Infinity;
        busy = true;
        lastAt = t;
        try {
            const d = await link();
            if (!d.p) return 'Instrument cluster restart: no diagnostic link (' + (d.error || 'not ready') + ')';
            log.warn('kombi restart: UDS 11 01 to the KOMBI (0x60), speed ' + speed + ' km/h');
            const reply = await d.physical(KOMBI, RESET[0], RESET.slice(1), REPLY_MS,
                (uds) => uds[0] === 0x51 || (uds[0] === 0x7F && uds[1] === 0x11));
            const bytes = reply ? reply.map((b) => hex(b)).join(' ') : 'none';
            log.warn('kombi restart: reply ' + bytes);
            if (reply && reply[0] === 0x51) return 'Instrument cluster: restarting';
            if (reply && reply[0] === 0x7F) return 'Instrument cluster refused the restart (' + bytes + ')';
            return 'Instrument cluster: sent, no answer (it may be restarting)';
        } catch (e) {
            log.warn('kombi restart: ' + e);
            return 'Instrument cluster restart failed: ' + ((e && e.message) || e);
        } finally {
            busy = false;
        }
    }

    return { press, blocked, onSpeed };
}

module.exports = { create, KOMBI, RESET, STILL_KMH, STILL_MS, ARM_MS, GAP_MS };

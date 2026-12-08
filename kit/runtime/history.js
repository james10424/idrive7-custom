'use strict';
/**
 * The log's history: lines kept in memory only (log.trace), the last HISTORY_MS of them, written to the log only when
 * something goes wrong (log.dump(reason)): the KOMBI's display lost, a layer refused, the app's loop stalling. So the
 * busy lines (raw signals many times a second) cost no storage until they could explain something.
 *
 * Every anomaly dumps at once (the KOMBI's display going is never held back by a lesser one just before), but a line
 * goes out once at most: a dump writes the lines since the one before. So anomalies in a row cost no more than
 * logging every line would. Each dumped line keeps its own time.
 *
 * log.detail keeps finer lines for DETAIL_MS only (every message the app sent cluster-render): the seconds just
 * before an anomaly in full, merged into the dump in the order they came.
 */
const HISTORY_MS = 60000;
const MAX_LINES = 6000; // ~100 a second for a minute at most, whatever the time says
const DETAIL_MS = 10000;
const MAX_DETAIL = 5000; // ~500 a second for 10 s

class History {
    constructor() {
        /** @type {{ t: number, n: number, s: string }[]} */
        this.lines = [];
        /** @type {{ t: number, n: number, s: string }[]} */
        this.details = [];
        this.seq = 0;
        this.written = 0; // the last dumped line's number
    }

    /** @param {string} s @param {number} [now] */
    add(s, now) {
        History._push(this.lines, { t: now === undefined ? Date.now() : now, n: ++this.seq, s }, MAX_LINES, HISTORY_MS);
    }

    /** @param {string} s @param {number} [now] */
    addDetail(s, now) {
        History._push(this.details, { t: now === undefined ? Date.now() : now, n: ++this.seq, s }, MAX_DETAIL, DETAIL_MS);
    }

    /** @param {{ t: number, n: number, s: string }[]} a @param {{ t: number, n: number, s: string }} line @param {number} max @param {number} ms */
    static _push(a, line, max, ms) {
        a.push(line);
        if (a.length > max) a.splice(0, a.length - max);
        else if (a[0].t < line.t - ms) {
            let i = 0;
            while (i < a.length && a[i].t < line.t - ms) i++;
            a.splice(0, i);
        }
    }

    /**
     * The lines to write for an anomaly now: the last HISTORY_MS, less those an earlier dump wrote.
     * @param {number} [now]
     * @returns {{ t: number, n: number, s: string }[]}
     */
    take(now) {
        const t = now === undefined ? Date.now() : now;
        const out = this.lines
            .filter((l) => l.t >= t - HISTORY_MS && l.n > this.written)
            .concat(this.details.filter((l) => l.t >= t - DETAIL_MS && l.n > this.written))
            .sort((a, b) => a.n - b.n);
        if (out.length) this.written = out[out.length - 1].n;
        return out;
    }
}

/**
 * log.trace and log.dump on a logger: trace keeps a line in the history; dump writes a header line through
 * header(text), then the history not yet written through write(line).
 * @param {Record<string, Function>} log
 * @param {(time: number, text: string) => void} write a history line, with its own time
 * @param {(text: string) => void} header
 * @param {(a: any[]) => string} fmt
 */
function addHistory(log, write, header, fmt) {
    const h = new History();
    log.trace = (...a) => h.add(fmt(a));
    log.detail = (...a) => h.addDetail(fmt(a));
    log.dump = (reason) => {
        const lines = h.take();
        if (!lines.length) {
            header('anomaly: ' + reason + ' (its history went out with the one before)');
            return;
        }
        header('anomaly: ' + reason + '; the history of the last ' + Math.round(HISTORY_MS / 1000) + ' s not yet written (' + lines.length + ' lines) follows');
        lines.forEach((l) => write(l.t, l.s));
        header('anomaly: end of history');
    };
    return h;
}

module.exports = { History, addHistory, HISTORY_MS, DETAIL_MS };

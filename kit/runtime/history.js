'use strict';
/**
 * The log's history: lines kept in memory only (log.trace), the last HISTORY_MS of them, written to the log only when
 * something goes wrong (log.dump(reason)): the KOMBI's display lost, a layer refused, the app's loop stalling. So the
 * busy lines (raw signals many times a second) cost no storage until they could explain something.
 *
 * Every anomaly dumps at once (the KOMBI's display going is never held back by a lesser one just before), but a line
 * goes out once at most: a dump writes the lines since the one before. So anomalies in a row cost no more than
 * logging every line would. Each dumped line keeps its own time.
 */
const HISTORY_MS = 60000;
const MAX_LINES = 6000; // ~100 a second for a minute at most, whatever the time says

class History {
    constructor() {
        /** @type {{ t: number, n: number, s: string }[]} */
        this.lines = [];
        this.seq = 0;
        this.written = 0; // the last dumped line's number
    }

    /** @param {string} s @param {number} [now] */
    add(s, now) {
        const t = now === undefined ? Date.now() : now;
        this.lines.push({ t, n: ++this.seq, s });
        if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
        else if (this.lines.length && this.lines[0].t < t - HISTORY_MS) {
            let i = 0;
            while (i < this.lines.length && this.lines[i].t < t - HISTORY_MS) i++;
            this.lines.splice(0, i);
        }
    }

    /**
     * The lines to write for an anomaly now: the last HISTORY_MS, less those an earlier dump wrote.
     * @param {number} [now]
     * @returns {{ t: number, n: number, s: string }[]}
     */
    take(now) {
        const t = now === undefined ? Date.now() : now;
        const out = this.lines.filter((l) => l.t >= t - HISTORY_MS && l.n > this.written);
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

module.exports = { History, addHistory, HISTORY_MS };

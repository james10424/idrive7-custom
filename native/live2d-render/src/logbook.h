/*
 * live2d-render's log book: its events in a file of its own (the car's journal keeps only minutes), capped (past
 * cap_bytes the file becomes <file>.1, replacing it), and a history kept in memory only: a line a second of how her
 * frames went, the last kHistoryMs of them, written to the file only on an anomaly (the KOMBI's display gone while
 * she drew, a frame far over its time, cluster-render's error): at once, each line once at most (a dump writes the
 * lines since the one before), so a lesser anomaly never holds back the one that matters. detail() lines (every frame
 * and request sent to cluster-render) are kept kDetailMs only, merged into the dump in the order they came.
 */
#pragma once

#include <cstdint>
#include <deque>
#include <string>

namespace l2r {

class Logbook {
public:
    static const int64_t kHistoryMs = 60000, kDetailMs = 10000;
    static const size_t kMaxLines = 600, kMaxDetail = 3000;

    /* the file ("" none: events go to stderr only) */
    void open(const std::string &path, size_t cap_bytes);
    /* stderr and the file */
    void event(const char *fmt, ...) __attribute__((format(printf, 2, 3)));
    /* the history only, at now_ms (the monotonic clock: lines keep their wall-clock time too) */
    void trace(int64_t now_ms, const char *fmt, ...) __attribute__((format(printf, 3, 4)));
    /* the last kDetailMs only */
    void detail(int64_t now_ms, const char *fmt, ...) __attribute__((format(printf, 3, 4)));
    /* an anomaly: its line, and the history not yet written after it; true if there was some */
    bool dump(int64_t now_ms, const std::string &reason);
    size_t lines() const { return hist_.size(); }

private:
    struct Line {
        int64_t at;          /* monotonic ms */
        uint64_t seq;
        std::string text;    /* with its wall-clock time */
    };
    std::string path_;
    size_t cap_ = 0;
    std::deque<Line> hist_, detail_;
    uint64_t seq_ = 0, written_ = 0;
    void write(const std::string &line);
};

/* "2026-12-08T22:44:08.123Z": now, UTC */
std::string wall_time();

}  // namespace l2r

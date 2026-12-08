#include "logbook.h"

#include <sys/stat.h>
#include <sys/time.h>
#include <time.h>

#include <cstdarg>
#include <cstdio>
#include <vector>

namespace l2r {

namespace {

std::string vformat(const char *fmt, va_list ap)
{
    va_list copy;
    va_copy(copy, ap);
    std::vector<char> buf(256);
    int n = vsnprintf(buf.data(), buf.size(), fmt, ap);
    if (n >= (int)buf.size()) {
        buf.resize((size_t)n + 1);
        vsnprintf(buf.data(), buf.size(), fmt, copy);
    }
    va_end(copy);
    return n < 0 ? std::string() : std::string(buf.data());
}

void mkdirs(const std::string &dir)
{
    for (size_t i = 1; i <= dir.size(); i++)
        if (i == dir.size() || dir[i] == '/') mkdir(dir.substr(0, i).c_str(), 0755);
}

}  // namespace

std::string wall_time()
{
    timeval tv;
    gettimeofday(&tv, nullptr);
    tm t;
    gmtime_r(&tv.tv_sec, &t);
    char buf[40];
    snprintf(buf, sizeof buf, "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ", t.tm_year + 1900, t.tm_mon + 1, t.tm_mday, t.tm_hour,
             t.tm_min, t.tm_sec, (int)(tv.tv_usec / 1000));
    return buf;
}

void Logbook::open(const std::string &path, size_t cap_bytes)
{
    path_ = path;
    cap_ = cap_bytes;
    if (path_.empty()) return;
    const size_t slash = path_.find_last_of('/');
    if (slash != std::string::npos && slash > 0) mkdirs(path_.substr(0, slash));
}

void Logbook::write(const std::string &line)
{
    if (path_.empty()) return;
    struct stat st;
    if (stat(path_.c_str(), &st) == 0 && (size_t)st.st_size + line.size() > cap_)
        rename(path_.c_str(), (path_ + ".1").c_str());
    /* open only for the line: nothing held open across a power cut but the line being written */
    FILE *f = fopen(path_.c_str(), "a");
    if (!f) return;
    fputs(line.c_str(), f);
    fclose(f);
}

void Logbook::event(const char *fmt, ...)
{
    va_list ap;
    va_start(ap, fmt);
    const std::string text = vformat(fmt, ap);
    va_end(ap);
    fprintf(stderr, "live2d-render: %s\n", text.c_str());
    write(wall_time() + " " + text + "\n");
}

void Logbook::trace(int64_t now_ms, const char *fmt, ...)
{
    va_list ap;
    va_start(ap, fmt);
    const std::string text = vformat(fmt, ap);
    va_end(ap);
    hist_.push_back({now_ms, ++seq_, wall_time() + " " + text});
    while (!hist_.empty() && (hist_.size() > kMaxLines || hist_.front().at < now_ms - kHistoryMs)) hist_.pop_front();
}

void Logbook::detail(int64_t now_ms, const char *fmt, ...)
{
    va_list ap;
    va_start(ap, fmt);
    const std::string text = vformat(fmt, ap);
    va_end(ap);
    detail_.push_back({now_ms, ++seq_, wall_time() + " " + text});
    while (!detail_.empty() && (detail_.size() > kMaxDetail || detail_.front().at < now_ms - kDetailMs))
        detail_.pop_front();
}

bool Logbook::dump(int64_t now_ms, const std::string &reason)
{
    size_t n = 0;
    std::string all;
    /* the two in the order they came: both are in seq order */
    auto h = hist_.begin(), d = detail_.begin();
    while (h != hist_.end() || d != detail_.end()) {
        const bool take_h = d == detail_.end() || (h != hist_.end() && h->seq < d->seq);
        const Line &l = take_h ? *h++ : *d++;
        if (l.at >= now_ms - (take_h ? kHistoryMs : kDetailMs) && l.seq > written_) {
            all += l.text + "\n";
            n++;
        }
    }
    if (!n) {
        event("anomaly: %s (its history went out with the one before)", reason.c_str());
        return false;
    }
    written_ = seq_;
    event("anomaly: %s; the history of the last %lld s not yet written (%zu lines) follows", reason.c_str(),
          (long long)(kHistoryMs / 1000), n);
    write(all);
    event("anomaly: end of history");
    return true;
}

}  // namespace l2r

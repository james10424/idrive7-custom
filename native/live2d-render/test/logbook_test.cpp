/* the log book: events to the file, the history only on an anomaly, one dump a minute, the cap and .1 */
#include "logbook.h"

#include <cassert>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

static std::string slurp(const std::string &p)
{
    std::ifstream f(p);
    std::stringstream s;
    s << f.rdbuf();
    return s.str();
}

int main(int argc, char **argv)
{
    const std::string dir = std::string(argc > 1 ? argv[1] : "build/host") + "/logbook_test_state/a/b";
    const std::string path = dir + "/l.log";
    remove(path.c_str());
    remove((path + ".1").c_str());
    l2r::Logbook b;
    b.open(path, 4096);
    b.event("hello %d", 1);
    for (int i = 0; i < 70; i++) b.trace(i * 1000, "second %d", i);
    std::string s = slurp(path);
    assert(s.find("hello 1") != std::string::npos);
    assert(s.find("second") == std::string::npos);   /* the history stays in memory */
    assert(b.dump(69000, "test"));
    s = slurp(path);
    assert(s.find("anomaly: test; the history of the last 60 s not yet written (61 lines) follows") != std::string::npos);
    assert(s.find("second 9\n") != std::string::npos && s.find("second 8\n") == std::string::npos);
    assert(s.find("anomaly: end of history") != std::string::npos);
    assert(!b.dump(69500, "again"));                 /* nothing new: its line only */
    assert(slurp(path).find("anomaly: again (its history went out with the one before)") != std::string::npos);
    b.trace(70000, "second 70");
    b.trace(71000, "second 71");
    assert(b.dump(71000, "third"));                  /* at once, the two new lines only */
    assert(slurp(path).find("anomaly: third; the history of the last 60 s not yet written (2 lines) follows") !=
           std::string::npos);
    /* detail lines: the last 10 s only, in order with the seconds */
    b.detail(72000, "sent old");
    b.trace(85000, "second 85");
    b.detail(85500, "sent new");
    assert(b.dump(86000, "fourth"));
    s = slurp(path);
    assert(s.find("sent old") == std::string::npos);
    assert(s.find("second 85\n") < s.find("sent new\n") && s.find("sent new\n") != std::string::npos);
    for (int i = 0; i < 100; i++) b.event("filler line %d to pass the cap", i);
    assert(slurp(path + ".1").size() > 0 && slurp(path).size() <= 4096);
    puts("logbook_test: ok");
    return 0;
}

#!/usr/bin/env bash
# Fetches the car's logs to the Mac and clears them on the car, so they never fill their caps (4 MB plus .1 each):
# cluster-render's, live2d-render's, and every app's (custom_hud, custom_cluster ...) with their anomaly dumps.
#
#   tools/fetch_logs.sh root@$CAR_IP [out-dir]       (out-dir: car-logs/<date>_<time>/)
#   tools/fetch_logs.sh root@$CAR_IP --keep [out-dir]  copies only, clears nothing
#
# Nothing is lost to a line written while it runs: on the car each log (and its .1) is first moved aside to
# <log>.<time>.{a,b}.fetch (the writers open their file per line, so the next line starts a new one), then copied,
# and a moved file is deleted only once the Mac has all its bytes. A run that fails part way leaves its .fetch files,
# and the next run picks them up first.
set -euo pipefail

CAR="${1:?usage: $(basename "$0") <car-ssh-host> [--keep] [out-dir]}"
shift
KEEP=0
if [ "${1:-}" = "--keep" ]; then KEEP=1; shift; fi
OUT="${1:-car-logs/$(date +%Y%m%d_%H%M%S)}"
mkdir -p "$OUT"

R="${FETCH_LOGS_ROOT:-}"   # a test's stand-in for the car's /
LOGS="$R/var/opt/cluster-render/log/cluster-render.log $R/var/opt/live2d-render/log/live2d-render.log $R/var/opt/public/oap/*/data/*.log"

if [ "$KEEP" = 1 ]; then
    # a copy of each, .1 first; nothing moved or deleted
    ssh "$CAR" "for f in $LOGS; do [ -f \"\$f\" ] && echo \"\$f\"; done" | while read -r f; do
        name=$(basename "$f")
        ssh -n "$CAR" "cat '$f.1' '$f' 2>/dev/null" > "$OUT/$name"
        echo "$name: $(wc -c < "$OUT/$name" | tr -d ' ') bytes"
    done
    echo "in $OUT/ (kept on the car)"
    exit 0
fi

# move every log aside (one ssh, so they are cut at the same moment), then list the moved files, old to new
STAMP=$(date +%s)
ssh "$CAR" "for f in $LOGS; do
    [ -f \"\$f\" ] || continue
    [ -f \"\$f.1\" ] && mv \"\$f.1\" \"\$f.$STAMP.a.fetch\"
    mv \"\$f\" \"\$f.$STAMP.b.fetch\"
done
for d in $R/var/opt/cluster-render/log $R/var/opt/live2d-render/log $R/var/opt/public/oap/*/data; do
    ls \"\$d\"/*.fetch 2>/dev/null
done | sort" > "$OUT/.fetch_list"

if [ ! -s "$OUT/.fetch_list" ]; then
    rm -f "$OUT/.fetch_list"
    echo "no logs on the car"
    exit 0
fi

total=0
failed=0
while read -r f; do
    name=$(basename "${f%.*.?.fetch}")
    size=$(ssh -n "$CAR" "wc -c < '$f'" | tr -d ' ')
    before=0
    [ -f "$OUT/$name" ] && before=$(wc -c < "$OUT/$name" | tr -d ' ')
    ssh -n "$CAR" "cat '$f'" >> "$OUT/$name"
    after=$(wc -c < "$OUT/$name" | tr -d ' ')
    if [ "$((after - before))" = "$size" ]; then
        ssh -n "$CAR" "rm -f '$f'"
        total=$((total + size))
    else
        echo "$f: got $((after - before)) of $size bytes; left on the car for the next run" >&2
        failed=1
    fi
done < "$OUT/.fetch_list"
rm -f "$OUT/.fetch_list"

for f in "$OUT"/*.log; do
    [ -f "$f" ] || continue
    n=$(grep -c 'anomaly: .*follows' "$f" || true)
    [ "$n" = 0 ] && n=
    echo "$(basename "$f"): $(wc -c < "$f" | tr -d ' ') bytes${n:+, $n anomaly dumps}"
done
echo "$((total / 1024)) KB in $OUT/, cleared on the car"
exit "$failed"

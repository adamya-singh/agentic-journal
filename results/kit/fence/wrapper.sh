#!/usr/bin/env bash
# wrapper.sh cmd...: runs cmd inside the test Journal's memory-capped scope, first to die when memory runs out (the
# gateway and production outlive it).
echo 900 > /proc/self/oom_score_adj
exec "$@"

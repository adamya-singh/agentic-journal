#!/usr/bin/env bash
# build.sh <out.so>: builds the fence library (preloaded into the test Journal and every program it starts).
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p "$(dirname "$1")"
gcc -shared -fPIC -O2 -Wall -o "$1" config.c fs.c net.c exec.c clock.c names.c -ldl

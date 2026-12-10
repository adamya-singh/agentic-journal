#!/bin/sh
# Chrome for the screen door (results/kit/screen.ts), in its own memory-capped scope: the door's one browser, never
# OpenClaw's (that one listens on 18800; this one has no port, Playwright drives it through a pipe).
exec systemd-run --user --scope --quiet --unit=aj-results-screen -p MemoryMax=900M -p MemorySwapMax=0 -- \
  /usr/bin/google-chrome-stable "$@"

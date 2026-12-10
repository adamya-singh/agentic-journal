#!/bin/sh
# Chrome for the site packs' builder and the parity check (results/sites/pack, results/kit/parity.ts), in its own
# memory-capped scope; it has no DevTools port (Playwright drives it through a pipe) and reaches no network: every
# request it makes is answered in the process that drives it.
exec systemd-run --user --scope --quiet --unit=aj-results-pack -p MemoryMax=900M -p MemorySwapMax=0 -- \
  /usr/bin/google-chrome-stable "$@"

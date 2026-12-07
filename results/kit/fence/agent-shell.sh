#!/bin/sh
# The shell of the agent in an agent scenario (results/kit/agent.ts). OpenClaw gives every command it runs its own
# PATH, so the recorders that stand in for gog and openclaw go back in front. The fence is carried by the library.
export PATH="$(dirname "$0")/agent-bin:$PATH"
exec /bin/bash "$@"

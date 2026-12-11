#!/bin/sh
# The shell of the agent in an agent scenario (results/kit/agent.ts). OpenClaw gives every command it runs its own
# PATH, so the recorders that stand in for gog and openclaw go back in front. The fence is carried by the library.
export PATH="$(dirname "$0")/agent-bin:$PATH"
# The world's hosts (results/kit/hosts.ts), when the scenario has any: every address off this machine is asked of
# their proxy, whose certificate is the one trusted.
if [ -n "$RESULTS_PROXY" ]; then
  export http_proxy="$RESULTS_PROXY" https_proxy="$RESULTS_PROXY" HTTP_PROXY="$RESULTS_PROXY" HTTPS_PROXY="$RESULTS_PROXY"
  export no_proxy="127.0.0.1,localhost,::1" NO_PROXY="127.0.0.1,localhost,::1"
  export SSL_CERT_FILE="$RESULTS_PROXY_CA" REQUESTS_CA_BUNDLE="$RESULTS_PROXY_CA" CURL_CA_BUNDLE="$RESULTS_PROXY_CA"
fi
exec /bin/bash "$@"

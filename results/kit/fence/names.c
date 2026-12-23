// The fence's names: OpenClaw looks a page's host up before it lets the browser open it, and a made-up employer's host
// is in no DNS. Each host in EVALNET_NAMES (comma separated) is found, at a public address that is never reached: the
// test browser serves the host itself, and the agent's programs reach nothing off this machine (net.c).
#define _GNU_SOURCE
#include <dlfcn.h>
#include <netdb.h>
#include <string.h>
#include <strings.h>

const char *evalshim_cfg(const char *key);

static int made_up(const char *name) {
  const char *at = evalshim_cfg("EVALNET_NAMES");
  size_t n = strlen(name);
  while (at && *at) {
    size_t len = strcspn(at, ",");
    if (len == n && strncasecmp(at, name, n) == 0) return 1;
    at += len;
    if (*at) at++;
  }
  return 0;
}

int getaddrinfo(const char *restrict node, const char *restrict service, const struct addrinfo *restrict hints,
                struct addrinfo **restrict res) {
  static int (*real)(const char *, const char *, const struct addrinfo *, struct addrinfo **) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "getaddrinfo");
  if (node && made_up(node)) {
    if (hints && hints->ai_family == AF_INET6) return EAI_NONAME;
    return real("93.184.215.14", service, hints, res);
  }
  return real(node, service, hints, res);
}

// The fence's connections: a fenced program cannot reach this machine's own services. connect() to loopback (127/8,
// ::1) or to this host's Tailscale range (100.64/10, fd7a:115c:a1e0::/48) is refused with ECONNREFUSED unless the port
// is listed in EVALNET_ALLOW_PORTS (comma separated). Every refusal is appended to EVALNET_LOG. Everything else (the
// internet) passes through, unless EVALNET_LOCAL_ONLY is set: then every address off this machine is refused too, for
// every program but the agent's own (config.c), whose model is on the internet. A datagram sent without a connection
// (sendto, sendmsg: UDP, as the lights' animation stream is sent) to an address off this machine is then dropped, as
// a network that loses it would: the program is told it went, and nothing leaves.
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

const char *evalshim_cfg(const char *key);
char **evalshim_sticky_env(char *const envp[]);

static int (*real_connect)(int, const struct sockaddr *, socklen_t) = NULL;
int evalshim_agent_program_here(void);

static int local_only(void) {
  const char *v = evalshim_cfg("EVALNET_LOCAL_ONLY");
  return v && *v && *v != '0' && !evalshim_agent_program_here();
}

static int port_allowed(int port) {
  const char *list = evalshim_cfg("EVALNET_ALLOW_PORTS");
  if (!list) return 0;
  char buf[256];
  strncpy(buf, list, sizeof(buf) - 1);
  buf[sizeof(buf) - 1] = 0;
  for (char *tok = strtok(buf, ","); tok; tok = strtok(NULL, ",")) {
    if (atoi(tok) == port) return 1;
  }
  return 0;
}

static void log_refusal(const char *what, int port) {
  const char *path = evalshim_cfg("EVALNET_LOG");
  if (!path) return;
  // the real open: this library's own open() would apply the folder rules to the log file
  static int (*ropen)(const char *, int, ...) = NULL;
  if (!ropen) ropen = dlsym(RTLD_NEXT, "open");
  int fd = ropen(path, O_WRONLY | O_APPEND | O_CREAT, 0600);
  if (fd < 0) return;
  char exe[256] = "?";
  ssize_t n = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
  if (n > 0) exe[n] = 0;
  char line[640];
  int len = snprintf(line, sizeof(line), "refused %s port=%d pid=%d exe=%s\n", what, port, getpid(), exe);
  if (len > 0) { ssize_t w = write(fd, line, (size_t)len); (void)w; }
  close(fd);
}

int connect(int fd, const struct sockaddr *addr, socklen_t len) {
  if (!real_connect) real_connect = dlsym(RTLD_NEXT, "connect");
  if (addr && addr->sa_family == AF_INET) {
    const struct sockaddr_in *in = (const struct sockaddr_in *)addr;
    uint32_t ip = ntohl(in->sin_addr.s_addr);
    int port = ntohs(in->sin_port);
    int loopback = (ip >> 24) == 127;
    int cgnat = (ip & 0xFFC00000u) == 0x64400000u; // 100.64.0.0/10 (Tailscale)
    if (((loopback || cgnat) && !port_allowed(port)) || (!loopback && local_only())) {
      char what[64];
      snprintf(what, sizeof(what), "%u.%u.%u.%u", ip >> 24, (ip >> 16) & 255, (ip >> 8) & 255, ip & 255);
      log_refusal(what, port);
      errno = ECONNREFUSED;
      return -1;
    }
  } else if (addr && addr->sa_family == AF_INET6) {
    const struct sockaddr_in6 *in6 = (const struct sockaddr_in6 *)addr;
    int port = ntohs(in6->sin6_port);
    int loopback = IN6_IS_ADDR_LOOPBACK(&in6->sin6_addr);
    int mapped_loop = IN6_IS_ADDR_V4MAPPED(&in6->sin6_addr) && in6->sin6_addr.s6_addr[12] == 127;
    int tailscale = in6->sin6_addr.s6_addr[0] == 0xfd && in6->sin6_addr.s6_addr[1] == 0x7a; // fd7a:115c:a1e0::/48
    if ((loopback || mapped_loop || tailscale) && !port_allowed(port)) {
      log_refusal("ipv6-local", port);
      errno = ECONNREFUSED;
      return -1;
    }
    if (!loopback && !mapped_loop && local_only()) {
      log_refusal("ipv6", port);
      errno = ECONNREFUSED;
      return -1;
    }
  }
  return real_connect(fd, addr, len);
}

// 1 when a datagram to `addr` must not leave (local_only, and an address off this machine).
static int datagram_dropped(const struct sockaddr *addr) {
  if (!addr || !local_only()) return 0;
  if (addr->sa_family == AF_INET) return (ntohl(((const struct sockaddr_in *)addr)->sin_addr.s_addr) >> 24) != 127;
  if (addr->sa_family == AF_INET6) {
    const struct in6_addr *a = &((const struct sockaddr_in6 *)addr)->sin6_addr;
    return !IN6_IS_ADDR_LOOPBACK(a) && !(IN6_IS_ADDR_V4MAPPED(a) && a->s6_addr[12] == 127);
  }
  return 0;
}

ssize_t sendto(int fd, const void *buf, size_t len, int flags, const struct sockaddr *addr, socklen_t alen) {
  static ssize_t (*real_sendto)(int, const void *, size_t, int, const struct sockaddr *, socklen_t) = NULL;
  if (!real_sendto) real_sendto = dlsym(RTLD_NEXT, "sendto");
  if (datagram_dropped(addr)) return (ssize_t)len;
  return real_sendto(fd, buf, len, flags, addr, alen);
}

ssize_t sendmsg(int fd, const struct msghdr *msg, int flags) {
  static ssize_t (*real_sendmsg)(int, const struct msghdr *, int) = NULL;
  if (!real_sendmsg) real_sendmsg = dlsym(RTLD_NEXT, "sendmsg");
  if (msg && datagram_dropped((const struct sockaddr *)msg->msg_name)) {
    ssize_t total = 0;
    for (size_t i = 0; i < msg->msg_iovlen; i++) total += (ssize_t)msg->msg_iov[i].iov_len;
    return total;
  }
  return real_sendmsg(fd, msg, flags);
}

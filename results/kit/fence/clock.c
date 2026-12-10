// The fence's clock: a test world can be set at a fixed time of day. When EVAL_CLOCK_OFFSET_MS is set (a signed
// number of milliseconds), every fenced program reads the wall clock that much later (clock_gettime on a real-time
// clock, gettimeofday, time); timers and the monotonic clock are untouched. The agent's own program (config.c) keeps
// the real clock, since its model sign-in must carry the true time; every program it starts reads the moved clock.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdlib.h>
#include <sys/time.h>
#include <time.h>

static long long OFFSET_NS = 0;

int evalshim_agent_program_here(void);

__attribute__((constructor(200))) static void evalshim_clock_load(void) {
  const char *offset = getenv("EVAL_CLOCK_OFFSET_MS");
  if (offset && *offset && !evalshim_agent_program_here()) OFFSET_NS = strtoll(offset, NULL, 10) * 1000000LL;
}

static int moved(clockid_t id) {
  return id == CLOCK_REALTIME || id == CLOCK_REALTIME_COARSE || id == CLOCK_REALTIME_ALARM || id == CLOCK_TAI;
}

static void add(struct timespec *ts) {
  long long ns = (long long)ts->tv_sec * 1000000000LL + ts->tv_nsec + OFFSET_NS;
  ts->tv_sec = (time_t)(ns / 1000000000LL);
  ts->tv_nsec = (long)(ns % 1000000000LL);
  if (ts->tv_nsec < 0) { ts->tv_nsec += 1000000000L; ts->tv_sec -= 1; }
}

int clock_gettime(clockid_t id, struct timespec *ts) {
  static int (*real)(clockid_t, struct timespec *) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "clock_gettime");
  int r = real(id, ts);
  if (r == 0 && OFFSET_NS && moved(id)) add(ts);
  return r;
}

int gettimeofday(struct timeval *restrict tv, void *restrict tz) {
  static int (*real)(struct timeval *, void *) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "gettimeofday");
  int r = real(tv, tz);
  if (r == 0 && OFFSET_NS) {
    struct timespec ts = {tv->tv_sec, tv->tv_usec * 1000L};
    add(&ts);
    tv->tv_sec = ts.tv_sec;
    tv->tv_usec = ts.tv_nsec / 1000L;
  }
  return r;
}

time_t time(time_t *out) {
  struct timespec ts;
  clock_gettime(CLOCK_REALTIME, &ts);
  if (out) *out = ts.tv_sec;
  return ts.tv_sec;
}

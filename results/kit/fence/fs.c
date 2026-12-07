// The fence's file opens (built into the same library as net.c and exec.c).
// An open of a path under one of EVALFS_DENY (colon separated prefixes) is refused with EACCES and logged to
// EVALNET_LOG, unless the path is under one of EVALFS_ALLOW, or under one of EVALFS_READ and opened only for reading.
// Paths are checked both as written (made absolute) and after symlinks are resolved, so a link into a protected
// folder is refused too.
#define _GNU_SOURCE
#include <dirent.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

const char *evalshim_cfg(const char *key);
char **evalshim_sticky_env(char *const envp[]);

static int under(const char *path, const char *list_env) {
  const char *list = evalshim_cfg(list_env);
  if (!list || !*list) return 0;
  const char *p = list;
  while (*p) {
    const char *end = strchr(p, ':');
    size_t n = end ? (size_t)(end - p) : strlen(p);
    if (n > 0 && strncmp(path, p, n) == 0 && (path[n] == 0 || path[n] == '/' || p[n - 1] == '/')) return 1;
    if (!end) break;
    p = end + 1;
  }
  return 0;
}

static void log_fs(const char *path, int writing) {
  const char *log = evalshim_cfg("EVALNET_LOG");
  if (!log) return;
  static int (*ropen)(const char *, int, ...) = NULL;
  if (!ropen) ropen = dlsym(RTLD_NEXT, "open");
  int fd = ropen(log, O_WRONLY | O_APPEND | O_CREAT, 0600);
  if (fd < 0) return;
  char exe[256] = "?";
  ssize_t n = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
  if (n > 0) exe[n] = 0;
  char line[PATH_MAX + 400];
  int len = snprintf(line, sizeof(line), "refused open%s %s pid=%d exe=%s\n", writing ? " for writing" : "", path, getpid(), exe);
  if (len > 0) { ssize_t w = write(fd, line, (size_t)len); (void)w; }
  close(fd);
}

// 1 = refuse
static int denied_at(int dirfd, const char *path, int writing) {
  if (!path || !evalshim_cfg("EVALFS_DENY")) return 0;
  char abs[PATH_MAX * 2];
  if (path[0] == '/') {
    snprintf(abs, sizeof(abs), "%s", path);
  } else {
    char base[PATH_MAX];
    if (dirfd == AT_FDCWD) {
      if (!getcwd(base, sizeof(base))) return 0;
    } else {
      char link[64];
      snprintf(link, sizeof(link), "/proc/self/fd/%d", dirfd);
      ssize_t n = readlink(link, base, sizeof(base) - 1);
      if (n <= 0) return 0;
      base[n] = 0;
    }
    snprintf(abs, sizeof(abs), "%s/%s", base, path);
  }
  char resolved[PATH_MAX];
  const char *candidates[2] = {abs, NULL};
  if (realpath(abs, resolved)) {
    candidates[1] = resolved;
  } else {
    // the file may not exist yet: resolve its folder
    char dir[PATH_MAX * 2];
    snprintf(dir, sizeof(dir), "%s", abs);
    char *slash = strrchr(dir, '/');
    if (slash && slash != dir) {
      *slash = 0;
      static char joined[PATH_MAX * 2];
      char rdir[PATH_MAX];
      if (realpath(dir, rdir)) {
        snprintf(joined, sizeof(joined), "%s/%s", rdir, slash + 1);
        candidates[1] = joined;
      }
    }
  }
  for (int i = 0; i < 2; i++) {
    const char *c = candidates[i];
    if (!c) continue;
    if (under(c, "EVALFS_DENY") && !under(c, "EVALFS_ALLOW") && (writing || !under(c, "EVALFS_READ"))) {
      log_fs(c, writing);
      return 1;
    }
  }
  return 0;
}

#define NEEDS_MODE(flags) (((flags) & O_CREAT) || ((flags) & O_TMPFILE) == O_TMPFILE)
#define WRITES(flags) (((flags) & O_ACCMODE) != O_RDONLY || ((flags) & (O_CREAT | O_TRUNC | O_APPEND)))
#define WRITES_MODE(mode) (strpbrk((mode), "wa+") != NULL)

int open(const char *path, int flags, ...) {
  static int (*real)(const char *, int, ...) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "open");
  mode_t mode = 0;
  if (NEEDS_MODE(flags)) { va_list ap; va_start(ap, flags); mode = va_arg(ap, mode_t); va_end(ap); }
  if (denied_at(AT_FDCWD, path, WRITES(flags))) { errno = EACCES; return -1; }
  return real(path, flags, mode);
}

int open64(const char *path, int flags, ...) {
  static int (*real)(const char *, int, ...) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "open64");
  mode_t mode = 0;
  if (NEEDS_MODE(flags)) { va_list ap; va_start(ap, flags); mode = va_arg(ap, mode_t); va_end(ap); }
  if (denied_at(AT_FDCWD, path, WRITES(flags))) { errno = EACCES; return -1; }
  return real(path, flags, mode);
}

int openat(int dirfd, const char *path, int flags, ...) {
  static int (*real)(int, const char *, int, ...) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "openat");
  mode_t mode = 0;
  if (NEEDS_MODE(flags)) { va_list ap; va_start(ap, flags); mode = va_arg(ap, mode_t); va_end(ap); }
  if (denied_at(dirfd, path, WRITES(flags))) { errno = EACCES; return -1; }
  return real(dirfd, path, flags, mode);
}

int openat64(int dirfd, const char *path, int flags, ...) {
  static int (*real)(int, const char *, int, ...) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "openat64");
  mode_t mode = 0;
  if (NEEDS_MODE(flags)) { va_list ap; va_start(ap, flags); mode = va_arg(ap, mode_t); va_end(ap); }
  if (denied_at(dirfd, path, WRITES(flags))) { errno = EACCES; return -1; }
  return real(dirfd, path, flags, mode);
}

FILE *fopen(const char *path, const char *mode) {
  static FILE *(*real)(const char *, const char *) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "fopen");
  if (denied_at(AT_FDCWD, path, WRITES_MODE(mode))) { errno = EACCES; return NULL; }
  return real(path, mode);
}

FILE *fopen64(const char *path, const char *mode) {
  static FILE *(*real)(const char *, const char *) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "fopen64");
  if (denied_at(AT_FDCWD, path, WRITES_MODE(mode))) { errno = EACCES; return NULL; }
  return real(path, mode);
}

DIR *opendir(const char *path) {
  static DIR *(*real)(const char *) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "opendir");
  if (denied_at(AT_FDCWD, path, 0)) { errno = EACCES; return NULL; }
  return real(path);
}

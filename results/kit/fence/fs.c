// The fence's files (built into the same library as net.c and exec.c).
// An open of a path under one of EVALFS_DENY (colon separated prefixes) is refused with EACCES and logged to
// EVALNET_LOG, unless the path is under one of EVALFS_ALLOW, or under one of EVALFS_READ and opened only for reading.
// A path under one of EVALFS_HIDE is refused even when allowed (the test kit inside the fake home, from the agent).
// A write to one of the system's memory settings is refused too, wherever the folder rules stand: the kernel's
// settings (/proc/sys), another process's out-of-memory score (/proc/<pid>/oom_score_adj, oom_adj; its own is let through) and the control groups'
// limits (/sys/fs/cgroup): a fenced program changes nothing of the machine it runs on.
// Making, removing, renaming, linking and changing a file (mkdir, unlink, rename, chmod, truncate...) is held to the
// same rule as an open for writing. Paths are checked both as written (made absolute) and after symlinks are resolved,
// so a link into a protected folder is refused too. A read of a path that does not exist is let through (it finds
// nothing, as without the fence), so a program probing for optional files is not refused.
// A private /tmp: when EVALFS_TMP is set, "/tmp" and every path under it, as written, stand for the same path under
// that folder in every call below (opens, listings, stat, access, realpath, chdir, the changes above, and the programs
// exec.c starts). The real /tmp stays behind EVALFS_DENY: a path that reaches it another way (//tmp, a link) is refused.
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
#include <sys/syscall.h>
#include <sys/time.h>
#include <sys/types.h>
#include <unistd.h>

const char *evalshim_cfg(const char *key);
char **evalshim_sticky_env(char *const envp[]);

#define REAL(ret, name, ...)                       \
  static ret (*real)(__VA_ARGS__) = NULL;           \
  if (!real) real = dlsym(RTLD_NEXT, #name)

// `path` as the program means it: under the private /tmp when it names /tmp. `buf` holds the new path.
const char *evalshim_tmp(const char *path, char *buf, size_t n) {
  const char *tmp = evalshim_cfg("EVALFS_TMP");
  if (!tmp || !path || strncmp(path, "/tmp", 4) != 0 || (path[4] != 0 && path[4] != '/')) return path;
  snprintf(buf, n, "%s%s", tmp, path + 4);
  return buf;
}
#define TMP(p) char p##_buf[PATH_MAX]; p = evalshim_tmp(p, p##_buf, sizeof(p##_buf))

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

// glibc has two realpaths, and dlsym may hand back the old one (GLIBC_2.2.5, as on the PC's glibc 2.35), which refuses
// a NULL buffer with EINVAL (node's fs.realpathSync.native passes one): the current one is asked for by its version.
typedef char *(*realpath_t)(const char *, char *);
static realpath_t realpath_next(void) {
  static realpath_t real = NULL;
  if (!real) real = (realpath_t)dlvsym(RTLD_NEXT, "realpath", "GLIBC_2.3");
  if (!real) real = (realpath_t)dlsym(RTLD_NEXT, "realpath");
  return real;
}

static char *real_realpath(const char *path, char *resolved) {
  return realpath_next()(path, resolved);
}

// 1 when `path` is one of the system's memory settings (see the top of this file).
static int system_setting(const char *path) {
  if (strncmp(path, "/proc/sys/", 10) == 0 || strncmp(path, "/sys/fs/cgroup/", 15) == 0) return 1;
  if (strncmp(path, "/proc/", 6) != 0) return 0;
  const char *name = strrchr(path, '/');
  if (!name || (strcmp(name, "/oom_score_adj") != 0 && strcmp(name, "/oom_adj") != 0)) return 0;
  // A program's own score is its own (OpenClaw sets it on every command it runs; only raising it needs no root):
  // another process's score is the setting.
  char own[64];
  snprintf(own, sizeof(own), "/proc/%d/", (int)getpid());
  return strncmp(path, "/proc/self/", 11) != 0 && strncmp(path, "/proc/thread-self/", 18) != 0 && strncmp(path, own, strlen(own)) != 0;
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
  char joined[PATH_MAX * 2];
  const char *candidates[2] = {abs, NULL};
  if (real_realpath(abs, resolved)) {
    candidates[1] = resolved;
  } else if (!writing) {
    return 0; // nothing there to read: the program gets its own "no such file"
  } else {
    // the file may not exist yet: resolve its folder
    char dir[PATH_MAX * 2];
    snprintf(dir, sizeof(dir), "%s", abs);
    char *slash = strrchr(dir, '/');
    if (slash && slash != dir) {
      *slash = 0;
      char rdir[PATH_MAX];
      if (real_realpath(dir, rdir)) {
        snprintf(joined, sizeof(joined), "%s/%s", rdir, slash + 1);
        candidates[1] = joined;
      }
    }
  }
  for (int i = 0; i < 2; i++) {
    const char *c = candidates[i];
    if (!c) continue;
    if ((writing && system_setting(c)) || under(c, "EVALFS_HIDE") || (under(c, "EVALFS_DENY") && !under(c, "EVALFS_ALLOW") && (writing || !under(c, "EVALFS_READ")))) {
      log_fs(c, writing);
      return 1;
    }
  }
  return 0;
}

#define NEEDS_MODE(flags) (((flags) & O_CREAT) || ((flags) & O_TMPFILE) == O_TMPFILE)
#define WRITES(flags) (((flags) & O_ACCMODE) != O_RDONLY || ((flags) & (O_CREAT | O_TRUNC | O_APPEND)))
#define WRITES_MODE(mode) (strpbrk((mode), "wa+") != NULL)
#define REFUSE_IF(cond, fail) do { if (cond) { errno = EACCES; return fail; } } while (0)

// ───────────── opens ─────────────

#define OPEN_HOOK(name)                                                                                        \
  int name(const char *path, int flags, ...) {                                                                 \
    REAL(int, name, const char *, int, ...);                                                                   \
    mode_t mode = 0;                                                                                           \
    if (NEEDS_MODE(flags)) { va_list ap; va_start(ap, flags); mode = va_arg(ap, mode_t); va_end(ap); }         \
    TMP(path);                                                                                                 \
    REFUSE_IF(denied_at(AT_FDCWD, path, WRITES(flags)), -1);                                                   \
    return real(path, flags, mode);                                                                            \
  }
OPEN_HOOK(open)
OPEN_HOOK(open64)

#define OPENAT_HOOK(name)                                                                                      \
  int name(int dirfd, const char *path, int flags, ...) {                                                      \
    REAL(int, name, int, const char *, int, ...);                                                              \
    mode_t mode = 0;                                                                                           \
    if (NEEDS_MODE(flags)) { va_list ap; va_start(ap, flags); mode = va_arg(ap, mode_t); va_end(ap); }         \
    TMP(path);                                                                                                 \
    REFUSE_IF(denied_at(dirfd, path, WRITES(flags)), -1);                                                      \
    return real(dirfd, path, flags, mode);                                                                     \
  }
OPENAT_HOOK(openat)
OPENAT_HOOK(openat64)

// The checked opens of programs built with _FORTIFY_SOURCE (no O_CREAT).
#define OPEN2_HOOK(name)                                                                                       \
  int name(const char *path, int flags) {                                                                      \
    REAL(int, name, const char *, int);                                                                        \
    TMP(path);                                                                                                 \
    REFUSE_IF(denied_at(AT_FDCWD, path, WRITES(flags)), -1);                                                   \
    return real(path, flags);                                                                                  \
  }
OPEN2_HOOK(__open_2)
OPEN2_HOOK(__open64_2)

#define OPENAT2_HOOK(name)                                                                                     \
  int name(int dirfd, const char *path, int flags) {                                                           \
    REAL(int, name, int, const char *, int);                                                                   \
    TMP(path);                                                                                                 \
    REFUSE_IF(denied_at(dirfd, path, WRITES(flags)), -1);                                                      \
    return real(dirfd, path, flags);                                                                           \
  }
OPENAT2_HOOK(__openat_2)
OPENAT2_HOOK(__openat64_2)

#define CREAT_HOOK(name)                                                                                       \
  int name(const char *path, mode_t mode) {                                                                    \
    REAL(int, name, const char *, mode_t);                                                                     \
    TMP(path);                                                                                                 \
    REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);                                                               \
    return real(path, mode);                                                                                   \
  }
CREAT_HOOK(creat)
CREAT_HOOK(creat64)

#define FOPEN_HOOK(name)                                                                                       \
  FILE *name(const char *path, const char *mode) {                                                             \
    REAL(FILE *, name, const char *, const char *);                                                            \
    TMP(path);                                                                                                 \
    REFUSE_IF(denied_at(AT_FDCWD, path, WRITES_MODE(mode)), NULL);                                             \
    return real(path, mode);                                                                                   \
  }
FOPEN_HOOK(fopen)
FOPEN_HOOK(fopen64)

DIR *opendir(const char *path) {
  REAL(DIR *, opendir, const char *);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 0), NULL);
  return real(path);
}

#define SCANDIR_HOOK(name, ent)                                                                                \
  int name(const char *path, struct ent ***list, int (*sel)(const struct ent *),                               \
           int (*cmp)(const struct ent **, const struct ent **)) {                                             \
    REAL(int, name, const char *, struct ent ***, int (*)(const struct ent *),                                 \
         int (*)(const struct ent **, const struct ent **));                                                   \
    TMP(path);                                                                                                 \
    REFUSE_IF(denied_at(AT_FDCWD, path, 0), -1);                                                               \
    return real(path, list, sel, cmp);                                                                         \
  }
SCANDIR_HOOK(scandir, dirent)
SCANDIR_HOOK(scandir64, dirent64)

// ───────────── changes: held to the rule of an open for writing ─────────────

int mkdir(const char *path, mode_t mode) {
  REAL(int, mkdir, const char *, mode_t);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(path, mode);
}

int mkdirat(int dirfd, const char *path, mode_t mode) {
  REAL(int, mkdirat, int, const char *, mode_t);
  TMP(path);
  REFUSE_IF(denied_at(dirfd, path, 1), -1);
  return real(dirfd, path, mode);
}

int rmdir(const char *path) {
  REAL(int, rmdir, const char *);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(path);
}

int unlink(const char *path) {
  REAL(int, unlink, const char *);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(path);
}

int unlinkat(int dirfd, const char *path, int flags) {
  REAL(int, unlinkat, int, const char *, int);
  TMP(path);
  REFUSE_IF(denied_at(dirfd, path, 1), -1);
  return real(dirfd, path, flags);
}

int remove(const char *path) {
  REAL(int, remove, const char *);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(path);
}

int rename(const char *from, const char *to) {
  REAL(int, rename, const char *, const char *);
  TMP(from);
  TMP(to);
  REFUSE_IF(denied_at(AT_FDCWD, from, 1) || denied_at(AT_FDCWD, to, 1), -1);
  return real(from, to);
}

int renameat(int fromfd, const char *from, int tofd, const char *to) {
  REAL(int, renameat, int, const char *, int, const char *);
  TMP(from);
  TMP(to);
  REFUSE_IF(denied_at(fromfd, from, 1) || denied_at(tofd, to, 1), -1);
  return real(fromfd, from, tofd, to);
}

int renameat2(int fromfd, const char *from, int tofd, const char *to, unsigned int flags) {
  REAL(int, renameat2, int, const char *, int, const char *, unsigned int);
  TMP(from);
  TMP(to);
  REFUSE_IF(denied_at(fromfd, from, 1) || denied_at(tofd, to, 1), -1);
  return real(fromfd, from, tofd, to, flags);
}

int link(const char *from, const char *to) {
  REAL(int, link, const char *, const char *);
  TMP(from);
  TMP(to);
  REFUSE_IF(denied_at(AT_FDCWD, from, 1) || denied_at(AT_FDCWD, to, 1), -1);
  return real(from, to);
}

int linkat(int fromfd, const char *from, int tofd, const char *to, int flags) {
  REAL(int, linkat, int, const char *, int, const char *, int);
  TMP(from);
  TMP(to);
  REFUSE_IF(denied_at(fromfd, from, 1) || denied_at(tofd, to, 1), -1);
  return real(fromfd, from, tofd, to, flags);
}

// A link's target is followed when it is opened, so only the link itself is checked here.
int symlink(const char *target, const char *path) {
  REAL(int, symlink, const char *, const char *);
  TMP(target);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(target, path);
}

int symlinkat(const char *target, int dirfd, const char *path) {
  REAL(int, symlinkat, const char *, int, const char *);
  TMP(target);
  TMP(path);
  REFUSE_IF(denied_at(dirfd, path, 1), -1);
  return real(target, dirfd, path);
}

int truncate(const char *path, off_t length) {
  REAL(int, truncate, const char *, off_t);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(path, length);
}

int chmod(const char *path, mode_t mode) {
  REAL(int, chmod, const char *, mode_t);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(path, mode);
}

int fchmodat(int dirfd, const char *path, mode_t mode, int flags) {
  REAL(int, fchmodat, int, const char *, mode_t, int);
  TMP(path);
  REFUSE_IF(denied_at(dirfd, path, 1), -1);
  return real(dirfd, path, mode, flags);
}

int chown(const char *path, uid_t uid, gid_t gid) {
  REAL(int, chown, const char *, uid_t, gid_t);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(path, uid, gid);
}

int lchown(const char *path, uid_t uid, gid_t gid) {
  REAL(int, lchown, const char *, uid_t, gid_t);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(path, uid, gid);
}

int fchownat(int dirfd, const char *path, uid_t uid, gid_t gid, int flags) {
  REAL(int, fchownat, int, const char *, uid_t, gid_t, int);
  TMP(path);
  REFUSE_IF(denied_at(dirfd, path, 1), -1);
  return real(dirfd, path, uid, gid, flags);
}

int utimensat(int dirfd, const char *path, const struct timespec times[2], int flags) {
  REAL(int, utimensat, int, const char *, const struct timespec *, int);
  const char *volatile given = path; // NULL: futimens on dirfd (glibc marks it nonnull; Linux allows it)
  if (!given) return real(dirfd, given, times, flags);
  TMP(path);
  REFUSE_IF(denied_at(dirfd, path, 1), -1);
  return real(dirfd, path, times, flags);
}

int utimes(const char *path, const struct timeval times[2]) {
  REAL(int, utimes, const char *, const struct timeval *);
  TMP(path);
  REFUSE_IF(denied_at(AT_FDCWD, path, 1), -1);
  return real(path, times);
}

// A template ("/tmp/xXXXXXX") is filled in place: the name made in the private /tmp is copied back into the caller's
// template, which then names it as /tmp/... too.
static const char *template_at(char *tmpl, char *buf, size_t n, int *fail) {
  const char *mapped = evalshim_tmp(tmpl, buf, n);
  *fail = denied_at(AT_FDCWD, mapped, 1);
  if (*fail) errno = EACCES;
  return mapped;
}
static void template_back(char *tmpl, const char *mapped) {
  size_t n = strlen(tmpl), m = strlen(mapped);
  if (mapped != tmpl && n >= 6 && m >= 6) memcpy(tmpl + n - 6, mapped + m - 6, 6);
}

#define MKSTEMP_HOOK(name)                                                                                     \
  int name(char *tmpl) {                                                                                       \
    REAL(int, name, char *);                                                                                   \
    char buf[PATH_MAX];                                                                                        \
    int fail;                                                                                                  \
    char *at = (char *)template_at(tmpl, buf, sizeof(buf), &fail);                                             \
    if (fail) return -1;                                                                                       \
    int fd = real(at);                                                                                         \
    template_back(tmpl, at);                                                                                   \
    return fd;                                                                                                 \
  }
MKSTEMP_HOOK(mkstemp)
MKSTEMP_HOOK(mkstemp64)

char *mkdtemp(char *tmpl) {
  REAL(char *, mkdtemp, char *);
  char buf[PATH_MAX];
  int fail;
  char *at = (char *)template_at(tmpl, buf, sizeof(buf), &fail);
  if (fail) return NULL;
  char *made = real(at);
  template_back(tmpl, at);
  return made ? tmpl : NULL;
}

// ───────────── looks: only the private /tmp ─────────────

#define LOOK_HOOK(ret, name, T)                                                                                \
  ret name(const char *path, T arg) {                                                                          \
    REAL(ret, name, const char *, T);                                                                          \
    TMP(path);                                                                                                 \
    return real(path, arg);                                                                                    \
  }
LOOK_HOOK(int, stat, struct stat *)
LOOK_HOOK(int, stat64, struct stat64 *)
LOOK_HOOK(int, lstat, struct stat *)
LOOK_HOOK(int, lstat64, struct stat64 *)
LOOK_HOOK(int, access, int)
LOOK_HOOK(int, eaccess, int)
LOOK_HOOK(int, euidaccess, int)
char *realpath(const char *path, char *resolved) {
  TMP(path);
  return realpath_next()(path, resolved);
}

int chdir(const char *path) {
  REAL(int, chdir, const char *);
  TMP(path);
  return real(path);
}

char *canonicalize_file_name(const char *path) {
  REAL(char *, canonicalize_file_name, const char *);
  TMP(path);
  return real(path);
}

char *__realpath_chk(const char *path, char *resolved, size_t size) {
  REAL(char *, __realpath_chk, const char *, char *, size_t);
  TMP(path);
  return real(path, resolved, size);
}

ssize_t readlink(const char *path, char *out, size_t size) {
  REAL(ssize_t, readlink, const char *, char *, size_t);
  TMP(path);
  return real(path, out, size);
}

ssize_t readlinkat(int dirfd, const char *path, char *out, size_t size) {
  REAL(ssize_t, readlinkat, int, const char *, char *, size_t);
  TMP(path);
  return real(dirfd, path, out, size);
}

#define XSTAT_HOOK(name, T)                                                                                    \
  int name(int ver, const char *path, T *buf) {                                                                \
    REAL(int, name, int, const char *, T *);                                                                   \
    TMP(path);                                                                                                 \
    return real(ver, path, buf);                                                                               \
  }
XSTAT_HOOK(__xstat, struct stat)
XSTAT_HOOK(__xstat64, struct stat64)
XSTAT_HOOK(__lxstat, struct stat)
XSTAT_HOOK(__lxstat64, struct stat64)

#define ATSTAT_HOOK(name, T)                                                                                   \
  int name(int dirfd, const char *path, T *buf, int flags) {                                                   \
    REAL(int, name, int, const char *, T *, int);                                                              \
    TMP(path);                                                                                                 \
    return real(dirfd, path, buf, flags);                                                                      \
  }
ATSTAT_HOOK(fstatat, struct stat)
ATSTAT_HOOK(fstatat64, struct stat64)

int faccessat(int dirfd, const char *path, int mode, int flags) {
  REAL(int, faccessat, int, const char *, int, int);
  TMP(path);
  return real(dirfd, path, mode, flags);
}

int statx(int dirfd, const char *path, int flags, unsigned int mask, struct statx *buf) {
  REAL(int, statx, int, const char *, int, unsigned int, struct statx *);
  TMP(path);
  return real(dirfd, path, flags, mask, buf);
}

// Node's stat calls statx through syscall().
long syscall(long number, ...) {
  REAL(long, syscall, long, ...);
  va_list ap;
  va_start(ap, number);
  long a[6];
  for (int i = 0; i < 6; i++) a[i] = va_arg(ap, long);
  va_end(ap);
  char buf[PATH_MAX];
  if (number == SYS_statx) a[1] = (long)evalshim_tmp((const char *)a[1], buf, sizeof(buf));
  return real(number, a[0], a[1], a[2], a[3], a[4], a[5]);
}

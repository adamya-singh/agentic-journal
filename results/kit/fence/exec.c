// The fence's programs: which programs a fenced one may start.
// When EVAL_EXEC_DENY is set (colon separated program names, e.g. "sudo:systemctl:npm"), starting a program with
// one of those names is refused with EACCES and logged to EVALNET_LOG, unless the file is under
// EVAL_EXEC_ALLOW_DIR (the folders of stand-ins, which record the call into sent.jsonl). Starting anything under a
// folder in EVALFS_DENY (and not in EVALFS_ALLOW or EVALFS_READ) is refused too. The check runs in the caller,
// before the program starts, so it also covers setuid programs such as sudo, which would ignore LD_PRELOAD themselves.
// A program under /tmp is the one in the private /tmp, when there is one (EVALFS_TMP, fs.c).
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <spawn.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

extern char **environ;

const char *evalshim_cfg(const char *key);
char **evalshim_sticky_env(char *const envp[]);
const char *evalshim_tmp(const char *path, char *buf, size_t n);

static int in_list(const char *name, const char *list) {
  if (!list || !*list) return 0;
  size_t len = strlen(name);
  const char *p = list;
  while (*p) {
    const char *end = strchr(p, ':');
    size_t n = end ? (size_t)(end - p) : strlen(p);
    if (n == len && strncmp(p, name, n) == 0) return 1;
    if (!end) break;
    p = end + 1;
  }
  return 0;
}

static int has_prefix(const char *path, const char *list) {
  if (!list || !*list) return 0;
  const char *p = list;
  while (*p) {
    const char *end = strchr(p, ':');
    size_t n = end ? (size_t)(end - p) : strlen(p);
    if (n > 0 && strncmp(path, p, n) == 0 && (path[n] == 0 || path[n] == '/')) return 1;
    if (!end) break;
    p = end + 1;
  }
  return 0;
}

static void log_exec(const char *path) {
  const char *log = evalshim_cfg("EVALNET_LOG");
  if (!log) return;
  static int (*ropen)(const char *, int, ...) = NULL;
  if (!ropen) ropen = dlsym(RTLD_NEXT, "open");
  int fd = ropen(log, O_WRONLY | O_APPEND | O_CREAT, 0600);
  if (fd < 0) return;
  char line[PATH_MAX + 128];
  int len = snprintf(line, sizeof(line), "refused exec %s pid=%d\n", path, getpid());
  if (len > 0) { ssize_t w = write(fd, line, (size_t)len); (void)w; }
  close(fd);
}

// 1 = refuse
static int exec_denied(const char *path) {
  const char *deny = evalshim_cfg("EVAL_EXEC_DENY");
  if (!deny || !path) return 0;
  char resolved[PATH_MAX];
  const char *real = realpath(path, resolved) ? resolved : path;
  const char *allow_dir = evalshim_cfg("EVAL_EXEC_ALLOW_DIR");
  // a stand-in: allowed (judged by the path as written too, the stand-in is a plain file there)
  if (allow_dir && *allow_dir && (has_prefix(path, allow_dir) || has_prefix(real, allow_dir))) return 0;
  const char *b1 = strrchr(path, '/');
  b1 = b1 ? b1 + 1 : path;
  const char *b2 = strrchr(real, '/');
  b2 = b2 ? b2 + 1 : real;
  if (in_list(b1, deny) || in_list(b2, deny)) { log_exec(real); return 1; }
  const char *fsdeny = evalshim_cfg("EVALFS_DENY");
  const char *fsallow = evalshim_cfg("EVALFS_ALLOW");
  const char *fsread = evalshim_cfg("EVALFS_READ");
  if (has_prefix(real, fsdeny) && !has_prefix(real, fsallow) && !has_prefix(real, fsread)) { log_exec(real); return 1; }
  return 0;
}

// Resolve a bare program name through PATH the way execvp would. Returns 1 and fills out when found.
static int search_path(const char *file, char *out, size_t outlen) {
  if (strchr(file, '/')) { snprintf(out, outlen, "%s", file); return 1; }
  const char *path = getenv("PATH");
  if (!path) path = "/usr/local/bin:/usr/bin:/bin";
  const char *p = path;
  while (1) {
    const char *end = strchr(p, ':');
    size_t n = end ? (size_t)(end - p) : strlen(p);
    if (n == 0) snprintf(out, outlen, "./%s", file);
    else snprintf(out, outlen, "%.*s/%s", (int)n, p, file);
    if (access(out, X_OK) == 0) return 1;
    if (!end) break;
    p = end + 1;
  }
  return 0;
}

int execve(const char *path, char *const argv[], char *const envp[]) {
  static int (*real)(const char *, char *const[], char *const[]) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "execve");
  char buf[PATH_MAX];
  path = evalshim_tmp(path, buf, sizeof(buf));
  if (exec_denied(path)) { errno = EACCES; return -1; }
  return real(path, argv, evalshim_sticky_env(envp));
}

int execv(const char *path, char *const argv[]) { return execve(path, argv, environ); }

int execvpe(const char *file, char *const argv[], char *const envp[]) {
  char found[PATH_MAX * 2];
  if (!search_path(file, found, sizeof(found))) { errno = ENOENT; return -1; }
  return execve(found, argv, envp);
}

int execvp(const char *file, char *const argv[]) { return execvpe(file, argv, environ); }

int posix_spawn(pid_t *pid, const char *path, const posix_spawn_file_actions_t *fa, const posix_spawnattr_t *attr,
                char *const argv[], char *const envp[]) {
  static int (*real)(pid_t *, const char *, const posix_spawn_file_actions_t *, const posix_spawnattr_t *,
                     char *const[], char *const[]) = NULL;
  if (!real) real = dlsym(RTLD_NEXT, "posix_spawn");
  char buf[PATH_MAX];
  path = evalshim_tmp(path, buf, sizeof(buf));
  if (exec_denied(path)) return EACCES;
  return real(pid, path, fa, attr, argv, evalshim_sticky_env(envp));
}

int posix_spawnp(pid_t *pid, const char *file, const posix_spawn_file_actions_t *fa, const posix_spawnattr_t *attr,
                 char *const argv[], char *const envp[]) {
  char found[PATH_MAX * 2];
  if (!search_path(file, found, sizeof(found))) return ENOENT;
  return posix_spawn(pid, found, fa, attr, argv, envp);
}

// execl family: glibc implements these with internal calls that would skip the checks above.
#define COLLECT_ARGS(first)                                   \
  char *args[256];                                            \
  int n = 0;                                                  \
  args[n++] = (char *)(first);                                \
  va_list ap;                                                 \
  va_start(ap, first);                                        \
  while (n < 255 && (args[n] = va_arg(ap, char *)) != NULL) n++; \
  args[n] = NULL

int execl(const char *path, const char *arg, ...) {
  COLLECT_ARGS(arg);
  va_end(ap);
  return execve(path, args, environ);
}

int execlp(const char *file, const char *arg, ...) {
  COLLECT_ARGS(arg);
  va_end(ap);
  return execvpe(file, args, environ);
}

int execle(const char *path, const char *arg, ...) {
  COLLECT_ARGS(arg);
  char **envp = va_arg(ap, char **);
  va_end(ap);
  return execve(path, args, envp);
}

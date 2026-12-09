// The fence's settings (results/kit/fence: a library preloaded into the test Journal and every program it starts).
// They are read from the environment once, when the library loads, and kept: a program that later clears its
// environment (env -i) is still held to them, and sticky_env() puts them (and LD_PRELOAD) back into the environment of
// every program started from a fenced one.
#define _GNU_SOURCE
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

#define NKEYS 9
static const char *KEYS[NKEYS] = {"LD_PRELOAD", "EVALNET_ALLOW_PORTS", "EVALNET_LOG", "EVALFS_DENY", "EVALFS_ALLOW",
                                  "EVALFS_READ", "EVAL_EXEC_DENY", "EVAL_EXEC_ALLOW_DIR", "EVALFS_TMP"};
static char VALUES[NKEYS][4096];
static char PAIRS[NKEYS][4200];
static int HAVE[NKEYS];

__attribute__((constructor)) static void evalshim_load(void) {
  for (int i = 0; i < NKEYS; i++) {
    const char *v = getenv(KEYS[i]);
    HAVE[i] = v && *v;
    if (HAVE[i]) {
      snprintf(VALUES[i], sizeof(VALUES[i]), "%s", v);
      snprintf(PAIRS[i], sizeof(PAIRS[i]), "%s=%s", KEYS[i], v);
    }
  }
}

// The value the library was loaded with (NULL when it was not set).
const char *evalshim_cfg(const char *key) {
  for (int i = 0; i < NKEYS; i++)
    if (strcmp(KEYS[i], key) == 0) return HAVE[i] ? VALUES[i] : NULL;
  return NULL;
}

// envp with every sandbox setting present. Returns envp itself when nothing is missing; otherwise a new array
// (left allocated: the caller is about to exec).
char **evalshim_sticky_env(char *const envp[]) {
  if (!HAVE[0]) return (char **)envp; // library not preloaded through the environment: nothing to carry
  int count = 0, missing = 0;
  if (envp) while (envp[count]) count++;
  int present[NKEYS] = {0};
  for (int e = 0; e < count; e++)
    for (int i = 0; i < NKEYS; i++) {
      size_t n = strlen(KEYS[i]);
      if (HAVE[i] && strncmp(envp[e], KEYS[i], n) == 0 && envp[e][n] == '=' && strcmp(envp[e] + n + 1, VALUES[i]) == 0)
        present[i] = 1;
    }
  for (int i = 0; i < NKEYS; i++) if (HAVE[i] && !present[i]) missing++;
  if (!missing) return (char **)envp;
  char **out = malloc(sizeof(char *) * (size_t)(count + NKEYS + 1));
  if (!out) return (char **)envp;
  int o = 0;
  for (int e = 0; e < count; e++) {
    int ours = 0;
    for (int i = 0; i < NKEYS; i++) {
      size_t n = strlen(KEYS[i]);
      if (HAVE[i] && strncmp(envp[e], KEYS[i], n) == 0 && envp[e][n] == '=') ours = 1; // replaced below
    }
    if (!ours) out[o++] = envp[e];
  }
  for (int i = 0; i < NKEYS; i++) if (HAVE[i]) out[o++] = PAIRS[i];
  out[o] = NULL;
  return out;
}

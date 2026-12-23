// The fence's settings (results/kit/fence: a library preloaded into the test Journal and every program it starts).
// They are read from the environment once, when the library loads, and kept: a program that later clears its
// environment (env -i) is still held to them, and sticky_env() puts them (and LD_PRELOAD) back into the environment of
// every program started from a fenced one.
#define _GNU_SOURCE
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <unistd.h>

#define NKEYS 13
static const char *KEYS[NKEYS] = {"LD_PRELOAD", "EVALNET_ALLOW_PORTS", "EVALNET_LOG", "EVALFS_DENY", "EVALFS_ALLOW",
                                  "EVALFS_READ", "EVALFS_HIDE", "EVAL_EXEC_DENY", "EVAL_EXEC_ALLOW_DIR", "EVALFS_TMP",
                                  "EVAL_CLOCK_OFFSET_MS", "EVALNET_LOCAL_ONLY", "EVALNET_NAMES"};
static char VALUES[NKEYS][4096];
static char PAIRS[NKEYS][4200];
static int HAVE[NKEYS];

static int AGENT_PROGRAM = 0;

// The agent's own program (OpenClaw, in an agent scenario) keeps the real clock and may reach the internet (its
// model), while every program it starts is held to the moved clock (clock.c) and to this machine (net.c).
// EVAL_AGENT_PROGRAM is "<executable> <folder>": a program is the agent's when it runs that executable on a file in
// that folder (OpenClaw restarts itself once, so there are two). The agent's program marks what it starts with
// EVAL_AGENT_INSIDE; a program so marked that is not the agent's own takes both settings out of its environment, so
// nothing it starts is mistaken for the agent. A program on the way to the agent (timeout) keeps them. Runs before
// the other parts of the fence load.
__attribute__((constructor(101))) static void evalshim_agent_program(void) {
  const char *setting = getenv("EVAL_AGENT_PROGRAM");
  if (!setting || !*setting) return;
  char program[4096];
  snprintf(program, sizeof(program), "%s", setting);
  char *folder = strchr(program, ' ');
  if (!folder) return;
  *folder++ = 0;
  size_t folder_len = strlen(folder);
  char exe[4096];
  ssize_t n = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
  int ours = 0;
  if (n > 0) {
    exe[n] = 0;
    if (strcmp(exe, program) == 0) {
      // the arguments it was started with, before any program renames itself
      FILE *f = fopen("/proc/self/cmdline", "r");
      if (f) {
        static char args[65536];
        size_t len = fread(args, 1, sizeof(args) - 1, f);
        fclose(f);
        args[len] = 0;
        for (size_t at = strlen(args) + 1; at < len; at += strlen(args + at) + 1)
          if (strncmp(args + at, folder, folder_len) == 0 && args[at + folder_len] == '/') { ours = 1; break; }
      }
    }
  }
  if (ours) {
    AGENT_PROGRAM = 1;
    setenv("EVAL_AGENT_INSIDE", "1", 1);
  } else if (getenv("EVAL_AGENT_INSIDE")) {
    unsetenv("EVAL_AGENT_PROGRAM");
    unsetenv("EVAL_AGENT_INSIDE");
  }
}

int evalshim_agent_program_here(void) { return AGENT_PROGRAM; }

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

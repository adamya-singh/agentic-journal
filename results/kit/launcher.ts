// The only way a test Journal starts. With a default environment a Journal reaches production (the real Telegram
// bot, OpenClaw's cron jobs, the real data folder), so this is the fence: a fresh fake home, a clean environment that
// switches every side effect off, a memory-capped scope, and the fence library, which refuses files under /home, /tmp,
// /mnt and /media outside the fake home and the run's scratch folder (opening them, and making, removing or renaming
// them), every port of this machine but the test port, and programs that reach outside (systemctl, ssh, npm,
// openclaw...).
import { execFileSync, spawn, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import { codeAgentEnv } from './code-agents';
import { buildHome, DATA, JOURNAL, PORT, SANDBOX, WORKSPACE } from './home';
import { machineEnv } from './machines';
import { FENCE_READS, LOCK, NODE, RUNS, SLICE_ARGS, slotEnv, unitName, withNode } from './place';

export { RUNS };
const FENCE_SOURCES = path.resolve(import.meta.dirname, 'fence');
/**
 * The fence library built from this checkout's sources, named for them: a run from another checkout keeps loading
 * its own library while this one builds.
 */
export const FENCE_SO = `${RUNS}/fence/fence-${createHash('sha256')
  .update(fs.readdirSync(FENCE_SOURCES).filter((f) => f.endsWith('.c')).sort().map((f) => fs.readFileSync(path.join(FENCE_SOURCES, f), 'utf-8')).join('\0'))
  .digest('hex').slice(0, 12)}.so`;
export const JOURNAL_URL = `http://127.0.0.1:${PORT}`;
/** His media stack's setup file, as `media:stack` keeps it (~/media-stack/config.json), and his local library folder. */
export const MEDIA_STACK_CONFIG = `${SANDBOX}/media-stack/config.json`;
export const MEDIA_LIBRARY = `${SANDBOX}/media-library`;
const UNIT = unitName('journal');
export const FENCE = `${JOURNAL}/results/kit/fence`;
export const NODE_MODULES = fs.realpathSync(path.resolve(import.meta.dirname, '../../node_modules'));
export const DENIED_PROGRAMS = [
  'sudo', 'su', 'pkexec', 'doas', 'systemctl', 'systemd-run', 'loginctl', 'service', 'journalctl', 'shutdown', 'reboot',
  'pkill', 'killall', 'kill', 'crontab', 'at', 'ssh', 'scp', 'sftp', 'rsync', 'tailscale', 'docker', 'podman', 'gog',
  'google-chrome', 'google-chrome-stable', 'chrome', 'chromium', 'xdg-open', 'npm', 'npx', 'pnpm', 'yarn', 'next',
  'claude', 'codex', 'openclaw', 'openclaw.mjs',
];

export interface Journal {
  /** The run's scratch folder: access.jsonl, sent.jsonl, fence.log, server.out, tmp/. */
  scratch: string;
  /** The Journal's environment (fence included), for the Journal's own scripts run against it. */
  env: string[];
  /** Stops the server and its scope; returns the scope's peak memory in MB. */
  stop(): number;
}

/**
 * How far the test world's wall clock is from the real one, in ms: 0, or what moves it to the time of day its check
 * asked for (`clock`), set when the Journal starts. The fence moves the clock of every fenced program by it.
 */
let clockOffsetMs = 0;
export const clockOffset = () => clockOffsetMs;

/** The offset that makes now read `clock` (HH:MM, 24-hour) today, local time. */
function offsetFor(clock: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  if (!m) throw new Error(`clock ${clock}: not a time of day as HH:MM`);
  const at = new Date();
  at.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return at.getTime() - Date.now();
}

/** The fence's settings, for the Journal and for every CLI run against it. */
export function fenceEnv(scratch: string): string[] {
  return [
    ...(clockOffsetMs ? [`EVAL_CLOCK_OFFSET_MS=${clockOffsetMs}`] : []),
    `LD_PRELOAD=${FENCE_SO}`, `EVALNET_ALLOW_PORTS=53,${PORT}`, `EVALNET_LOG=${scratch}/fence.log`,
    'EVALFS_DENY=/home:/tmp:/mnt:/media', `EVALFS_ALLOW=${SANDBOX}:${scratch}:${NODE_MODULES}`, ...(FENCE_READS.length ? [`EVALFS_READ=${FENCE_READS.join(':')}`] : []),
    `EVAL_EXEC_DENY=${DENIED_PROGRAMS.join(':')}`, `EVAL_EXEC_ALLOW_DIR=${FENCE}`, `TMPDIR=${scratch}/tmp`,
  ];
}

/** Builds the fence library from this checkout's sources (once: its name is theirs). */
export function buildFence(): void {
  if (fs.existsSync(FENCE_SO)) return;
  const part = `${FENCE_SO}.${process.pid}`;
  execFileSync('bash', [path.join(FENCE_SOURCES, 'build.sh'), part]);
  fs.renameSync(part, FENCE_SO);
}

/** A new scratch folder's path under the runs folder, named for the time and `label`. */
export function newScratch(label: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(RUNS, `${stamp}-${label.replace(/[^a-z0-9.]+/gi, '-').toLowerCase()}`);
}

/**
 * What the fence refused in a scratch folder, one line each: its fence.log, and npm-refused.log, where the agent's npm
 * stand-in (results/kit/fence/agent-bin/npm) notes each npm call it refuses (the agent cannot write the fence log).
 */
export function refused(scratch: string): string[] {
  return ['fence.log', 'npm-refused.log'].map((name) => path.join(scratch, name))
    .flatMap((log) => (fs.existsSync(log) ? fs.readFileSync(log, 'utf-8').split('\n').filter(Boolean) : []));
}

/**
 * Whether a deploy runs: scripts/deploy-production.sh holds a flock on agentic-journal-deploy.lock in $XDG_RUNTIME_DIR
 * (else /run/user/<uid>, else /tmp) while it runs. Read from /proc/locks, so the lock is never taken, even briefly.
 */
export function deployRunning(): boolean {
  const dir = [process.env.XDG_RUNTIME_DIR, `/run/user/${process.getuid!()}`, '/tmp'].find((d) => d && fs.existsSync(d))!;
  const lock = fs.statSync(path.join(dir, 'agentic-journal-deploy.lock'), { throwIfNoEntry: false });
  if (!lock) return false;
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  const id = `${hex((lock.dev >> 8) & 0xfff)}:${hex((lock.dev & 0xff) | ((lock.dev >> 12) & 0xfff00))}:${lock.ino}`;
  return fs.readFileSync('/proc/locks', 'utf-8').split('\n').some((line) => / FLOCK /.test(line) && line.split(/\s+/).includes(id));
}

const portTaken = () => new Promise<boolean>((resolve) => {
  const socket = net.connect(PORT, '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

/** Stops the scope and clears it when the system killed it for memory (a failed scope keeps its name taken). */
const stopScope = () => {
  spawnSync('systemctl', ['--user', 'stop', `${UNIT}.scope`], { stdio: 'ignore' });
  spawnSync('systemctl', ['--user', 'reset-failed', `${UNIT}.scope`], { stdio: 'ignore' });
};

/**
 * Tries to take the one test Journal's lock; a lock whose process is gone is taken over, with the scope it left.
 * The pid of a live holder when it cannot.
 */
function tryLock(): string | null {
  try {
    fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
    return null;
  } catch {
    const holder = fs.readFileSync(LOCK, 'utf-8');
    if (holder && fs.existsSync(`/proc/${holder}`)) return holder;
    fs.writeFileSync(LOCK, String(process.pid));
    stopScope();
    return null;
  }
}

const WAIT_MS = 5 * 60_000;

/**
 * Takes the lock once no deploy runs and no other test Journal holds it, waiting up to five minutes for both (said
 * once), then fails.
 */
async function lock(): Promise<void> {
  const until = Date.now() + WAIT_MS;
  let said = false;
  for (;;) {
    const deploy = deployRunning();
    const holder = deploy ? null : tryLock();
    if (!deploy && !holder) return;
    const why = deploy ? 'a deploy is running' : `another test Journal holds ${LOCK} (pid ${holder})`;
    if (Date.now() >= until) throw new Error(why);
    if (!said) console.log(`results: ${why}; waiting up to five minutes`);
    said = true;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

/** Every *_DISABLED switch the code reads, except TASK_WORKER_DISABLED (it also turns claims off) and those in `on`. */
function switches(on: string[]): string[] {
  const found = execFileSync('grep', ['-rhoE', 'process\\.env\\.[A-Z0-9_]+_DISABLED', 'src', 'results'], { cwd: JOURNAL, encoding: 'utf-8' });
  const names = new Set(found.split('\n').filter(Boolean).map((hit) => hit.replace('process.env.', '')));
  names.delete('TASK_WORKER_DISABLED');
  for (const name of on) {
    if (!names.delete(`${name}_DISABLED`)) throw new Error(`no switch ${name}_DISABLED in the code`);
  }
  return [...names].sort().map((name) => `${name}=1`);
}

/**
 * How a test Journal runs: for an agent scenario (agent turns reach the runner), the switches left on, and the time of
 * day its world is set at (HH:MM: the Journal, every CLI and the agent's programs read that clock; unset, the real one).
 */
export interface JournalMode {
  agent?: boolean; on?: string[]; clock?: string;
  /** Made-up secrets the Journal gets in its environment (names ending _KEY, _TOKEN, _SECRET or _PASSWORD; values starting FAKE). */
  secrets?: Record<string, string>;
}

/** The secrets as environment lines, refusing any that could point the Journal somewhere real. */
function secretEnv(secrets: Record<string, string> = {}): string[] {
  return Object.entries(secrets).map(([name, value]) => {
    if (!/^[A-Z0-9_]+_(KEY|TOKEN|SECRET|PASSWORD)$/.test(name) || !/^FAKE[A-Za-z0-9_-]+$/.test(value)) {
      throw new Error(`secrets: ${name} is not a made-up secret (a name ending _KEY/_TOKEN/_SECRET/_PASSWORD, a value starting FAKE)`);
    }
    return `${name}=${value}`;
  });
}

function journalEnv(scratch: string, mode: JournalMode): string[] {
  // What the Journal runs as OpenClaw: a stand-in that records the call and fails, or in an agent scenario one that
  // also hands agent turns to the runner (results/kit/openclaw.ts).
  const openclaw = mode.agent ? `${JOURNAL}/results/kit/openclaw.ts` : `${FENCE}/openclaw.mjs`;
  const nowhere = (name: string) => `/nonexistent/${name}`;
  return [
    // systemctl, journalctl and tailscale are stand-ins that answer from the world's laptop (results/kit/system.ts).
    `PATH=${withNode(`${FENCE}/journal-bin:/usr/bin:/bin`)}`, `HOME=${SANDBOX}`, `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`, 'LANG=C.UTF-8',
    'NODE_ENV=production', 'NODE_OPTIONS=--max-old-space-size=384', 'NEXT_TELEMETRY_DISABLED=1',
    `BACKEND_DATA_DIR=${DATA}`, `JOB_APPLICATION_JOBS_DIR=${DATA}/jobs`,
    `OPENCLAW_CLI_PATH=${openclaw}`, 'OPENCLAW_BROWSER_CDP_URL=http://127.0.0.1:9',
    `OPENCLAW_WORKSPACE_DIR=${WORKSPACE}`, `OPENCLAW_COMPASS_DIR=${WORKSPACE}/compass`,
    `OPENCLAW_AGENT_DB=${nowhere('openclaw-agent.sqlite')}`,
    `DEPLOY_QUEUE_DIR=${scratch}/deploy-queue`, `XDG_STATE_HOME=${scratch}/state`, `XDG_RUNTIME_DIR=${scratch}/runtime`,
    // His media stack's setup file and his local library folder: in the fake home, absent until a world makes them
    // (with no setup file the stack reads as not set up; its services are a fake site, results/sites/mediastack).
    ...codeAgentEnv(), `MEDIA_STACK_CONFIG=${MEDIA_STACK_CONFIG}`, `CODEX_APP_SERVER_SOCKET=${nowhere('codex.sock')}`,
    `CODEX_HOME=${nowhere('codex')}`, `CODEX_CLI_PATH=${nowhere('codex')}`, `SESSION_INDEX_CLI=${nowhere('session-index')}`,
    ...machineEnv(), `MEDIA_LIBRARY_DIR=${MEDIA_LIBRARY}`,
    `AGENTIC_JOURNAL_URL=${JOURNAL_URL}`, `AGENTIC_JOURNAL_ORIGIN=${JOURNAL_URL}`, `X_BOOKMARKS_ORIGIN=${JOURNAL_URL}`,
    // An X app of the test world (its API is a fake site, results/sites/xapi): made up, it opens nothing real.
    'X_CLIENT_ID=results-test', 'X_CLIENT_SECRET=results-test',
    // Telegram goes to the server's own recorder, from a bot and to a chat that do not exist.
    `TELEGRAM_API_URL=${JOURNAL_URL}/telegram`, 'TASK_WORKER_TELEGRAM_BOT_TOKEN=results-test', 'TASK_WORKER_TELEGRAM_TARGET=results-test',
    `RESULTS_SENT=${scratch}/sent.jsonl`, ...slotEnv(),
    ...switches(mode.on ?? []), ...fenceEnv(scratch), ...secretEnv(mode.secrets),
  ];
}

/**
 * Starts a fresh test Journal on 127.0.0.1:<PORT> (3199 on the laptop) with its scratch folder at `scratch`. With `mode.agent` it runs for an
 * agent scenario: agent turns reach the runner. The switches named in `mode.on` (e.g. LATE_CHECK) stay on.
 */
export async function startJournal(scratch: string, mode: JournalMode = {}): Promise<Journal> {
  for (const dir of [RUNS, path.dirname(LOCK)]) fs.mkdirSync(dir, { recursive: true });
  await lock();
  try {
    if (await portTaken()) throw new Error(`something already listens on ${PORT}`);
    buildHome({ results: !mode.agent });
    clockOffsetMs = mode.clock ? offsetFor(mode.clock) : 0;
    for (const dir of ['tmp', 'deploy-queue', 'state', 'runtime', 'turns']) fs.mkdirSync(path.join(scratch, dir), { recursive: true });
    if (!fs.realpathSync(DATA).startsWith(`${SANDBOX}/`)) throw new Error(`the data folder ${DATA} is not inside the fake home`);
    fs.writeFileSync(path.join(scratch, 'sent.jsonl'), '');
    const out = fs.openSync(path.join(scratch, 'server.out'), 'w');
    const env = journalEnv(scratch, mode);
    stopScope();
    const server = spawn('systemd-run', [
      '--user', '--scope', '--quiet', `--unit=${UNIT}`, ...SLICE_ARGS, '-p', 'MemoryMax=700M', '-p', 'MemorySwapMax=200M', '--',
      `${FENCE}/wrapper.sh`, 'env', '-i', ...env,
      NODE, '--disable-warning=ExperimentalWarning', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--import', `${JOURNAL}/scripts/test-register.mjs`, `${JOURNAL}/results/kit/server.ts`,
      '--root', JOURNAL, '--port', String(PORT), '--log', `${scratch}/access.jsonl`, '--sent', `${scratch}/sent.jsonl`,
    ], { cwd: JOURNAL, stdio: ['ignore', out, out] });
    const stop = () => {
      const cgroup = execFileSync('systemctl', ['--user', 'show', '-p', 'ControlGroup', '--value', `${UNIT}.scope`], { encoding: 'utf-8' }).trim();
      const peak = cgroup ? Number(fs.readFileSync(`/sys/fs/cgroup${cgroup}/memory.peak`, 'utf-8')) : 0;
      stopScope();
      fs.rmSync(LOCK, { force: true });
      clockOffsetMs = 0;
      return Math.round(peak / 1048576);
    };
    for (let tries = 0; tries < 120; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (server.exitCode !== null) throw new Error(`the test Journal exited while starting:\n${fs.readFileSync(path.join(scratch, 'server.out'), 'utf-8')}`);
      if (await fetch(`${JOURNAL_URL}/__test/sent`).then((r) => r.ok, () => false)) return { scratch, env, stop };
    }
    throw new Error('the test Journal did not answer within a minute');
  } catch (error) {
    stopScope();
    fs.rmSync(LOCK, { force: true });
    throw error;
  }
}

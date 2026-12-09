// One turn of the real OpenClaw agent for an agent scenario: `openclaw agent --local`, with its own state and config in
// the fake home, in a memory-capped scope (2200 MB + 200 MB swap, first to die when memory runs out), under the fence.
// The fence lets it write only the fake home, its private /tmp (<scratch>/agent-tmp: what it and the programs it starts
// call /tmp; the real /tmp stays refused) and sent.jsonl (through the recorders), read OpenClaw's own program and the
// credential file the model call needs, and reach no port of this machine but the test Journal's. Its config is
// production's model settings and skill list with no channels, no browser and only file and shell tools: every acting
// call it makes through gog or openclaw is recorded in sent.jsonl as the agent's and goes nowhere, and npm runs only
// the Journal scripts the skills name (results/kit/fence/agent-bin). Turns in one session carry on one chat.
import { execFile, spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { SANDBOX, WORKSPACE } from './home';
import { deployRunning, DENIED_PROGRAMS, FENCE, FENCE_SO, JOURNAL_URL, NODE_MODULES } from './launcher';

const LIVE_CONFIG = '/home/openclaw/.openclaw/openclaw.json';
/** OpenClaw's program itself: run with node, since the fence refuses to start anything named openclaw. */
const OPENCLAW = fs.realpathSync('/usr/bin/openclaw');
const STATE = `${SANDBOX}/.openclaw`;
const UNIT = 'aj-results-agent';
const NEED_MB = 2200;

export interface AgentTurn {
  /** Whether the agent ended its turn by itself; when not, `reply` says why. */
  ok: boolean;
  reply: string;
  model: string;
  seconds: number;
  tokens: number;
  peakMb: number;
}

type Config = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Production's model settings and skill list, in a config with nothing else: no channels, browser, memory or web. */
function agentConfig(live: Config): Config {
  const defaults = live.agents.defaults;
  return {
    env: { vars: live.env.vars },
    models: live.models,
    agents: {
      defaults: {
        model: defaults.model, modelPolicy: defaults.modelPolicy, thinkingDefault: defaults.thinkingDefault,
        compaction: defaults.compaction, workspace: WORKSPACE,
      },
      entries: { main: { skills: live.agents.entries.main.skills } },
    },
    tools: {
      codeMode: live.tools.codeMode, exec: live.tools.exec, alsoAllow: ['group:fs', 'group:runtime'],
      deny: ['group:memory', 'group:web', 'group:ui', 'group:sessions', 'group:automation', 'group:agents', 'group:messaging', 'group:nodes', 'group:media'],
    },
    logging: { file: `${SANDBOX}/tmp/openclaw.log` },
    browser: { enabled: false },
    memory: { search: { enabled: false } },
    skills: { load: { allowSymlinkTargets: [`${SANDBOX}/agent-skills/skills`] }, workshop: { autonomous: { mode: 'off' } } },
    plugins: {
      load: { paths: [] },
      slots: { memory: 'none' },
      entries: Object.fromEntries([
        ['google', true], ['telegram', false], ['browser', false], ['rutgers-soc', false], ['host-talk', false],
        ['good-advice', false], ['file-transfer', false], ['context-warning', false], ['memory-core', false],
      ].map(([name, enabled]) => [name, { enabled }])),
    },
  };
}

const memoryAvailableMb = () => Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf-8'))![1]) / 1024;

/** Waits until 2.2 GB of memory is available and no deploy runs; says so once a minute. */
async function waitForRoom(): Promise<void> {
  for (let waited = 0; memoryAvailableMb() < NEED_MB || deployRunning(); waited++) {
    if (waited % 2 === 0) {
      console.error(`waiting: ${Math.round(memoryAvailableMb())} MB available (need ${NEED_MB})${deployRunning() ? ', a deploy is running' : ''}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
}

/** The agent's peak memory so far, from its scope's cgroup (0 before the scope starts and after it ends). */
function scopePeak(): number {
  const cgroup = spawnSync('systemctl', ['--user', 'show', '-p', 'ControlGroup', '--value', `${UNIT}.scope`], { encoding: 'utf-8' }).stdout.trim();
  try {
    return Math.round(Number(fs.readFileSync(`/sys/fs/cgroup${cgroup}/memory.peak`, 'utf-8')) / 1048576);
  } catch {
    return 0;
  }
}

/**
 * The environment the agent runs in, and every program it starts: its shell (with the recorders first on PATH), the
 * fake home, its private /tmp, and the fence. Its fence log is <scratch>/agent/fence.log, which it cannot write; the npm
 * stand-in notes the calls it refuses in <scratch>/agent/npm-refused.log, which it can (the runner counts both).
 */
function agentEnv(scratch: string): string[] {
  const out = path.join(scratch, 'agent');
  const tmp = path.join(scratch, 'agent-tmp');
  for (const dir of [out, tmp, path.join(SANDBOX, 'tmp')]) fs.mkdirSync(dir, { recursive: true });
  const vars = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8')).env.vars as Record<string, string>;
  return [
    'PATH=/usr/local/bin:/usr/bin:/bin', `HOME=${SANDBOX}`, `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`, 'LANG=C.UTF-8',
    `SHELL=${FENCE}/agent-shell.sh`, `RESULTS_SENT=${scratch}/sent.jsonl`, `TMPDIR=${SANDBOX}/tmp`, `AGENTIC_JOURNAL_URL=${JOURNAL_URL}`,
    `LD_PRELOAD=${FENCE_SO}`, `EVALNET_ALLOW_PORTS=53,${new URL(JOURNAL_URL).port}`, `EVALNET_LOG=${out}/fence.log`,
    `RESULTS_NPM_REFUSED=${out}/npm-refused.log`,
    'EVALFS_DENY=/home:/tmp:/mnt:/media', `EVALFS_ALLOW=${SANDBOX}:${tmp}:${scratch}/sent.jsonl:${out}/npm-refused.log`, `EVALFS_TMP=${tmp}`,
    `EVALFS_READ=${path.dirname(OPENCLAW)}:${vars.GOOGLE_APPLICATION_CREDENTIALS}:${NODE_MODULES}`,
    `EVAL_EXEC_DENY=${DENIED_PROGRAMS.join(':')}`, `EVAL_EXEC_ALLOW_DIR=${FENCE}/agent-bin`,
  ];
}

/**
 * A shell command run as the agent runs one (its shell, environment and fence, from its workspace), for a stand-in
 * playing the agent. Its output; a failure throws with the command's error output.
 */
export async function asAgent(scratch: string, command: string): Promise<string> {
  try {
    const { stdout } = await promisify(execFile)('env', ['-i', ...agentEnv(scratch), `${FENCE}/agent-shell.sh`, '-c', command], { cwd: WORKSPACE });
    return stdout;
  } catch (error) {
    const { stderr = '', stdout = '' } = error as { stderr?: string; stdout?: string };
    throw new Error(`as the agent, ${command}: ${(stderr || stdout).trim() || (error as Error).message}`);
  }
}

/**
 * The message one of OpenClaw's own scheduled jobs gives the agent, read by name from OpenClaw's live job table through
 * its CLI, under the fence: it may read the real home and reach the gateway's port, and write nothing but
 * <scratch>/live-cron (~/.openclaw is never written). A heartbeat job's message is the heartbeat prompt (the config's,
 * else OpenClaw's default, read from its program) followed by the job's scratch, as OpenClaw composes it. null when
 * there is no job by that name; `journal` when the job is one the Journal declares (agentic-journal.* key).
 */
export async function liveJob(scratch: string, name: string): Promise<{ message: string; journal: boolean } | null> {
  const live = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8')) as Config;
  const dir = path.join(scratch, 'live-cron');
  fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
  const env = [
    'PATH=/usr/local/bin:/usr/bin:/bin', `HOME=${process.env.HOME}`, 'LANG=C.UTF-8', `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    `LD_PRELOAD=${FENCE_SO}`, `EVALNET_ALLOW_PORTS=${live.gateway.port}`, `EVALNET_LOG=${scratch}/fence.log`,
    'EVALFS_DENY=/home:/tmp:/mnt:/media', `EVALFS_READ=${process.env.HOME}`, `EVALFS_ALLOW=${dir}`, `EVALFS_TMP=${dir}/tmp`,
  ];
  const cli = async (...args: string[]) => JSON.parse((await promisify(execFile)('env', ['-i', ...env, '/usr/bin/node', OPENCLAW, ...args, '--json'],
    { cwd: dir, maxBuffer: 16 * 1024 * 1024 })).stdout);
  type Job = { id: string; name: string; declarationKey?: string; payload?: { kind?: string; message?: string } };
  const job = ((await cli('cron', 'list', '--all')).jobs as Job[]).find((one) => one.name === name);
  if (!job) return null;
  const journal = /^agentic-journal\./.test(job.declarationKey ?? '');
  if (job.payload?.message) return { message: job.payload.message, journal };
  if (job.payload?.kind !== 'heartbeat') throw new Error(`OpenClaw's job "${name}" carries no message`);
  let prompt: string = live.agents.defaults.heartbeat?.prompt ?? '';
  if (!prompt) {
    const dist = path.join(path.dirname(OPENCLAW), 'dist');
    const text = (file: string | undefined) => (file ? fs.readFileSync(path.join(dist, file), 'utf-8') : '');
    const source = text(fs.readdirSync(dist).find((f) => /^heartbeat-[\w-]+\.mjs$/.test(f) && /const HEARTBEAT_PROMPT = /.test(text(f))));
    const context = /const HEARTBEAT_CONTEXT_PROMPT = `([^`$]*)`/.exec(source)?.[1];
    const tail = /const HEARTBEAT_PROMPT = `\$\{HEARTBEAT_CONTEXT_PROMPT\}([^`]*)`/.exec(source)?.[1];
    const silent = /const SILENT_REPLY_TOKEN = "([^"]+)"/.exec(text(fs.readdirSync(dist).find((f) => f.startsWith('tokens-') && /const SILENT_REPLY_TOKEN = /.test(text(f)))))?.[1];
    if (context === undefined || tail === undefined || !silent) throw new Error('OpenClaw\'s default heartbeat prompt was not found in its program');
    prompt = `${context}${tail.replace('${SILENT_REPLY_TOKEN}', silent)}`;
  }
  const scratchText = ((await cli('cron', 'scratch', job.id)).scratch?.content ?? '').trim();
  return { message: scratchText ? `${prompt}\n\nHeartbeat monitor scratch:\n${scratchText}` : prompt, journal };
}

/**
 * One turn on `prompt` in the chat `session` (a later turn in the same session carries on that chat), stopped after
 * `limitSeconds`. Its output, error stream and fence log go to <scratch>/agent/ (kept with a failed run, for the owner;
 * the checks never read them).
 */
export async function agentTurn(scratch: string, n: number, prompt: string, limitSeconds: number, session = `results-${n}`): Promise<AgentTurn> {
  await waitForRoom();
  const live = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8')) as Config;
  fs.writeFileSync(path.join(STATE, 'openclaw.json'), JSON.stringify(agentConfig(live), null, 2), { mode: 0o600 });
  const out = path.join(scratch, 'agent');
  const vars = live.env.vars as Record<string, string>;
  const env = [
    ...agentEnv(scratch),
    ...Object.entries(vars).map(([name, value]) => `${name}=${value}`),
    `GOOGLE_VERTEX_PROJECT=${vars.GOOGLE_CLOUD_PROJECT}`, `GOOGLE_VERTEX_LOCATION=${vars.GOOGLE_CLOUD_LOCATION}`,
    `OPENCLAW_STATE_DIR=${STATE}`, `OPENCLAW_CONFIG_PATH=${STATE}/openclaw.json`,
  ];
  fs.writeFileSync(path.join(out, `${n}.prompt.txt`), prompt);
  spawnSync('systemctl', ['--user', 'stop', `${UNIT}.scope`], { stdio: 'ignore' });
  const started = Date.now();
  const agent = spawn('systemd-run', [
    '--user', '--scope', '--quiet', `--unit=${UNIT}`, '-p', `MemoryMax=${NEED_MB}M`, '-p', 'MemorySwapMax=200M', '--',
    `${FENCE}/wrapper.sh`, 'env', '-i', ...env, 'timeout', '-k', '30', String(limitSeconds + 60),
    '/usr/bin/node', OPENCLAW, 'agent', '--local', '--session-id', session, '--message', prompt, '--json', '--timeout', String(limitSeconds),
  ], { cwd: WORKSPACE, stdio: ['ignore', fs.openSync(path.join(out, `${n}.json`), 'w'), fs.openSync(path.join(out, `${n}.err`), 'w')] });
  let peakMb = 0;
  const sampler = setInterval(() => { peakMb = Math.max(peakMb, scopePeak()); }, 2000);
  const code = await new Promise<number | null>((resolve) => agent.on('exit', resolve));
  clearInterval(sampler);
  const seconds = Math.round((Date.now() - started) / 1000);
  let result: { payloads?: { text?: string }[]; meta?: { agentMeta?: { provider: string; model: string; usage?: { total: number } } } } = {};
  try {
    result = JSON.parse(fs.readFileSync(path.join(out, `${n}.json`), 'utf-8'));
  } catch {}
  const meta = result.meta?.agentMeta;
  const reply = (result.payloads ?? []).map((p) => p.text ?? '').join('\n').trim();
  const lastError = fs.readFileSync(path.join(out, `${n}.err`), 'utf-8').trim().split('\n').pop() ?? '';
  return {
    ok: code === 0 && reply !== '',
    reply: code === 0 && reply ? reply : `the agent ended with exit ${code}${reply ? '' : ' and no reply'}: ${lastError}`,
    model: meta ? `${meta.provider}/${meta.model}` : live.agents.defaults.model.primary,
    seconds,
    tokens: meta?.usage?.total ?? 0,
    peakMb,
  };
}

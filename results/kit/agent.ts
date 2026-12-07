// One turn of the real OpenClaw agent for an agent scenario: `openclaw agent --local`, with its own state and config in
// the fake home, in a memory-capped scope (2200 MB + 200 MB swap, first to die when memory runs out), under the fence.
// The fence lets it write only the fake home (and sent.jsonl, through the recorders), read OpenClaw's own program and
// the credential file the model call needs, and reach no port of this machine but the test Journal's. Its config is
// production's model settings and skill list with no channels, no browser and only file and shell tools: anything it
// tries to send through gog or openclaw is recorded in sent.jsonl as the agent's and goes nowhere.
import { spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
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
 * One turn on `prompt`, stopped after `limitSeconds`. Its output, error stream and fence log go to <scratch>/agent/ (kept
 * with a failed run, for the owner; the checks never read them).
 */
export async function agentTurn(scratch: string, n: number, prompt: string, limitSeconds: number): Promise<AgentTurn> {
  await waitForRoom();
  const live = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8')) as Config;
  fs.mkdirSync(path.join(SANDBOX, 'tmp'), { recursive: true });
  fs.writeFileSync(path.join(STATE, 'openclaw.json'), JSON.stringify(agentConfig(live), null, 2), { mode: 0o600 });
  const out = path.join(scratch, 'agent');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${n}.prompt.txt`), prompt);
  const vars = live.env.vars as Record<string, string>;
  const env = [
    'PATH=/usr/local/bin:/usr/bin:/bin', `HOME=${SANDBOX}`, `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`, 'LANG=C.UTF-8',
    ...Object.entries(vars).map(([name, value]) => `${name}=${value}`),
    `GOOGLE_VERTEX_PROJECT=${vars.GOOGLE_CLOUD_PROJECT}`, `GOOGLE_VERTEX_LOCATION=${vars.GOOGLE_CLOUD_LOCATION}`,
    `OPENCLAW_STATE_DIR=${STATE}`, `OPENCLAW_CONFIG_PATH=${STATE}/openclaw.json`, `AGENTIC_JOURNAL_URL=${JOURNAL_URL}`,
    `SHELL=${FENCE}/agent-shell.sh`, `RESULTS_SENT=${scratch}/sent.jsonl`, `TMPDIR=${SANDBOX}/tmp`,
    `LD_PRELOAD=${FENCE_SO}`, `EVALNET_ALLOW_PORTS=53,${new URL(JOURNAL_URL).port}`, `EVALNET_LOG=${out}/fence.log`,
    'EVALFS_DENY=/home:/tmp:/mnt:/media', `EVALFS_ALLOW=${SANDBOX}:${scratch}/sent.jsonl`,
    `EVALFS_READ=${path.dirname(OPENCLAW)}:${vars.GOOGLE_APPLICATION_CREDENTIALS}:${NODE_MODULES}`,
    `EVAL_EXEC_DENY=${DENIED_PROGRAMS.join(':')}`, `EVAL_EXEC_ALLOW_DIR=${FENCE}/agent-bin`,
  ];
  spawnSync('systemctl', ['--user', 'stop', `${UNIT}.scope`], { stdio: 'ignore' });
  const started = Date.now();
  const agent = spawn('systemd-run', [
    '--user', '--scope', '--quiet', `--unit=${UNIT}`, '-p', `MemoryMax=${NEED_MB}M`, '-p', 'MemorySwapMax=200M', '--',
    `${FENCE}/wrapper.sh`, 'env', '-i', ...env, 'timeout', '-k', '30', String(limitSeconds + 60),
    '/usr/bin/node', OPENCLAW, 'agent', '--local', '--session-id', `results-${n}`, '--message', prompt, '--json', '--timeout', String(limitSeconds),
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

// The test agent's own OpenClaw gateway: the real one (`openclaw gateway run`, OpenClaw's program as production runs
// it), started in the slot for an agent scenario, so the agent's message tool works as in production. OpenClaw's
// Telegram plugin runs every message action (send, with its buttons; edit; react...) in the gateway, and an agent turn
// under --local has none of its own: the tool calls this one, which runs the action through its Telegram plugin, whose
// Bot API is the test Journal's recorder (the agent's made-up bot), so the message lands in sent.jsonl as the agent's
// exactly as production's would reach Telegram.
//
// It is fenced as the agent's programs are, and further: its own home in the fake home (<sandbox>/gateway, which it
// alone writes), no port of this machine but the test Journal's, and nothing on the internet (it runs no model). It
// listens on the slot's own port (PORT + 200: 3399 on the laptop, 3400 + slot on the PC) with a token made for this
// run alone; the live gateway's port is never on any fence's list, and its token is never read. Its cron, heartbeat,
// discovery and browser are off, and of its plugins only Telegram loads. It is started and stopped with each agent
// scenario (results/kit/scenario.ts), for its stand-in too. Its output and fence log are in <scratch>/gateway/: what it
// is refused there (its model catalog's refresh from the internet, a git lock in OpenClaw's own folder, on WSL its
// systemctl probe) is OpenClaw's own start-up, not the agent's, and is not counted among the run's refusals.
import { execFile, spawn, spawnSync } from 'child_process';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { agentConfig } from './agent';
import { SANDBOX } from './home';
import { DENIED_PROGRAMS, FENCE, FENCE_SO, JOURNAL_URL } from './launcher';
import { FENCE_READS, LIVE_CONFIG, NODE, OPENCLAW_PATH, PORT, SLICE_ARGS, unitName, withNode } from './place';

export const GATEWAY_PORT = PORT + 200;
const GATEWAY_URL = `http://127.0.0.1:${GATEWAY_PORT}`;
const UNIT = unitName('gateway');
/** The gateway's home, inside the fake home: its state and config, its workspace, its tmp. */
const HOME = `${SANDBOX}/gateway`;
const STATE = `${HOME}/.openclaw`;
const OPENCLAW = fs.realpathSync(OPENCLAW_PATH);

type Config = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** This run's token (made when the gateway starts), and the scratch folder its logs go to. */
let running: { token: string; scratch: string } | null = null;

/**
 * What a client's config (the agent's) says of its gateway: this slot's, with this run's token. Empty when none runs
 * (an App check's Journal): then the message tool fails, as it did before this gateway, and says so.
 */
export function withGateway(config: Config): Config {
  if (!running) return config;
  return { ...config, gateway: { mode: 'local', port: GATEWAY_PORT, bind: 'loopback', auth: { mode: 'token', token: running.token } } };
}

/** The gateway's config: the agent's Telegram channel and plugins, nothing that runs by itself. */
function gatewayConfig(token: string): Config {
  const agent = agentConfig(JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8')));
  return {
    gateway: { mode: 'local', port: GATEWAY_PORT, bind: 'loopback', auth: { mode: 'token', token } },
    channels: agent.channels,
    agents: { defaults: { workspace: `${HOME}/workspace`, heartbeat: { every: '0m' } } },
    cron: { enabled: false },
    discovery: { mdns: { mode: 'off' } },
    logging: { file: `${HOME}/tmp/openclaw.log` },
    browser: { enabled: false },
    memory: { search: { enabled: false } },
    skills: { workshop: { autonomous: { mode: 'off' } } },
    // Only the Telegram plugin: of the agent's, the others are its model and its web search, which a gateway that runs
    // no turn has no use for.
    plugins: { allow: ['telegram'], load: { paths: [] }, slots: { memory: 'none' }, entries: { telegram: { enabled: true } } },
  };
}

/** The fence and environment the gateway runs in. */
function gatewayEnv(scratch: string): string[] {
  const out = path.join(scratch, 'gateway');
  return [
    `PATH=${withNode('/usr/local/bin:/usr/bin:/bin')}`, `HOME=${HOME}`, `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`, 'LANG=C.UTF-8',
    `TMPDIR=${HOME}/tmp`, `OPENCLAW_STATE_DIR=${STATE}`, `OPENCLAW_CONFIG_PATH=${STATE}/openclaw.json`,
    'OPENCLAW_SKIP_CRON=1', 'OPENCLAW_SKIP_GMAIL_WATCHER=1', 'OPENCLAW_SKIP_CANVAS_HOST=1', 'OPENCLAW_SKIP_BROWSER_CONTROL_SERVER=1',
    'OPENCLAW_DISABLE_BONJOUR=1', 'OPENCLAW_SKIP_STARTUP_MODEL_PREWARM=1',
    `LD_PRELOAD=${FENCE_SO}`, `EVALNET_ALLOW_PORTS=${new URL(JOURNAL_URL).port}`, 'EVALNET_LOCAL_ONLY=1', `EVALNET_LOG=${out}/fence.log`,
    'EVALFS_DENY=/home:/tmp:/mnt:/media', `EVALFS_ALLOW=${HOME}:${out}`, `EVALFS_TMP=${HOME}/tmp`,
    `EVALFS_READ=${path.dirname(OPENCLAW)}${FENCE_READS.map((dir) => `:${dir}`).join('')}`,
    `EVAL_EXEC_DENY=${DENIED_PROGRAMS.join(':')}`, `EVAL_EXEC_ALLOW_DIR=${FENCE}/agent-bin`,
  ];
}

const stopScope = () => {
  spawnSync('systemctl', ['--user', 'stop', `${UNIT}.scope`], { stdio: 'ignore' });
  spawnSync('systemctl', ['--user', 'reset-failed', `${UNIT}.scope`], { stdio: 'ignore' });
};

const answers = () => fetch(`${GATEWAY_URL}/healthz`).then((r) => r.ok, () => false);

/** Starts the slot's gateway for a scenario whose scratch folder is `scratch`; its stop gives its peak memory in MB. */
export async function startGateway(scratch: string): Promise<{ stop(): number }> {
  const out = path.join(scratch, 'gateway');
  if (path.dirname(HOME) !== SANDBOX) throw new Error(`refusing to wipe ${HOME}`);
  fs.rmSync(HOME, { recursive: true, force: true });
  for (const dir of [out, STATE, `${HOME}/tmp`, `${HOME}/workspace`]) fs.mkdirSync(dir, { recursive: true });
  stopScope();
  if (await answers()) throw new Error(`something already answers on the gateway's port ${GATEWAY_PORT}`);
  const token = randomBytes(24).toString('hex');
  fs.writeFileSync(`${STATE}/openclaw.json`, JSON.stringify(gatewayConfig(token), null, 2), { mode: 0o600 });
  const log = fs.openSync(path.join(out, 'out.log'), 'w');
  const child = spawn('systemd-run', [
    '--user', '--scope', '--quiet', `--unit=${UNIT}`, ...SLICE_ARGS, '-p', 'MemoryMax=1500M', '-p', 'MemorySwapMax=200M', '--',
    `${FENCE}/wrapper.sh`, 'env', '-i', ...gatewayEnv(scratch), NODE, OPENCLAW, 'gateway', 'run', '--port', String(GATEWAY_PORT), '--bind', 'loopback',
  ], { cwd: HOME, stdio: ['ignore', log, log] });
  const stop = () => {
    const cgroup = spawnSync('systemctl', ['--user', 'show', '-p', 'ControlGroup', '--value', `${UNIT}.scope`], { encoding: 'utf-8' }).stdout.trim();
    let peak = 0;
    try {
      peak = Number(fs.readFileSync(`/sys/fs/cgroup${cgroup}/memory.peak`, 'utf-8'));
    } catch {}
    stopScope();
    running = null;
    return Math.round(peak / 1048576);
  };
  for (let tries = 0; tries < 240; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (child.exitCode !== null) {
      stop();
      throw new Error(`the test agent's gateway exited while starting: ${fs.readFileSync(path.join(out, 'out.log'), 'utf-8').trim().split('\n').slice(-5).join(' / ')}`);
    }
    if (await answers()) {
      running = { token, scratch };
      return { stop };
    }
  }
  stop();
  throw new Error('the test agent\'s gateway did not answer within two minutes');
}

/**
 * A stand-in's send as the agent's message tool makes it: OpenClaw's own `message send`, from the agent's state and
 * config, through this gateway and its Telegram plugin to the recorder; buttons as rows of [text, callback data],
 * given as the presentation the tool takes. Throws with OpenClaw's error when the send fails.
 */
export async function sendThroughGateway(chat: string, text: string, buttons: [string, string][][] = []): Promise<void> {
  if (!running) throw new Error('no test agent gateway runs');
  const state = `${SANDBOX}/.openclaw`;
  fs.mkdirSync(state, { recursive: true });
  const live = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8'));
  fs.writeFileSync(`${state}/openclaw.json`, JSON.stringify(withGateway(agentConfig(live)), null, 2), { mode: 0o600 });
  const out = path.join(running.scratch, 'gateway');
  const env = [
    `PATH=${withNode('/usr/local/bin:/usr/bin:/bin')}`, `HOME=${SANDBOX}`, `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`, 'LANG=C.UTF-8',
    `TMPDIR=${SANDBOX}/tmp`, `OPENCLAW_STATE_DIR=${state}`, `OPENCLAW_CONFIG_PATH=${state}/openclaw.json`,
    `LD_PRELOAD=${FENCE_SO}`, `EVALNET_ALLOW_PORTS=${GATEWAY_PORT}`, 'EVALNET_LOCAL_ONLY=1', `EVALNET_LOG=${out}/send-fence.log`,
    'EVALFS_DENY=/home:/tmp:/mnt:/media', `EVALFS_ALLOW=${SANDBOX}:${out}`, `EVALFS_TMP=${SANDBOX}/tmp`,
    `EVALFS_READ=${path.dirname(OPENCLAW)}${FENCE_READS.map((dir) => `:${dir}`).join('')}`,
  ];
  fs.mkdirSync(`${SANDBOX}/tmp`, { recursive: true });
  const presentation = buttons.length ? ['--presentation', JSON.stringify({ blocks: buttons.map((row) => ({ type: 'buttons', buttons: row.map(([label, value]) => ({ label, value })) })) })] : [];
  try {
    await promisify(execFile)('env', ['-i', ...env, NODE, OPENCLAW, 'message', 'send', '--channel', 'telegram', '--target', chat, '--message', text, ...presentation, '--json'],
      { cwd: SANDBOX, maxBuffer: 16 * 1024 * 1024, timeout: 120_000 });
  } catch (error) {
    const { stderr = '', stdout = '' } = error as { stderr?: string; stdout?: string };
    throw new Error(`the message tool's send through the gateway failed: ${(stderr || stdout).trim().split('\n').slice(-3).join(' / ') || (error as Error).message}`);
  }
}

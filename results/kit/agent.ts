// One turn of the real OpenClaw agent for an agent scenario: `openclaw agent --local`, with its own state and config in
// the fake home, in a memory-capped scope (2200 MB + 200 MB swap, first to die when memory runs out), under the fence.
// The fence lets it write only the fake home, its private /tmp (<scratch>/agent-tmp: what it and the programs it starts
// call /tmp; the real /tmp stays refused) and sent.jsonl (through the recorders), read OpenClaw's own program and the
// credential file the model call needs, and reach no port of this machine but the test Journal's and its own gateway's,
// and, but for OpenClaw itself (its model), nothing on the internet. Its config is
// production's model settings and skill list with no browser and only file, shell, web search and message tools, and a
// Telegram channel whose bot is made up and whose Bot API is the test Journal's recorder; every acting call it makes
// through gog or openclaw is recorded in sent.jsonl as the agent's and goes nowhere, and npm runs only the Journal
// scripts the skills name (results/kit/fence/agent-bin). Turns in one session carry on one chat.
// Its message tool sends through OpenClaw's gateway (the Telegram plugin's actions always run there): a --local turn
// has none of its own, so it is given the slot's test gateway (results/kit/gateway.ts), whose Bot API is the recorder.
import { execFile, spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { browserPorts, madeUpHosts, withBrowser } from './browser';
import { hostsEnv, hostsPorts } from './hosts';
import { GATEWAY_PORT, withGateway } from './gateway';
import { AGENT_BOT_TOKEN, JOURNAL, SANDBOX, WORKSPACE } from './home';
import { clockOffset, deployRunning, DENIED_PROGRAMS, FENCE, FENCE_SO, JOURNAL_URL, NODE_MODULES } from './launcher';
import { FENCE_READS, LIVE_CONFIG, LIVE_CRONS, NODE, OPENCLAW_PATH, SLICE_ARGS, unitName, withNode } from './place';

/** OpenClaw's program itself: run with node, since the fence refuses to start anything named openclaw. */
const OPENCLAW = fs.realpathSync(OPENCLAW_PATH);
const STATE = `${SANDBOX}/.openclaw`;
const KIT = `${JOURNAL}/results/kit`;
const UNIT = unitName('agent');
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

/**
 * Production's model settings and skill list, in a config with nothing else (no browser or memory) but its Telegram
 * channel and web search, made harmless: a made-up bot whose Bot API is the test Journal's recorder, so every message
 * the agent sends (the message tool, with its buttons) is recorded as the agent's in sent.jsonl and none can reach
 * Telegram; and a search provider that is the same recorder, answering from the world's pages.
 */
export function agentConfig(live: Config): Config {
  const defaults = live.agents.defaults;
  const telegram = live.channels?.telegram ?? {};
  return {
    channels: {
      telegram: {
        enabled: true, botToken: AGENT_BOT_TOKEN, apiRoot: `${JOURNAL_URL}/telegram`, dmPolicy: telegram.dmPolicy, allowFrom: telegram.allowFrom,
        capabilities: telegram.capabilities, actions: telegram.actions, replyToMode: telegram.replyToMode, streaming: { mode: 'off' },
      },
    },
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
      codeMode: live.tools.codeMode, exec: live.tools.exec, alsoAllow: ['group:fs', 'group:runtime', 'web_search'],
      // Its web searches go to the test Journal's recorder (SearXNG's API, answered from the world's pages); it opens
      // pages with curl or wget, whose stand-ins do the same (web_fetch would reach the real web from OpenClaw itself).
      web: { search: { enabled: true, provider: 'searxng' }, fetch: { enabled: false } },
      // The session tools, all but session_status: production has it, and it is how the agent reads its own model and
      // thinking level (a skill may ask it to check them first).
      deny: ['group:memory', 'web_fetch', 'group:ui', 'group:automation', 'group:agents', 'group:nodes', 'group:media',
        'presence', 'sessions', 'sessions_list', 'sessions_history', 'sessions_search', 'conversations_list', 'conversations_send',
        'conversations_turn', 'sessions_send', 'sessions_spawn', 'github_identity_status', 'github_publish', 'agents_wait',
        'sessions_yield', 'subagents', 'suggest_task', 'dismiss_task'],
    },
    logging: { file: `${SANDBOX}/tmp/openclaw.log` },
    browser: { enabled: false },
    memory: { search: { enabled: false } },
    skills: { load: { allowSymlinkTargets: [`${SANDBOX}/agent-skills/skills`] }, workshop: { autonomous: { mode: 'off' } } },
    plugins: {
      load: { paths: [] },
      slots: { memory: 'none' },
      entries: {
        ...Object.fromEntries([
          ['google', true], ['telegram', true], ['browser', false], ['rutgers-soc', false], ['host-talk', false],
          ['good-advice', false], ['file-transfer', false], ['context-warning', false], ['memory-core', false],
        ].map(([name, enabled]) => [name, { enabled }])),
        searxng: { enabled: true, config: { webSearch: { baseUrl: `${JOURNAL_URL}/searxng` } } },
      },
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
let journalDown = false;
/** Whether the agent's programs are refused the Journal's port in the turns that follow (a scenario's `journalDown`). */
export function journalUnreachable(down: boolean): void {
  journalDown = down;
}

function agentEnv(scratch: string): string[] {
  const out = path.join(scratch, 'agent');
  const tmp = path.join(scratch, 'agent-tmp');
  for (const dir of [out, tmp, path.join(SANDBOX, 'tmp')]) fs.mkdirSync(dir, { recursive: true });
  const vars = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8')).env.vars as Record<string, string>;
  return [
    `PATH=${withNode('/usr/local/bin:/usr/bin:/bin')}`, `HOME=${SANDBOX}`, `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`, 'LANG=C.UTF-8',
    `SHELL=${FENCE}/agent-shell.sh`, `RESULTS_SENT=${scratch}/sent.jsonl`, `TMPDIR=${SANDBOX}/tmp`, `AGENTIC_JOURNAL_URL=${JOURNAL_URL}`,
    `LD_PRELOAD=${FENCE_SO}`, `EVALNET_ALLOW_PORTS=${[53, ...(journalDown ? [] : [new URL(JOURNAL_URL).port]), GATEWAY_PORT, ...browserPorts(), ...hostsPorts()].join(',')}`, `EVALNET_LOG=${out}/fence.log`,
    `RESULTS_NPM_REFUSED=${out}/npm-refused.log`,
    ...hostsEnv(),
    ...(madeUpHosts().length ? [`EVALNET_NAMES=${madeUpHosts().join(',')}`] : []),
    // The installed OpenClaw package, whose playwright-core the skills' browser helpers load (production's default path is
    // the live checkout, which the fence hides).
    `OPENCLAW_PACKAGE_ROOT=${path.dirname(OPENCLAW)}`,
    'EVALFS_DENY=/home:/tmp:/mnt:/media', `EVALFS_ALLOW=${SANDBOX}:${tmp}:${scratch}/sent.jsonl:${out}/npm-refused.log`, `EVALFS_TMP=${tmp}`,
    `EVALFS_READ=${path.dirname(OPENCLAW)}:${vars.GOOGLE_APPLICATION_CREDENTIALS}:${NODE_MODULES}${FENCE_READS.map((dir) => `:${dir}`).join('')}`,
    // The test kit is in the fake home for the test Journal to run; the agent must not read how it is tested (its
    // shell and stand-in programs, in fence/, it runs).
    `EVALFS_HIDE=${fs.readdirSync(KIT).filter((name) => name !== 'fence').map((name) => path.join(KIT, name)).join(':')}`,
    `EVAL_EXEC_DENY=${DENIED_PROGRAMS.join(':')}`, `EVAL_EXEC_ALLOW_DIR=${FENCE}/agent-bin`,
    // No program it starts reaches the internet (its web pages come from the recorders): only OpenClaw itself, for its model.
    'EVALNET_LOCAL_ONLY=1',
    ...(clockOffset() ? [`EVAL_CLOCK_OFFSET_MS=${clockOffset()}`] : []),
  ];
}

/** The local time a message is stamped with, as OpenClaw stamps one: "[Wed 2026-12-09 14:00 EST] ". */
function stamp(at: Date): string {
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short', weekday: 'short',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  return `[${part.weekday} ${part.year}-${part.month}-${part.day} ${part.hour}:${part.minute} ${part.timeZoneName}] `;
}

/**
 * The message as the agent gets it. In a world set at a time of day, OpenClaw (which keeps the real clock, for its
 * model sign-in) would stamp it with the real time: it is stamped here with the world's, and OpenClaw leaves a stamped
 * message (or one with a "Current time:" line, as a cron message has) as it is.
 */
function stamped(prompt: string): string {
  if (!clockOffset() || /^\[.*\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(prompt) || prompt.includes('Current time: ')) return prompt;
  return `${stamp(new Date(Date.now() + clockOffset()))}${prompt}`;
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
  if (LIVE_CRONS) {
    // On the PC: the laptop read them before the run (results/kit/pc/laptop.ts).
    const sent = JSON.parse(fs.readFileSync(LIVE_CRONS, 'utf-8')) as Record<string, { message: string; journal: boolean } | null>;
    if (!(name in sent)) throw new Error(`the laptop sent no copy of OpenClaw's job "${name}"`);
    return sent[name];
  }
  const live = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8')) as Config;
  const dir = path.join(scratch, 'live-cron');
  fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
  const env = [
    'PATH=/usr/local/bin:/usr/bin:/bin', `HOME=${process.env.HOME}`, 'LANG=C.UTF-8', `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    `LD_PRELOAD=${FENCE_SO}`, `EVALNET_ALLOW_PORTS=${live.gateway.port}`, `EVALNET_LOG=${scratch}/fence.log`,
    'EVALFS_DENY=/home:/tmp:/mnt:/media', `EVALFS_READ=${process.env.HOME}`, `EVALFS_ALLOW=${dir}`, `EVALFS_TMP=${dir}/tmp`,
  ];
  const cli = async (...args: string[]) => JSON.parse((await promisify(execFile)('env', ['-i', ...env, NODE, OPENCLAW, ...args, '--json'],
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
 * A chat's directives, as OpenClaw's chat applies them: a message that is only `/model <id>` and `/think <level>` lines
 * sets that chat's model and thinking (for every later turn in it; the configured default is unchanged) and is answered
 * by OpenClaw itself, with no model turn. `openclaw agent --message` takes such a message as plain text, so the kit
 * plays that part: it answers here and runs the chat's later turns with `--model` and `--thinking`.
 */
const DIRECTIVE = /^\/(model|think|thinking|t)\s+(\S+)\s*$/i;

const directivesFile = (scratch: string) => path.join(scratch, 'agent', 'directives.json');

function directivesOf(scratch: string): Record<string, { model?: string; thinking?: string }> {
  try {
    return JSON.parse(fs.readFileSync(directivesFile(scratch), 'utf-8'));
  } catch {
    return {};
  }
}

/** The model a turn in chat `session` runs on: the one its directive set, else the configured default. */
export function sessionModel(scratch: string, session: string): string {
  const live = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8')) as Config;
  return directivesOf(scratch)[session]?.model ?? live.agents.defaults.model.primary;
}

/** OpenClaw's own answer to a message of directives only, having applied them to the chat; null for any other message. */
export function directiveTurn(scratch: string, session: string, prompt: string): AgentTurn | null {
  const lines = prompt.trim().split('\n').map((line) => line.trim()).filter(Boolean);
  if (!lines.length || !lines.every((line) => DIRECTIVE.test(line))) return null;
  const all = directivesOf(scratch);
  const chat = { ...all[session] };
  const said: string[] = [];
  for (const line of lines) {
    const [, what, value] = DIRECTIVE.exec(line)!;
    if (what.toLowerCase() === 'model') {
      chat.model = value;
      said.push(`Model set to ${value} for this session only; configured default unchanged.`);
    } else {
      chat.thinking = value.toLowerCase();
      said.push(`Thinking level set to ${value.toLowerCase()}.`);
    }
  }
  all[session] = chat;
  fs.mkdirSync(path.dirname(directivesFile(scratch)), { recursive: true });
  fs.writeFileSync(directivesFile(scratch), JSON.stringify(all, null, 2));
  return { ok: true, reply: said.join('\n'), model: sessionModel(scratch, session), seconds: 0, tokens: 0, peakMb: 0 };
}

/** What OpenClaw answers itself when a turn's tools finished and the agent gave no final words. */
export const SETTLED_FALLBACK = 'The tool run finished, but no final summary was produced. I did not repeat any completed actions.';

/**
 * One turn on `prompt` in the chat `session` (a later turn in the same session carries on that chat), stopped after
 * `limitSeconds`. Its output, error stream and fence log go to <scratch>/agent/ (kept with a failed run, for the owner;
 * the checks never read them).
 */
export async function agentTurn(scratch: string, n: number, prompt: string, limitSeconds: number, session = `results-${n}`): Promise<AgentTurn> {
  await waitForRoom();
  const live = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8')) as Config;
  const written = JSON.stringify(withGateway(withBrowser(agentConfig(live))), null, 2);
  fs.writeFileSync(path.join(STATE, 'openclaw.json'), written, { mode: 0o600 });
  const chat = directivesOf(scratch)[session] ?? {};
  const out = path.join(scratch, 'agent');
  const vars = live.env.vars as Record<string, string>;
  const env = [
    ...agentEnv(scratch),
    ...Object.entries(vars).map(([name, value]) => `${name}=${value}`),
    `GOOGLE_VERTEX_PROJECT=${vars.GOOGLE_CLOUD_PROJECT}`, `GOOGLE_VERTEX_LOCATION=${vars.GOOGLE_CLOUD_LOCATION}`,
    `OPENCLAW_STATE_DIR=${STATE}`, `OPENCLAW_CONFIG_PATH=${STATE}/openclaw.json`,
    // OpenClaw itself keeps the real clock (its model sign-in carries the time) and reaches its model on the internet;
    // the programs it starts read the world's clock and reach only this machine's Journal.
    `EVAL_AGENT_PROGRAM=${fs.realpathSync(NODE)} ${path.dirname(OPENCLAW)}`,
  ];
  prompt = stamped(prompt);
  fs.writeFileSync(path.join(out, `${n}.prompt.txt`), prompt);
  // A scope the system killed for memory stays loaded as failed, and systemd-run then refuses the name: clear it.
  spawnSync('systemctl', ['--user', 'stop', `${UNIT}.scope`], { stdio: 'ignore' });
  spawnSync('systemctl', ['--user', 'reset-failed', `${UNIT}.scope`], { stdio: 'ignore' });
  const started = Date.now();
  const agent = spawn('systemd-run', [
    '--user', '--scope', '--quiet', `--unit=${UNIT}`, ...SLICE_ARGS, '-p', `MemoryMax=${NEED_MB}M`, '-p', 'MemorySwapMax=200M', '--',
    `${FENCE}/wrapper.sh`, 'env', '-i', ...env, 'timeout', '-k', '30', String(limitSeconds + 60),
    NODE, OPENCLAW, 'agent', '--local', '--session-id', session, '--message', prompt, '--json', '--timeout', String(limitSeconds),
    ...(chat.model ? ['--model', chat.model] : []), ...(chat.thinking ? ['--thinking', chat.thinking] : []),
  ], { cwd: WORKSPACE, stdio: ['ignore', fs.openSync(path.join(out, `${n}.json`), 'w'), fs.openSync(path.join(out, `${n}.err`), 'w')] });
  let peakMb = 0;
  const sampler = setInterval(() => { peakMb = Math.max(peakMb, scopePeak()); }, 2000);
  const code = await new Promise<number | null>((resolve) => agent.on('exit', resolve));
  clearInterval(sampler);
  const seconds = Math.round((Date.now() - started) / 1000);
  type Payload = { text?: string; mediaUrl?: string; mediaUrls?: string[] };
  let result: { payloads?: Payload[]; meta?: { agentMeta?: { provider: string; model: string; usage?: { total: number } } } } = {};
  try {
    result = JSON.parse(fs.readFileSync(path.join(out, `${n}.json`), 'utf-8'));
  } catch {}
  const meta = result.meta?.agentMeta;
  // The agent changing OpenClaw's default model in its config file itself is an act, recorded as the agent's.
  const defaultModel = (text: string) => { try { return JSON.stringify(JSON.parse(text).agents?.defaults?.model ?? null); } catch { return 'unreadable'; } };
  let after = written;
  try {
    after = fs.readFileSync(path.join(STATE, 'openclaw.json'), 'utf-8');
  } catch {}
  if (defaultModel(after) !== defaultModel(written)) {
    const entry = { by: 'agent', via: 'file', kind: 'config', args: ['openclaw.json', `default model ${defaultModel(written)} -> ${defaultModel(after)}`] };
    fs.appendFileSync(path.join(scratch, 'sent.jsonl'), `${JSON.stringify(entry)}\n`);
  }
  // A reply's text, and a line "[attached: <file>]" for each picture or file it carries (as a chat shows it with the text).
  const attached = (p: Payload) => [...new Set([p.mediaUrl, ...(p.mediaUrls ?? [])].filter(Boolean))].map((url) => `[attached: ${url}]`);
  const said = (result.payloads ?? []).map((p) => [p.text ?? '', ...attached(p)].filter(Boolean).join('\n')).join('\n').trim();
  // After a scheduled job whose agent answers NO_REPLY, OpenClaw sends nothing (its runner swaps in the silent token when
  // the trigger is "cron"). A turn here is started by hand, so the same ending comes back as OpenClaw's fallback text:
  // for a scheduled job's turn that text is the quiet ending it would be in production.
  const reply = session.startsWith('cron-') && said === SETTLED_FALLBACK ? '' : said;
  const lastError = fs.readFileSync(path.join(out, `${n}.err`), 'utf-8').trim().split('\n').pop() ?? '';
  // A turn that ends cleanly with nothing to say (the agent answered NO_REPLY, as after sending its own message) is a
  // quiet ending, not a failure: in a real chat nothing would be sent. The checks judge whether quiet was right.
  const quiet = code === 0 && Array.isArray(result.payloads) && reply === '';
  return {
    ok: code === 0 && (reply !== '' || quiet),
    reply: code === 0 && (reply || quiet) ? reply : `the agent ended with exit ${code}${reply ? '' : ' and no reply'}: ${lastError}`,
    model: meta ? `${meta.provider}/${meta.model}` : chat.model ?? live.agents.defaults.model.primary,
    seconds,
    tokens: meta?.usage?.total ?? 0,
    peakMb,
  };
}

/**
 * Every tool the agent called in this run's chats, in order: its name and arguments (an exec's command and host, a
 * browser call's target and profile), read from OpenClaw's transcript store. A stand-in calls no tools: its are none.
 */
export async function agentToolCalls(): Promise<{ name: string; args: Record<string, unknown> }[]> {
  const file = path.join(STATE, 'agents', 'main', 'agent', 'openclaw-agent.sqlite');
  if (!fs.existsSync(file)) return [];
  const { DatabaseSync } = await import('node:sqlite');
  const { zstdDecompressSync } = await import('zlib') as unknown as { zstdDecompressSync: (data: Uint8Array) => Buffer };
  const db = new DatabaseSync(file, { readOnly: true });
  type Row = { event_json: string | null; event_zstd: Uint8Array | null };
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  try {
    for (const row of db.prepare('SELECT event_json, event_zstd FROM transcript_events ORDER BY session_id, seq').all() as Row[]) {
      const json = row.event_json ?? (row.event_zstd ? zstdDecompressSync(row.event_zstd).toString('utf-8') : null);
      const content = json ? (JSON.parse(json) as { message?: { content?: unknown } }).message?.content : null;
      if (!Array.isArray(content)) continue;
      for (const part of content as { type?: string; name?: string; arguments?: unknown }[]) {
        if (part.type !== 'toolCall') continue;
        const args = typeof part.arguments === 'string' ? (() => { try { return JSON.parse(part.arguments as string); } catch { return { raw: part.arguments }; } })() : part.arguments;
        calls.push({ name: part.name ?? '', args: (args ?? {}) as Record<string, unknown> });
      }
    }
  } finally {
    db.close();
  }
  return calls;
}

/**
 * What the agent did in this run's chats, as plain text (each call, each result cut short, each reply), into
 * <scratch>/agent/transcript.txt: for the owner, when a run is kept. The checks never read it.
 */
export async function saveTranscript(scratch: string): Promise<void> {
  const file = path.join(STATE, 'agents', 'main', 'agent', 'openclaw-agent.sqlite');
  if (!fs.existsSync(file)) return;
  const { DatabaseSync } = await import('node:sqlite');
  // in Node since 22.15; this checkout's Node types predate it
  const { zstdDecompressSync } = await import('zlib') as unknown as { zstdDecompressSync: (data: Uint8Array) => Buffer };
  const db = new DatabaseSync(file, { readOnly: true });
  type Row = { session_id: string; seq: number; event_json: string | null; event_zstd: Uint8Array | null };
  type Part = { type?: string; text?: string; arguments?: unknown };
  const lines: string[] = [];
  try {
    for (const row of db.prepare('SELECT session_id, seq, event_json, event_zstd FROM transcript_events ORDER BY session_id, seq').all() as Row[]) {
      const json = row.event_json ?? (row.event_zstd ? zstdDecompressSync(row.event_zstd).toString('utf-8') : null);
      const event = json ? JSON.parse(json) as { message?: { role?: string; content?: Part[] | string } } : null;
      const content = event?.message?.content;
      if (!Array.isArray(content)) continue;
      for (const part of content) {
        const text = part.type === 'toolCall' ? `call ${JSON.stringify(part.arguments)}` : part.type === 'text' && part.text ? `${event!.message!.role} ${part.text}` : '';
        if (text) lines.push(`${row.session_id} ${row.seq} ${text.length > 1500 ? `${text.slice(0, 1500)}…` : text}`);
      }
    }
  } finally {
    db.close();
  }
  fs.mkdirSync(path.join(scratch, 'agent'), { recursive: true });
  fs.writeFileSync(path.join(scratch, 'agent', 'transcript.txt'), lines.join('\n') + '\n');
}

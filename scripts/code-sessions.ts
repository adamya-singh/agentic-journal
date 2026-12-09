#!/usr/bin/env node
// CLI for driving coding-agent sessions (Codex and Claude Code) through the Agentic Journal hub.
// Both OpenClaw and terminal users use this so sessions run in each device's native Codex app-server or
// Claude Code bridge, in the chosen folder, and appear live in the Journal task workspace.
//
// Usage:
//   node scripts/code-sessions.ts places --task <taskId> [--host <host>] [--json]
//   node scripts/code-sessions.ts status --task <taskId> [--host <host>] [--json]
//   node scripts/code-sessions.ts list   --task <taskId> [--json]
//   node scripts/code-sessions.ts place  --task <taskId> --host <host> --cwd <path> [--json]
//   node scripts/code-sessions.ts start  --task <taskId> --agent codex|claude-code [--host <host> --cwd <path>] --prompt <text|-> [--model <id>] [--effort <level>] [--mode own|ask|edit|plan] [--wait] [--timeout <sec>] [--json]
//   node scripts/code-sessions.ts send   --task <taskId> --session <linkId> --prompt <text|-> [--model <id>] [--effort <level>] [--mode own|ask|edit|plan] [--wait] [--timeout <sec>] [--json]
//   node scripts/code-sessions.ts steer  --task <taskId> --session <linkId> --prompt <text|-> [--json]
//   node scripts/code-sessions.ts read   --task <taskId> --session <linkId> [--turns <n>] [--json]
//   node scripts/code-sessions.ts stop   --task <taskId> --session <linkId> [--json]
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export interface ParsedArgs {
  command: string;
  flags: Record<string, string | boolean>;
}

const VALUE_FLAGS = new Set(['task', 'host', 'cwd', 'agent', 'session', 'prompt', 'model', 'effort', 'mode', 'turns', 'timeout', 'url']);
const BOOL_FLAGS = new Set(['wait', 'json', 'help']);

export function parseArgs(argv: string[]): ParsedArgs {
  const [command = 'help', ...rest] = argv;
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (arg === '-h' || arg === '--help') { flags.help = true; continue; }
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument: ${arg}`);
    const eq = arg.indexOf('=');
    const key = eq >= 0 ? arg.slice(2, eq) : arg.slice(2);
    if (BOOL_FLAGS.has(key)) {
      flags[key] = eq >= 0 ? arg.slice(eq + 1) !== 'false' : true;
    } else if (VALUE_FLAGS.has(key)) {
      if (eq >= 0) flags[key] = arg.slice(eq + 1);
      else {
        const next = rest[++i];
        if (next === undefined) throw new Error(`Missing value for --${key}`);
        flags[key] = next;
      }
    } else {
      throw new Error(`Unknown option: --${key}`);
    }
  }
  return { command, flags };
}

export function normalizeAgent(raw: string): 'codex' | 'claude-code' {
  const v = raw.trim().toLowerCase();
  if (v === 'codex') return 'codex';
  if (v === 'claude' || v === 'claude-code' || v === 'claude_code') return 'claude-code';
  throw new Error(`Unknown agent "${raw}". Use codex or claude-code.`);
}

export function normalizeHost(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (v === 'pc' || v === 'win11' || v === 'windows') return 'wsl';
  if (v === 'macbook') return 'mac';
  return raw.trim();
}

function needString(flags: Record<string, string | boolean>, key: string): string {
  const v = flags[key];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`Missing required option --${key}`);
  return v.trim();
}

function readPrompt(flags: Record<string, string | boolean>): string {
  const raw = needString(flags, 'prompt');
  if (raw === '-') {
    const stdin = fs.readFileSync(0, 'utf8').trim();
    if (!stdin) throw new Error('Prompt from stdin was empty.');
    return stdin;
  }
  return raw;
}

function picksOf(flags: Record<string, string | boolean>) {
  const model = typeof flags.model === 'string' && flags.model.trim() ? flags.model.trim() : null;
  const effort = typeof flags.effort === 'string' && flags.effort.trim() ? flags.effort.trim() : null;
  const mode = typeof flags.mode === 'string' && flags.mode.trim() ? flags.mode.trim() : null;
  if (!model && !effort && !mode) return undefined;
  return { model, effort, mode: mode ?? 'own' };
}

export interface ApiEnvelope<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface JournalClient {
  get<T = unknown>(query: Record<string, string>): Promise<T>;
  post<T = unknown>(body: Record<string, unknown>): Promise<T>;
}

export function createClient(baseUrl: string, fetchImpl: typeof fetch = fetch): JournalClient {
  const origin = new URL(baseUrl).origin;
  const endpoint = `${origin}/api/tasks/sessions`;
  const headers = { Origin: origin };

  const unwrap = async <T>(res: Response): Promise<T> => {
    const body = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
    if (!res.ok || !body?.success) {
      throw new Error(body?.error || `Journal returned HTTP ${res.status}`);
    }
    return body.data as T;
  };

  return {
    async get<T = unknown>(query: Record<string, string>): Promise<T> {
      const qs = new URLSearchParams(query).toString();
      const res = await fetchImpl(`${endpoint}?${qs}`, { method: 'GET', headers });
      return unwrap<T>(res);
    },
    async post<T = unknown>(body: Record<string, unknown>): Promise<T> {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return unwrap<T>(res);
    },
  };
}

interface SessionDetail {
  link: { id: string; agent: string; host: string; cwd: string; sessionId: string; title: string };
  state: string;
  turnId: string | null;
  approvals: { id: string; kind: string; title: string; command?: string }[];
  tokens: { total: number; input: number; output: number; contextWindow: number | null } | null;
  turns: { id: string; status: string; error: string | null; items: { kind: string; text?: string }[] }[];
}

export function lastReplyOf(detail: SessionDetail): { text: string; error: string | null } {
  const last = detail.turns.at(-1);
  if (!last) return { text: '', error: null };
  const agentTexts = last.items.filter((i) => i.kind === 'agent' && typeof i.text === 'string' && i.text.trim()).map((i) => i.text!.trim());
  return { text: agentTexts.at(-1) ?? '', error: last.error ?? null };
}

export async function waitForTurn(
  client: JournalClient,
  taskId: string,
  sessionId: string,
  options: { timeoutMs?: number; pollMs?: number } = {},
): Promise<{ timedOut: boolean; detail: SessionDetail }> {
  const timeoutMs = options.timeoutMs ?? 600_000;
  const pollMs = options.pollMs ?? 1500;
  const deadline = Date.now() + timeoutMs;
  let detail = await client.get<SessionDetail>({ id: taskId, session: sessionId });
  while (detail.state === 'working' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, Math.min(pollMs, Math.max(50, deadline - Date.now()))));
    detail = await client.get<SessionDetail>({ id: taskId, session: sessionId });
  }
  return { timedOut: detail.state === 'working', detail };
}

export async function runCommand(
  parsed: ParsedArgs,
  client: JournalClient,
  options: { pollMs?: number } = {},
): Promise<{ data: unknown; text: string }> {
  const { command, flags } = parsed;
  if (command === 'help' || flags.help) {
    const text = [
      'Usage: node scripts/code-sessions.ts <command> [options]',
      '',
      'Commands:',
      '  places  --task <id> [--host <host>]',
      '  status  --task <id> [--host <host>]',
      '  list    --task <id>',
      '  place   --task <id> --host <host> --cwd <path>',
      '  start   --task <id> --agent codex|claude-code [--host <host> --cwd <path>] --prompt <text|-> [--model <id>] [--effort <lvl>] [--mode own|ask|edit|plan] [--wait] [--timeout <sec>]',
      '  send    --task <id> --session <linkId> --prompt <text|-> [--model <id>] [--effort <lvl>] [--mode own|ask|edit|plan] [--wait] [--timeout <sec>]',
      '  steer   --task <id> --session <linkId> --prompt <text|->',
      '  read    --task <id> --session <linkId> [--turns <n>]',
      '  stop    --task <id> --session <linkId>',
      '',
      'Global flags: --json  --url <http://127.0.0.1:3000>',
    ].join('\n');
    return { data: { help: text }, text };
  }

  const taskId = needString(flags, 'task');

  if (command === 'places') {
    const data = await client.get<{
      place: { host: string; cwd: string };
      devices: { host: string; label: string; here: boolean }[];
      places: { host: string; cwd: string; label: string; kind: string; available: boolean; reason?: string }[];
    }>({ id: taskId });
    const hostFilter = typeof flags.host === 'string' ? normalizeHost(flags.host) : null;
    const places = hostFilter ? data.places.filter((p) => p.host === hostFilter) : data.places;
    const lines = [
      `Current task place: ${data.place.host}:${data.place.cwd}`,
      `Devices: ${data.devices.map((d) => `${d.host} (${d.label}${d.here ? ', here' : ''})`).join(', ')}`,
      'Places:',
      ...places.map((p) => `  - ${p.host} | ${p.label} | ${p.cwd}${p.available ? '' : ` [unavailable: ${p.reason ?? 'not available'}]`}`),
    ];
    return { data: { place: data.place, devices: data.devices, places }, text: lines.join('\n') };
  }

  if (command === 'status') {
    const query: Record<string, string> = { id: taskId, agents: '1' };
    if (typeof flags.host === 'string') query.host = normalizeHost(flags.host);
    const data = await client.get<{
      device?: { host: string; reachable: boolean; reason?: string };
      agents: Record<string, { state: string; version?: string; reason?: string; account?: { kind: string; plan?: string }; limits?: { windows: { label: string; usedPercent: number }[]; blocked: boolean } }>;
    }>(query);
    const lines: string[] = [];
    if (data.device) lines.push(`Device ${data.device.host}: ${data.device.reachable ? 'reachable' : `unreachable (${data.device.reason ?? 'unknown'})`}`);
    for (const [kind, st] of Object.entries(data.agents)) {
      const acct = st.account ? ` (${st.account.plan ?? st.account.kind})` : '';
      const lim = st.limits?.windows?.length ? ` · limits: ${st.limits.windows.map((w) => `${w.label} ${Math.round(w.usedPercent)}%`).join(', ')}` : '';
      const why = st.reason ? ` — ${st.reason}` : '';
      lines.push(`  ${kind}: ${st.state}${acct}${st.version ? ` v${st.version}` : ''}${lim}${why}`);
    }
    return { data, text: lines.join('\n') };
  }

  if (command === 'list') {
    const data = await client.get<{
      place: { host: string; cwd: string };
      sessions: { id: string; agent: string; host: string; cwd: string; state: string; title: string; lastLine: string }[];
    }>({ id: taskId });
    const lines = data.sessions.length
      ? data.sessions.map((s) => `  ${s.id} | ${s.agent} | ${s.host}:${s.cwd} | ${s.state} | ${s.title}${s.lastLine ? ` — ${s.lastLine}` : ''}`)
      : ['(no coding sessions attached to this task)'];
    return { data: data.sessions, text: lines.join('\n') };
  }

  if (command === 'place') {
    const host = normalizeHost(needString(flags, 'host'));
    const cwd = needString(flags, 'cwd');
    const place = await client.post<{ host: string; cwd: string }>({ action: 'place', taskId, place: { host, cwd } });
    return { data: place, text: `Task place set to ${place.host}:${place.cwd}` };
  }

  if (command === 'start') {
    const agent = normalizeAgent(needString(flags, 'agent'));
    const prompt = readPrompt(flags);
    const hasHost = typeof flags.host === 'string';
    const hasCwd = typeof flags.cwd === 'string';
    if (hasHost !== hasCwd) throw new Error('Pass both --host and --cwd together (or omit both to use the task’s current place).');
    const place = hasHost && hasCwd ? { host: normalizeHost(flags.host as string), cwd: (flags.cwd as string).trim() } : undefined;
    const picks = picksOf(flags);
    const started = await client.post<{ id: string; agent: string; host: string; cwd: string; sessionId: string; title: string }>({
      action: 'start', taskId, agent, text: prompt, ...(place ? { place } : {}), ...(picks ? { picks } : {}),
    });
    if (!flags.wait) {
      return {
        data: started,
        text: `Started ${started.agent} session ${started.id} (native ${started.sessionId}) on ${started.host}:${started.cwd}`,
      };
    }
    const timeoutMs = typeof flags.timeout === 'string' ? Math.max(1, Number(flags.timeout)) * 1000 : 600_000;
    const waited = await waitForTurn(client, taskId, started.id, { timeoutMs, pollMs: options.pollMs });
    const reply = lastReplyOf(waited.detail);
    return {
      data: { started, waited: !waited.timedOut, state: waited.detail.state, reply: reply.text, error: reply.error, approvals: waited.detail.approvals, tokens: waited.detail.tokens },
      text: formatSettled(started.id, waited.detail, waited.timedOut),
    };
  }

  if (command === 'send') {
    const session = needString(flags, 'session');
    const prompt = readPrompt(flags);
    const picks = picksOf(flags);
    const sent = await client.post<{ turnId: string }>({ action: 'send', taskId, session, text: prompt, ...(picks ? { picks } : {}) });
    if (!flags.wait) return { data: sent, text: `Sent turn ${sent.turnId} to session ${session}` };
    const timeoutMs = typeof flags.timeout === 'string' ? Math.max(1, Number(flags.timeout)) * 1000 : 600_000;
    const waited = await waitForTurn(client, taskId, session, { timeoutMs, pollMs: options.pollMs });
    const reply = lastReplyOf(waited.detail);
    return {
      data: { sent, waited: !waited.timedOut, state: waited.detail.state, reply: reply.text, error: reply.error, approvals: waited.detail.approvals, tokens: waited.detail.tokens },
      text: formatSettled(session, waited.detail, waited.timedOut),
    };
  }

  if (command === 'steer') {
    const session = needString(flags, 'session');
    const prompt = readPrompt(flags);
    const steered = await client.post<{ turnId: string }>({ action: 'steer', taskId, session, text: prompt });
    return { data: steered, text: `Steered session ${session} (turn ${steered.turnId})` };
  }

  if (command === 'stop') {
    const session = needString(flags, 'session');
    await client.post({ action: 'interrupt', taskId, session });
    return { data: { stopped: true, session }, text: `Stopped session ${session}` };
  }

  if (command === 'read') {
    const session = needString(flags, 'session');
    const maxTurns = typeof flags.turns === 'string' ? Math.max(1, Number(flags.turns)) : 3;
    const detail = await client.get<SessionDetail>({ id: taskId, session });
    const recent = detail.turns.slice(-maxTurns);
    const reply = lastReplyOf(detail);
    const lines = [
      `Session ${detail.link.id} (${detail.link.agent} on ${detail.link.host}:${detail.link.cwd}) — state: ${detail.state}`,
      ...(detail.tokens ? [`Tokens: ${detail.tokens.total.toLocaleString()} total${detail.tokens.contextWindow ? ` (window ${detail.tokens.contextWindow.toLocaleString()})` : ''}`] : []),
      ...(detail.approvals.length ? [`Waiting approvals (${detail.approvals.length}): ${detail.approvals.map((a) => `${a.kind}: ${a.title}`).join('; ')}`] : []),
      ...(reply.error ? [`Error: ${reply.error}`] : []),
      ...(reply.text ? [`\nLast reply:\n${reply.text}`] : []),
    ];
    return { data: { ...detail, turns: recent }, text: lines.join('\n') };
  }

  throw new Error(`Unknown command "${command}". Run with --help for usage.`);
}

function formatSettled(sessionId: string, detail: SessionDetail, timedOut: boolean): string {
  const reply = lastReplyOf(detail);
  const lines = [
    `Session ${sessionId} (${detail.link.agent} on ${detail.link.host}:${detail.link.cwd}) — ${timedOut ? 'still working (timed out waiting)' : `state: ${detail.state}`}`,
    ...(detail.approvals.length ? [`Needs approval in Journal: ${detail.approvals.map((a) => `${a.kind}: ${a.title}`).join('; ')}`] : []),
    ...(reply.error ? [`Error: ${reply.error}`] : []),
    ...(reply.text ? [`\n${reply.text}`] : []),
  ];
  return lines.join('\n');
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  const baseUrl = (typeof parsed.flags.url === 'string' ? parsed.flags.url : process.env.AGENTIC_JOURNAL_URL) || 'http://127.0.0.1:3000';
  const client = createClient(baseUrl);
  const { data, text } = await runCommand(parsed, client);
  if (parsed.flags.json) console.log(JSON.stringify({ ok: true, data }, null, 2));
  else console.log(text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main().catch((error: unknown) => {
    const msg = error instanceof Error ? error.message : String(error);
    if (process.argv.includes('--json')) console.error(JSON.stringify({ ok: false, error: msg }));
    else console.error(`Error: ${msg}`);
    process.exit(1);
  });
}

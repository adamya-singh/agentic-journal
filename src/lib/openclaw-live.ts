// One live turn of OpenClaw, streamed: what a page's journal.live asks (lib/task-page-live.ts) is answered here,
// and every piece of the answer is handed on as OpenClaw writes it. This module is the only place that knows how a
// live turn reaches OpenClaw.
//
// The way there is one long-lived WebSocket from this server to OpenClaw's gateway on loopback (its port and token
// from ~/.openclaw/openclaw.json, read when it connects; the token is never logged or sent anywhere else). It is
// kept on globalThis, so it outlives a route bundle being loaded again, and opened again on the next turn after it
// closed (with a short pause after a failed try). The gateway ticks every 30 s: two ticks missed and it is taken
// for dead, and the turns on it fail with a plain error.
//
// A page's session is made safe before its first message: read-only (no tool that changes anything, no shell), every
// skill of the main agent off and no web search, for that session alone. One press sends a turn with nobody to
// approve it, so a turn whose session could not be made safe is not sent at all.
//
// With JOURNAL_LIVE_FAKE=<a text file> nothing reaches OpenClaw: that file's text is streamed back in small pieces
// 30 ms apart (for the tests and for working on pages). JOURNAL_LIVE_LOG=<a file> keeps each message a turn sends
// (to the stand-in or to OpenClaw), one JSON line each, for tests and test instances.
import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import WebSocket from 'ws';

export interface LiveTurn {
  sessionKey: string;          // agent:main:journal-live-...
  message: string;
  model?: string;              // "provider/model"; else the session's own
  thinking?: string;           // else "off": thinking first costs seconds before the first word
  signal: AbortSignal;
  onDelta: (text: string) => void;
  /** Where the turn is: the gateway's "preparing_workspace", "preparing_context", "starting_model", then "writing". */
  onStatus?: (phase: string) => void;
}

/** Runs one turn and resolves with the whole reply; calls onDelta as text arrives. Rejects with a plain Error. */
export async function runLiveTurn(turn: LiveTurn): Promise<string> {
  const log = process.env.JOURNAL_LIVE_LOG;
  if (log) fs.appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), sessionKey: turn.sessionKey, message: turn.message, thinking: turn.thinking ?? 'off', ...(turn.model ? { model: turn.model } : {}) })}\n`);
  const fake = process.env.JOURNAL_LIVE_FAKE;
  if (fake) return fakeTurn(turn, fake);
  return gatewayTurn(turn);
}

const STOPPED = 'Stopped.';
const TURN_LIMIT_MS = 180_000;

// ---- The stand-in.

const FAKE_PIECES = [5, 9, 3, 7, 12, 4, 8, 6];

async function fakeTurn(turn: LiveTurn, file: string): Promise<string> {
  let text: string;
  try { text = fs.readFileSync(file, 'utf-8'); } catch { throw new Error('The stand-in answer (JOURNAL_LIVE_FAKE) could not be read.'); }
  const wait = (ms: number) => new Promise<void>((resolve, reject) => {
    if (turn.signal.aborted) { reject(new Error(STOPPED)); return; }
    const timer = setTimeout(() => { turn.signal.removeEventListener('abort', stop); resolve(); }, ms);
    const stop = () => { clearTimeout(timer); reject(new Error(STOPPED)); };
    turn.signal.addEventListener('abort', stop, { once: true });
  });
  for (const phase of ['preparing_workspace', 'preparing_context', 'starting_model']) { await wait(30); turn.onStatus?.(phase); }
  let at = 0;
  for (let i = 0; at < text.length; i++) {
    await wait(30);
    if (at === 0) turn.onStatus?.('writing');
    const piece = text.slice(at, at + FAKE_PIECES[i % FAKE_PIECES.length]!);
    at += piece.length;
    turn.onDelta(piece);
  }
  return text;
}

// ---- The gateway.

interface Frame { type?: string; id?: string; ok?: boolean; event?: string; payload?: Record<string, unknown>; error?: { message?: string } }
interface RunWatch { onEvent(payload: Record<string, unknown>): void; fail(error: Error): void }
interface Connection {
  ws: WebSocket;
  call(method: string, params: unknown, timeoutMs?: number): Promise<Frame>;
  runs: Map<string, RunWatch>;
  subscribed: Set<string>;
  dead: Error | null;
}
interface Shared { conn: Promise<Connection> | null; failedAt: number; safe: Set<string>; models: Map<string, string> }
const shared = globalThis as typeof globalThis & { __journalLive?: Shared };
const state: Shared = (shared.__journalLive ??= { conn: null, failedAt: 0, safe: new Set(), models: new Map() });

const RETRY_AFTER_MS = 1500;
const OPEN_TIMEOUT_MS = 5000;
const CALL_TIMEOUT_MS = 15_000;
const TICK_MS = 30_000;

interface GatewayConfig { port: number; token: string; skills: string[] }

/** Where the gateway is and how to be let in, from OpenClaw's own config, read now. */
function gatewayConfig(): GatewayConfig {
  const dir = process.env.OPENCLAW_STATE_DIR?.trim() || path.join(os.homedir(), '.openclaw');
  let config: { gateway?: { port?: unknown; auth?: { token?: unknown } }; agents?: { entries?: { main?: { skills?: unknown } } } };
  try { config = JSON.parse(fs.readFileSync(path.join(dir, 'openclaw.json'), 'utf-8')); } catch { throw new Error('OpenClaw’s config could not be read, so its gateway cannot be reached.'); }
  const token = config.gateway?.auth?.token;
  if (typeof token !== 'string' || !token) throw new Error('OpenClaw’s config has no gateway token.');
  const port = typeof config.gateway?.port === 'number' ? config.gateway.port : 18789;
  const skills = Array.isArray(config.agents?.entries?.main?.skills) ? (config.agents.entries.main.skills as unknown[]).filter((s): s is string => typeof s === 'string') : [];
  return { port, token, skills };
}

/** The open connection, or a new one (after a short pause when the last try failed). */
async function connection(): Promise<Connection> {
  const had = state.conn;
  if (had) {
    const conn = await had.catch(() => null);
    if (conn && !conn.dead) return conn;
    if (state.conn === had) state.conn = null;
  }
  const wait = state.failedAt + RETRY_AFTER_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  // Whoever gets here first opens it; the others wait for the same one.
  state.conn ??= open().catch((error) => { state.failedAt = Date.now(); state.conn = null; throw error; });
  return state.conn;
}

function open(): Promise<Connection> {
  const { port, token } = gatewayConfig();
  return new Promise<Connection>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, { perMessageDeflate: false, handshakeTimeout: OPEN_TIMEOUT_MS });
    const pending = new Map<string, { resolve: (frame: Frame) => void; timer: NodeJS.Timeout }>();
    let lastHeard = Date.now();
    let ready = false;
    const conn: Connection = {
      ws,
      runs: new Map(),
      subscribed: new Set(),
      dead: null,
      call(method, params, timeoutMs = CALL_TIMEOUT_MS) {
        if (conn.dead) return Promise.reject(conn.dead);
        const id = randomUUID();
        return new Promise<Frame>((done, fail) => {
          const timer = setTimeout(() => { pending.delete(id); fail(new Error(`OpenClaw did not answer ${method} in time.`)); }, timeoutMs);
          pending.set(id, { resolve: (frame) => { clearTimeout(timer); done(frame); }, timer });
          try { ws.send(JSON.stringify({ type: 'req', id, method, params })); } catch { clearTimeout(timer); pending.delete(id); fail(new Error('The connection to OpenClaw closed.')); }
        });
      },
    };
    const kill = (why: string) => {
      if (conn.dead) return;
      conn.dead = new Error(why);
      clearInterval(watchdog);
      for (const [, waiting] of pending) { clearTimeout(waiting.timer); waiting.resolve({ ok: false, error: { message: why } }); }
      pending.clear();
      for (const [, run] of conn.runs) run.fail(new Error(why));
      conn.runs.clear();
      try { ws.terminate(); } catch { /* already gone */ }
      if (!ready) reject(new Error(why));
    };
    // Two ticks missed: the gateway is gone, whatever the socket says.
    const watchdog = setInterval(() => { if (Date.now() - lastHeard > TICK_MS * 2 + 5000) kill('OpenClaw’s gateway stopped answering.'); }, 10_000);
    watchdog.unref?.();
    const openTimer = setTimeout(() => kill('OpenClaw’s gateway did not let the Journal in.'), OPEN_TIMEOUT_MS * 2);
    ws.on('message', (data) => {
      lastHeard = Date.now();
      let frame: Frame;
      try { frame = JSON.parse(data.toString()) as Frame; } catch { return; }
      if (frame.type === 'res' && frame.id) { const waiting = pending.get(frame.id); if (waiting) { pending.delete(frame.id); waiting.resolve(frame); } return; }
      if (frame.type !== 'event') return;
      if (frame.event === 'connect.challenge') {
        conn.call('connect', {
          minProtocol: 4, maxProtocol: 4,
          client: { id: 'gateway-client', version: 'agentic-journal-live', platform: process.platform, mode: 'backend' },
          role: 'operator', scopes: ['operator.read', 'operator.write', 'operator.admin'],
          caps: ['session-scoped-events', 'chat-only-assistant-text'],
          auth: { token },
        }).then((hello) => {
          clearTimeout(openTimer);
          if (!hello.ok) { kill(`OpenClaw’s gateway refused the Journal: ${hello.error?.message ?? 'no reason given'}.`); return; }
          ready = true;
          resolve(conn);
        }, (error) => kill(error instanceof Error ? error.message : 'OpenClaw’s gateway did not let the Journal in.'));
        return;
      }
      if (frame.event === 'chat' && frame.payload) {
        const runId = frame.payload.runId;
        if (typeof runId === 'string') conn.runs.get(runId)?.onEvent(frame.payload);
      }
    });
    ws.on('error', () => kill('OpenClaw’s gateway could not be reached.'));
    ws.on('close', () => { clearTimeout(openTimer); kill('The connection to OpenClaw’s gateway closed.'); });
  });
}

/** What the gateway said went wrong, in a line. */
const said = (frame: Frame, fallback: string) => (frame.error?.message ? `${fallback}: ${String(frame.error.message).slice(0, 200)}` : fallback);

async function gatewayTurn(turn: LiveTurn): Promise<string> {
  if (turn.signal.aborted) throw new Error(STOPPED);
  const started = Date.now();
  const times: Record<string, number> = {};
  const conn = await connection();
  const key = turn.sessionKey;
  if (!conn.subscribed.has(key)) {
    const sub = await conn.call('sessions.messages.subscribe', { key });
    if (!sub.ok) throw new Error(said(sub, 'OpenClaw would not stream this page’s session'));
    conn.subscribed.add(key);
  }
  if (!state.safe.has(key)) {
    const skills = Object.fromEntries(gatewayConfig().skills.map((name) => [name, false]));
    const patch = await conn.call('sessions.patch', { key, permissionMode: 'read-only', toolOverrides: { skills, webSearch: false } });
    if (!patch.ok) throw new Error(said(patch, 'The page’s OpenClaw session could not be made read-only, so nothing was sent'));
    state.safe.add(key);
  }
  if (turn.model && state.models.get(key) !== turn.model) {
    const patch = await conn.call('sessions.patch', { key, model: turn.model });
    if (!patch.ok) throw new Error(said(patch, 'OpenClaw would not use that model for the page'));
    state.models.set(key, turn.model);
  }
  if (turn.signal.aborted) throw new Error(STOPPED);

  const runId = randomUUID();
  return new Promise<string>((resolve, reject) => {
    let text = '';
    let over = false;
    const finish = (error: Error | null, whole?: string) => {
      if (over) return;
      over = true;
      clearTimeout(limit);
      turn.signal.removeEventListener('abort', onAbort);
      conn.runs.delete(runId);
      times.done = Date.now() - started;
      console.debug(`live turn ${key} (message ${turn.message.length} chars, reply ${(whole ?? text).length}): ${Object.entries(times).map(([name, ms]) => `${name} ${ms} ms`).join(', ')}${error ? ` (${error.message})` : ''}`);
      if (error) reject(error); else resolve(whole ?? text);
    };
    const onAbort = () => {
      void conn.call('chat.abort', { sessionKey: key, runId }).catch(() => { /* the connection is gone, and the run with it */ });
      finish(new Error(STOPPED));
    };
    const limit = setTimeout(() => {
      void conn.call('chat.abort', { sessionKey: key, runId }).catch(() => {});
      finish(new Error('OpenClaw took too long to answer.'));
    }, TURN_LIMIT_MS);
    // Watched before it is sent: its first events can come before the answer to the send.
    conn.runs.set(runId, {
      fail: (error) => finish(error),
      onEvent(payload) {
        const kind = payload.state;
        if (kind === 'status' && typeof payload.phase === 'string') {
          times[payload.phase] ??= Date.now() - started;
          turn.onStatus?.(payload.phase);
        } else if (kind === 'delta') {
          // A replacing delta (an empty one comes just before the end) is not more text: the end carries the whole.
          if (payload.replace === true || typeof payload.deltaText !== 'string' || payload.deltaText === '') return;
          if (!text) { times.firstText = Date.now() - started; turn.onStatus?.('writing'); }
          text += payload.deltaText;
          turn.onDelta(payload.deltaText);
        } else if (kind === 'final') {
          const content = (payload.message as { content?: Array<{ type?: string; text?: unknown }> } | undefined)?.content ?? [];
          const whole = content.filter((part) => part.type === 'text' && typeof part.text === 'string').map((part) => part.text as string).join('');
          finish(null, whole || text);
        } else if (kind === 'aborted') {
          finish(new Error(STOPPED));
        } else if (kind === 'error') {
          const why = typeof payload.errorMessage === 'string' && payload.errorMessage ? payload.errorMessage.split('\n')[0]!.slice(0, 300) : 'OpenClaw could not answer.';
          finish(new Error(why));
        }
      },
    });
    turn.signal.addEventListener('abort', onAbort, { once: true });
    conn.call('chat.send', { sessionKey: key, message: turn.message, deliver: false, thinking: turn.thinking ?? 'off', idempotencyKey: runId }).then((ack) => {
      times.ack = Date.now() - started;
      if (!ack.ok) finish(new Error(said(ack, 'OpenClaw did not take the request')));
    }, (error) => finish(error instanceof Error ? error : new Error('OpenClaw did not take the request.')));
  });
}

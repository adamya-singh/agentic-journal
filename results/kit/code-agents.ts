// The far end of his coding sessions in a test Journal: his projects index and a stand-in for Claude Code on his
// laptop. The stand-in is a Claude bridge on the socket the test Journal looks for, speaking the bridge's protocol
// (bridge/server.ts, the handlers of bridge/sessions.ts) with no Claude Code and no model behind it, so the Journal's
// own hub, adapter, routes and CLI run as in production. A turn ends with the fixed words REPLY; a message that says
// "keep working" runs until it is steered or stopped; one that says "ask me" first asks which licence to use. It
// records the folder each session was started in and every message it heard. Started by a world, inside the fake home.
// realClaude runs the real bridge instead, with only the SDK behind it played, for what the bridge itself decides.
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { WebSocketServer, type WebSocket } from 'ws';
import { SANDBOX } from './home';

export const CLAUDE_SOCKET = `${SANDBOX}/.local/state/agentic-journal/claude-bridge.sock`;
export const PROJECTS_INDEX = `${SANDBOX}/projects/projects-index`;
/** What the test Journal is told: where Claude Code's bridge and his projects index are (nothing there until a world puts it). */
export const codeAgentEnv = () => [`CLAUDE_BRIDGE_SOCKET=${CLAUDE_SOCKET}`, `PROJ_REGISTRY_DIR=${PROJECTS_INDEX}`];

export const REPLY = 'Done: I read the folder and wrote my notes in NOTES.md.';

/** His laptop's projects as `proj` lists them (`~/projects/<name>`), each folder made. Their full paths, by name. */
export function laptopProjects(...names: string[]): Record<string, string> {
  fs.mkdirSync(path.join(PROJECTS_INDEX, 'hosts'), { recursive: true });
  fs.writeFileSync(path.join(PROJECTS_INDEX, 'registry.json'), JSON.stringify({ hosts: { laptop: { alias: 'ubuntu-laptop' } }, projects: {} }));
  const projects = Object.fromEntries(names.map((name) => [name, { path: `~/projects/${name}` }]));
  fs.writeFileSync(path.join(PROJECTS_INDEX, 'hosts', 'laptop.json'), JSON.stringify({ host: 'laptop', projects }));
  for (const name of names) fs.mkdirSync(path.join(SANDBOX, 'projects', name), { recursive: true });
  return Object.fromEntries(names.map((name) => [name, path.join(SANDBOX, 'projects', name)]));
}

type Item = { id: string; kind: string; text: string };
type Turn = { id: string; status: string; items: Item[]; error: null; startedAt: number; endedAt: number | null };
type Session = { id: string; cwd: string; title: string; heard: string[]; turns: Turn[]; running: Turn | null };
type Params = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface StandInClaude {
  /** Every session it was asked to start: the folder it ran in, and every message it heard, in order. */
  sessions: Session[];
  close(): void;
}

/** Claude Code on his laptop, played: listening on CLAUDE_SOCKET until closed or the process ends. */
export async function standInClaude(): Promise<StandInClaude> {
  const sessions: Session[] = [];
  const clients = new Set<WebSocket>();
  let n = 0;
  const notify = (method: string, params: unknown) => { for (const c of clients) c.send(JSON.stringify({ method, params })); };
  const event = (s: Session, e: object) => notify('session/event', { sessionId: s.id, event: e });
  const find = (p: Params) => {
    const s = sessions.find((x) => x.id === p.sessionId);
    if (!s) throw new Error('There is no such session.');
    return s;
  };
  const say = (s: Session, turn: Turn, kind: string, text: string) => {
    const item = { id: `item-${++n}`, kind, text };
    turn.items.push(item);
    event(s, { type: 'item-completed', turnId: turn.id, item });
  };
  const end = (s: Session, turn: Turn, status: string) => {
    Object.assign(turn, { status, endedAt: Date.now() });
    s.running = null;
    event(s, { type: 'turn-completed', turnId: turn.id, status, error: null, at: Date.now() });
  };
  const answer = (s: Session, turn: Turn) => { say(s, turn, 'agent', REPLY); end(s, turn, 'done'); };

  const handlers: Record<string, (p: Params) => unknown> = {
    initialize: () => ({ version: 'stand-in', protocol: 3 }),
    status: () => ({ agent: 'claude-code', host: 'laptop', state: 'ready', version: '2.1.0', account: { kind: 'subscription', plan: 'max' } }),
    models: () => ({ models: [{ id: 'stand-in', label: 'Stand-in', efforts: [], defaultEffort: null, isDefault: true }] }),
    'settings/own': () => ({ permissionMode: null }),
    'sessions/list': (p) => ({ sessions: sessions.filter((s) => s.cwd === p.cwd).map((s) => ({ sessionId: s.id, title: s.title, preview: '', cwd: s.cwd, createdAt: 0, updatedAt: 0 })) }),
    'session/start': (p) => {
      if (!fs.statSync(p.cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`There is no folder ${p.cwd} here.`);
      const s: Session = { id: `stand-in-${++n}`, cwd: p.cwd, title: p.title ?? '', heard: [], turns: [], running: null };
      sessions.push(s);
      return { sessionId: s.id, title: s.title };
    },
    'session/resume': (p) => { const s = find(p); return { state: s.running ? 'working' : 'idle', turnId: s.running?.id ?? null, title: s.title, cwd: s.cwd }; },
    'session/history': (p) => ({ turns: find(p).turns, older: null }),
    'turn/send': (p) => {
      const s = find(p);
      if (s.running) throw new Error('Claude Code is still working in this session.');
      const turn: Turn = { id: `turn-${++n}`, status: 'running', items: [], error: null, startedAt: Date.now(), endedAt: null };
      s.turns.push(turn);
      s.running = turn;
      s.heard.push(p.text);
      setTimeout(() => {
        event(s, { type: 'turn-started', turnId: turn.id, at: turn.startedAt });
        say(s, turn, 'user', p.text);
        if (/keep working/i.test(p.text)) say(s, turn, 'agent', 'Working on it.');
        else if (!/ask me/i.test(p.text)) answer(s, turn);
        else {
          const questions = [{ id: 'licence', question: 'Which licence should the README name?', options: [{ label: 'MIT' }, { label: 'Apache-2.0' }] }];
          event(s, { type: 'approval-asked', approval: { id: `ask-${turn.id}`, turnId: turn.id, itemId: null, kind: 'question', title: questions[0].question, questions, decisions: ['deny', 'cancel'], at: Date.now() } });
        }
      }, 50);
      return { turnId: turn.id };
    },
    'turn/steer': (p) => {
      const s = find(p);
      if (!s.running) throw new Error('Nothing is running to steer.');
      const turn = s.running;
      s.heard.push(p.text);
      say(s, turn, 'user', p.text);
      answer(s, turn);
      return { turnId: turn.id };
    },
    'turn/interrupt': (p) => { const s = find(p); if (s.running) end(s, s.running, 'interrupted'); return {}; },
    'question/answer': (p) => {
      const s = sessions.find((x) => x.running && p.approvalId === `ask-${x.running.id}`);
      if (!s) throw Object.assign(new Error('That question is no longer waiting.'), { code: -32004 });
      const picked = Object.values(p.answers as Record<string, { picked: string[] }>).flatMap((a) => a.picked).join(', ');
      s.heard.push(picked);
      event(s, { type: 'approval-resolved', approvalId: p.approvalId, decision: null, by: 'journal' });
      answer(s, s.running!);
      return {};
    },
    'session/rename': () => ({}),
    'session/archive': () => ({}),
  };

  fs.mkdirSync(path.dirname(CLAUDE_SOCKET), { recursive: true });
  fs.rmSync(CLAUDE_SOCKET, { force: true });
  const server = http.createServer();
  const wss = new WebSocketServer({ server, perMessageDeflate: false });
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data)) as { id?: number | string; method: string; params?: Params };
      if (msg.id === undefined) return;
      try {
        const handler = handlers[msg.method];
        if (!handler) throw new Error(`The stand-in does not know ${msg.method}.`);
        ws.send(JSON.stringify({ id: msg.id, result: handler(msg.params ?? {}) ?? {} }));
      } catch (error) {
        ws.send(JSON.stringify({ id: msg.id, error: { code: (error as { code?: number }).code ?? -32000, message: (error as Error).message } }));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(CLAUDE_SOCKET, resolve));
  // A run ends when its last Journal stops, whether or not a world closed its stand-in.
  server.unref();
  return {
    sessions,
    close() {
      for (const c of clients) c.terminate();
      wss.close();
      server.close();
    },
  };
}

export interface RealClaude {
  /** Every Claude Code process the bridge started for a session: its session, the folder, and whether it resumed one it had let go. */
  started(): Promise<{ session: string; cwd: string; resumed: boolean }[]>;
  /** `minutes` pass on the bridge's clock: every timer of its process that falls due fires. */
  minutesPass(minutes: number): Promise<void>;
  close(): void;
}

const BRIDGE_PARTS = path.join(import.meta.dirname, 'claude-bridge');

/**
 * Claude Code on his laptop with the real Claude bridge in front of it: bridge/claude-bridge.ts `serve`, as its service
 * runs it, on the socket the test Journal looks for, in its own process. Only what is behind the bridge is played: the
 * Claude Agent SDK (claude-bridge/sdk.ts: no Claude Code, no model; every turn ends `Done: <his message>`) and the
 * `claude` CLI's version and sign-in. Its clock is the check's to move (claude-bridge/preload.ts). Until closed or the
 * check's process ends.
 */
export async function realClaude(): Promise<RealClaude> {
  const { fork } = await import('child_process');
  fs.mkdirSync(path.dirname(CLAUDE_SOCKET), { recursive: true });
  fs.rmSync(CLAUDE_SOCKET, { force: true });
  const checkout = path.resolve(import.meta.dirname, '../..');
  const child = fork(path.join(checkout, 'bridge', 'claude-bridge.ts'), ['serve'], {
    cwd: checkout,
    execArgv: ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--disable-warning=ExperimentalWarning', '--import', path.join(BRIDGE_PARTS, 'preload.ts')],
    env: { HOME: SANDBOX, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', NODE_ENV: 'production', CLAUDE_BRIDGE_SOCKET: CLAUDE_SOCKET, CLAUDE_CLI_PATH: path.join(BRIDGE_PARTS, 'claude') },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let said = '';
  child.stderr!.on('data', (chunk) => { said += String(chunk); });
  const waiting = new Map<number, (m: { started: { session: string; cwd: string; resumed: boolean }[] }) => void>();
  child.on('message', (m: { id: number; started: { session: string; cwd: string; resumed: boolean }[] }) => {
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
    if (!waiting.size) child.channel?.unref();
  });
  let n = 0;
  const ask = (m: object) => new Promise<{ started: { session: string; cwd: string; resumed: boolean }[] }>((resolve, reject) => {
    if (child.exitCode !== null) { reject(new Error(`the Claude bridge stopped: ${said.trim()}`)); return; }
    waiting.set(++n, resolve);
    child.channel?.ref();
    child.send({ id: n, ...m });
  });
  for (let tries = 0; !fs.existsSync(CLAUDE_SOCKET); tries++) {
    if (child.exitCode !== null || tries > 100) { child.kill(); throw new Error(`the Claude bridge did not start: ${said.trim() || 'it said nothing'}`); }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.unref();
  child.channel?.unref();
  return {
    started: async () => (await ask({})).started,
    minutesPass: async (minutes) => { await ask({ pass: minutes * 60_000 }); },
    close: () => { child.kill(); },
  };
}

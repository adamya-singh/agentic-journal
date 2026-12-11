// His other machines in a test Journal: the Windows PC (the training machine, and a place for coding sessions),
// reached only over ssh, as in production. The Journal's ssh is the stand-in results/kit/fence/ssh: a machine is a
// folder of the fake home (machines/<alias>), and ssh to it runs the command there, in that folder as its home, under
// the fence. A world makes a machine and puts on it what the Journal runs there (the launch tools of a checkout, its
// Codex's daemon); nothing is on one until a world puts it there, and an alias with no folder does not resolve.
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { WebSocketServer, type WebSocket } from 'ws';
import { PROJECTS_INDEX } from './code-agents';
import { JOURNAL, SANDBOX } from './home';

/** The ssh name of his Windows PC: the training machine with the GPU, and where his PC's coding sessions run. */
export const PC = 'gpu-pc';
/** A machine's folder in the fake home: its home there. */
export const machineHome = (alias: string) => path.join(SANDBOX, 'machines', alias);
/** The first experiments project's checkout on the PC (LAUNCH_ROOT), where its launch and chart tools are. */
export const LAUNCH_CHECKOUT = path.join(machineHome(PC), 'projects', 'arm-lab');

/**
 * What the test Journal is told: its ssh, the training machine (the GPU queue's host and the first project's
 * checkout there), and a made-up W&B key, used only when a check turns W&B on (WANDB) and the world has W&B's pages.
 */
export const machineEnv = () => [
  `CODE_AGENTS_SSH=${JOURNAL}/results/kit/fence/ssh`, `GPU_QUEUE_HOST=${PC}`, `LAUNCH_ROOT=${LAUNCH_CHECKOUT}`, 'WANDB_API_KEY=results-test-key',
];

/** A machine ssh reaches, made (empty but for its home). Its home. */
export function machine(alias: string): string {
  fs.mkdirSync(machineHome(alias), { recursive: true });
  return machineHome(alias);
}

/** A file on a machine, by its path there (absolute, inside the machine), written; `run` makes it a program. */
export function onMachine(file: string, text: string, run = false): void {
  if (!file.startsWith(`${SANDBOX}/machines/`)) throw new Error(`${file} is not on a test machine`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: run ? 0o755 : 0o644 });
}

/**
 * His PC's projects as `proj` lists them (host `pc`, reached as PC, `~/projects/<name>`), beside the ones already in
 * his projects index (results/kit/code-agents.ts laptopProjects: call it first). Each folder is made on the PC. The
 * folders as the index writes them (`~/projects/<name>`) and as they are on the PC, by name.
 */
export function pcProjects(...names: string[]): Record<string, { place: string; there: string }> {
  const index = PROJECTS_INDEX;
  const file = path.join(index, 'registry.json');
  const registry = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) : { hosts: {}, projects: {} };
  registry.hosts = { ...registry.hosts, pc: { alias: PC } };
  fs.mkdirSync(path.join(index, 'hosts'), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(registry));
  const projects = Object.fromEntries(names.map((name) => [name, { path: `~/projects/${name}` }]));
  fs.writeFileSync(path.join(index, 'hosts', 'pc.json'), JSON.stringify({ host: 'pc', projects }));
  const home = machine(PC);
  for (const name of names) fs.mkdirSync(path.join(home, 'projects', name), { recursive: true });
  return Object.fromEntries(names.map((name) => [name, { place: `~/projects/${name}`, there: path.join(home, 'projects', name) }]));
}

export const CODEX_REPLY = 'Done: I read the folder and listed what it holds in NOTES.md.';

type Params = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Item = Record<string, unknown> & { id: string; type: string };
type CodexTurn = { id: string; items: Item[]; status: string; error: null; startedAt: number | null; completedAt: number | null; durationMs: null };
type Thread = { id: string; cwd: string; name: string | null; heard: string[]; turns: CodexTurn[] };

export interface StandInCodex {
  /** Every thread it was asked to start: the folder it runs in, and what it heard, in order. */
  threads: Thread[];
  close(): void;
}

/**
 * Codex's app-server daemon on a machine, played: listening on the machine's socket ($HOME/.codex/app-server.sock),
 * where the machine's `codex app-server proxy` pipes the Journal's connection (results/kit/fence/machine-bin/codex).
 * It speaks the daemon's JSON-RPC as the Journal's adapter uses it (src/lib/code-agents/codex.ts) with no model
 * behind it: a thread starts in the folder it is given (a folder that is not on that machine is refused), and every turn
 * ends with CODEX_REPLY. Until closed or the process ends.
 */
export async function standInCodex(alias: string): Promise<StandInCodex> {
  const socketPath = path.join(machine(alias), '.codex', 'app-server.sock');
  const threads: Thread[] = [];
  const clients = new Set<WebSocket>();
  let n = 0;
  const notify = (method: string, params: unknown) => { for (const c of clients) c.send(JSON.stringify({ method, params })); };
  const seconds = () => Math.floor(Date.now() / 1000);
  const shown = (t: Thread) => ({
    id: t.id, sessionId: t.id, preview: t.heard[0] ?? '', model: 'stand-in', modelProvider: 'openai', reasoningEffort: 'medium', createdAt: seconds(),
    updatedAt: seconds(), status: { type: 'idle' }, path: null, cwd: t.cwd, source: 'vscode', threadSource: null, name: t.name, ephemeral: false, turns: [],
  });
  const find = (p: Params) => {
    const t = threads.find((x) => x.id === p.threadId);
    if (!t) throw new Error(`no thread ${p.threadId}`);
    return t;
  };
  const handlers: Record<string, (p: Params) => unknown> = {
    initialize: () => ({ userAgent: 'codex_cli_rs/0.170.0 (stand-in)', codexHome: path.dirname(socketPath), platformFamily: 'unix', platformOs: 'linux' }),
    'account/read': () => ({ account: { type: 'chatgpt', email: null, planType: 'plus' }, requiresOpenaiAuth: true }),
    'account/rateLimits/read': () => ({ rateLimits: null }),
    'model/list': () => ({ data: [{ id: 'stand-in', model: 'stand-in', displayName: 'Stand-in', description: '', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'medium' }], defaultReasoningEffort: 'medium', isDefault: true }], nextCursor: null }),
    'config/read': () => ({ config: {} }),
    'thread/list': (p) => ({ data: threads.filter((t) => t.cwd === p.cwd).map(shown), nextCursor: null }),
    'thread/start': (p) => {
      const here = typeof p.cwd === 'string' && p.cwd.startsWith(`${machineHome(alias)}/`) && fs.statSync(p.cwd, { throwIfNoEntry: false })?.isDirectory();
      if (!here) throw new Error(`There is no folder ${p.cwd} here.`);
      const t: Thread = { id: `codex-stand-in-${++n}`, cwd: p.cwd, name: null, heard: [], turns: [] };
      threads.push(t);
      return { thread: shown(t), model: 'stand-in', modelProvider: 'openai', reasoningEffort: 'medium', cwd: t.cwd, approvalPolicy: 'on-request', sandbox: { type: 'workspaceWrite' } };
    },
    'thread/name/set': (p) => { find(p).name = p.name; return {}; },
    'thread/resume': (p) => ({ thread: shown(find(p)), model: 'stand-in', reasoningEffort: 'medium', approvalPolicy: 'on-request', sandbox: { type: 'workspaceWrite' } }),
    'thread/turns/list': (p) => ({ data: [...find(p).turns].reverse(), nextCursor: null, backwardsCursor: null }),
    'turn/start': (p) => {
      const t = find(p);
      const text = (p.input ?? []).map((part: Params) => part.text ?? '').join('\n');
      t.heard.push(text);
      const turn: CodexTurn = { id: `turn-${++n}`, items: [], status: 'inProgress', error: null, startedAt: seconds(), completedAt: null, durationMs: null };
      t.turns.push(turn);
      setTimeout(() => {
        notify('turn/started', { threadId: t.id, turn });
        for (const item of [
          { type: 'userMessage', id: `item-${++n}`, content: [{ type: 'text', text }] },
          { type: 'agentMessage', id: `item-${++n}`, text: CODEX_REPLY, phase: 'final_answer' },
        ]) {
          turn.items.push(item);
          notify('item/completed', { threadId: t.id, turnId: turn.id, item });
        }
        Object.assign(turn, { status: 'completed', completedAt: seconds() });
        notify('turn/completed', { threadId: t.id, turn });
      }, 50);
      return { turn };
    },
    'thread/archive': () => ({}),
  };

  fs.mkdirSync(path.dirname(socketPath), { recursive: true });
  fs.rmSync(socketPath, { force: true });
  const server = http.createServer();
  const wss = new WebSocketServer({ server, perMessageDeflate: false });
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data)) as { id?: number | string; method?: string; params?: Params };
      if (msg.id === undefined || msg.method === undefined) return;
      try {
        const handler = handlers[msg.method];
        if (!handler) throw Object.assign(new Error(`The stand-in does not know ${msg.method}.`), { code: -32601 });
        ws.send(JSON.stringify({ id: msg.id, result: handler(msg.params ?? {}) ?? {} }));
      } catch (error) {
        ws.send(JSON.stringify({ id: msg.id, error: { code: (error as { code?: number }).code ?? -32000, message: (error as Error).message } }));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  server.unref();
  return {
    threads,
    close() {
      for (const c of clients) c.terminate();
      wss.close();
      server.close();
    },
  };
}

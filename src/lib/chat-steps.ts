// What OpenClaw did on the way to an answer: the tool calls and thoughts of each turn of a chat, read from the same
// session history the chat's words come from (`openclaw gateway call chat.history`). A chat shows them while the
// turn is out (in place of three dots) and keeps them, folded, above the answer afterwards.
// Pure: no filesystem, so the route and the tests share it.
import { cutJournalTurn, typedTextOf, type TaskChatMessage } from '@/lib/task-chat';

/** run: still going. ok: done. fail: it errored or exited non-zero. left: the command was left running in the background. cut: the turn ended before it came back. */
export type ChatStepState = 'run' | 'ok' | 'fail' | 'left' | 'cut';

export interface ChatStep {
  id: string;
  kind: 'tool' | 'thought';
  tool: string;                  // the tool's name ("exec", "browser"); "thinking" for a thought
  title: string;                 // what the step is, in words: the title OpenClaw gave the call, or one made from its arguments
  cmd?: string;                  // what was run: the command, or the call's arguments
  out?: string;                  // what came back (clipped); a thought's body
  at: number;                    // ms: when it began
  end: number | null;            // ms: when it came back; null while it runs
  state: ChatStepState;
}

/** One turn of the session: from something he said to the last thing OpenClaw did about it. */
export interface ChatRun {
  askedMs: number;
  asked: string;                 // what was sent for it (his words, wrapped as the Journal sends them)
  steps: ChatStep[];
  said: string;                  // what OpenClaw has said in words in this turn so far
  endMs: number | null;          // the last moment anything happened in it
  live: boolean;                 // the session's history says a run is in flight, and this is its turn (it does not say so for a turn the Journal sent)
}

/** A finished turn's steps, as the page gets them: on the answer they led to, or, for a turn that ended without one (he stopped it, it failed), on what he said (`unanswered`). */
export interface ChatWork { steps: ChatStep[]; ms: number; unanswered?: boolean }
/** The turn that is out: its steps so far, when it began, the server's clock, and what it has said so far. */
export interface ChatLive { steps: ChatStep[]; since: number; now: number; said: string }

const TITLE_MAX = 160;
const CMD_MAX = 700;
const OUT_MAX = 1500;
const STEPS_MAX = 200;
const RUNS_MAX = 150;
const MATCH_WINDOW_MS = 10 * 60_000;

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
const clipLine = (text: string, limit: number) => { const clean = squash(text); return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}…`; };
const clipBlock = (text: string, limit: number) => { const clean = text.replace(/\s+$/, ''); return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}\n…`; };

function blocks(content: unknown): Record<string, unknown>[] {
  if (typeof content === 'string') return content.trim() ? [{ type: 'text', text: content }] : [];
  return Array.isArray(content) ? content.filter((b): b is Record<string, unknown> => !!b && typeof b === 'object') : [];
}
const textOf = (content: unknown) => blocks(content).map((b) => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).filter((t) => t.trim() !== '').join('\n').trim();

function argsOf(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === 'string') { try { const parsed = JSON.parse(raw); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>; } catch { /* not JSON */ } }
  return {};
}
const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '');

/** A call in words. OpenClaw titles most of its own calls; the rest are named from what they were given. */
export function stepTitle(tool: string, args: Record<string, unknown>): string {
  const given = str(args.title) || str(args.description);
  if (given) return clipLine(given, TITLE_MAX);
  if (tool === 'process') return clipLine(`${str(args.action) || 'process'} ${str(args.sessionId)}`.trim(), TITLE_MAX);
  for (const key of ['command', 'cmd', 'path', 'file_path', 'filePath', 'url', 'query', 'q', 'action', 'prompt', 'message']) {
    const value = str(args[key]);
    if (value) return clipLine(key === 'command' || key === 'cmd' ? value : `${tool}: ${value}`, TITLE_MAX);
  }
  return tool;
}

function stepCmd(tool: string, args: Record<string, unknown>): string {
  const command = str(args.command) || str(args.cmd);
  if (command) return clipBlock(command, CMD_MAX);
  const rest = Object.fromEntries(Object.entries(args).filter(([key]) => key !== 'title' && key !== 'description'));
  return Object.keys(rest).length ? clipBlock(`${tool} ${JSON.stringify(rest)}`, CMD_MAX) : '';
}

/** A thought as a step: its heading (models head their summaries in bold) or its first line, and the rest as its body. */
function thought(text: string): { title: string; out: string } {
  const clean = text.trim();
  const head = /^\*\*(.+?)\*\*\s*/.exec(clean);
  if (head) return { title: clipLine(head[1], TITLE_MAX), out: clipBlock(clean.slice(head[0].length), OUT_MAX) };
  const line = clean.split('\n')[0];
  return { title: clipLine(line, 90), out: clean.length > line.length || line.length > 90 ? clipBlock(clean, OUT_MAX) : '' };
}

/** The history says a run is in flight: inputs are queued for the session, or it names runs that are active. */
export function historyRunning(raw: unknown): boolean {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const listed = (value: unknown) => Array.isArray(value) && value.length > 0;
  const above = (value: unknown) => typeof value === 'number' && value > 0;
  const queue = r.pendingInputs && typeof r.pendingInputs === 'object' && !Array.isArray(r.pendingInputs) ? r.pendingInputs as Record<string, unknown> : {};
  const info = r.sessionInfo && typeof r.sessionInfo === 'object' ? r.sessionInfo as Record<string, unknown> : {};
  return listed(queue.items) || above(queue.total) || above(queue.queuedCount) || listed(r.activeRunIds) || listed(info.activeRunIds);
}

/**
 * The turns in what `chat.history` printed, oldest first, each with its steps. What came before the first thing he
 * said in the window belongs to a turn whose start was not read, and is left out. Null when it is not a history.
 */
export function readChatRuns(raw: unknown): ChatRun[] | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { messages?: unknown }).messages)) return null;
  const runs: ChatRun[] = [];
  let run: ChatRun | null = null;
  for (const m of (raw as { messages: unknown[] }).messages) {
    if (!m || typeof m !== 'object') continue;
    const { role, content, timestamp, toolCallId, isError, details } = m as Record<string, unknown>;
    const ms = typeof timestamp === 'number' ? timestamp : typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
    if (!Number.isFinite(ms)) continue;
    if (role === 'user') {
      const asked = textOf(content);
      if (asked === '') continue;
      run = { askedMs: ms, asked, steps: [], said: '', endMs: null, live: false };
      runs.push(run);
      continue;
    }
    if (!run) continue;
    if (role === 'assistant') {
      blocks(content).forEach((block, i) => {
        if (run!.steps.length >= STEPS_MAX) return;
        if (block.type === 'thinking' && str(block.thinking)) {
          run!.steps.push({ id: `t${ms}-${i}`, kind: 'thought', tool: 'thinking', ...thought(str(block.thinking)), at: ms, end: ms, state: 'ok' });
        } else if (block.type === 'toolCall' && typeof block.name === 'string') {
          const args = argsOf(block.arguments);
          const cmd = stepCmd(block.name, args);
          run!.steps.push({ id: str(block.id) || `c${ms}-${i}`, kind: 'tool', tool: block.name, title: stepTitle(block.name, args), ...(cmd ? { cmd } : {}), at: ms, end: null, state: 'run' });
        } else if (block.type === 'text' && str(block.text)) {
          run!.said = run!.said ? `${run!.said}\n\n${str(block.text)}` : str(block.text);
        }
      });
      run.endMs = ms;
    } else if (role === 'toolResult') {
      const step = run.steps.find((s) => s.kind === 'tool' && s.end === null && s.id === toolCallId) ?? run.steps.findLast((s) => s.kind === 'tool' && s.end === null);
      if (step) {
        const out = textOf(content);
        const exit = details && typeof details === 'object' ? (details as { exitCode?: unknown }).exitCode : undefined;
        step.end = ms;
        if (out) step.out = clipBlock(out, OUT_MAX);
        step.state = isError === true || (typeof exit === 'number' && exit !== 0) ? 'fail' : /^Command still running \(session /.test(out) ? 'left' : 'ok';
      }
      run.endMs = ms;
    }
  }
  const last = runs[runs.length - 1];
  if (last && historyRunning(raw)) last.live = true;
  return runs;
}

/** The steps of a turn that is over: whatever never came back was cut off. */
function settled(run: ChatRun): ChatStep[] {
  return run.steps.map((step) => (step.state === 'run' ? { ...step, state: 'cut' as const, end: run.endMs ?? step.at } : step));
}

/**
 * What is kept for a session, brought up to date with a fresh read: a turn that was read again is as the read has
 * it, turns that have left the history's window stay as they were last read, and a turn kept as live that the read
 * no longer has is over. The most recent turns are kept.
 */
export function mergeChatRuns(held: ChatRun[], read: ChatRun[]): ChatRun[] {
  const first = read[0]?.askedMs ?? Infinity;
  const kept = held.filter((r) => r.askedMs < first).map((r) => (r.live ? { ...r, live: false } : r));
  return [...kept, ...read].slice(-RUNS_MAX);
}

/** Turns from further back in the session than anything kept, put in front of what is kept. What is kept is not touched. */
export function withOlderChatRuns(held: ChatRun[], older: ChatRun[]): ChatRun[] {
  const first = held[0]?.askedMs ?? Infinity;
  return [...older.filter((r) => r.askedMs < first).map((r) => (r.live ? { ...r, live: false } : r)), ...held].slice(-RUNS_MAX);
}

/**
 * The steps of each turn, put on the chat as the Journal holds it. Every turn is paired with the thing he said that
 * started it (by its moment and its words); a finished turn's steps go on the first answer after that (or, when no
 * answer came, on what he said), and the
 * turn that is still out is `live` (there a call that has not come back is still running; anywhere else it was cut). `working` is whether the chat has a turn out as far as the Journal knows;
 * while it has, there is always a `live`, empty until the history shows the turn.
 */
export function chatWork(messages: TaskChatMessage[], runs: ChatRun[], opts: { working: boolean; since: string | null; now: number }): { work: (ChatWork | undefined)[]; live: ChatLive | null } {
  const work: (ChatWork | undefined)[] = messages.map(() => undefined);
  let live: ChatLive | null = null;
  const lastAsked = messages.findLastIndex((m) => m.role === 'you');
  let from = 0;
  messages.forEach((m, i) => {
    if (m.role !== 'you') return;
    const at = Date.parse(m.at);
    const want = squash(m.text);
    let hit = -1, best = Infinity;
    for (let r = from; r < runs.length; r++) {
      const gap = Math.abs(runs[r].askedMs - at);
      if (gap > MATCH_WINDOW_MS) continue;
      const exact = squash(typedTextOf(runs[r].asked)) === want;
      if (!exact && !squash(runs[r].asked).includes(want) && !cutJournalTurn(runs[r].asked)) continue;
      const score = gap + (exact ? 0 : MATCH_WINDOW_MS);
      if (score < best) { best = score; hit = r; }
    }
    if (hit < 0) return;
    from = hit + 1;
    const run = runs[hit];
    if (i === lastAsked && opts.working && (run.live || !messages.slice(i + 1).some((later) => later.role === 'openclaw'))) {
      // What it has said so far is shown under the steps, unless the chat already holds those words as messages.
      const held = messages.slice(i + 1).some((later) => later.role === 'openclaw');
      live = { steps: run.steps, since: run.askedMs, now: opts.now, said: held ? '' : run.said };
      return;
    }
    if (run.steps.length === 0) return;
    const answer = messages.findIndex((later, j) => j > i && later.role === 'openclaw');
    const next = messages.findIndex((later, j) => j > i && later.role === 'you');
    const done = { steps: settled(run), ms: Math.max(0, (run.endMs ?? run.askedMs) - run.askedMs) };
    if (answer >= 0 && (next < 0 || answer < next)) work[answer] = done;
    // No answer came of it (he stopped the turn, or it failed): what was done still shows, under what he said.
    else if (!(i === lastAsked && opts.working)) work[i] = { ...done, unanswered: true };
  });
  if (!live && opts.working) {
    const since = opts.since ? Date.parse(opts.since) : lastAsked >= 0 ? Date.parse(messages[lastAsked].at) : opts.now;
    live = { steps: [], since: Number.isFinite(since) ? since : opts.now, now: opts.now, said: '' };
  }
  return { work, live };
}

/** What the turn is doing right now, in a line: the step that runs, or that it is writing, or that it has just begun. */
export function liveDoing(live: ChatLive): { doing: string; step: number } {
  const calls = live.steps.filter((s) => s.kind === 'tool');
  const running = live.steps.findLast((s) => s.state === 'run');
  const last = live.steps[live.steps.length - 1];
  return { doing: running ? running.title : live.said ? 'Writing the answer' : last ? last.title : 'Starting', step: calls.length };
}

/** "1m 3s", "9s". */
export function spanWords(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}
/** "0:42". */
export function clockWords(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

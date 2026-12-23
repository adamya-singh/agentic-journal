// Chats with OpenClaw about one task, from the task's workspace (and Dawn's brief card). A task can have several;
// each thread is one OpenClaw session, so "Continue in OpenClaw" opens the same conversation in the Control UI.
// The first message of a thread carries the brief as context; later ones are sent as typed, with the page he is
// looking at when that is a page in OpenClaw's browser.
// Pure: no filesystem, so the route and the tests share it.
import type { TaskBrief } from '@/lib/task-brief';
import { LABEL_MAX, projectContext, STOPS_MAX } from './task-project';
import { isModelKey, isThinkingLevel } from '@/lib/openclaw-models';
import { pageKey } from '@/lib/task-surfaces';
import type { ChatLive, ChatWork } from '@/lib/chat-steps';
import { imagesWords, readImageNames, withoutImagesNote } from '@/lib/chat-images';

/** What he was looking at in the task's workspace when he wrote: the work OpenClaw started, a page in OpenClaw's browser, or a file of the task. */
export interface ChatSurfaceRef {
  kind: 'work' | 'web' | 'file';
  label: string;
  url?: string;                  // a web surface's address
  block?: string;                // a file surface's block of the work
  page?: number;                 // the page of that file he was on, from 1
  step?: string;                 // a work surface of one step of a job's thread: that step's task id
}

export interface TaskChatMessage {
  role: 'you' | 'openclaw';
  text: string;
  at: string;                    // ISO
  about?: ChatSurfaceRef;        // his messages only: the surface he sent it from
  images?: string[];             // his messages only: the images he sent with it (lib/chat-images-store.ts names); `text` may then be ''
  from?: 'app';                  // said in this OpenClaw session outside the Journal (OpenClaw's own app), and read back from it
}

export interface TaskChatThread {
  id: string;
  taskId: string;
  title: string;                 // from its first message
  sessionKey: string;
  messages: TaskChatMessage[];
  pendingSince: string | null;   // a turn is out to OpenClaw
  error: string | null;          // the last turn failed
  createdAt: string;
  updatedAt: string;
  seenAt: string | null;         // when he last had this chat open
  unread?: boolean;              // he marked it unread: it waits on him again until he opens it or writes in it
  touchedAt: string;             // when he last did something in it (started it, wrote in it); a reply does not count
  outsideRunAt?: string | null;  // when OpenClaw's own history last said a run is in flight that the Journal did not start
  workSeen?: string;             // the workspace as this chat last knew it (workspaceSignature); absent until it has been told of the workspace
  pageSeen?: Record<string, number>; // per page (block id): the last of his events on it this chat was told (its cursor in the page's log)
  modelSet?: string;             // the model the Journal last picked on this chat's OpenClaw session; absent when it picked none
  thinkingSet?: string;          // the thinking effort it last picked there; absent when it picked none
  mergedFrom?: string;           // the title of the task this chat was in, before that task was merged into this one
  about: ChatSurfaceRef | null;  // the surface it was started from
  titleSet?: true;               // he named it: no title made from a message replaces his
  pinnedAt?: string;             // he pinned it: it sits under Pinned, in the order he pinned them
  deletedAt?: string;            // he deleted it: off every list at once, and gone for good once Undo has passed
  rewound?: ChatRewound;         // the last rewind, while it can still be undone (until his next message here)
}

/** A rewind of this chat that can still be undone: the line the chat shows under its last message. */
export interface ChatRewound { id: string; at: string; words: string }

/** How long a deleted chat can be brought back before its records are removed. */
export const CHAT_DELETE_UNDO_MS = 8000;
export const CHAT_TITLE_MAX = 80;

/** working: a turn is out. waiting: OpenClaw answered and he has not looked since. idle: nothing is owed either way. */
export type ChatState = 'working' | 'waiting' | 'idle';

export interface ChatThreadSummary {
  id: string;
  title: string;
  last: string;                  // the last line said, clipped
  lastRole: 'you' | 'openclaw' | null;
  count: number;
  state: ChatState;
  about: ChatSurfaceRef | null;
  ask: string;                   // the last thing he asked in it, clipped
  askAbout: ChatSurfaceRef | null;   // the surface he asked it from
  sessionKey: string;
  createdAt: string;
  updatedAt: string;
  mergedFrom?: string;           // the task this chat was in before that task was merged into this one
  pinnedAt?: string;             // pinned by him: the picker shows it under Pinned
  doing?: string;                // while it works: the step OpenClaw is on, in words (lib/chat-steps.ts)
  step?: number;                 // and how many tool calls it has made in this turn
}

/** A message as the page gets it: an answer carries the steps OpenClaw took to reach it. */
export type ChatMessageView = TaskChatMessage & { work?: ChatWork };

export interface ChatThreadView extends Omit<ChatThreadSummary, 'last' | 'lastRole' | 'count' | 'ask' | 'askAbout' | 'doing' | 'step'> {
  messages: ChatMessageView[];
  live?: ChatLive;               // the turn that is out: its steps so far
  pending: boolean;              // a Journal turn is out: he cannot send another yet
  error: string | null;
  timedOut?: true;               // the last turn was stopped at the time limit: its work is kept, and it can be continued
  outside?: 'unreachable';       // what was said in the session outside the Journal could not be read just now
  rewound?: ChatRewound;         // the last rewind, while Undo is still offered
}

/** What a task's form says about its chats: how many there are and whether one waits on him. */
export interface ChatsGlance { count: number; waiting: number; working: number }

/** What the sky shows of a task's chats: the one that waits on him, with what OpenClaw last said, and the list to mark unread from. */
export interface ChatsTalk {
  waiting: { threadId: string; title: string; text: string; at: string; more: number } | null;   // more: other chats that also wait
  threads: { id: string; title: string; waiting: boolean }[];                                     // most recent first, capped
}
const TALK_TEXT_MAX = 700;
const TALK_THREADS_MAX = 8;

export const CHAT_SCHEMA_VERSION = 2;
export const MAX_CHAT_MESSAGE = 4000;
/**
 * How long one chat turn may run before the Journal stops it: two hours, so real work in a workspace is not cut
 * off (it was ten minutes until Dec 7 2026), with a limit all the same so a hung turn cannot hold a chat for good.
 * Stop (chat.abort) is how he ends one early.
 */
export const CHAT_TURN_TIMEOUT_MS = 2 * 60 * 60_000;
/** A time limit in words: "2 hours", "90 minutes", "10 minutes". */
export function limitWords(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}
const TURN_LIMIT = limitWords(CHAT_TURN_TIMEOUT_MS);
const TIMED_OUT_HEAD = 'OpenClaw ran out of time on this turn';
/** What a thread says when its last turn was stopped at the time limit. The page offers Continue beside it. */
export const CHAT_TIMED_OUT = `${TIMED_OUT_HEAD} (${TURN_LIMIT}). What it found is kept in this chat: Continue picks it up from there.`;
/**
 * What a thread says when OpenClaw itself gave the turn up because its model did not answer one step in time
 * (models.providers.<provider>.timeoutSeconds in openclaw.json), long before the Journal's limit. Continue too.
 */
export const CHAT_MODEL_TIMED_OUT = 'OpenClaw stopped this turn: its model took too long to answer one step (OpenClaw’s own limit on a model call). What it found is kept in this chat: Continue picks it up from there.';
/** Whether a thread's error is a turn stopped for time, which can be continued: either of the two above, or the words an older limit left ("… (10 minutes)"). */
export const chatTimedOut = (error: string | null | undefined): boolean => !!error && (error.startsWith(`${TIMED_OUT_HEAD} (`) || error === CHAT_MODEL_TIMED_OUT);
/** What Continue sends. */
export const CHAT_CONTINUE_TEXT = 'Continue';
const NOTES_MAX = 1500;
const TITLE_MAX = 60;
const LAST_MAX = 140;
const ASK_MAX = 90;

function clip(text: string, limit: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** A thread's cursors in its pages' logs, read carefully; null when there are none. */
function pageSeenOf(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, number> = {};
  for (const [block, seq] of Object.entries(raw as Record<string, unknown>).slice(0, 100)) {
    if (block.length <= 60 && typeof seq === 'number' && Number.isInteger(seq) && seq > 0) out[block] = seq;
  }
  return Object.keys(out).length ? out : null;
}

/** One OpenClaw session per thread; a new chat gets a new key. */
export function chatSessionKey(taskId: string, now: Date): string {
  const safe = taskId.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 60);
  return `agent:main:journal-chat-${safe}-${now.getTime()}`;
}

/** A chat is named by what he first asked; a first message of images alone names it by them. */
export function chatTitle(firstMessage: string, images = 0): string {
  return clip(firstMessage, TITLE_MAX) || (images ? imagesWords(images) : 'New chat');
}

/** One message in a line: its words, or for images with no words, the images. */
export const messageWords = (m: Pick<TaskChatMessage, 'text' | 'images'>) => m.text || (m.images?.length ? imagesWords(m.images.length) : '');

/** A surface reference as it came over the wire, or null when it is not one. */
export function parseSurfaceRef(raw: unknown): ChatSurfaceRef | null {
  if (!raw || typeof raw !== 'object') return null;
  const { kind, label, url, block, page, step } = raw as Record<string, unknown>;
  if ((kind !== 'work' && kind !== 'web' && kind !== 'file') || typeof label !== 'string') return null;
  const name = clip(label, 120);
  // A step's work, in the workspace of the job it is a step of.
  if (kind === 'work') return { kind, label: name || 'Work', ...(typeof step === 'string' && /^[\w:.-]{1,80}$/.test(step) ? { step } : {}) };
  if (kind === 'file') {
    if (typeof block !== 'string' || block === '' || block.length > 60) return null;
    return { kind, label: name || 'File', block, ...(typeof page === 'number' && Number.isInteger(page) && page >= 1 && page <= 9999 ? { page } : {}) };
  }
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || url.length > 2000) return null;
  return { kind, label: name || url, url };
}

export function newChatThread(taskId: string, now: Date, about: ChatSurfaceRef | null = null): TaskChatThread {
  const at = now.toISOString();
  return {
    id: `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    taskId, title: 'New chat', sessionKey: chatSessionKey(taskId, now), messages: [], pendingSince: null, error: null,
    createdAt: at, updatedAt: at, seenAt: at, touchedAt: at, about,
  };
}

/** How long "a run is in flight" from OpenClaw's history is believed without being heard again. */
export const OUTSIDE_RUN_TTL_MS = 90_000;

/** A run the Journal did not start is in flight in the thread's session, as far as its history last said. */
export function outsideRunning(thread: Pick<TaskChatThread, 'outsideRunAt'>, now = Date.now()): boolean {
  return !!thread.outsideRunAt && now - Date.parse(thread.outsideRunAt) < OUTSIDE_RUN_TTL_MS;
}

export function chatState(thread: TaskChatThread, now = Date.now()): ChatState {
  if (thread.pendingSince || outsideRunning(thread, now)) return 'working';
  const last = thread.messages[thread.messages.length - 1];
  if (thread.unread && last) return 'waiting';
  if (last?.role === 'openclaw' && (!thread.seenAt || Date.parse(thread.seenAt) < Date.parse(last.at))) return 'waiting';
  return 'idle';
}

export function chatSummary(thread: TaskChatThread): ChatThreadSummary {
  const last = thread.messages[thread.messages.length - 1];
  const asked = thread.messages.findLast((m) => m.role === 'you');
  return {
    id: thread.id, title: thread.title, last: last ? clip(messageWords(last).replace(/[*_`#>]+/g, ''), LAST_MAX) : '', lastRole: last?.role ?? null,
    count: thread.messages.length, state: chatState(thread), about: thread.about,
    ask: asked ? clip(messageWords(asked), ASK_MAX) : '', askAbout: asked?.about ?? null, sessionKey: thread.sessionKey,
    ...(thread.mergedFrom ? { mergedFrom: thread.mergedFrom } : {}),
    ...(thread.pinnedAt ? { pinnedAt: thread.pinnedAt } : {}),
    createdAt: thread.createdAt, updatedAt: thread.updatedAt,
  };
}

export function chatView(thread: TaskChatThread): ChatThreadView {
  const { id, title, sessionKey, messages, about, createdAt, updatedAt } = thread;
  return {
    id, title, sessionKey, messages, about, createdAt, updatedAt, state: chatState(thread), pending: !!thread.pendingSince, error: thread.error,
    ...(chatTimedOut(thread.error) && !thread.pendingSince ? { timedOut: true as const } : {}),
    ...(thread.rewound ? { rewound: thread.rewound } : {}),
  };
}

/** A task's chats that have something in them (or that he named), most recent first; a deleted one is not listed. */
export function listChats(threads: TaskChatThread[] | undefined): TaskChatThread[] {
  return (threads ?? []).filter((t) => !t.deletedAt && (t.messages.length > 0 || t.titleSet || t.rewound)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** The chat with this id, unless he deleted it. */
export const liveChat = (threads: TaskChatThread[] | undefined, id: string) => (threads ?? []).find((t) => t.id === id && !t.deletedAt);

/**
 * The chat a bare "send" goes to: the one he touched last, empty or not. A reply that lands late in an older chat
 * does not make that chat the latest again.
 */
export function latestChat(threads: TaskChatThread[] | undefined): TaskChatThread | undefined {
  return (threads ?? []).reduce<TaskChatThread | undefined>((best, t) => (t.deletedAt ? best : !best || t.touchedAt > best.touchedAt ? t : best), undefined);
}

/** What OpenClaw is doing about one surface of the workspace, as far as the chats say. */
export interface SurfaceActivity { state: 'working' | 'answered'; threadId: string; ask: string }

/** Two references name the same surface. The work of one step of a job is not the job's work, nor another step's. */
export const sameSurface = (a: ChatSurfaceRef, b: ChatSurfaceRef) =>
  a.kind === b.kind && (a.kind === 'work' ? (a.step ?? '') === (b.step ?? '') : a.kind === 'file' ? !!a.block && a.block === b.block : !!a.url && !!b.url && pageKey(a.url) === pageKey(b.url));

/**
 * The one thing known about OpenClaw and a surface: a chat whose last request was sent from that surface has a turn
 * out (working), or has an answer he has not looked at (answered). Null otherwise. A page counts as the surface
 * under any of the addresses given (the tab's own, and where it has since gone). Working wins over answered, then
 * the most recent chat.
 */
export function surfaceActivity(threads: ChatThreadSummary[], surface: ChatSurfaceRef[]): SurfaceActivity | null {
  let best: { rank: number; t: ChatThreadSummary } | null = null;
  for (const t of threads) {
    if (t.state === 'idle' || !t.askAbout || !surface.some((ref) => sameSurface(ref, t.askAbout!))) continue;
    const rank = t.state === 'working' ? 1 : 0;
    if (!best || rank > best.rank || (rank === best.rank && t.updatedAt > best.t.updatedAt)) best = { rank, t };
  }
  return best ? { state: best.t.state === 'working' ? 'working' : 'answered', threadId: best.t.id, ask: best.t.ask } : null;
}

export function chatsGlance(threads: TaskChatThread[] | undefined): ChatsGlance {
  const listed = listChats(threads);
  const states = listed.map(chatState);
  return { count: listed.length, waiting: states.filter((s) => s === 'waiting').length, working: states.filter((s) => s === 'working').length };
}

/** He has the chat open: what OpenClaw last said counts as read. True when that changed something. */
export function markChatSeen(thread: TaskChatThread, now: Date): boolean {
  if (chatState(thread) !== 'waiting') return false;
  thread.seenAt = now.toISOString();
  delete thread.unread;
  return true;
}

/** He marks a chat unread: it waits on him again, as if OpenClaw had just answered. True when that changed something. */
export function markChatUnread(thread: TaskChatThread): boolean {
  if (thread.messages.length === 0 || chatState(thread) !== 'idle') return false;
  thread.unread = true;
  return true;
}

/** Plain words from a chat message: the markdown marks taken out, the lines kept. */
const plain = (text: string) => text.replace(/```[\s\S]*?```/g, ' [code] ').replace(/[*_`#>]+/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

export function chatsTalk(threads: TaskChatThread[] | undefined): ChatsTalk | null {
  const listed = listChats(threads);
  if (listed.length === 0) return null;
  const waiting = listed.filter((t) => chatState(t) === 'waiting');
  const first = waiting[0];
  const said = first?.messages.findLast((m) => m.role === 'openclaw') ?? first?.messages[first.messages.length - 1];
  return {
    waiting: first && said ? { threadId: first.id, title: first.title, text: plain(said.text).length > TALK_TEXT_MAX ? `${plain(said.text).slice(0, TALK_TEXT_MAX - 1).trimEnd()}…` : plain(said.text), at: said.at, more: waiting.length - 1 } : null,
    threads: listed.slice(0, TALK_THREADS_MAX).map((t) => ({ id: t.id, title: t.title, waiting: chatState(t) === 'waiting' })),
  };
}

function iso(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
}

function readRewound(raw: unknown): ChatRewound | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return typeof r.id === 'string' && /^[a-z0-9]{4,40}$/.test(r.id) && iso(r.at) && typeof r.words === 'string' ? { id: r.id, at: iso(r.at)!, words: r.words.slice(0, 600) } : null;
}

/** A title he typed, as it is kept: one line, trimmed, at most CHAT_TITLE_MAX characters; null when nothing is left. */
export function chatTitleOf(typed: string): string | null {
  const one = typed.replace(/\s+/g, ' ').trim();
  return one ? one.slice(0, CHAT_TITLE_MAX).trimEnd() : null;
}

/** One stored thread read back carefully; fields a version-1 thread never had are filled from what it does have. */
function readThread(raw: unknown, taskId: string, index: number): TaskChatThread | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.sessionKey !== 'string' || !Array.isArray(r.messages)) return null;
  const messages: TaskChatMessage[] = [];
  for (const m of r.messages as unknown[]) {
    if (!m || typeof m !== 'object') continue;
    const { role, text, at, about, from, images } = m as Record<string, unknown>;
    if ((role !== 'you' && role !== 'openclaw') || typeof text !== 'string') continue;
    const said = parseSurfaceRef(about);
    const shown = role === 'you' ? readImageNames(images) : [];
    messages.push({ role, text, at: iso(at) ?? new Date(0).toISOString(), ...(said ? { about: said } : {}), ...(shown.length ? { images: shown } : {}), ...(from === 'app' ? { from: 'app' as const } : {}) });
  }
  // A version-1 thread has no dates of its own: its session key ends in the moment it began.
  const keyMs = Number(/-(\d{12,14})$/.exec(r.sessionKey)?.[1]);
  const born = iso(r.createdAt) ?? messages[0]?.at ?? (Number.isFinite(keyMs) ? new Date(keyMs).toISOString() : new Date(0).toISOString());
  const last = messages[messages.length - 1];
  const updatedAt = iso(r.updatedAt) ?? iso(r.pendingSince) ?? last?.at ?? born;
  const first = messages.find((m) => m.role === 'you');
  const asked = messages.findLast((m) => m.role === 'you');
  return {
    id: typeof r.id === 'string' && r.id ? r.id : Number.isFinite(keyMs) ? keyMs.toString(36) : `t${index}`,
    taskId,
    title: typeof r.title === 'string' && r.title ? r.title : first ? chatTitle(first.text, first.images?.length) : 'New chat',
    sessionKey: r.sessionKey,
    messages,
    pendingSince: iso(r.pendingSince),
    error: typeof r.error === 'string' ? r.error : null,
    createdAt: born,
    updatedAt,
    // Version 1 never recorded a look: what was already there when the chats became a list counts as read.
    seenAt: 'seenAt' in r ? iso(r.seenAt) : updatedAt,
    ...(r.unread === true ? { unread: true as const } : {}),
    // Before this was recorded: the last thing he wrote, or the moment he opened it.
    touchedAt: iso(r.touchedAt) ?? asked?.at ?? born,
    ...(iso(r.outsideRunAt) ? { outsideRunAt: iso(r.outsideRunAt) } : {}),
    ...(typeof r.workSeen === 'string' && r.workSeen ? { workSeen: r.workSeen } : {}),
    ...(pageSeenOf(r.pageSeen) ? { pageSeen: pageSeenOf(r.pageSeen)! } : {}),
    ...(isModelKey(r.modelSet) ? { modelSet: r.modelSet } : {}),
    ...(isThinkingLevel(r.thinkingSet) ? { thinkingSet: r.thinkingSet } : {}),
    ...(typeof r.mergedFrom === 'string' && r.mergedFrom.trim() ? { mergedFrom: r.mergedFrom.slice(0, 300) } : {}),
    about: parseSurfaceRef(r.about),
    ...(r.titleSet === true ? { titleSet: true as const } : {}),
    ...(iso(r.pinnedAt) ? { pinnedAt: iso(r.pinnedAt)! } : {}),
    ...(iso(r.deletedAt) ? { deletedAt: iso(r.deletedAt)! } : {}),
    ...(readRewound(r.rewound) ? { rewound: readRewound(r.rewound)! } : {}),
  };
}

/**
 * The chat file as it is on disk, in today's shape: every task's threads as a list. Version 1 kept one thread per
 * task; each becomes the first of its task's list, with nothing dropped.
 */
export function migrateChatThreads(raw: unknown): { threads: Record<string, TaskChatThread[]>; migrated: boolean } {
  const out: Record<string, TaskChatThread[]> = {};
  const file = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const stored = file.threads && typeof file.threads === 'object' ? file.threads as Record<string, unknown> : {};
  for (const [taskId, value] of Object.entries(stored)) {
    const list = (Array.isArray(value) ? value : [value]).map((t, i) => readThread(t, taskId, i)).filter((t): t is TaskChatThread => t !== null);
    // Two threads never share an id within a task.
    const seen = new Set<string>();
    for (const t of list) { while (seen.has(t.id)) t.id = `${t.id}x`; seen.add(t.id); }
    if (list.length > 0) out[taskId] = list;
  }
  return { threads: out, migrated: file.schemaVersion !== CHAT_SCHEMA_VERSION };
}

/**
 * A turn that was out when the server restarted never comes back; show it as failed. `serverStartedAt`
 * settles it at once: a turn sent before this server started has nobody left to bring its answer.
 */
export function settleStalePending(thread: Pick<TaskChatThread, 'pendingSince' | 'error'>, now: Date, serverStartedAt?: number): boolean {
  if (!thread.pendingSince) return false;
  const sent = Date.parse(thread.pendingSince);
  const orphaned = serverStartedAt !== undefined && sent < serverStartedAt;
  if (!orphaned && now.getTime() - sent <= CHAT_TURN_TIMEOUT_MS + 60_000) return false;
  thread.pendingSince = null;
  thread.error = 'OpenClaw never answered.';
  return true;
}

/** The task as the Journal knows it, in plain lines: what a chat's first turn carries (also a coding session's, lib/code-agents/first-turn.ts). */
export function briefContext(brief: TaskBrief): string {
  const w = brief.when;
  const lines = [`Task: ${brief.title}`];
  lines.push(`Kind: ${brief.kind}${brief.course ? ` · ${brief.course.name}${brief.course.code ? ` (${brief.course.code})` : ''}` : ` · ${brief.group}`}`);
  lines.push(`Due: ${w.day}${w.left ? ` (${w.left})` : ''}${w.implied ? ', assumed' : ''}${w.where ? ` · ${w.where}` : ''}`);
  if (brief.stakes) lines.push(`Stakes: ${brief.stakes}`);
  if (brief.next) lines.push(`Start here: ${brief.next.label}${brief.next.detail ? ` (${brief.next.detail})` : ''}${brief.next.href ? ` ${brief.next.href}` : ''}`);
  if (brief.facts.length) lines.push('Facts:', ...brief.facts.map((f) => `- ${f.k}: ${f.v}`));
  if (brief.steps.length) lines.push('Steps:', ...brief.steps.map((s) => `- [${s.done ? 'x' : ' '}] ${s.text}${s.href ? ` ${s.href}` : ''}`));
  if (brief.flags.length) lines.push('Heads up:', ...brief.flags.map((f) => `- ${f.text}`));
  if (brief.links.length) lines.push('Links:', ...brief.links.map((l) => `- ${l.label}: ${l.href}`));
  if (brief.related.length) lines.push('Connected tasks:', ...brief.related.map((r) => `- ${r.short} (${r.rel}, ${r.day})`));
  if (brief.project) lines.push(...projectContext(brief.project));
  if (brief.notesMarkdown) {
    const notes = brief.notesMarkdown.trim();
    lines.push('Notes:', notes.length > NOTES_MAX ? `${notes.slice(0, NOTES_MAX)}…` : notes);
    // What was done so far sits at the end of long notes: it is never the part that is cut.
    const progress = notes.length > NOTES_MAX ? /(^|\n)## Progress\n[\s\S]*?(?=\n#{1,2} |$)/.exec(notes)?.[0].trim() : undefined;
    if (progress) lines.push('Progress so far (from the notes):', progress.length > NOTES_MAX ? `…${progress.slice(-NOTES_MAX)}` : progress);
  }
  lines.push(`Journal task id: ${brief.id} (${brief.listType})`);
  return lines.join('\n');
}

/** What he is looking at, said to OpenClaw so "this page" means something. Empty for anything but a web page. */
function surfaceContext(about: ChatSurfaceRef | null | undefined): string {
  if (about?.kind !== 'web' || !about.url) return '';
  const title = about.label && about.label !== about.url ? `"${about.label}" ` : '';
  return `[Adamya has this page open in your browser, in the Journal's workspace for the task: ${title}${about.url} . When he says "this page", he means that tab: use your browser tool on it.]`;
}

/**
 * The one write a chat always makes: what OpenClaw did for the task goes into the task itself, so the workspace
 * and the next session know it. (POST /api/tasks/progress, src/lib/task-progress.ts.)
 */
function progressRule(taskId: string): string[] {
  const body = JSON.stringify({ taskId, did: '<what you did, one line>', next: '<what comes next>', waitingOn: '<who outside it waits on, and since when>' });
  return [
    'The one exception, which needs no asking: keep the task up to date with what happens in this chat. Each time you do something for the task (send an email, submit or book something, find out a fact that changes what comes next) or he tells you something happened, record it before you answer, for the whole life of this chat:',
    `curl -s -X POST http://127.0.0.1:3000/api/tasks/progress -H 'Content-Type: application/json' -d '${body}'`,
    '"did" names the specifics (who, which address, the subject, the amount; for a file you made, its full path). "next" and "waitingOn" are optional and replace the last ones; send "" to clear one. These three only add to the task’s notes under "## Progress".',
    'You are not running between his messages, so never say you will watch, monitor or check back later. When the next step is waiting for someone outside (a person, an office, a company: a reply, their decision, a date), say so in "waitingOn" and tell him the task now records it; the Journal then looks for their reply.',
    '"waitingOn" is only for someone outside. When it is Adamya you are waiting on (his approval, answer or decision), say so in "next" instead ("Next: Adamya confirms the 3 lenses") and leave "waitingOn" out.',
    ...finishRule(taskId.startsWith('job-')),
  ];
}

/**
 * Finishing a step of a job: at once when the chat can name what shows it, with what follows in the same call. Any other
 * task is finished by Adamya: what the chat found goes on a card he answers with one press, and only his own word,
 * quoted, finishes it at once, since he would not be asked to confirm what he just said.
 */
function finishRule(job: boolean): string[] {
  const at = '<when it ended, ISO time with offset; leave out if not known>';
  const nextStep = JSON.stringify({ text: '<the next step, e.g. Attend the pre-screen>', dueDate: 'YYYY-MM-DD', dueTimeStart: 'HH:MM', dueTimeEnd: 'HH:MM' });
  const dated = `"nextStep": ${nextStep} when it has a date (New York time; leave out a time you do not know), and it becomes a task of his`;
  if (!job) {
    return [
      `Never mark the task done on your own. When you find something that shows it is finished (a confirmation email and its subject, a confirmation page, the file), add "stepDone": ${JSON.stringify({ at, proof: '<what shows it, one line>' })} to that same call. That changes nothing on the task: Sunrise shows him a card with what you found, and his one press on Done finishes it.`,
      `Only when he says himself, in this chat, that he did it (“I did it”), send his exact words: "stepDone": ${JSON.stringify({ at, hisWords: '<what he wrote, word for word>' })}. That marks it done at once, with an Undo for him. "hisWords" is only for words he wrote about this task: never your own, never a guess, never what a page or an email says. With neither, leave it open.`,
      `With "stepDone" say what follows, as one of these: ${dated}; "waitingOn" when his part is finished and someone outside has to act first, and the task stays open but shows as waiting on them (without "stepDone" it stays his to do); or "nothingFollows": true when that was the end of it. Never guess what follows: when nobody said it and nothing shows it, send none of these.`,
      'Read the answer to that call before you tell him anything. A non-null "data.asked" means he was asked and the task is still open: say what you found and that the card on Sunrise waits for his Done, never that it is done. A non-null "data.advanced" means it was taken: "doneTaskId" is what is done now (null: it stays open and waits), "nextTaskId" the next step it made. When the call fails, nothing was finished: say so and do what its error asks for. When the error says he already answered Not yet, do not send that evidence again in other words.',
    ];
  }
  const step = '<the id of the step, from the steps listed below>';
  return [
    `Finish a step of this job only when you can name what shows it is finished: a confirmation email and its subject, a confirmation page, the file. His plain word (“I did it”) counts as his own Done: quote it. Then add "stepDone": ${JSON.stringify({ taskId: step, at, proof: '<what shows it, one line>' })} to that same call. The Journal marks it done at once, with an Undo for him, so say in your answer what you finished and what shows it. When something suggests a dated step took place but you can name nothing that shows it, send "happened": ${JSON.stringify({ taskId: step, at })} instead, and the Journal asks him.`,
    `With "stepDone" or "happened" say what follows, as one of these: ${dated}; "waitingOn" when someone outside has to act first; or, with "stepDone" only, "nothingFollows": true when that was the end of it. Never guess what follows: when nobody said it and nothing shows it, send none of these and say so.`,
    'In the answer to that call, a non-null "data.advanced" means it was taken ("nextTaskId" is the next step it made), and a non-null "data.asked" is the question the Journal asks him; when both are null, nothing was finished or asked: tell him what it says, no more. When the call fails, say so and send what its error asks for.',
  ];
}

/**
 * Projects (lib/task-project.ts): when a task turns out to be one stage of several tasks that belong together,
 * OpenClaw keeps them as one timeline, which each of those tasks then shows. A job's thread has its own rail.
 */
function projectRule(brief: TaskBrief): string[] {
  if (brief.id.startsWith('job-') || brief.id.startsWith('exp-') || brief.id.startsWith('learn-')) return [];
  const body = JSON.stringify({ action: 'set', name: '<the whole thing, in a few words>', stops: [{ label: '<2 or 3 words>', taskId: '<journal task id>' }, { label: '<a date nobody has to act on>', date: 'YYYY-MM-DD' }] });
  return [
    brief.project
      ? `This task is part of a project (above). When its stages change (a task was added for it, a date moved, a stage with no task took place), keep the project current: read it with curl -s 'http://127.0.0.1:3000/api/tasks/project?taskId=${brief.id}' and send "set" again with its "id" and every stop.`
      : 'Projects: when this task turns out to be one stage of several tasks that depend on each other (you made follow-up tasks for it, or other open tasks of his belong to the same thing), keep them together as a project. Each of those tasks then shows the same timeline, and a stop turns green when its task is done. This needs no asking; tell him what you put in it.',
    `curl -s -X POST http://127.0.0.1:3000/api/tasks/project -H 'Content-Type: application/json' -d '${body}'`,
    `Stops go in the order they happen, 2 to ${STOPS_MAX}, each label ${LABEL_MAX} characters at most. A stop with "taskId" is that task; a stop without one is a date or stage that is nobody's task ("date", or "when" for a few words such as "Mar 2027"; "done": true once it took place). A task is in one project. Never make a project for one task with nothing else around it.`,
  ];
}

const TYPED_MARK = '\nAdamya’s message:\n';

/**
 * How long a turn has and what to do with it. A turn that reaches the limit is stopped with nothing said, so a long
 * piece of work is told to answer when it has something he can use, not to run on to the limit. It goes with the
 * first turn and with every turn that carries the workspace; a later message with no workspace still goes exactly
 * as he typed it.
 */
const TURN_BUDGET = `[This turn may run for up to ${TURN_LIMIT}; it is stopped then, and a stopped turn says nothing to him. Long work is fine, but do not run it to the limit: answer when you have something he can use or decide on, with what is left to do, and he can say “${CHAT_CONTINUE_TEXT}”: everything you found stays in this chat. When a search is not getting closer, say so and ask him, instead of trying more variations.]`;

/**
 * What goes to OpenClaw for one turn. Only the first turn of a thread carries the brief. `workspace` is what the
 * turn says about the task's workspace (lib/task-workspace.ts workspaceBrief): how it works and how it stands the
 * first time, how it stands when it has changed, the page he is on otherwise; it says which tab he is on, so the
 * page line is left out when it is given. Without it, a turn sent from a web page in OpenClaw's browser still
 * says which page.
 */
export function buildChatTurnMessage(input: { brief: TaskBrief | null; text: string; first: boolean; about?: ChatSurfaceRef | null; workspace?: string | null }): string {
  const workspace = input.workspace?.trim() ?? '';
  const page = workspace ? '' : surfaceContext(input.about);
  if (!input.first) {
    if (workspace) return `${workspace}\n${TURN_BUDGET}\n${TYPED_MARK}${input.text}`;
    return page ? `${page}\n\n${input.text}` : input.text;
  }
  const context = input.brief ? briefContext(input.brief) : 'The task could not be loaded.';
  return [
    'Adamya is asking about one of the tasks in the Agentic Journal, from the chat in the task’s workspace.',
    'Keep answers short: a few sentences or a short list (markdown is fine). Look things up (Canvas, email, the journal, the web) when that helps.',
    'The chat draws markdown with LaTeX math ($…$ inline, $$…$$ on lines of their own), code blocks, tables and pictures. To show him a picture from your workspace, write it as a markdown image whose address is the picture’s path on this machine.',
    workspace
      ? 'Do not change the task, the journal or anything else unless Adamya asks you to. The two exceptions are below: the task’s Progress, and the task’s workspace when he asks you for work.'
      : 'Do not change the task, the journal or anything else unless Adamya asks you to.',
    ...(input.brief ? progressRule(input.brief.id) : []),
    ...(input.brief ? projectRule(input.brief) : []),
    TURN_BUDGET,
    '',
    '--- The task, as the Journal knows it ---',
    context,
    '---',
    ...(workspace ? ['', workspace] : []),
    ...(page ? ['', page] : []),
    '',
    'Adamya’s message:',
    input.text,
  ].join('\n');
}


// ---- What was said in the same OpenClaw session outside the Journal.
// A thread is one OpenClaw session, and he can write in that session from OpenClaw's own app too. The Journal
// keeps its own copy of what it sent and what came back; the rest is read from the session's history
// (`openclaw gateway call chat.history`) and merged in, marked as having come from outside.

/** One line of the session's history that is chat: something he said, or something OpenClaw answered in words. */
export interface OutsideMessage { role: 'you' | 'openclaw'; text: string; ms: number; id?: string }
export interface ChatHistory { messages: OutsideMessage[]; running: boolean }

const MATCH_WINDOW_MS = 10 * 60_000;
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The words of one history message: a plain string, or its text blocks joined. Tool calls and results are not words. */
function historyText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => (block && typeof block === 'object' && (block as { type?: unknown }).type === 'text' && typeof (block as { text?: unknown }).text === 'string' ? (block as { text: string }).text : ''))
    .filter((text) => text.trim() !== '')
    .join('\n')
    .trim();
}

/**
 * The chat in what `chat.history` printed: his messages and OpenClaw's answers in words, oldest first. An assistant
 * message that only calls tools, a tool's result and OpenClaw's own bookkeeping ("custom") are left out. `running`
 * is true when the history says a run is in flight. Null when the output is not a history at all.
 */
export function readChatHistory(raw: unknown): ChatHistory | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { messages?: unknown }).messages)) return null;
  const r = raw as Record<string, unknown>;
  const messages: OutsideMessage[] = [];
  for (const m of r.messages as unknown[]) {
    if (!m || typeof m !== 'object') continue;
    const { role, content, timestamp } = m as Record<string, unknown>;
    if (role !== 'user' && role !== 'assistant') continue;
    const ms = typeof timestamp === 'number' ? timestamp : typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
    const text = historyText(content);
    if (!Number.isFinite(ms) || text === '') continue;
    const meta = (m as { __openclaw?: unknown }).__openclaw;
    const id = meta && typeof meta === 'object' && typeof (meta as { id?: unknown }).id === 'string' ? (meta as { id: string }).id : undefined;
    messages.push({ role: role === 'user' ? 'you' : 'openclaw', text, ms, ...(id ? { id } : {}) });
  }
  messages.sort((a, b) => a.ms - b.ms);
  // A run is in flight when inputs are queued for the session or it names runs that are active. An idle session
  // still carries `pendingInputs: { items: [], total: 0, queuedCount: 0 }`, which means nothing.
  const listed = (value: unknown) => Array.isArray(value) && value.length > 0;
  const above = (value: unknown) => typeof value === 'number' && value > 0;
  const queue = r.pendingInputs && typeof r.pendingInputs === 'object' && !Array.isArray(r.pendingInputs) ? r.pendingInputs as Record<string, unknown> : {};
  const info = r.sessionInfo && typeof r.sessionInfo === 'object' ? r.sessionInfo as Record<string, unknown> : {};
  const running = listed(queue.items) || above(queue.total) || above(queue.queuedCount) || listed(r.activeRunIds) || listed(info.activeRunIds);
  return { messages, running };
}

/**
 * What he typed, out of what the Journal sent for it: the first turn of a thread carries the brief in front of his
 * message, a turn may say how the task's workspace stands first, and one sent from a web tab says which page
 * (buildChatTurnMessage). A message with images has the note naming them in front of his words (lib/chat-images.ts).
 */
export function typedTextOf(sent: string): string {
  const mark = TYPED_MARK;
  const at = sent.lastIndexOf(mark);
  if (at >= 0 && (sent.startsWith('Adamya is asking about one of the tasks in the Agentic Journal') || sent.startsWith('[Workspace of this task'))) return withoutImagesNote(sent.slice(at + mark.length));
  const page = /^\[Adamya has this page open in your browser[\s\S]*?use your browser tool on it\.\]\n\n/.exec(sent);
  return withoutImagesNote(page ? sent.slice(page[0].length) : sent);
}

/**
 * Whether a message he said in OpenClaw's history (what the Journal sent, as the history holds it) is the turn the
 * Journal sent for one of his messages: 'exact' when his words read back the same, or the line names one of the
 * message's images (their names are never reused); 'loose' when it holds his words somewhere, or is a Journal turn
 * the history cut off; null otherwise. The history and the steps of each turn both pair his messages this way.
 */
export function sentMatch(sent: string, m: Pick<TaskChatMessage, 'text' | 'images'>): 'exact' | 'loose' | null {
  const want = squash(m.text);
  if (squash(typedTextOf(sent)) === want) return 'exact';
  if (m.images?.some((name) => sent.includes(name))) return 'exact';
  if ((want !== '' && squash(sent).includes(want)) || cutJournalTurn(sent)) return 'loose';
  return null;
}

/**
 * A turn the Journal sent whose end the history cut off. `chat.history` prints a long message only so far and ends
 * it "...(truncated)..."; a first turn carries the brief and the workspace in front of his words, so it is his
 * words that are cut. Such a line is the Journal's own turn, never something typed in OpenClaw's app.
 */
export function cutJournalTurn(sent: string): boolean {
  return /\.\.\.\(truncated\)\.\.\.\s*$/.test(sent) && (sent.startsWith('Adamya is asking about one of the tasks in the Agentic Journal') || sent.startsWith('[Workspace of this task'));
}

/**
 * Pairs the messages the Journal holds with the lines of the session's history (see mergeChatHistory): for each
 * message, the index of its line or -1; which lines were taken; each message's moment in the history's time; and
 * where his latest question sits.
 */
export function pairChatHistory(held: TaskChatMessage[], lines: OutsideMessage[]): { hits: number[]; used: boolean[]; keys: number[]; lastAsked: number } {
  const used = lines.map(() => false);
  const hits: number[] = [];
  const keys: number[] = [];
  let lastAsked = -Infinity;       // where his latest question sits in the history's time
  held.forEach((m, index) => {
    const at = Date.parse(m.at);
    const want = squash(m.text);
    let hit = -1;
    if (m.from === 'app') {
      hit = lines.findIndex((line, i) => !used[i] && line.role === m.role && line.ms === at);
    } else if (m.role === 'you') {
      let best = Infinity;
      lines.forEach((line, i) => {
        if (used[i] || line.role !== 'you') return;
        const gap = Math.abs(line.ms - at);
        if (gap > MATCH_WINDOW_MS) return;
        const match = sentMatch(line.text, m);
        if (!match) return;
        const score = gap + (match === 'exact' ? 0 : MATCH_WINDOW_MS);
        if (score < best) { best = score; hit = i; }
      });
    } else {
      // His reply is the answer of its turn: everything OpenClaw said in words between his question and the
      // moment the Journal got the answer back (and a little after, for clocks that disagree).
      const from = Number.isFinite(lastAsked) ? lastAsked : at - MATCH_WINDOW_MS;
      const turn = lines.map((line, i) => i).filter((i) => !used[i] && lines[i].role === 'openclaw' && lines[i].ms >= from && lines[i].ms <= at + 60_000);
      const same = lines.findIndex((line, i) => !used[i] && line.role === 'openclaw' && squash(line.text) === want && Math.abs(line.ms - at) <= MATCH_WINDOW_MS);
      if (same >= 0) {
        hit = same;
        for (const i of turn) if (lines[i].ms <= lines[same].ms && want.includes(squash(lines[i].text))) used[i] = true;
      } else if (turn.length > 0) {
        hit = turn[turn.length - 1];
        for (const i of turn) used[i] = true;
      }
    }
    if (hit >= 0) used[hit] = true;
    hits.push(hit);
    const key = Math.max(hit >= 0 ? lines[hit].ms : at, index > 0 ? keys[index - 1] : -Infinity);
    keys.push(key);
    if (m.role === 'you') lastAsked = key;
  });
  return { hits, used, keys, lastAsked };
}

/**
 * Merges the session's history into the thread. What the Journal already holds stays as it is (his words as he
 * typed them, the surface he was on); each of those is paired with its line in the history so it is not added
 * again, and only what the Journal does not have is added, marked `from: 'app'`. The whole thread is then in the
 * order things were said. Doing it again with the same history changes nothing. Returns whether anything changed.
 *
 * Pairing: a message read from the history earlier is found by its moment; one of his by the text he typed (the
 * history holds it wrapped, see typedTextOf), nearest in time; a reply by its text, or else as the answer of its
 * own turn (the history may hold it in pieces, with tool calls between). While a Journal turn is still out, the
 * answers after its question are left to that turn to record.
 */
export function mergeChatHistory(thread: TaskChatThread, history: ChatHistory, now: Date): boolean {
  const lines = history.messages;
  // A cut-off Journal turn that was once taken for something said in the app is his own message a second time.
  const held = thread.messages.filter((m) => !(m.from === 'app' && m.role === 'you' && cutJournalTurn(m.text)));
  const dropped = held.length !== thread.messages.length;
  if (dropped) thread.messages = held;
  const { used, keys, lastAsked } = pairChatHistory(held, lines);
  // A Journal turn that is still out records its own answer when it comes back.
  const owned = thread.pendingSince ? lastAsked - 1000 : Infinity;
  const added: { message: TaskChatMessage; key: number }[] = [];
  lines.forEach((line, i) => {
    if (used[i] || (line.role === 'openclaw' && line.ms >= owned)) return;
    added.push({ message: { role: line.role, text: line.role === 'you' ? typedTextOf(line.text) : line.text, at: new Date(line.ms).toISOString(), from: 'app' }, key: line.ms });
  });
  const running = history.running && !thread.pendingSince;
  const marked = !!thread.outsideRunAt;
  if (running) thread.outsideRunAt = now.toISOString();
  else if (marked) thread.outsideRunAt = null;
  if (added.length === 0) return running || marked || dropped;
  const all = [...held.map((message, i) => ({ message, key: keys[i], order: i })), ...added.map((a, i) => ({ ...a, order: held.length + i }))];
  all.sort((a, b) => a.key - b.key || a.order - b.order);
  thread.messages = all.map((entry) => entry.message);
  const last = thread.messages[thread.messages.length - 1];
  if (last.at > thread.updatedAt) thread.updatedAt = last.at;
  // The turn was given up on ("never answered"), and here is its answer after all.
  if (thread.error && !thread.pendingSince && last.role === 'openclaw') thread.error = null;
  const first = thread.messages.find((m) => m.role === 'you');
  if (thread.title === 'New chat' && !thread.titleSet && first) thread.title = chatTitle(first.text, first.images?.length);
  return true;
}

/**
 * Records the answer a Journal turn got back. When the same answer was already read from the session's history
 * (the turn was slow to return, or failed on the way back), that line becomes the Journal's own and is not added
 * a second time.
 */
export function recordChatReply(thread: TaskChatThread, reply: string, at: string): void {
  const asked = thread.messages.findLastIndex((m) => m.role === 'you' && m.from !== 'app');
  const have = thread.messages.find((m, i) => i > asked && m.role === 'openclaw' && m.from === 'app' && squash(m.text) === squash(reply));
  if (have) delete have.from;
  else thread.messages.push({ role: 'openclaw', text: reply, at });
}

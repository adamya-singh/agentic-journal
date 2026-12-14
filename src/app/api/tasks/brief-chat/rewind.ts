// Rewinding a chat of a task's workspace to before one of his messages (lib/chat-rewind.ts): what it would change
// (plan), doing it (the chat through OpenClaw's own sessions.rewind, the workspace from the snapshots in
// rewind-store.ts), and Undo (sessions.branches.switch back to the branch the rewind left, and the workspace put
// back to the snapshot taken just before). The Journal's own record of the chat (brief-chats.json and the turn's
// steps in chat-runs/) is cut and put back with it, so it says what OpenClaw's session says.
// OpenClaw refuses a rewind while the chat is working; so does the Journal, before asking.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeJsonFileAtomic } from '@/lib/backend-data';
import { parseJsonObjectOutput, runOpenClawCli } from '@/lib/openclaw-cron';
import {
  chosenItems, doneWords, planWorkspace, shortWhen, SNAPSHOT_KEEP_DAYS,
  type RewindChoice, type RewindDone, type RewindItem, type RewindPlanView, type Snap,
} from '@/lib/chat-rewind';
import type { ChatRun } from '@/lib/chat-steps';
import { chatState, liveChat, pairChatHistory, readChatHistory, typedTextOf, type TaskChatMessage, type TaskChatThread } from '@/lib/task-chat';
import { projectChatOf } from '@/lib/experiments/types';
import { readTaskWorkRecord } from '../work/store';
import { workspaceRef } from '../brief/build';
import { readChatRunsFile, replaceChatRuns } from './runs';
import { lookNow, pointsSince, readSnaps, restoreItems, rewindStoreDir, findSnap, inLine } from './rewind-store';
import { mutateChatThreads, readChatThreads } from './store';
import { chatBranchMoved } from './sync';

const CALL_TIMEOUT_MS = 15_000;
const PAGE_LIMIT = 1000;
const MAX_PAGES = 20;

export class RewindError extends Error {
  readonly status: number;
  constructor(message: string, status = 409) { super(message); this.status = status; }
}

export const WORKING_REFUSED = 'Rewind is unavailable while OpenClaw is working in this chat. Stop it, or wait for its answer.';
export const UNDO_WORKING_REFUSED = 'Undo is unavailable while OpenClaw is working in this chat. Stop it, or wait for its answer.';
const NOT_SAVED = 'The workspace was not saved when you sent this message, so only the chat can go back.';
const TOO_OLD = `The workspace is kept for ${SNAPSHOT_KEEP_DAYS} days: only the chat can go back this far.`;
const OTHER_WORKING = 'Another chat on this card is working: the workspace can go back once it is done.';

/** OpenClaw's gateway, as the rewind asks it. Tests put their own in its place. */
export const rewindGateway = {
  async call(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    try {
      const stdout = await runOpenClawCli(['gateway', 'call', method, '--params', JSON.stringify(params), '--timeout', String(CALL_TIMEOUT_MS), '--json'], CALL_TIMEOUT_MS + 5000);
      return parseJsonObjectOutput(stdout) ?? {};
    } catch (error) {
      // A refused call prints { ok: false, error: { message } } and exits 1.
      const out = parseJsonObjectOutput(String((error as { stdout?: unknown }).stdout ?? ''));
      const said = out?.error && typeof out.error === 'object' ? (out.error as { message?: unknown }).message : null;
      throw new Error(typeof said === 'string' && said ? said : 'OpenClaw could not be reached.');
    }
  },
};

/** The workspace a message's snapshots are kept under: a job step's own when he wrote from its tab; none for a project's chats. */
export function workspaceOfMessage(taskId: string, m: Pick<TaskChatMessage, 'about'> | null): string | null {
  if (projectChatOf(taskId) !== null) return null;
  const step = m?.about?.step;
  return step && step !== taskId && workspaceRef(step) ? step : taskId;
}

// ---- The record of each rewind, for Undo: in the workspace's store, the latest per chat.

interface RewindRecord {
  id: string;
  threadId: string;
  at: string;
  chat?: { sessionKey: string; leaf: string; cut: TaskChatMessage[]; runs: ChatRun[]; workSeen?: string; pageSeen?: Record<string, number> };
  workspace?: { workspaceId: string; before: string; keys: string[] };
}

const recordsPath = (taskId: string) => path.join(rewindStoreDir(taskId), 'rewinds.json');
function readRecords(taskId: string): Record<string, RewindRecord> {
  try { return (JSON.parse(fs.readFileSync(recordsPath(taskId), 'utf-8')) as { rewinds?: Record<string, RewindRecord> }).rewinds ?? {}; } catch { return {}; }
}
function writeRecords(taskId: string, rewinds: Record<string, RewindRecord>): void {
  writeJsonFileAtomic(recordsPath(taskId), { _comment: 'The last rewind of each chat, while it can be undone: what was cut from the chat and where its OpenClaw branch ends.', rewinds });
}
/** Forgets the rewinds of one chat (it was deleted, or he wrote in it again). */
export function forgetRewinds(taskId: string, threadId: string): void {
  const all = readRecords(taskId);
  const kept = Object.fromEntries(Object.entries(all).filter(([, r]) => r.threadId !== threadId));
  if (Object.keys(kept).length !== Object.keys(all).length) writeRecords(taskId, kept);
}

// ---- What it would do.


function threadOf(taskId: string, threadId: string): TaskChatThread {
  const thread = liveChat(readChatThreads(taskId), threadId);
  if (!thread) throw new RewindError('That chat is gone.', 404);
  return thread;
}

function hisMessage(thread: TaskChatThread, index: number): TaskChatMessage {
  const m = thread.messages[index];
  if (!m || m.role !== 'you') throw new RewindError('That is not one of your messages in this chat.', 400);
  return m;
}

const anchorOf = (workspaceId: string, threadId: string, m: TaskChatMessage): Snap | null =>
  readSnaps(workspaceId).find((s) => s.threadId === threadId && s.kind === 'send' && s.turn === m.at) ?? null;

/** What went outside the Journal since a moment, as far as it knows: the task's approved acts, and its Progress notes. */
export function outwardLine(taskId: string, since: string, progressThen: number | null, progressNow: number | null): string {
  const acts = (readTaskWorkRecord(taskId)?.items ?? []).filter((item) => item.kind === 'approval' && item.consumedAt && item.consumedAt >= since);
  const notes = progressThen !== null && progressNow !== null && progressNow > progressThen ? progressNow - progressThen : 0;
  const noteWords = notes ? ` ${notes === 1 ? 'The Progress note' : `The ${notes} Progress notes`} OpenClaw recorded since ${notes === 1 ? 'stays' : 'stay'} in the task.` : '';
  if (acts.length) {
    const what = acts.map((a) => a.text.replace(/\s+/g, ' ').slice(0, 80)).join('; ');
    return `Done outside the Journal since, and a rewind cannot take it back: ${what}.${noteWords}`;
  }
  return `Nothing OpenClaw did since reached outside the Journal.${noteWords}`;
}

export async function rewindPlan(taskId: string, threadId: string, index: number): Promise<RewindPlanView> {
  const thread = threadOf(taskId, threadId);
  const m = hisMessage(thread, index);
  const working = chatState(thread) === 'working';
  const base = { index, at: m.at, when: shortWhen(m.at), messages: thread.messages.length - index, text: m.text, working };
  const workspaceId = workspaceOfMessage(taskId, m);
  const off = (reason: string): RewindPlanView => ({ ...base, workspace: { available: false, reason, items: [], notCovered: [] }, outward: outwardLine(taskId, m.at, null, null) });
  if (!workspaceId) return off('This chat has no workspace to put back.');
  const anchor = anchorOf(workspaceId, threadId, m);
  if (!anchor) return off(Date.now() - Date.parse(m.at) > SNAPSHOT_KEEP_DAYS * 86_400_000 ? TOO_OLD : NOT_SAVED);
  if (readChatThreads(taskId).some((t) => t.id !== threadId && !t.deletedAt && chatState(t) === 'working')) return off(OTHER_WORKING);
  const now = await inLine(workspaceId, () => lookNow(workspaceId));
  if (!now) return off('The workspace is not there any more.');
  const points = await pointsSince(workspaceId, anchor, now);
  const plan = planWorkspace({ threadId, points, then: anchor.state, now: now.state, thenSkipped: anchor.skipped, nowSkipped: now.skipped });
  return { ...base, workspace: { available: true, ...plan }, outward: outwardLine(taskId, m.at, anchor.state.progress, now.state.progress) };
}

// ---- OpenClaw's side.

/** The session's whole history (page by page back to its start), as the chat reads it. */
async function wholeHistory(sessionKey: string) {
  let raw = await rewindGateway.call('chat.history', { sessionKey, limit: PAGE_LIMIT });
  let messages = Array.isArray(raw.messages) ? raw.messages as unknown[] : [];
  for (let page = 0; page < MAX_PAGES && raw.hasMore === true && typeof raw.nextOffset === 'number'; page++) {
    const offset = raw.nextOffset as number;
    raw = await rewindGateway.call('chat.history', { sessionKey, limit: PAGE_LIMIT, offset });
    if (!Array.isArray(raw.messages) || raw.messages.length === 0) break;
    messages = [...raw.messages, ...messages];
    if (typeof raw.nextOffset === 'number' && raw.nextOffset <= offset) break;
  }
  return readChatHistory({ ...raw, messages });
}

async function activeLeaf(sessionKey: string): Promise<string> {
  const listed = await rewindGateway.call('sessions.branches.list', { sessionKey });
  const branches = Array.isArray(listed.branches) ? listed.branches as { leafEntryId?: unknown; active?: unknown }[] : [];
  const active = branches.find((b) => b.active === true);
  if (typeof active?.leafEntryId !== 'string') throw new RewindError('OpenClaw did not say where this chat’s branch ends, so it was not rewound.', 502);
  return active.leafEntryId;
}

// ---- Doing it, and undoing it.


const chatLines = new Map<string, Promise<unknown>>();
function oneAtATime<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (chatLines.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
  chatLines.set(key, run.catch(() => {}));
  return run;
}

export function rewindChat(taskId: string, input: { threadId: string; index: number; choice: RewindChoice; putBack: string[] }): Promise<RewindDone> {
  return oneAtATime(`${taskId}\n${input.threadId}`, async () => {
    const thread = threadOf(taskId, input.threadId);
    const m = hisMessage(thread, input.index);
    if (chatState(thread) === 'working') throw new RewindError(WORKING_REFUSED);
    const chat = input.choice !== 'work';
    const work = input.choice !== 'chat';
    const id = `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;
    const record: RewindRecord = { id, threadId: thread.id, at: new Date().toISOString() };

    // Check the workspace can go back before anything is changed.
    let items: RewindItem[] = [];
    let workspaceId: string | null = null;
    let anchor: Snap | null = null;
    if (work) {
      const plan = await rewindPlan(taskId, thread.id, input.index);
      if (!plan.workspace.available) throw new RewindError(plan.workspace.reason);
      items = chosenItems(plan.workspace, input.putBack);
      workspaceId = workspaceOfMessage(taskId, m)!;
      anchor = anchorOf(workspaceId, thread.id, m);
      if (input.choice === 'work' && items.length === 0) throw new RewindError('Nothing in the workspace would change.', 400);
    }

    let text: string | null = null;
    if (chat) {
      const history = await wholeHistory(thread.sessionKey);
      if (!history) throw new RewindError('OpenClaw’s record of this chat could not be read, so it was not rewound.', 502);
      const { hits } = pairChatHistory(thread.messages, history.messages);
      const line = hits[input.index] >= 0 ? history.messages[hits[input.index]] : undefined;
      if (!line?.id) throw new RewindError('This message is not in OpenClaw’s record of the chat, so the chat cannot go back to it.', 409);
      const leaf = await activeLeaf(thread.sessionKey);
      let editorText: string | undefined;
      chatBranchMoved(thread.sessionKey);
      try {
        const done = await rewindGateway.call('sessions.rewind', { sessionKey: thread.sessionKey, entryId: line.id });
        editorText = typeof done.editorText === 'string' ? done.editorText : undefined;
      } catch (error) {
        const said = error instanceof Error ? error.message : '';
        throw new RewindError(/working/i.test(said) ? WORKING_REFUSED : `OpenClaw did not rewind the chat: ${said}`, 409);
      }
      // His words as he typed them: the Journal's own copy, not the turn it wrapped them in.
      text = m.from === 'app' ? typedTextOf(editorText ?? m.text) : m.text;
      const runs = readChatRunsFile(thread.sessionKey);
      const cutRuns = runs.filter((r) => r.askedMs >= line.ms - 1000);
      replaceChatRuns(thread.sessionKey, runs.filter((r) => !cutRuns.includes(r)));
      record.chat = { sessionKey: thread.sessionKey, leaf, cut: thread.messages.slice(input.index), runs: cutRuns, ...(thread.workSeen ? { workSeen: thread.workSeen } : {}), ...(thread.pageSeen ? { pageSeen: thread.pageSeen } : {}) };
    }

    let restoreFailed: string | null = null;
    if (work && workspaceId && anchor) {
      try {
        const before = await restoreItems(workspaceId, { threadId: thread.id, rewindId: id, to: anchor, keys: items.flatMap((item) => item.keys) });
        record.workspace = { workspaceId, before: before.id, keys: items.flatMap((item) => item.keys) };
      } catch (error) {
        restoreFailed = error instanceof Error ? error.message : 'the workspace could not be put back';
      }
    }

    const words = doneWords(input.choice, shortWhen(m.at), thread.messages.length - input.index, items) + (restoreFailed ? ` The workspace could not be put back (${restoreFailed}).` : '');
    if (chat) chatBranchMoved(thread.sessionKey);
    mutateChatThreads((all) => {
      const t = (all[taskId] ?? []).find((each) => each.id === thread.id);
      if (!t) return;
      if (chat) {
        t.messages = t.messages.slice(0, input.index);
        // What the chat knows of the workspace went with the turns: it is told again with the next message.
        if (t.messages.length === 0) delete t.workSeen; else t.workSeen = 'rewound';
        delete t.pageSeen;
        t.error = null;
      }
      t.updatedAt = new Date().toISOString();
      t.rewound = { id, at: record.at, words };
    });
    const all = Object.fromEntries(Object.entries(readRecords(taskId)).filter(([, r]) => r.threadId !== thread.id));
    all[id] = record;
    writeRecords(taskId, all);
    return { id, words, text, choice: input.choice };
  });
}

export function undoRewind(taskId: string, input: { threadId: string; id: string }): Promise<void> {
  return oneAtATime(`${taskId}\n${input.threadId}`, async () => {
    const thread = threadOf(taskId, input.threadId);
    const record = readRecords(taskId)[input.id];
    if (!record || record.threadId !== thread.id || thread.rewound?.id !== input.id) throw new RewindError('This rewind can no longer be undone.');
    if (chatState(thread) === 'working') throw new RewindError(UNDO_WORKING_REFUSED);
    if (record.chat) {
      chatBranchMoved(record.chat.sessionKey);
      try {
        await rewindGateway.call('sessions.branches.switch', { sessionKey: record.chat.sessionKey, leafEntryId: record.chat.leaf });
      } catch (error) {
        throw new RewindError(`OpenClaw did not take the chat back: ${error instanceof Error ? error.message : ''}`, 409);
      }
      const runs = readChatRunsFile(record.chat.sessionKey);
      replaceChatRuns(record.chat.sessionKey, [...runs, ...record.chat.runs].sort((a, b) => a.askedMs - b.askedMs));
    }
    if (record.workspace) {
      const before = findSnap(record.workspace.workspaceId, record.workspace.before);
      if (before) await restoreItems(record.workspace.workspaceId, { threadId: thread.id, rewindId: `${record.id}u`, to: before, keys: record.workspace.keys });
    }
    if (record.chat) chatBranchMoved(record.chat.sessionKey);
    mutateChatThreads((all) => {
      const t = (all[taskId] ?? []).find((each) => each.id === thread.id);
      if (!t) return;
      if (record.chat) {
        t.messages = [...t.messages, ...record.chat.cut];
        if (record.chat.workSeen) t.workSeen = record.chat.workSeen; else delete t.workSeen;
        if (record.chat.pageSeen) t.pageSeen = record.chat.pageSeen; else delete t.pageSeen;
      }
      delete t.rewound;
      t.updatedAt = new Date().toISOString();
    });
    forgetRewinds(taskId, thread.id);
  });
}

// Keeps a thread in step with its OpenClaw session: what was said there outside the Journal (in OpenClaw's own
// app) is read from the session's history and merged into the thread (lib/task-chat.ts mergeChatHistory).
// It never holds a page up: a sync is asked for and runs behind the request; the next read of the thread has what
// it found. One history call runs at a time, a thread is not asked again sooner than the caller allows, and a
// thread whose history could not be read is left as it is and asked less often.
import { isOpenClawCliAvailable, parseJsonObjectOutput, runOpenClawCli } from '@/lib/openclaw-cron';
import { mergeChatHistory, readChatHistory, type TaskChatThread } from '@/lib/task-chat';
import { readChatRuns } from '@/lib/chat-steps';
import { chatRunsWhole, saveChatRuns, saveOlderChatRuns } from './runs';
import { updateChatThreads } from './store';

// Enough of the history to hold a long turn whole: each tool call is two messages.
const HISTORY_LIMIT = 200;
const CALL_TIMEOUT_MS = 15_000;
const MAX_BACKOFF_MS = 5 * 60_000;
// Reading a session back to its start, once: the most the gateway gives per call, and how many calls at most.
const PAGE_LIMIT = 1000;
const MAX_PAGES = 20;

interface SyncState {
  asked: Map<string, number>;                 // session key → when its history was last asked for
  failures: Map<string, number>;              // session key → failed calls in a row
  running: Map<string, Promise<boolean>>;     // session key → the call that is out
  line: Promise<unknown>;                     // one call at a time
  wholeTried?: Set<string>;                   // sessions whose whole history was asked for since the server started
  wholeLine?: Promise<unknown>;               // one such read at a time, beside the line
}
// One server process, but each route bundle may load this module separately.
const shared = globalThis as typeof globalThis & { __briefChatSync?: SyncState };
const state: SyncState = (shared.__briefChatSync ??= { asked: new Map(), failures: new Map(), running: new Map(), line: Promise.resolve() });

/**
 * A rewind (or its Undo) moves the session to another branch: a read of its history that set off before is of the
 * old branch, and is dropped rather than merged, so what was cut does not come back as said in OpenClaw's app.
 */
const epochs: Map<string, number> = ((shared as { __briefChatEpochs?: Map<string, number> }).__briefChatEpochs ??= new Map());
export function chatBranchMoved(sessionKey: string): void {
  epochs.set(sessionKey, (epochs.get(sessionKey) ?? 0) + 1);
}
class StaleRead extends Error {}

/** The session's history could not be read the last time it was asked for (OpenClaw is there, the call failed). */
export function chatSyncFailed(sessionKey: string): boolean {
  return (state.failures.get(sessionKey) ?? 0) > 0;
}

async function callHistory(sessionKey: string, limit: number, offset?: number) {
  const stdout = await runOpenClawCli(
    ['gateway', 'call', 'chat.history', '--params', JSON.stringify({ sessionKey, limit, ...(offset ? { offset } : {}) }), '--timeout', String(CALL_TIMEOUT_MS), '--json'],
    CALL_TIMEOUT_MS + 5000,
  );
  return parseJsonObjectOutput(stdout);
}

/**
 * A session's history has more than one read gives (the gateway also cuts a read by size): once per session, the
 * rest is read page by page back to the start, so the turns from before the window have their steps too. It runs
 * beside the syncs and never holds one up; if it fails it is tried again after the server restarts.
 */
function readWholeOnce(sessionKey: string, latest: Record<string, unknown>): void {
  if (latest.hasMore !== true || typeof latest.nextOffset !== 'number' || !Array.isArray(latest.messages)) return;
  const tried = (state.wholeTried ??= new Set());
  if (tried.has(sessionKey) || chatRunsWhole(sessionKey)) return;
  tried.add(sessionKey);
  state.wholeLine = (state.wholeLine ?? Promise.resolve()).then(async () => {
    try {
      let messages = latest.messages as unknown[];
      let offset = latest.nextOffset as number;
      let ended = false;
      for (let page = 0; page < MAX_PAGES && !ended; page++) {
        const raw = await callHistory(sessionKey, PAGE_LIMIT, offset);
        if (!raw || !Array.isArray(raw.messages) || raw.messages.length === 0) throw new Error('a page of the history came back empty');
        messages = [...raw.messages, ...messages];
        ended = raw.hasMore !== true || typeof raw.nextOffset !== 'number' || raw.nextOffset <= offset;
        if (!ended) offset = raw.nextOffset as number;
      }
      saveOlderChatRuns(sessionKey, readChatRuns({ messages }) ?? []);
    } catch (error) {
      console.warn('brief chat: could not read a session’s whole history:', error instanceof Error ? error.message.split('\n')[0] : error);
    }
  });
}

async function readHistory(sessionKey: string, epoch: number) {
  const raw = await callHistory(sessionKey, HISTORY_LIMIT);
  if ((epochs.get(sessionKey) ?? 0) !== epoch) throw new StaleRead();
  const history = readChatHistory(raw);
  if (!history) throw new Error('chat.history printed no history');
  // What OpenClaw did in each turn is kept beside the chat; a chat shows it while a turn is out and after.
  try { saveChatRuns(sessionKey, readChatRuns(raw) ?? []); } catch (error) { console.warn('brief chat: could not keep the steps of a session:', error instanceof Error ? error.message : error); }
  if (raw) readWholeOnce(sessionKey, raw);
  return history;
}

/**
 * Brings one thread up to date with its session, unless that was done within `minIntervalMs` (or is being done).
 * Resolves to whether the thread changed. Never rejects: without the CLI, or when the call fails, the thread stays
 * as the store has it.
 */
export function syncChatThread(thread: Pick<TaskChatThread, 'taskId' | 'id' | 'sessionKey'>, minIntervalMs: number): Promise<boolean> {
  const { taskId, id, sessionKey } = thread;
  const out = state.running.get(sessionKey);
  if (out) return out;
  if (!isOpenClawCliAvailable()) return Promise.resolve(false);
  const failures = state.failures.get(sessionKey) ?? 0;
  const wait = failures > 0 ? Math.min(MAX_BACKOFF_MS, Math.max(minIntervalMs, 5000 * 2 ** (failures - 1))) : minIntervalMs;
  if (Date.now() - (state.asked.get(sessionKey) ?? 0) < wait) return Promise.resolve(false);
  state.asked.set(sessionKey, Date.now());
  const run = state.line.then(async () => {
    const epoch = epochs.get(sessionKey) ?? 0;
    try {
      const history = await readHistory(sessionKey, epoch);
      state.failures.delete(sessionKey);
      if ((epochs.get(sessionKey) ?? 0) !== epoch) return false;
      // Read, merge and write in one synchronous step, so a reply landing at the same moment is not lost.
      return updateChatThreads((all) => {
        const stored = (all[taskId] ?? []).find((t) => t.id === id);
        return !!stored && stored.sessionKey === sessionKey && mergeChatHistory(stored, history, new Date());
      });
    } catch (error) {
      if (error instanceof StaleRead) return false;
      state.failures.set(sessionKey, failures + 1);
      if (failures === 0) console.warn(`brief chat ${taskId}: could not read the OpenClaw session's history:`, error instanceof Error ? error.message.split('\n')[0] : error);
      return false;
    } finally {
      state.running.delete(sessionKey);
    }
  });
  state.running.set(sessionKey, run);
  state.line = run;
  return run;
}

/** Stops the run that is in flight in a session. Resolves to whether OpenClaw stopped one. */
export async function abortChatRun(sessionKey: string): Promise<boolean> {
  const stdout = await runOpenClawCli(['gateway', 'call', 'chat.abort', '--params', JSON.stringify({ sessionKey }), '--timeout', String(CALL_TIMEOUT_MS), '--json'], CALL_TIMEOUT_MS + 5000);
  return parseJsonObjectOutput(stdout)?.aborted === true;
}

/** Asks for every one of these threads that has something in it, behind the request, each at most once a minute. */
export function syncChatThreadsSoon(threads: TaskChatThread[], minIntervalMs = 60_000): void {
  for (const thread of threads) if (thread.messages.length > 0) void syncChatThread(thread, minIntervalMs);
}

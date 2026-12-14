// What OpenClaw did in each turn of a chat (lib/chat-steps.ts), kept beside the chats: one small file per OpenClaw
// session in tasks/chat-runs/. The chats file is read on every poll and stays as it is; these are read only when
// a chat is shown. Only the Next server writes them, synchronously.
import * as fs from 'fs';
import * as path from 'path';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { chatWork, liveDoing, mergeChatRuns, withOlderChatRuns, type ChatRun } from '@/lib/chat-steps';
import { chatState, chatSummary, chatView, type ChatThreadSummary, type ChatThreadView, type TaskChatThread } from '@/lib/task-chat';

const fileOf = (sessionKey: string) => path.join(tasksDataDir(), 'chat-runs', `${sessionKey.replace(/[^a-zA-Z0-9-]+/g, '_').slice(0, 160)}.json`);

interface RunsFile { runs: ChatRun[]; whole: boolean }

function readRunsFile(sessionKey: string): RunsFile {
  try {
    const raw = JSON.parse(fs.readFileSync(fileOf(sessionKey), 'utf-8')) as { runs?: unknown; whole?: unknown };
    return { runs: Array.isArray(raw.runs) ? raw.runs as ChatRun[] : [], whole: raw.whole === true };
  } catch {
    return { runs: [], whole: false };
  }
}

function writeRunsFile(sessionKey: string, runs: ChatRun[], whole: boolean): void {
  const file = fileOf(sessionKey);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJsonFileAtomic(file, { _comment: 'What OpenClaw did in each turn of one chat session (tool calls, thoughts), read from the session’s history. whole: the session was once read back to its start.', sessionKey, whole, runs });
}

export function readChatRunsFile(sessionKey: string): ChatRun[] {
  return readRunsFile(sessionKey).runs;
}

/** Puts these turns in place of what is kept for the session (a rewind cut some, or its Undo put them back). */
export function replaceChatRuns(sessionKey: string, runs: ChatRun[]): void {
  const held = readRunsFile(sessionKey);
  if (JSON.stringify(held.runs) === JSON.stringify(runs)) return;
  writeRunsFile(sessionKey, runs, held.whole);
}

/** Forgets what is kept for a session (its chat was deleted). */
export function removeChatRuns(sessionKey: string): void {
  try { fs.unlinkSync(fileOf(sessionKey)); } catch { /* none kept */ }
}

/** The session's history was once read back to its start, so nothing older is left to fetch. */
export function chatRunsWhole(sessionKey: string): boolean {
  return readRunsFile(sessionKey).whole;
}

/** Brings what is kept for the session up to date with a fresh read of its history. Written only when it changed. */
export function saveChatRuns(sessionKey: string, read: ChatRun[]): void {
  const held = readRunsFile(sessionKey);
  const next = mergeChatRuns(held.runs, read);
  if (next.length === 0 || JSON.stringify(next) === JSON.stringify(held.runs)) return;
  writeRunsFile(sessionKey, next, held.whole);
}

/** Puts the turns of a read of the whole session in front of what is kept, and notes that the session was read whole. */
export function saveOlderChatRuns(sessionKey: string, all: ChatRun[]): void {
  const held = readRunsFile(sessionKey);
  writeRunsFile(sessionKey, withOlderChatRuns(held.runs, all), true);
}

const worked = (thread: TaskChatThread) => chatWork(thread.messages, readChatRunsFile(thread.sessionKey), { working: chatState(thread) === 'working', since: thread.pendingSince, now: Date.now() });

/** A thread as the page gets it, with each answer's steps on it and the turn that is out. */
export function chatViewWithWork(thread: TaskChatThread): ChatThreadView {
  const view = chatView(thread);
  const { work, live } = worked(thread);
  return { ...view, messages: view.messages.map((m, i) => (work[i] ? { ...m, work: work[i] } : m)), ...(live ? { live } : {}) };
}

/** A thread in the list; one that is working says what it is doing. */
export function chatSummaryWithWork(thread: TaskChatThread): ChatThreadSummary {
  const summary = chatSummary(thread);
  if (summary.state !== 'working') return summary;
  const { live } = worked(thread);
  return live ? { ...summary, ...liveDoing(live) } : summary;
}

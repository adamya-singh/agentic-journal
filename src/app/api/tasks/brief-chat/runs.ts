// What OpenClaw did in each turn of a chat (lib/chat-steps.ts), kept beside the chats: one small file per OpenClaw
// session in tasks/chat-runs/. The chats file is read on every poll and stays as it is; these are read only when
// a chat is shown. Only the Next server writes them, synchronously.
import * as fs from 'fs';
import * as path from 'path';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { chatWork, liveDoing, mergeChatRuns, type ChatRun } from '@/lib/chat-steps';
import { chatState, chatSummary, chatView, type ChatThreadSummary, type ChatThreadView, type TaskChatThread } from '@/lib/task-chat';

const fileOf = (sessionKey: string) => path.join(tasksDataDir(), 'chat-runs', `${sessionKey.replace(/[^a-zA-Z0-9-]+/g, '_').slice(0, 160)}.json`);

export function readChatRunsFile(sessionKey: string): ChatRun[] {
  try {
    const raw = JSON.parse(fs.readFileSync(fileOf(sessionKey), 'utf-8')) as { runs?: unknown };
    return Array.isArray(raw.runs) ? raw.runs as ChatRun[] : [];
  } catch {
    return [];
  }
}

/** Brings what is kept for the session up to date with a fresh read of its history. Written only when it changed. */
export function saveChatRuns(sessionKey: string, read: ChatRun[]): void {
  const held = readChatRunsFile(sessionKey);
  const next = mergeChatRuns(held, read);
  if (next.length === 0 || JSON.stringify(next) === JSON.stringify(held)) return;
  const file = fileOf(sessionKey);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJsonFileAtomic(file, { _comment: 'What OpenClaw did in each turn of one chat session (tool calls, thoughts), read from the session’s history.', sessionKey, runs: next });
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

import { atThreadStage, jobThreadId } from '@/lib/interviews/thread';
import { PROGRESS_HEADING } from '@/lib/task-progress';
import { canTransition, leaseLive, pendingItems, setTaskWorkStatus } from '@/lib/task-work';
import { readJobApplicationsStore } from '../application-store-utils';
import { openTaskRefs } from '../../tasks/brief/build';
import { readTaskPicks, setTaskPicks } from '../../tasks/brief-chat/models';
import { mutateChatThreads, readChatThreads, settleStaleChatTurns } from '../../tasks/brief-chat/store';
import { mutateTaskWork, readTaskWorkFile } from '../../tasks/work/store';
import { changePastedTabs, readPastedTabs } from '../../tasks/workspace-tabs/store';
import { loadThread } from './load';
import { mutateThreads, readThreads } from './store';

// A job takes over the workspace of its steps. Until now each step task kept its own chats with OpenClaw, its
// own pasted tabs and its own "waiting on"; from here they are the job's, and a step keeps only its work.
// Runs inside the server, because the server writes these stores without a lock between processes. A dry run
// says exactly what would move and changes nothing.

export class AdoptError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface AdoptPlan {
  threadId: string;
  job: string;
  dryRun: boolean;
  alreadyAdopted: boolean;
  steps: { taskId: string; text: string; open: boolean; chats: number; tabs: number; work: string | null }[];
  /** The "## Progress" the thread starts with, taken from its open step's notes. */
  progress: string | null;
}

/** The task's "## Progress" section, as its notes hold it. */
function progressOf(notes: string | undefined): string | null {
  const section = new RegExp(`(^|\\n)${PROGRESS_HEADING}\\n[\\s\\S]*?(?=\\n#{1,2} |$)`).exec(notes ?? '')?.[0].trim();
  return section || null;
}

export function adoptThread(listingId: string, dryRun: boolean, now = new Date()): AdoptPlan {
  const threadId = jobThreadId(listingId);
  const thread = loadThread(threadId, { now: now.getTime() });
  if (!thread) throw new AdoptError('No job has that listing id.', 404);
  const job = `${thread.company}: ${thread.role}`;
  if (thread.adoptedAt) return { threadId, job, dryRun, alreadyAdopted: true, steps: [], progress: null };
  if (!atThreadStage(readJobApplicationsStore().applications[listingId])) {
    throw new AdoptError(`${job} is not at the interview stage (it is “${thread.stageLabel}”), so it has no thread to adopt.`);
  }

  // OpenClaw is in the middle of one of the steps: its answer or its run would have nowhere to land.
  const work = readTaskWorkFile();
  for (const step of thread.steps) {
    settleStaleChatTurns(now, step.taskId);
    if (readChatThreads(step.taskId).some((chat) => chat.pendingSince)) {
      throw new AdoptError(`OpenClaw is still answering in a chat of “${step.text}”. Adopt the job when it has answered.`, 409);
    }
    const record = work.records[step.taskId];
    if (record && (record.status === 'working' || leaseLive(record, now))) {
      throw new AdoptError(`OpenClaw is working on “${step.text}” right now. Adopt the job when its run is over.`, 409);
    }
  }

  const openNotes = new Map(openTaskRefs().map((ref) => [ref.task.id, ref.task.notesMarkdown]));
  // Newest open step first: what it says about next and waiting is where the job stands.
  const progress = [...thread.steps].reverse().map((step) => progressOf(openNotes.get(step.taskId))).find((section) => section) ?? null;
  const plan: AdoptPlan = {
    threadId, job, dryRun, alreadyAdopted: false, progress,
    steps: thread.steps.map((step) => {
      const record = work.records[step.taskId];
      return {
        taskId: step.taskId, text: step.text, open: step.open,
        chats: readChatThreads(step.taskId).filter((chat) => chat.messages.length > 0).length,
        tabs: readPastedTabs(step.taskId).length,
        work: record ? `${record.status}${record.waiting ? `, waiting on ${record.waiting.on}` : ''}${pendingItems(record).length ? `, ${pendingItems(record).length} waiting on you` : ''}` : null,
      };
    }),
  };
  if (dryRun) return plan;

  // 1. The thread exists first: from here OpenClaw's work is kept under it, and nothing prunes it as "not open".
  mutateThreads((threads) => {
    threads[listingId] = { ...(threads[listingId] ?? {}), adoptedAt: now.toISOString(), steps: thread.steps.map((step) => step.taskId), ...(progress ? { progress } : {}) };
  });

  for (const step of thread.steps) {
    const stepId = step.taskId;
    // 2. Its chats. Each keeps its own OpenClaw session and says which step it was about; it is told the
    //    workspace again on its next turn, since the one it knew is no longer the one it is in.
    mutateChatThreads((all) => {
      const mine = (all[threadId] ??= []);
      const ids = new Set(mine.map((chat) => chat.id));
      for (const chat of all[stepId] ?? []) {
        if (chat.messages.length === 0) continue;   // a chat he opened and never wrote in
        while (ids.has(chat.id)) chat.id = `${chat.id}m`;
        ids.add(chat.id);
        chat.taskId = threadId;
        delete chat.workSeen;
        if (chat.about?.kind === 'work' && !chat.about.step) chat.about = { ...chat.about, step: stepId };
        mine.push(chat);
      }
      delete all[stepId];
    });

    // 3. Its pasted tabs, and what was picked for its chats when the job has nothing picked yet.
    for (const url of readPastedTabs(stepId)) {
      changePastedTabs(threadId, 'add', url);
      changePastedTabs(stepId, 'remove', url);
    }
    const mine = readTaskPicks(threadId), theirs = readTaskPicks(stepId);
    if ((mine.model === null && theirs.model) || (mine.thinking === null && theirs.thinking)) {
      setTaskPicks(threadId, { ...(mine.model === null && theirs.model ? { model: theirs.model } : {}), ...(mine.thinking === null && theirs.thinking ? { thinking: theirs.thinking } : {}) });
    }

    // 4. What OpenClaw was doing on it, what it waits on, and what waits on him.
    mutateTaskWork((file) => {
      const theirRecord = file.records[stepId];
      if (!theirRecord) return;
      const record = file.records[threadId];
      if (!record) {
        // The record keeps its own date, so a "since …" at the end of the party's name would be said twice.
        if (theirRecord.waiting) theirRecord.waiting.on = theirRecord.waiting.on.replace(/[\s,;:]*\(?\bsince\b[^()]*\)?\s*$/i, '').trim() || theirRecord.waiting.on;
        delete theirRecord.fingerprint;
        file.records[threadId] = theirRecord;
      } else {
        const ids = new Set(record.items.map((item) => item.id));
        const waiting = pendingItems(theirRecord).map((item) => (ids.has(item.id) ? { ...item, id: `${item.id}m` } : item));
        record.items = [...record.items, ...waiting];
        if (!record.waiting && theirRecord.waiting) record.waiting = theirRecord.waiting;
        if (waiting.length > 0 && record.status !== 'needs-you' && record.status !== 'working' && record.status !== 'off' && canTransition(record.status, 'needs-you')) {
          setTaskWorkStatus(record, 'needs-you', `took over what waited on him in “${step.text}”`, now);
        }
      }
      delete file.records[stepId];
      delete file.sort[stepId];
      delete file.sortFailures[stepId];
    });
  }
  return plan;
}

/** Every job at the interview stage that is not adopted yet, with what adopting it would move. */
export function adoptable(now = new Date()): AdoptPlan[] {
  const adopted = readThreads();
  return Object.values(readJobApplicationsStore().applications)
    .filter((application) => atThreadStage(application) && !adopted[application.listingId]?.adoptedAt)
    .flatMap((application) => {
      try { return [adoptThread(application.listingId, true, now)]; } catch { return []; }
    });
}

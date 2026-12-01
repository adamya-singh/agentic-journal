import type { ListType, Task } from '@/lib/types';
import { readInterviews } from '@/lib/interviews/store';
import { jobsProcess, type CasebookTasks } from '@/lib/interviews/view';
import { buildThread, jobThreadId, listingIdOf, stepIndex, type JobThreadView, type ThreadWaiting } from '@/lib/interviews/thread';
import { readJobListings } from '../job-store-utils';
import { readJobApplicationsStore } from '../application-store-utils';
import { readExtras } from '../overview/store';
import { gmailLink } from '../assessment-task-utils';
import { readCompletedTaskIndex, readGeneralTasks } from '../../tasks/today/today-store-utils';
import { adoptedListingOf, mutateThreads, readThreads } from './store';

const LISTS: ListType[] = ['have-to-do', 'want-to-do'];

/** Every open task and the finished ones, for the casebook to tie to jobs. A list that will not read is left out. */
export function journalTasks(): CasebookTasks {
  const open = LISTS.flatMap((list) => {
    try { return readGeneralTasks(list).tasks ?? []; } catch { return []; }
  });
  let done = {};
  try { done = readCompletedTaskIndex().tasks ?? {}; } catch { /* no finished tasks shown */ }
  return { open, done };
}

/** The list each open task is on, subtasks included. */
function listTypes(): Record<string, ListType> {
  const out: Record<string, ListType> = {};
  const walk = (tasks: Task[], list: ListType) => tasks.forEach((task) => { out[task.id] = list; if (task.childTasks?.length) walk(task.childTasks, list); });
  for (const list of LISTS) {
    try { walk(readGeneralTasks(list).tasks ?? [], list); } catch { /* that list's steps show without their own Done */ }
  }
  return out;
}

/**
 * A job's thread, by its workspace id ("job-<listingId>"); null when the id is not a job's or the posting is
 * gone. `waiting` is what OpenClaw's work record says the job waits on, which the caller reads.
 */
export function loadThread(id: string, options: { now?: number; waiting?: ThreadWaiting } = {}): JobThreadView | null {
  const listingId = listingIdOf(id);
  if (!listingId) return null;
  const listing = readJobListings().listings.find((one) => one.id === listingId);
  const application = readJobApplicationsStore().applications[listingId];
  if (!listing || !application) return null;
  const index = readInterviews();
  const all = readExtras().milestones[listingId] ?? [];
  const milestones = all.filter((m) => !all.some((n) => n.supersedes === m.id));
  const stored = index.processes.find((p) => p.listingId === listingId);
  const process = jobsProcess(listing, application, milestones, stored, index, options.now ?? Date.now(), journalTasks(), gmailLink);
  const record = readThreads()[listingId];
  const thread = buildThread({ process, application, stored: record, listTypes: listTypes(), ...(options.waiting ? { waiting: options.waiting } : {}) });
  // Keep the step ids beside the thread current, so a step finds its thread without reading the applications.
  const ids = thread.steps.map((step) => step.taskId);
  if (record?.adoptedAt && !ids.every((taskId) => record.steps?.includes(taskId))) {
    mutateThreads((threads) => { const mine = threads[listingId]; if (mine) mine.steps = [...new Set([...(mine.steps ?? []), ...ids])]; });
  }
  return thread;
}

/** The workspace id of the adopted thread a task is a step of; null for every other task. */
export function adoptedThreadOf(taskId: string): string | null {
  const listingId = adoptedListingOf(taskId);
  return listingId ? jobThreadId(listingId) : null;
}

/** Every step task of every job, by task id → listing id: stored ties first, then links in notes. Reads everything. */
export function allSteps(): Map<string, string> {
  const { open, done } = journalTasks();
  const processes = Object.fromEntries(readInterviews().processes.filter((p) => p.listingId).map((p) => [p.id, p.listingId!]));
  return stepIndex(readJobApplicationsStore().applications, [...open, ...Object.values(done)], processes);
}

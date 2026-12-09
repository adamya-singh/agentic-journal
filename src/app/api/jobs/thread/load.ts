import * as fs from 'fs';
import * as path from 'path';
import type { ListType, Task } from '@/lib/types';
import { jobsDataDir, tasksDataDir } from '@/lib/backend-data';
import { interviewsDir } from '@/lib/interviews/store';
import { readInterviews } from '@/lib/interviews/store';
import { jobsProcess, type CasebookTasks } from '@/lib/interviews/view';
import { buildThread, jobThreadId, listingIdOf, stepIndex, type JobThreadView, type ThreadWaiting } from '@/lib/interviews/thread';
import { readJobListings } from '../job-store-utils';
import { readJobApplicationsStore } from '../application-store-utils';
import { readExtras } from '../overview/store';
import { gmailLink } from '../assessment-task-utils';
import { readCompletedTaskIndex, readGeneralTasks } from '../../tasks/today/today-store-utils';
import { adoptedListingOf, mutateThreads, readThreads, threadsFilePath } from './store';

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

/**
 * The workspace id of the adopted thread an id leads to: the thread a step task belongs to, or the thread itself
 * when given its own id ("job-<listingId>", as its workspace chat posts). Null for every other task.
 */
export function adoptedThreadOf(taskId: string): string | null {
  const threads = readThreads();
  const own = listingIdOf(taskId);
  if (own) return threads[own]?.adoptedAt ? jobThreadId(own) : null;
  const listingId = adoptedListingOf(taskId, threads);
  return listingId ? jobThreadId(listingId) : null;
}

/** Every step task of every job, by task id → listing id: stored ties first, then links in notes. Reads everything. */
export function allSteps(): Map<string, string> {
  const { open, done } = journalTasks();
  const processes = Object.fromEntries(readInterviews().processes.filter((p) => p.listingId).map((p) => [p.id, p.listingId!]));
  return stepIndex(readJobApplicationsStore().applications, [...open, ...Object.values(done)], processes);
}

// A thread is read from eight files, one of them large. The workspace asks for it on every request it serves, so
// the last one read is kept for as long as none of those files has changed.
const sources = () => [
  ...['applications.json', 'listings.json', 'overview-metadata.json'].map((name) => path.join(jobsDataDir(), name)),
  threadsFilePath(),
  path.join(interviewsDir(), 'index.json'),
  ...['have-to-do.json', 'want-to-do.json', 'completed-index.json'].map((name) => path.join(tasksDataDir(), name)),
];
const stamp = () => sources().map((file) => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } }).join(':');
const kept = new Map<string, { stamp: string; thread: JobThreadView | null }>();

/** loadThread, without reading anything again while the job's files are as they were. Round states are as of that read. */
export function cachedThread(id: string): JobThreadView | null {
  const now = stamp();
  const hit = kept.get(id);
  if (hit && hit.stamp === now) return hit.thread;
  const thread = loadThread(id);
  // Reading may have brought the thread's step ids up to date, which changes its own file.
  kept.set(id, { stamp: stamp(), thread });
  if (kept.size > 40) kept.delete(kept.keys().next().value!);
  return thread;
}

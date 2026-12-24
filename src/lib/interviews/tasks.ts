import type { JobApplicationRecord } from '@/lib/types';
import { withoutEmailText } from '@/lib/employer-email-notes';
import { taskLink } from '@/lib/task-link';
import type { ProcessTask } from './types';

// Pure: which Journal tasks belong to one job. Three ways a task is tied to it, strongest first:
// the Journal made it for this application (its id is stored on the application), its notes link to
// this application or its Interviews page, or its text names the company and reads like job work.

/** A task as the lists and the completed index hold it; only what this needs. */
export interface TaskLike {
  id: string;
  text: string;
  notesMarkdown?: string;
  dueDate?: string;
  dueTimeStart?: string;
  dueTimeEnd?: string;
  completed?: boolean;
  completedAt?: string;
}

/** Words that make a task naming a company a task about the job there, not about its products. */
const JOB_WORK = /\b(oa|assessment|interview|intro chat|chat|call|recruiter|application|apply|applied|offer|follow[- ]?up|onsite|on-site|screen|take-?home|hiring|referral|reply|prep|role|position|engineer|intern(ship)?)\b/i;
/** Done tasks shown per job, so an old season's errands do not bury the open ones. */
const DONE_LIMIT = 6;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function namesCompany(text: string, company: string): boolean {
  const name = company.trim();
  if (name.length < 3) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, 'iu').test(text) && JOB_WORK.test(text);
}

/** The applications and Interviews pages a task's notes link to. A link inside an employer's email ties nothing. */
export function linkedJobs(notes: string | undefined): string[] {
  if (!notes) return [];
  return [...withoutEmailText(notes).matchAll(/[?&](?:application|process)=([^)\s>&#"']+)/g)].map((m) => {
    try { return decodeURIComponent(m[1]); } catch { return m[1]; }
  });
}
/** Whether a task's notes link to this job: its application, or its Interviews page by either of its names. */
export const linksToJob = (notes: string | undefined, listingId: string | undefined, processKey: string): boolean =>
  linkedJobs(notes).some((id) => (!!listingId && (id === listingId || id === `listing:${listingId}`)) || id === processKey);
const DAY = 864e5;
/** A finished task that only names the company counts when it was done while this job was live, a month's slack each side. */
const NAME_SLACK = 30 * DAY;

const dueTime = (task: TaskLike) =>
  task.dueTimeStart ? `${task.dueTimeStart}${task.dueTimeEnd && task.dueTimeEnd !== task.dueTimeStart ? `–${task.dueTimeEnd}` : ''}` : undefined;

function view(task: TaskLike, done: boolean, via: ProcessTask['via']): ProcessTask {
  const time = dueTime(task);
  return {
    id: task.id, text: task.text, done, via,
    ...(task.dueDate ? { dueDate: task.dueDate } : {}),
    ...(time ? { dueTime: time } : {}),
    ...(done && task.completedAt ? { completedAt: task.completedAt } : {}),
    // A finished task has left the lists, and its workspace with it.
    ...(done ? {} : { href: taskLink(task.id) }),
  };
}

/**
 * The tasks for one job: open ones first (soonest due first, undated last), then the latest done ones.
 * `open` is every task on the lists; `done` is the completed index by task id.
 */
export function relatedTasks(input: {
  company: string;
  listingId?: string;
  processKey: string;
  application?: Pick<JobApplicationRecord, 'assessmentTask' | 'interviewTask' | 'stepTasks'>;
  /** When the job began (applied) and, once it is over, when it ended: the span a finished name match must fall in. */
  from?: string;
  until?: string;
  now?: number;
  open: TaskLike[];
  done: Record<string, TaskLike>;
}): ProcessTask[] {
  const { company, listingId, processKey, application, open, done } = input;
  const made = new Map<string, ProcessTask['via']>();
  // An earlier round's task is no longer the application's current one, but it was still made for this job.
  for (const step of application?.stepTasks ?? []) made.set(step.taskId, step.kind === 'other' ? 'link' : step.kind);
  if (application?.assessmentTask) made.set(application.assessmentTask.taskId, 'assessment');
  if (application?.interviewTask) made.set(application.interviewTask.taskId, 'interview');
  const from = Date.parse(input.from ?? ''), until = Date.parse(input.until ?? '');
  const inSpan = (task: TaskLike) => {
    const at = Date.parse(task.completedAt ?? '');
    if (!Number.isFinite(at)) return false;
    return (!Number.isFinite(from) || at >= from - NAME_SLACK) && (!Number.isFinite(until) || at <= until + NAME_SLACK);
  };
  const tie = (task: TaskLike, finished: boolean): ProcessTask['via'] | undefined => {
    const stored = made.get(task.id);
    if (stored) return stored;
    const links = linkedJobs(task.notesMarkdown);
    if (linksToJob(task.notesMarkdown, listingId, processKey)) return 'link';
    // A task that links to another posting is that posting's, even at the same company.
    if (links.length || !namesCompany(task.text, company)) return undefined;
    // An open task that names the company is about a job still going, not one that ended months ago.
    if (!finished) return !Number.isFinite(until) || (input.now ?? Date.now()) <= until + NAME_SLACK ? 'name' : undefined;
    return inSpan(task) ? 'name' : undefined;
  };

  const out: ProcessTask[] = [];
  const seen = new Set<string>();
  for (const task of open) {
    if (task.completed || seen.has(task.id)) continue;
    const via = tie(task, false);
    if (!via) continue;
    seen.add(task.id);
    out.push(view(task, false, via));
  }
  const finished: ProcessTask[] = [];
  for (const task of Object.values(done)) {
    if (seen.has(task.id)) continue;
    const via = tie(task, true);
    if (via) finished.push(view(task, true, via));
  }
  const far = '9999';
  out.sort((a, b) => `${a.dueDate ?? far}${a.dueTime ?? ''}`.localeCompare(`${b.dueDate ?? far}${b.dueTime ?? ''}`));
  finished.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  return [...out, ...finished.slice(0, DONE_LIMIT)];
}

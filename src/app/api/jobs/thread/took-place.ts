import { jobThreadId, storedSteps } from '@/lib/interviews/thread';
import { writtenAfter } from '@/lib/interviews/round-state';
import { readInterviews } from '@/lib/interviews/store';
import type { NoteKind } from '@/lib/interviews/types';
import { leaseLive, pendingItems } from '@/lib/task-work';
import type { Task } from '@/lib/types';
import { openTaskRefs } from '../../tasks/brief/build';
import { readLateRecords } from '../../tasks/late-check/store';
import { readLetGo } from '../../tasks/let-go/let-go-store';
import { bookedTime, dayAndTime, newYorkDayTime } from '../../tasks/steps/time';
import { readCompletedTaskIndex } from '../../tasks/today/today-store-utils';
import { proposeStepDone, settleStepQuestions } from '../../tasks/work/actions';
import { readTaskWorkFile } from '../../tasks/work/store';
import { readJobApplicationsStore } from '../application-store-utils';
import { liveJobRefs } from './brief';
import { finishedSince } from './finished';
import { isMeetingStep, jobsOfSteps } from './held';
import { cachedThread } from './load';
import { adoptedListingOf } from './store';

// A meeting's time passed and its step is still open: Adamya is asked whether it took place, with what the Journal has
// from it, never while it is still on. The five-minute pass asks half an hour after its end, and a note saved once it is
// over asks at once (interviews/note-step.ts). It is the question a chat's "happened" raises (happened.ts), one per
// step, and a meeting he was ever asked about is not asked about again unless it moved to a later time.

/** A meeting may run over, and OpenClaw may be saving its transcript. */
const ASK_AFTER_MS = 30 * 60_000;
const ASK = 'Did this take place?';
const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);

const KIND: Partial<Record<NoteKind, string>> = { transcript: 'a transcript', 'post-mortem': 'a post-mortem', file: 'a file' };
/** What the casebook has from a meeting: "A transcript and notes were saved." */
function saved(listingId: string, task: Task, began: Date): string {
  const roundId = cachedThread(jobThreadId(listingId))?.steps.find((step) => step.taskId === task.id)?.roundId;
  const notes = (readInterviews().processes.find((process) => process.listingId === listingId)?.notes ?? [])
    .filter((note) => (note.round === roundId || note.round === 'after') && writtenAfter(note, began.toISOString()));
  const kinds = [...new Set(notes.map((note) => KIND[note.kind] ?? 'notes'))];
  if (!kinds.length) return 'Nothing was saved from it.';
  const list = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)}` : kinds[0];
  return `${list[0].toUpperCase()}${list.slice(1)} ${kinds.length > 1 || list === 'notes' ? 'were' : 'was'} saved.`;
}

export type AskedAnswer = 'asked' | 'asked before' | 'not over' | 'not asked';

/**
 * Asks him whether a meeting step took place. 'asked': the question is open now. 'asked before': he was asked about
 * this meeting, by any door, and has answered. 'not over': its booked time still runs, so the pass asks after it.
 * 'not asked': the job is over, not one of its own thread, or taken back.
 */
export function askTookPlace(listingId: string, task: Task, now = new Date()): AskedAnswer {
  const threadId = jobThreadId(listingId);
  const booked = bookedTime(task);
  if (booked && now < booked.end) return 'not over';
  if (!booked || !liveJobRefs().some((ref) => ref.task.id === threadId)) return 'not asked';
  const record = readTaskWorkFile().records[threadId];
  if (record?.status === 'off') return 'not asked';
  const open = pendingItems(record).find((item) => item.step?.taskId === task.id);
  // A question a chat asked says more (its own time, what comes next), so it is left as it is.
  if (open && !open.text.startsWith(ASK)) return 'asked';
  const end = booked.end.toISOString();
  const before = record?.stepsAsked?.[task.id];
  if (!open && before && before >= end) return 'asked before';
  // A check on the task as overdue asks the same thing.
  const check = readLateRecords(now).filter((one) => one.taskId === task.id && one.createdAt >= end && (one.status === 'thinking' || one.proposal)).at(-1);
  if (!open && check) return check.status === 'thinking' || check.status === 'proposed' ? 'asked' : 'asked before';
  const at = newYorkDayTime(end)!;
  const until = task.dueTimeStart ? `was booked until ${dayAndTime({ dueDate: at.day, dueTimeStart: at.time })}` : `was booked for ${dayAndTime({ dueDate: task.dueDate! })}`;
  // What was saved comes first: a card and the day's message cut the end off.
  const text = `${ASK} ${saved(listingId, task, booked.start)} “${clip(task.text, 90)}” ${until}.`;
  if (open?.text === text) return 'asked';
  return proposeStepDone(threadId, { taskId: task.id, text, completedAt: end, booked: end }, now, true) ? 'asked' : 'not asked';
}

/**
 * The open meeting steps of jobs, with the job each is a step of. A meeting can be written down twice, by an email and by
 * a chat: the one the application stores stands for both, and the other is not asked about, also once that one is done.
 */
function openMeetings(): { listingId: string; task: Task }[] {
  // Reading the jobs brings the steps their threads keep up to date: a chat's task joins by the link in its notes.
  liveJobRefs();
  const open = new Map(openTaskRefs().map((ref) => [ref.task.id, ref.task]));
  const done = readCompletedTaskIndex().tasks;
  const { applications } = readJobApplicationsStore();
  const meetings = [...jobsOfSteps(applications)].flatMap(([taskId, listingIds]) => {
    const task = open.get(taskId) ?? done[taskId];
    if (!task || !listingIds.some((id) => isMeetingStep(applications[id], task))) return [];
    const listingId = adoptedListingOf(taskId) ?? listingIds[0];
    const stored = listingIds.some((id) => applications[id] && storedSteps(applications[id]).some((step) => step.taskId === taskId));
    return [{ listingId, task, stored, when: `${listingId} ${task.dueDate} ${task.dueTimeStart}` }];
  });
  return meetings.filter((one, i) => open.has(one.task.id)
    && (one.stored || !meetings.some((other, j) => j !== i && other.when === one.when && (other.stored || !open.has(other.task.id) || j < i))));
}

/** A job's meeting steps that began and are still open, the latest last. */
export const begunMeetings = (listingId: string, now = new Date()): Task[] => openMeetings()
  .filter((one) => one.listingId === listingId && bookedTime(one.task) && bookedTime(one.task)!.start <= now)
  .map((one) => one.task)
  .sort((a, b) => bookedTime(a)!.start.getTime() - bookedTime(b)!.start.getTime());

/** Questions that nothing is left to answer for: the step was finished or let go, or its meeting is at a later time now. */
function settleStale(now: Date): void {
  const asking = Object.entries(readTaskWorkFile().records)
    .flatMap(([recordId, record]) => pendingItems(record).flatMap((item) => (item.step ? [{ recordId, taskId: item.step.taskId, before: record.stepsAsked?.[item.step.taskId] }] : [])));
  if (!asking.length) return;
  const open = new Map(openTaskRefs().map((ref) => [ref.task.id, ref.task]));
  const done = readCompletedTaskIndex().tasks;
  const letGo = new Set(readLetGo().records.map((one) => one.id));
  for (const { recordId, taskId, before } of asking) {
    const task = open.get(taskId);
    const booked = task && bookedTime(task);
    if (!task && done[taskId]) settleStepQuestions(recordId, taskId, 'the step is done', now);
    else if (!task && letGo.has(taskId)) settleStepQuestions(recordId, taskId, 'the step was let go', now);
    else if (booked && before && booked.start > now && booked.end.toISOString() > before) settleStepQuestions(recordId, taskId, 'the meeting moved to a later time', now);
  }
}

/**
 * The pass over meetings whose time is over. Only those that ended after the pass first ran, so its first run asks
 * nothing. A job a run is working on is left for the next pass: the run may be finishing the step.
 */
export function askPassedMeetings(now = new Date()): void {
  settleStale(now);
  const since = finishedSince();
  if (!since) return;
  for (const { listingId, task } of openMeetings()) {
    const end = bookedTime(task)?.end;
    if (!end || end.toISOString() <= since || now.getTime() - end.getTime() < ASK_AFTER_MS) continue;
    if (leaseLive(readTaskWorkFile().records[jobThreadId(listingId)], now)) continue;
    askTookPlace(listingId, task, now);
  }
}

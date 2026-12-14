import { randomUUID } from 'crypto';
import type { JobApplicationRecord, JobEmployerUpdate, JobStepTask, ListType, Task } from '@/lib/types';
import { jobThreadId, listingIdOf, stepKindOf, storedSteps, type AdvanceBy, type JobNextStep } from '@/lib/interviews/thread';
import { validateDueTimeRange } from '@/lib/due-time';
import { readJobListings } from '../job-store-utils';
import { mutateJobApplicationsStore } from '../application-store-utils';
import { mergeNotes } from '../assessment-task-utils';
import {
  buildInterviewNotes, emailBookedTime, ensureInterviewTask, heldBefore, interviewRoundOf, joinThread, meetingText,
  openInterviewTask, type InterviewListing,
} from '../interview-task-utils';
import { openTaskRefs } from '../../tasks/brief/build';
import { readCompletedTaskIndex, readGeneralTasks, writeGeneralTasks } from '../../tasks/today/today-store-utils';
import { handleDueDateSetup } from '../../tasks/due-date-utils';
import { addTaskToCurrent, ensureCurrentSystemThroughToday, refreshActiveDailySnapshots } from '../../tasks/current/current-store-utils';
import { applyDoneAt, undoDoneAt, type DoneReceipt } from '../../tasks/done-at/apply';
import type { OpenSubtask } from '../../tasks/today/completion-utils';
import { removeTask } from '../../tasks/remove/remove';
import { settleStepQuestions } from '../../tasks/work/actions';
import {
  dayAndTime, isMeetingStep, newYorkInstant, openStep, recordInterviewCompleted, recordInterviewScheduled, stepEndedAt,
  withdrawInterviewScheduled,
} from './happened';
import { mutateThreads, readThreads, type ThreadAdvanceRecord } from './store';

// A job moves from one step to the next in one go: the step that is finished is completed at the time it ended, and
// the next dated step is made as a real task with its own date and time. OpenClaw does it when it can show proof
// (POST /api/tasks/progress with stepDone), an employer's email does it when it states the booked time, and his yes
// does it when OpenClaw only said the step took place. "Interview completed" is recorded only when the finished
// step was the meeting itself: booking a time is not holding the interview.

const LIST: ListType = 'have-to-do';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const NEXT_SHAPE = '"nextStep": { "text": "<the next step, e.g. Attend Oracle pre-screen>", "dueDate": "YYYY-MM-DD", "dueTimeStart": "HH:MM", "dueTimeEnd": "HH:MM" } (New York time; the times are optional)';

export interface AdvanceInput {
  listingId: string;
  /** The finished step. `at`: when it ended (ISO); `proof`: one line saying what shows it. */
  done: { taskId: string; at?: string; proof: string; gmailMessageId?: string };
  next?: JobNextStep;
  by: AdvanceBy;
}

export type AdvanceResult =
  | { ok: true; doneTaskId: string; nextTaskId?: string; receipt?: DoneReceipt; unchanged?: true }
  | { ok: false; error: string; status: number; openSubtasks?: OpenSubtask[] };

const fail = (error: string, status = 400, openSubtasks?: OpenSubtask[]): AdvanceResult =>
  ({ ok: false, error, status, ...(openSubtasks ? { openSubtasks } : {}) });
const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);
const sameTime = (a: Pick<JobNextStep, 'dueDate' | 'dueTimeStart'> | undefined, b: Pick<JobNextStep, 'dueDate' | 'dueTimeStart'>) =>
  !!a && a.dueDate === b.dueDate && (a.dueTimeStart ?? '') === (b.dueTimeStart ?? '');

/** The next step as sent, or what is wrong with it. */
function checkNext(next: JobNextStep): string | null {
  const why = !next.text?.trim() ? 'It needs its text.'
    : !DAY.test(next.dueDate) || !Number.isFinite(Date.parse(`${next.dueDate}T12:00:00Z`)) ? `"${next.dueDate}" is not a day.`
      : (() => { const range = validateDueTimeRange(next.dueTimeStart, next.dueTimeEnd); return range.valid ? null : `${range.error}.`; })();
  return why ? `Send ${NEXT_SHAPE}. ${why}` : null;
}

/** The steps of a job, open and done: the ties stored on its application and the ids its thread keeps. */
function stepIds(listingId: string, application: JobApplicationRecord): Set<string> {
  return new Set([...storedSteps(application).map((step) => step.taskId), ...(readThreads()[listingId]?.steps ?? [])]);
}

/** OpenClaw's work on the job is kept under the thread once adopted, else under the step itself. */
const workRecordId = (listingId: string, stepId: string) => (readThreads()[listingId]?.adoptedAt ? jobThreadId(listingId) : stepId);

const WHY: Record<AdvanceBy, (proof: string) => string> = {
  openclaw: (proof) => `OpenClaw showed the step is finished: ${clip(proof, 120)}`,
  email: (proof) => `the employer’s email shows the step is finished: ${clip(proof, 120)}`,
  adamya: () => 'Adamya confirmed the step took place',
};

/**
 * The move itself, on an application already held for writing (inside mutateJobApplicationsStore, as the email
 * route holds it). `answering`: the question item he is answering now, which his answer settles itself.
 */
export function advanceOn(
  application: JobApplicationRecord,
  listing: InterviewListing,
  input: AdvanceInput,
  now = new Date(),
  opts: { answering?: string } = {},
): AdvanceResult {
  const { listingId, done, next } = input;
  const proof = done.proof.trim();
  if (!proof) return fail('Say what shows the step is finished ("proof": the confirmation email’s subject, a confirmation page). Without proof, send "happened" instead and Adamya is asked.');
  if (next) {
    const wrong = checkNext(next);
    if (wrong) return fail(wrong);
  }
  const steps = stepIds(listingId, application);
  const open = openStep(done.taskId);
  const finished = readCompletedTaskIndex().tasks[done.taskId];
  if (!steps.has(done.taskId) || (!open && !finished)) {
    const list = openTaskRefs().filter((ref) => steps.has(ref.task.id)).map((ref) => `${ref.task.id} (${clip(ref.task.text, 60)})`).join('; ') || 'none';
    return fail(`${done.taskId} is not a step of this job. Name the finished step by its task id. Open steps of this job: ${list}.`, 404);
  }
  const last = readThreads()[listingId]?.lastAdvance;

  // Said again: the same move changes nothing, and a second "next" task is never made.
  if (last && next && last.nextTaskId === done.taskId && sameTime(last.next, next)) {
    return { ok: true, doneTaskId: last.doneTaskId, nextTaskId: last.nextTaskId, ...(last.receipt ? { receipt: last.receipt } : {}), unchanged: true };
  }
  if (last && last.doneTaskId === done.taskId && !open) {
    if (!next || sameTime(last.next, next)) {
      return { ok: true, doneTaskId: done.taskId, ...(last.nextTaskId ? { nextTaskId: last.nextTaskId } : {}), ...(last.receipt ? { receipt: last.receipt } : {}), unchanged: true };
    }
    // The same move with a new time for its next step: that step moves.
    if (last.nextTaskId && openStep(last.nextTaskId)) {
      const moved = moveOn(application, listing, { taskId: last.nextTaskId, dueDate: next.dueDate, dueTimeStart: next.dueTimeStart, dueTimeEnd: next.dueTimeEnd }, now);
      return moved.ok ? { ok: true, doneTaskId: done.taskId, nextTaskId: last.nextTaskId, ...(last.receipt ? { receipt: last.receipt } : {}) } : moved;
    }
  }

  // A meeting cannot be over before it starts (he can still say so himself).
  if (open && input.by !== 'adamya' && open.task.dueDate && open.task.dueTimeStart
    && newYorkInstant(open.task.dueDate, open.task.dueTimeStart).getTime() > now.getTime()) {
    return fail(`“${clip(open.task.text, 80)}” is booked for ${dayAndTime(open.task as JobNextStep)}, which has not come yet, so it cannot be finished. Send "stepDone" for it once it has taken place; if its time changed, tell Adamya.`, 409);
  }

  // 1. The finished step, at the time it ended. Nothing has changed yet when it cannot be completed.
  const doneKind = storedSteps(application).find((step) => step.taskId === done.taskId)?.kind ?? stepKindOf((open?.task ?? finished)?.text ?? '');
  const doneText = (open?.task ?? finished)?.text ?? '';
  let receipt: DoneReceipt | undefined;
  let doneAt = finished?.completedAt ?? now.toISOString();
  if (open) {
    const result = applyDoneAt({ taskId: open.task.id, listType: open.listType, completedAt: stepEndedAt(open.task, done.at, now) });
    if (result.status === 'blocked') return fail('That step has open subtasks: finish or remove them first, then send this again.', 409, result.openSubtasks);
    if (result.status !== 'done') return fail('That step could not be completed (it was just done or removed). Read the job again and send what is still open.', 409);
    receipt = result.receipt;
    doneAt = receipt.completedAt;
    // Only the meeting itself being over is the round held.
    if (isMeetingStep(application, open.task)) recordInterviewCompleted(listingId, open.task.id, receipt.completedAt);
  }

  // 2. The next step, as a real task, unless one of the job's open steps already is it (same day and time).
  const before = { ...(application.interviewTask ? { interviewTask: { ...application.interviewTask } } : {}) };
  let nextTaskId: string | undefined;
  let scheduledMilestoneId: string | undefined;
  if (next) {
    const kind: JobStepTask['kind'] = next.kind ?? (doneKind === 'interview' ? 'interview' : 'other');
    const same = openTaskRefs().find((ref) => steps.has(ref.task.id) && ref.task.id !== done.taskId && sameTime({ dueDate: ref.task.dueDate ?? '', dueTimeStart: ref.task.dueTimeStart }, next));
    if (same) nextTaskId = same.task.id;
    else {
      const made = makeNextStep(application, listing, { ...next, kind }, {
        // A booking step's meeting is the same round: it keeps the invite that ties it there.
        sameRound: doneKind === 'interview' && kind === 'interview' && !isMeetingStep(application, { id: done.taskId, text: doneText, dueTimeStart: (open?.task ?? finished)?.dueTimeStart }),
        gmailMessageId: done.gmailMessageId,
      }, now);
      nextTaskId = made.taskId;
      scheduledMilestoneId = made.scheduledMilestoneId;
    }
  }

  // 3. What the thread keeps of the move, so the workspace shows it and can take it back.
  const record: ThreadAdvanceRecord = {
    at: now.toISOString(), by: input.by, proof: clip(proof, 300), doneTaskId: done.taskId, doneText, doneAt,
    ...(nextTaskId && next ? { nextTaskId, nextText: next.text.trim(), nextDueDate: next.dueDate, next } : {}),
    ...(receipt ? { receipt } : last?.doneTaskId === done.taskId && last.receipt ? { receipt: last.receipt } : {}),
    before: last?.doneTaskId === done.taskId ? last.before : before,
    ...(scheduledMilestoneId ? { scheduledMilestoneId } : {}),
  };
  mutateThreads((threads) => {
    const thread = (threads[listingId] ??= {});
    if (thread.adoptedAt && nextTaskId) thread.steps = [...new Set([...(thread.steps ?? []), done.taskId, nextTaskId])];
    thread.lastAdvance = record;
  });

  // 4. A "did it take place?" question about the finished step is answered by the move.
  try {
    settleStepQuestions(workRecordId(listingId, done.taskId), done.taskId, WHY[input.by](proof), now, opts.answering);
  } catch (error) {
    console.error('Job thread: the step question could not be settled:', error);
  }
  return { ok: true, doneTaskId: done.taskId, ...(nextTaskId ? { nextTaskId } : {}), ...(receipt ? { receipt } : {}) };
}

/**
 * Makes the next step the way an invite's task is made (ensureInterviewTask): a have-to-do task at the top of
 * Current with its day and time, tied to the application and the thread. An interview step becomes the one later
 * emails refresh, and its time goes on the Jobs overview as "interview scheduled".
 */
function makeNextStep(
  application: JobApplicationRecord,
  listing: InterviewListing,
  next: JobNextStep & { kind: JobStepTask['kind'] },
  tie: { sameRound: boolean; gmailMessageId?: string },
  now: Date,
): { taskId: string; scheduledMilestoneId?: string } {
  ensureCurrentSystemThroughToday();
  const at = now.toISOString();
  const taskId = randomUUID();
  const earlier = storedSteps(application);
  const gmailMessageId = tie.sameRound ? application.interviewTask?.gmailMessageId ?? tie.gmailMessageId : undefined;
  const meeting = next.kind === 'interview' && !!next.dueTimeStart;
  application.stepTasks = [...earlier, { taskId, kind: next.kind, createdAt: at, ...(gmailMessageId ? { gmailMessageId } : {}), ...(meeting ? { meeting: true } : {}) }];
  // The interview step later emails refresh (and whose held time starts the next round) is this one now.
  if (next.kind === 'interview') application.interviewTask = { taskId, createdAt: at, ...(gmailMessageId ? { gmailMessageId } : {}) };
  const general = readGeneralTasks(LIST);
  const task: Task = {
    id: taskId,
    text: clip(next.text.trim(), 200),
    notesMarkdown: buildInterviewNotes(listing, application, next),
    dueDate: next.dueDate,
    ...(next.dueTimeStart ? { dueTimeStart: next.dueTimeStart } : {}),
    ...(next.dueTimeStart && next.dueTimeEnd ? { dueTimeEnd: next.dueTimeEnd } : {}),
  };
  joinThread(application.listingId, taskId, earlier.map((step) => step.taskId), general.tasks, at);
  general.tasks.push(task);
  writeGeneralTasks(general, LIST);
  handleDueDateSetup(task.dueDate!, LIST, task);
  addTaskToCurrent(LIST, taskId, 0);
  refreshActiveDailySnapshots();
  const scheduledMilestoneId = meeting
    ? recordInterviewScheduled(application.listingId, taskId, newYorkInstant(next.dueDate, next.dueTimeStart!), now, interviewRoundOf(application) ?? '')
    : undefined;
  return { taskId, ...(scheduledMilestoneId ? { scheduledMilestoneId } : {}) };
}

/** Advances a job's thread: holds the application for writing, then advanceOn. Never throws for a refusal. */
export async function advanceThread(input: AdvanceInput, now = new Date(), opts: { answering?: string } = {}): Promise<AdvanceResult> {
  const listing = readJobListings().listings.find((one) => one.id === input.listingId);
  if (!listing) return fail('No job has that listing id.', 404);
  return mutateJobApplicationsStore((store) => {
    const application = store.applications[input.listingId];
    return application ? advanceOn(application, listing, input, now, opts) : fail('That job has no application.', 404);
  });
}

// ───────────── a new time ─────────────

export interface StepTime { taskId: string; dueDate: string; dueTimeStart?: string; dueTimeEnd?: string }
export type MoveResult = { ok: true; taskId: string } | { ok: false; error: string; status: number };

/**
 * An open step gets a new day or time (a reschedule): the task moves with the due-date bookkeeping an edit by hand
 * gets, a meeting's notes say the new time, and its "interview scheduled" milestone is superseded by the new one.
 */
export function moveOn(application: JobApplicationRecord, listing: InterviewListing, time: StepTime, now = new Date()): MoveResult {
  const wrong = checkNext({ text: 'step', dueDate: time.dueDate, dueTimeStart: time.dueTimeStart, dueTimeEnd: time.dueTimeEnd });
  if (wrong) return { ok: false, error: wrong.replace(NEXT_SHAPE, '{ "taskId", "dueDate": "YYYY-MM-DD", "dueTimeStart": "HH:MM", "dueTimeEnd": "HH:MM" }'), status: 400 };
  const ref = openStep(time.taskId);
  if (!ref || !stepIds(application.listingId, application).has(time.taskId)) return { ok: false, error: `${time.taskId} is not an open step of this job.`, status: 404 };
  const data = readGeneralTasks(ref.listType);
  const task = data.tasks.find((one) => one.id === time.taskId);
  if (!task) return { ok: false, error: `${time.taskId} is not an open step of this job.`, status: 404 };
  const previous = { ...task };
  task.dueDate = time.dueDate;
  if (time.dueTimeStart) task.dueTimeStart = time.dueTimeStart; else delete task.dueTimeStart;
  if (time.dueTimeStart && time.dueTimeEnd) task.dueTimeEnd = time.dueTimeEnd; else delete task.dueTimeEnd;
  const kind = storedSteps(application).find((step) => step.taskId === task.id)?.kind ?? stepKindOf(task.text);
  const meeting = kind === 'interview' && !!task.dueTimeStart;
  if (meeting) {
    application.stepTasks = storedSteps(application).map((step) => (step.taskId === task.id ? { ...step, meeting: true } : step));
  }
  if (application.interviewTask?.taskId === task.id && isMeetingStep(application, task)) {
    task.notesMarkdown = mergeNotes(buildInterviewNotes(listing, application, { kind, dueDate: task.dueDate, dueTimeStart: task.dueTimeStart, dueTimeEnd: task.dueTimeEnd }), task.notesMarkdown);
  }
  writeGeneralTasks(data, ref.listType);
  handleDueDateSetup(task.dueDate, ref.listType, task, previous);
  refreshActiveDailySnapshots();
  if (meeting) recordInterviewScheduled(application.listingId, task.id, newYorkInstant(task.dueDate, task.dueTimeStart!), now, interviewRoundOf(application) ?? '');
  // The last move made this step: what it says of the step's time follows it.
  mutateThreads((threads) => {
    const last = threads[application.listingId]?.lastAdvance;
    if (last?.nextTaskId !== task.id || !last.next) return;
    last.next = { ...last.next, dueDate: time.dueDate, dueTimeStart: task.dueTimeStart, dueTimeEnd: task.dueTimeEnd };
    if (!task.dueTimeStart) delete last.next.dueTimeStart;
    if (!task.dueTimeEnd) delete last.next.dueTimeEnd;
    last.nextDueDate = time.dueDate;
  });
  return { ok: true, taskId: task.id };
}

/** moveOn, holding the application for writing. */
export async function moveStep(listingId: string, time: StepTime, now = new Date()): Promise<MoveResult> {
  const listing = readJobListings().listings.find((one) => one.id === listingId);
  if (!listing) return { ok: false, error: 'No job has that listing id.', status: 404 };
  return mutateJobApplicationsStore((store) => {
    const application = store.applications[listingId];
    return application ? moveOn(application, listing, time, now) : { ok: false, error: 'That job has no application.', status: 404 };
  });
}

// ───────────── undo ─────────────

export type UndoAdvanceResult =
  | { ok: true; reopenedTaskId?: string; removedTaskId?: string }
  | { ok: false; error: string; status: number };

/**
 * Takes the last move back: the finished step is open again (the done-at undo), the step it made is removed while
 * it is still open, the application points where it did, and the "scheduled" milestone goes. Refused once the next
 * step is done: that is undone first.
 */
export async function undoAdvance(listingId: string): Promise<UndoAdvanceResult> {
  const last = readThreads()[listingId]?.lastAdvance;
  if (!last) return { ok: false, error: 'This job has no move to take back.', status: 404 };
  if (last.nextTaskId && readCompletedTaskIndex().tasks[last.nextTaskId]) {
    return { ok: false, error: `The next step, “${clip(last.nextText ?? '', 80)}”, is already done: reopen it first.`, status: 409 };
  }
  return mutateJobApplicationsStore((store) => {
    const application = store.applications[listingId];
    let reopenedTaskId: string | undefined;
    if (last.receipt && undoDoneAt(last.receipt).status === 'undone') reopenedTaskId = last.doneTaskId;
    let removedTaskId: string | undefined;
    if (last.nextTaskId) {
      const nextId = last.nextTaskId;
      const ref = openStep(nextId);
      if (ref && removeTask(nextId, ref.listType, { recursive: true }).removed) removedTaskId = nextId;
      withdrawInterviewScheduled(listingId, nextId);
      if (application) {
        application.stepTasks = (application.stepTasks ?? []).filter((step) => step.taskId !== nextId);
        if (application.interviewTask?.taskId === nextId) {
          if (last.before.interviewTask) application.interviewTask = last.before.interviewTask;
          else delete application.interviewTask;
        }
      }
    }
    mutateThreads((threads) => {
      const thread = threads[listingId];
      if (!thread) return;
      if (removedTaskId) thread.steps = (thread.steps ?? []).filter((id) => id !== removedTaskId);
      delete thread.lastAdvance;
    });
    return { ok: true, ...(reopenedTaskId ? { reopenedTaskId } : {}), ...(removedTaskId ? { removedTaskId } : {}) };
  });
}

// ───────────── the two callers that are not routes of their own ─────────────

/**
 * Which step a progress post names as finished: the one it says, the step it was posted from, or the job's single
 * open step. An error says what to send instead.
 */
export function stepOfPost(asked: string, threadId: string, taskId?: string): { taskId: string } | { error: string } {
  const listingId = listingIdOf(threadId);
  const steps = new Set((listingId && readThreads()[listingId]?.steps) || []);
  const open = openTaskRefs().filter((ref) => steps.has(ref.task.id));
  const wanted = taskId ?? (asked !== threadId ? asked : open.length === 1 ? open[0].task.id : undefined);
  if (wanted && steps.has(wanted)) return { taskId: wanted };
  const list = open.map((one) => `${one.task.id} (${clip(one.task.text, 60)})`).join('; ') || 'none';
  return { error: `Say which step is finished: "stepDone": { "taskId": "<step task id>", "proof": "<what shows it>" }. Open steps of this job: ${list}.` };
}

/**
 * An employer's interview email (the email-updates route, inside its write of the applications). One that states
 * the booked time turns the open booking step into the meeting: the booking step is done when the email came, and
 * "Attend …" is made at that time. A later email with another time moves the meeting. Anything else, and an invite
 * that already carries its time, goes to ensureInterviewTask (which makes the meeting step directly in that case).
 */
export function interviewEmailArrived(
  application: JobApplicationRecord,
  listing: InterviewListing,
  email: Pick<JobEmployerUpdate, 'gmailMessageId' | 'receivedAt' | 'subject' | 'interviewAt' | 'interviewEndsAt'>,
  now: string,
): void {
  const time = emailBookedTime(email);
  const open = time ? openInterviewTask(application, readGeneralTasks(LIST).tasks) : undefined;
  if (time && open && !heldBefore(open, email.receivedAt)) {
    if (!isMeetingStep(application, open)) {
      const result = advanceOn(application, listing, {
        listingId: application.listingId,
        done: { taskId: open.id, at: email.receivedAt, proof: email.subject?.trim() || 'The employer’s email confirmed the time', ...(email.gmailMessageId ? { gmailMessageId: email.gmailMessageId } : {}) },
        next: { text: meetingText(listing, interviewRoundOf(application)), ...time, kind: 'interview' },
        by: 'email',
      }, new Date(now));
      if (!result.ok) console.error(`Interview email: the booked time was not turned into its step: ${result.error}`);
    } else if (open.dueDate !== time.dueDate || open.dueTimeStart !== time.dueTimeStart || (time.dueTimeEnd && open.dueTimeEnd !== time.dueTimeEnd)) {
      const result = moveOn(application, listing, { taskId: open.id, ...time }, new Date(now));
      if (!result.ok) console.error(`Interview email: the meeting was not moved to its new time: ${result.error}`);
    }
  }
  // Refreshes the open step's notes with this email, or makes the step for a new invite.
  ensureInterviewTask(application, listing, email, now);
}

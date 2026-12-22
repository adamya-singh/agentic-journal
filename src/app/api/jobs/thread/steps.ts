import type { JobApplicationRecord, JobStepTask, ListType, Task } from '@/lib/types';
import { jobThreadId, meetsAfterBooking, saysMeeting, stepKindOf, storedSteps, type JobNextStep } from '@/lib/interviews/thread';
import { mergeNotes } from '../assessment-task-utils';
import { buildInterviewNotes, joinThread, stepRoundOf, type InterviewListing } from '../interview-task-utils';
import { readGeneralTasks, writeGeneralTasks } from '../../tasks/today/today-store-utils';
import { handleDueDateSetup } from '../../tasks/due-date-utils';
import { addTaskToCurrent, ensureCurrentSystemThroughToday, refreshActiveDailySnapshots } from '../../tasks/current/current-store-utils';
import { openTaskRefs } from '../../tasks/brief/build';
import { madeAs, openStep, setTaskWhen, type StepMove, type StepNext, type StepOwner } from '../../tasks/steps/finish';
import { newYorkInstant, sameWhen, whenProblem, type StepWhen } from '../../tasks/steps/time';
import type { AdvanceInput } from './advance';
import { isMeetingStep, recordInterviewCompleted, recordInterviewScheduled } from './happened';
import { stepTakesPlace } from './held';
import { mutateThreads, readThreads, type ThreadAdvanceRecord, type ThreadFollows } from './store';

// A job as what a step belongs to (tasks/steps/finish.ts): which tasks are its steps, how its next one is made and
// tied to the application and its round, and the interview records a finished or booked meeting leaves. Everything
// here works on an application its caller already holds for writing, and never asks for that lock itself.

const LIST: ListType = 'have-to-do';
const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);

/** What follows a job's step, as what follows a step of any kind. */
export const asStepNext = (next: JobNextStep | ThreadFollows): StepNext => ('dueDate' in next ? { ...next, kind: 'step' } : next);

/** The dated step a job's move names; undefined when what follows is no step. */
export const datedStep = (next: JobNextStep | ThreadFollows | undefined): JobNextStep | undefined => (next && 'dueDate' in next ? next : undefined);

/** A stored move of a job as a move of any kind. */
export const asMove = ({ next, follows, ...move }: ThreadAdvanceRecord): StepMove => ({ ...move, ...(next ?? follows ? { next: asStepNext((next ?? follows)!) } : {}) });

/** The job a step belongs to, for one move: `input` also says what only a job knows of it (its emails, a later round). */
export function jobOwner(application: JobApplicationRecord, listing: InterviewListing, input: AdvanceInput, now: Date): StepOwner {
  const { listingId, laterRound } = input;
  const last = readThreads()[listingId]?.lastAdvance;
  const before = { ...(application.interviewTask ? { interviewTask: { ...application.interviewTask } } : {}) };
  const ids = stepIds(listingId, application);
  let scheduledMilestoneId: string | undefined;
  return {
    steps: { of: 'this job', ids },
    workId: workRecordId(listingId, input.done.taskId),
    // The job's own record says what it waits on, so its finished step is done all the same.
    waitsOpen: false,
    takesPlace: (step) => stepTakesPlace(application, step),
    ...(last ? { lastMove: asMove(last) } : {}),
    stepFinished(step, completedAt) {
      // Only the meeting itself being over is the round held.
      if (isMeetingStep(application, step)) recordInterviewCompleted(listingId, step.id, completedAt);
    },
    findNext: (next, done) => openTaskRefs().find((ref) => ids.has(ref.task.id) && ref.task.id !== done.id
      && sameWhen({ dueDate: ref.task.dueDate ?? '', dueTimeStart: ref.task.dueTimeStart }, next))?.task.id,
    makeNext(next, done, id) {
      const tieOfDone = storedSteps(application).find((step) => step.taskId === done.id);
      const doneKind = tieOfDone?.kind ?? stepKindOf(done.text);
      // What follows booking a time is the meeting, unless it is something to do about it. After anything else only
      // words that say the meeting itself make it one: a thank-you note after the interview is no interview.
      const booking = doneKind === 'interview' && !done.dueTimeStart && !tieOfDone?.meeting;
      const kind: JobStepTask['kind'] = datedStep(input.next)?.kind
        ?? ((booking ? meetsAfterBooking(next.text) : saysMeeting(next.text)) ? 'interview' : 'other');
      // A booking step's meeting is the same round: it keeps the invite that ties the booking step there. A later
      // round's meeting is tied to the email of that round; any other next step to none.
      const sameRound = !laterRound && booking && kind === 'interview';
      const tie = laterRound
        ? laterRound.gmailMessageId
        : sameRound
          ? tieOfDone?.gmailMessageId
            ?? (application.interviewTask?.taskId === done.id ? application.interviewTask.gmailMessageId : undefined)
            ?? input.done.gmailMessageId
          : undefined;
      const { stepTasks, interviewTask } = application;
      try {
        scheduledMilestoneId = makeNextStep(application, listing, { ...next, kind }, id, tie, now);
      } catch (error) {
        Object.assign(application, { stepTasks, interviewTask });
        throw error;
      }
    },
    moveNext(taskId, when) {
      const before = openStep(taskId)?.task;
      const asMade = !!before && madeAs(before) === last?.made;
      const moved = moveOn(application, listing, { taskId, ...when }, now);
      const task = asMade && moved.ok ? openStep(taskId)?.task : undefined;
      if (task) mutateThreads((threads) => { const move = threads[listingId]?.lastAdvance; if (move) move.made = madeAs(task); });
      return moved;
    },
    keepMove({ next, ...kept }) {
      mutateThreads((threads) => {
        const thread = (threads[listingId] ??= {});
        if (thread.adoptedAt && kept.nextTaskId) thread.steps = [...new Set([...(thread.steps ?? []), kept.doneTaskId, kept.nextTaskId])];
        thread.lastAdvance = {
          ...kept,
          // As it was sent, with the kind of step it is.
          ...(next?.kind === 'step' ? { next: datedStep(input.next) } : next ? { follows: next } : {}),
          before: last?.doneTaskId === kept.doneTaskId ? last.before : before,
          ...(scheduledMilestoneId ? { scheduledMilestoneId } : {}),
          ...(laterRound ? { laterRound: clip(laterRound.name?.trim() || 'the next round', 120) } : {}),
        };
      });
    },
  };
}

/** The steps of a job, open and done: the ties stored on its application and the ids its thread keeps. */
function stepIds(listingId: string, application: JobApplicationRecord): Set<string> {
  return new Set([...storedSteps(application).map((step) => step.taskId), ...(readThreads()[listingId]?.steps ?? [])]);
}

/** OpenClaw's work on the job is kept under the thread once adopted, else under the step itself. */
export const workRecordId = (listingId: string, stepId: string) => (readThreads()[listingId]?.adoptedAt ? jobThreadId(listingId) : stepId);

/**
 * Makes the next step the way an invite's task is made (ensureInterviewTask): a have-to-do task at the top of
 * Current with its day and time, tied to the application and the thread. An interview step becomes the one later
 * emails refresh, and its time goes on the Jobs overview as "interview scheduled": that milestone's id is returned.
 */
function makeNextStep(
  application: JobApplicationRecord,
  listing: InterviewListing,
  next: JobNextStep & { kind: JobStepTask['kind'] },
  taskId: string,
  /** The email of the round the step is for, when it is known. */
  gmailMessageId: string | undefined,
  now: Date,
): string | undefined {
  ensureCurrentSystemThroughToday();
  const at = now.toISOString();
  const earlier = storedSteps(application);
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
  // Named by the emails of its own round only; a step tied to no email has no round name to give.
  return meeting
    ? recordInterviewScheduled(application.listingId, taskId, newYorkInstant(next.dueDate, next.dueTimeStart!), now, stepRoundOf(application, taskId) ?? '')
    : undefined;
}

// ───────────── a new time ─────────────

export type StepTime = StepWhen & { taskId: string };
export type MoveResult = { ok: true; taskId: string } | { ok: false; error: string; status: number };

/**
 * An open step gets a new day or time (a reschedule): the task moves with the due-date bookkeeping an edit by hand
 * gets, a meeting's notes say the new time, and its "interview scheduled" milestone is superseded by the new one.
 */
export function moveOn(application: JobApplicationRecord, listing: InterviewListing, time: StepTime, now = new Date()): MoveResult {
  const wrong = whenProblem(time);
  if (wrong) return { ok: false, error: `Send { "taskId", "dueDate": "YYYY-MM-DD", "dueTimeStart": "HH:MM", "dueTimeEnd": "HH:MM" }. ${wrong}`, status: 400 };
  if (!openStep(time.taskId) || !stepIds(application.listingId, application).has(time.taskId)) return { ok: false, error: `${time.taskId} is not an open step of this job.`, status: 404 };
  let meeting = false;
  const task = setTaskWhen(time.taskId, time, (moved) => {
    const kind = storedSteps(application).find((step) => step.taskId === moved.id)?.kind ?? (saysMeeting(moved.text) ? 'interview' : 'other');
    meeting = kind === 'interview' && !!moved.dueTimeStart;
    if (meeting) {
      application.stepTasks = storedSteps(application).map((step) => (step.taskId === moved.id ? { ...step, meeting: true } : step));
    }
    if (application.interviewTask?.taskId === moved.id && isMeetingStep(application, moved)) {
      moved.notesMarkdown = mergeNotes(buildInterviewNotes(listing, application, { kind, dueDate: time.dueDate, dueTimeStart: moved.dueTimeStart, dueTimeEnd: moved.dueTimeEnd }), moved.notesMarkdown);
    }
  });
  if (!task) return { ok: false, error: `${time.taskId} is not an open step of this job.`, status: 404 };
  if (meeting) recordInterviewScheduled(application.listingId, task.id, newYorkInstant(time.dueDate, time.dueTimeStart!), now, stepRoundOf(application, task.id) ?? '');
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

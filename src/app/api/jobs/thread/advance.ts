import type { JobApplicationRecord, JobEmployerUpdate, ListType, Task } from '@/lib/types';
import { listingIdOf, storedSteps, type AdvanceBy, type JobNextStep } from '@/lib/interviews/thread';
import { readJobListings } from '../job-store-utils';
import { mutateJobApplicationsStore } from '../application-store-utils';
import {
  emailBookedTime, ensureInterviewTask, heldBefore, interviewRoundOf, meetingText, openInterviewTask,
  otherRoundThan, stepRoundEmails, stepRoundOf, upcoming, type InterviewListing,
} from '../interview-task-utils';
import { namesAnotherRound } from '@/lib/interviews/view';
import { openTaskRefs } from '../../tasks/brief/build';
import { readGeneralTasks } from '../../tasks/today/today-store-utils';
import { finishStep, madeAs, openStep, type FinishOptions, type FinishResult } from '../../tasks/steps/finish';
import { undoMove, undoProblem, type UndoMoveResult } from '../../tasks/steps/undo';
import { isMeetingStep, withdrawInterviewScheduled } from './happened';
import { asMove, asStepNext, jobOwner, moveOn, workRecordId, type MoveResult, type StepTime } from './steps';
import { mutateThreads, readThreads, type ThreadFollows } from './store';

export { moveOn, type MoveResult, type StepTime };

// A job moves from one step to the next in one go: the step that is finished is completed at the time it ended, and
// what follows is set: the next dated step as a real task with its own date and time, or a wait on someone. OpenClaw does it when it can show proof
// (POST /api/tasks/progress with stepDone), an employer's email does it when it states the booked time, and his yes
// does it when OpenClaw only said the step took place. "Interview completed" is recorded only when the finished
// step was the meeting itself: booking a time is not holding the interview.
// The move is the one every kind of step makes (tasks/steps/finish.ts); what is a job's own in it is thread/steps.ts.

const LIST: ListType = 'have-to-do';

export interface AdvanceInput {
  listingId: string;
  /** The finished step. `at`: when it ended (ISO), `from`: when he began it; `proof`: one line saying what shows it. */
  done: { taskId: string; at?: string; from?: string; proof: string; gmailMessageId?: string };
  next?: JobNextStep | ThreadFollows;
  by: AdvanceBy;
  /**
   * The next step is a later round's meeting, told by an employer's email about that round (`gmailMessageId`, its
   * label `name`), not the booking of the finished step's round: the new step is tied to that email, not to the old
   * round's invite, and the move says so.
   */
  laterRound?: { name?: string; gmailMessageId?: string };
}

export type AdvanceResult = FinishResult;

const fail = (error: string, status = 400): AdvanceResult => ({ ok: false, error, status });
const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);
const told = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

/**
 * The move itself, on an application already held for writing (inside mutateJobApplicationsStore, as the email
 * route holds it). `answering`: the question item he is answering now, which his answer settles itself.
 */
export function advanceOn(
  application: JobApplicationRecord,
  listing: InterviewListing,
  input: AdvanceInput,
  now = new Date(),
  opts: FinishOptions = {},
): AdvanceResult {
  const { done, next } = input;
  return finishStep(
    jobOwner(application, listing, input, now),
    { taskId: done.taskId, at: done.at, from: done.from, evidence: done.proof, by: input.by, ...(next ? { next: asStepNext(next) } : {}) },
    now, opts,
  );
}

/** Advances a job's thread: holds the application for writing, then advanceOn. Never throws for a refusal. */
export async function advanceThread(input: AdvanceInput, now = new Date(), opts: FinishOptions = {}): Promise<AdvanceResult> {
  const listing = readJobListings().listings.find((one) => one.id === input.listingId);
  if (!listing) return fail('No job has that listing id.', 404);
  return mutateJobApplicationsStore((store) => {
    const application = store.applications[input.listingId];
    return application ? advanceOn(application, listing, input, now, opts) : fail('That job has no application.', 404);
  });
}

// ───────────── a new time ─────────────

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

/**
 * Takes the last move back: the finished step is open again (the done-at undo), the step it made is removed while
 * it is still open and as it was made, the wait it replaced returns, the application points where it did, and the
 * "scheduled" milestone goes. Refused once the next step is done: that is undone first (undoProblem).
 */
export async function undoAdvance(listingId: string): Promise<UndoMoveResult> {
  const last = readThreads()[listingId]?.lastAdvance;
  if (!last) return { ok: false, error: 'This job has no move to take back.', status: 404 };
  const move = asMove(last);
  const problem = undoProblem(move);
  if (problem) return problem;
  return mutateJobApplicationsStore((store) => {
    const application = store.applications[listingId];
    const undone = undoMove(move, workRecordId(listingId, last.doneTaskId));
    // A step that stood before the move, or was changed since, keeps its ties, as it keeps its task.
    if (last.nextTaskId && last.nextMade !== false && !undone.keptTaskId) {
      const nextId = last.nextTaskId;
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
      if (undone.removedTaskId) thread.steps = (thread.steps ?? []).filter((id) => id !== undone.removedTaskId);
      delete thread.lastAdvance;
    });
    return { ok: true, ...undone };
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
 * An employer's interview email (the email-updates route, inside its write of the applications). A booked time
 * belongs to the open interview step of the same round only (namesAnotherRound: the email's round label against the
 * labels of the emails that step's round has had; no label on either side is the same round, as before), and not when
 * the round of a booking step is known to have been over before this email came (otherRoundThan).
 * - Its round's open booking step: the booking step is done when the email came, and "Attend …" is made at that time.
 * - Its round's meeting, at another time: the meeting moves.
 * - The open step is another round's booking step that is still open (the Journal never saw that round booked: an
 *   employer writing about a later round shows it was): see staleBooking.
 * - The open step is another round's meeting still to come: this round's meeting is made beside it, and nothing moves.
 * Anything else, and an invite that already carries its time, goes to ensureInterviewTask (which makes the meeting
 * step directly in that case, as it does once the open step's meeting is over).
 */
export function interviewEmailArrived(
  application: JobApplicationRecord,
  listing: InterviewListing,
  email: Pick<JobEmployerUpdate, 'gmailMessageId' | 'receivedAt' | 'subject' | 'interviewAt' | 'interviewEndsAt' | 'interviewRound'>,
  now: string,
): void {
  const time = emailBookedTime(email);
  const tasks = time ? readGeneralTasks(LIST).tasks : [];
  // Steps whose round is not over before this email came: the one later emails refresh first, then the job's others.
  const live = (task: Task | undefined): task is Task => !!task && !heldBefore(task, email.receivedAt);
  const pointer = time ? openInterviewTask(application, tasks) : undefined;
  const others = storedSteps(application)
    .filter((step) => step.kind === 'interview' && step.taskId !== pointer?.id)
    .map((step) => tasks.find((task) => task.id === step.taskId))
    .filter(live);
  const labelsOf = (task: Task) => stepRoundEmails(application, task.id).map((one) => one.interviewRound);
  // A step with no time of its own (booking one) can be of a round known to be over by now; a booked one says so itself.
  const ofThisRound = (task: Task) => !(!task.dueTimeStart && otherRoundThan(application, task.id, email)) && !namesAnotherRound(labelsOf(task), email.interviewRound);
  // The pointer's round when it cannot be told is this one (as before); another step's only when its labels say so.
  const mine = (live(pointer) && ofThisRound(pointer) ? pointer : undefined)
    ?? others.find((task) => labelsOf(task).some(Boolean) && ofThisRound(task));
  const at = new Date(now);
  const tie = email.gmailMessageId ? { gmailMessageId: email.gmailMessageId } : {};
  if (time && mine) {
    if (!isMeetingStep(application, mine)) {
      const result = advanceOn(application, listing, {
        listingId: application.listingId,
        done: { taskId: mine.id, at: email.receivedAt, proof: email.subject?.trim() || 'The employer’s email confirmed the time', ...tie },
        next: { text: meetingText(listing, stepRoundOf(application, mine.id) ?? interviewRoundOf(application)), ...time, kind: 'interview' },
        by: 'email',
      }, at);
      if (!result.ok) console.error(`Interview email: the booked time was not turned into its step: ${result.error}`);
    } else if (mine.dueDate !== time.dueDate || mine.dueTimeStart !== time.dueTimeStart || (time.dueTimeEnd && mine.dueTimeEnd !== time.dueTimeEnd)) {
      const result = moveOn(application, listing, { taskId: mine.id, ...time }, at);
      if (!result.ok) console.error(`Interview email: the meeting was not moved to its new time: ${result.error}`);
    }
  } else if (time && live(pointer) && !upcoming(time, email.receivedAt)) {
    // Another round's time that was already over when the email came (a thank-you after it) makes no step.
  } else if (time && live(pointer) && !isMeetingStep(application, pointer)) {
    staleBooking(application, listing, pointer, email, time, at);
  } else if (time && live(pointer)) {
    // An earlier round's meeting still to come is that round's, untouched: this round's meeting stands beside it.
    ensureInterviewTask(application, listing, email, now, { alongside: true });
    return;
  }
  // Refreshes the open step's notes with this email, or makes the step for a new invite.
  ensureInterviewTask(application, listing, email, now);
  // The step this very email made has its notes now: that is how the move made it.
  mutateThreads((threads) => {
    const last = threads[application.listingId]?.lastAdvance;
    const next = last?.by === 'email' && last.at === at.toISOString() && last.nextTaskId ? openStep(last.nextTaskId) : null;
    if (next) last!.made = madeAs(next.task);
  });
}

/**
 * A later round's booked time came while an earlier round's booking step is still open: the Journal never saw that
 * round booked. The employer booking the next round shows the earlier booking is over, so the step is done rather
 * than left overdue on his list for him to close, but this email is not the proof it was booked, nor when:
 * - it is done at the last email of its own round that came after the one it was made from (Oracle's case: the
 *   pre-screen's own confirmation, Dec 11 7:31 PM, when it really was booked); with no such email, at this email,
 *   the one time known by which it was over;
 * - the move says it was the next round's email ("laterRound"), so the line on the card reads "From the employer’s
 *   email about the next round: … done", and its proof names both emails;
 * - the next round's meeting is its own round: tied to this email, not to the old round's invite.
 * Undo takes it all back like any move: the step is open again and the meeting goes.
 */
function staleBooking(
  application: JobApplicationRecord,
  listing: InterviewListing,
  step: Task,
  email: Pick<JobEmployerUpdate, 'gmailMessageId' | 'receivedAt' | 'subject' | 'interviewRound'>,
  time: Pick<JobNextStep, 'dueDate' | 'dueTimeStart' | 'dueTimeEnd'>,
  now: Date,
): void {
  const own = stepRoundEmails(application, step.id);
  const lastWord = own.length > 1 ? own.at(-1) : undefined;
  const earlier = stepRoundOf(application, step.id) ?? interviewRoundOf(application);
  const subject = email.subject?.trim() || 'an email';
  const proof = `${listing.company} wrote about a later round (${email.interviewRound?.trim() || 'the next round'}): “${clip(subject, 90)}”, `
    + (lastWord
      ? `so booking ${earlier ? `the ${earlier.toLowerCase()}` : 'the earlier round'} was over; its last email came ${told(lastWord.receivedAt)}${lastWord.subject ? ` (“${clip(lastWord.subject, 70)}”)` : ''}`
      : `so booking ${earlier ? `the ${earlier.toLowerCase()}` : 'the earlier round'} was over by then`);
  const result = advanceOn(application, listing, {
    listingId: application.listingId,
    done: { taskId: step.id, at: lastWord?.receivedAt ?? email.receivedAt, proof },
    next: { text: meetingText(listing, email.interviewRound), ...time, kind: 'interview' },
    by: 'email',
    laterRound: { ...(email.interviewRound ? { name: email.interviewRound } : {}), ...(email.gmailMessageId ? { gmailMessageId: email.gmailMessageId } : {}) },
  }, now);
  if (!result.ok) console.error(`Interview email: the later round's booked time was not turned into its step: ${result.error}`);
}

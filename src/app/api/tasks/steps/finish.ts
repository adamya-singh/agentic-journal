import type { ListType, Task } from '@/lib/types';
import { openTaskRefs } from '../brief/build';
import { applyDoneAt, type DoneReceipt } from '../done-at/apply';
import { readCompletedTaskIndex } from '../today/today-store-utils';
import type { OpenSubtask } from '../today/completion-utils';
import { settleStepQuestions } from '../work/actions';
import { dayAndTime, newYorkInstant, sameWhen, stepEndedAt, whenProblem, type StepWhen } from './time';

// Finishing one thing sets up what follows. A step is an ordinary task: it is completed at the time it ended, with
// what shows it is finished, and what follows it is set in the same go. What a step belongs to (a job) decides
// where the next one goes and which records a finished step leaves: that is its StepOwner.

/** Who finished a step: OpenClaw with something to show for it, an email that says so, or Adamya. */
export type StepBy = 'openclaw' | 'email' | 'adamya';

/** What follows a finished step. */
export type StepNext = { kind: 'step'; text: string } & StepWhen;

/** One finished step and what followed it, as its owner keeps it: enough to say it again and to take it back. */
export interface StepMove {
  at: string;
  by: StepBy;
  /** One line: what shows the step is finished. */
  proof: string;
  doneTaskId: string;
  doneText: string;
  /** When the finished step ended, as its task records it. */
  doneAt: string;
  nextTaskId?: string;
  nextText?: string;
  nextDueDate?: string;
  next?: StepNext;
  /** Reopens the finished step. Absent when it was already done before the move (by hand). */
  receipt?: DoneReceipt;
}

export type StepTask = Pick<Task, 'id' | 'text' | 'dueTimeStart'>;

/**
 * What a step belongs to, read for one call of finishStep. Its functions run while a caller may hold the owner's
 * store (an employer's email holds the applications), so none of them takes a lock on it, and none calls finishStep.
 */
export interface StepOwner {
  /** How a refusal names it: "this job". */
  name: string;
  /** Its steps, open and done, by task id. */
  steps: ReadonlySet<string>;
  /** The record of OpenClaw's work that holds an open question about the step (tasks/work). */
  workId: string;
  lastMove?: StepMove;
  /** The step was just completed: the owner's own records of that. */
  stepFinished(step: StepTask, completedAt: string): void;
  /** Makes the task that follows `done` and returns its id. */
  makeNext(next: StepNext, done: StepTask): string;
  /** The step the last move made gets another day or time. */
  moveNext(taskId: string, when: StepWhen): { ok: true } | { ok: false; error: string; status: number };
  keepMove(move: StepMove): void;
}

export interface FinishInput {
  taskId: string;
  /** When it ended (ISO); else the end of its booked time. */
  at?: string;
  /** One line saying what shows it is finished. */
  evidence: string;
  by: StepBy;
  /** Left out: not known yet. */
  next?: StepNext;
}

export type FinishResult =
  | { ok: true; doneTaskId: string; nextTaskId?: string; receipt?: DoneReceipt; unchanged?: true }
  | { ok: false; error: string; status: number; openSubtasks?: OpenSubtask[] };

const NEXT_SHAPE = '"nextStep": { "text": "<the next step, e.g. Attend Oracle pre-screen>", "dueDate": "YYYY-MM-DD", "dueTimeStart": "HH:MM", "dueTimeEnd": "HH:MM" } (New York time; the times are optional)';

const fail = (error: string, status = 400, openSubtasks?: OpenSubtask[]): FinishResult =>
  ({ ok: false, error, status, ...(openSubtasks ? { openSubtasks } : {}) });
const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);

const WHY: Record<StepBy, (evidence: string) => string> = {
  openclaw: (evidence) => `OpenClaw showed the step is finished: ${clip(evidence, 120)}`,
  email: (evidence) => `the employer’s email shows the step is finished: ${clip(evidence, 120)}`,
  adamya: () => 'Adamya confirmed the step took place',
};

/** An open task and the list it is on, for completing it. */
export function openStep(taskId: string): { task: Task; listType: ListType } | null {
  return openTaskRefs().find((ref) => ref.task.id === taskId) ?? null;
}

/**
 * Finishes a step and sets what follows. Saying the same thing twice changes nothing. `answering`: the question item
 * Adamya is answering now, which his answer settles itself.
 */
export function finishStep(owner: StepOwner, input: FinishInput, now = new Date(), opts: { answering?: string } = {}): FinishResult {
  const { taskId, next } = input;
  const evidence = input.evidence.trim();
  if (!evidence) return fail('Say what shows the step is finished ("proof": the confirmation email’s subject, a confirmation page). Without proof, send "happened" instead and Adamya is asked.');
  if (next) {
    const wrong = !next.text?.trim() ? 'It needs its text.' : whenProblem(next);
    if (wrong) return fail(`Send ${NEXT_SHAPE}. ${wrong}`);
  }
  const open = openStep(taskId);
  const finished = readCompletedTaskIndex().tasks[taskId];
  const task = open?.task ?? finished;
  if (!owner.steps.has(taskId) || !task) {
    const list = openTaskRefs().filter((ref) => owner.steps.has(ref.task.id)).map((ref) => `${ref.task.id} (${clip(ref.task.text, 60)})`).join('; ') || 'none';
    return fail(`${taskId} is not a step of ${owner.name}. Name the finished step by its task id. Open steps of ${owner.name}: ${list}.`, 404);
  }
  const last = owner.lastMove;

  // Said again: the same move changes nothing, and a second "next" task is never made.
  if (last && next && last.nextTaskId === taskId && sameWhen(last.next, next)) {
    return { ok: true, doneTaskId: last.doneTaskId, nextTaskId: last.nextTaskId, ...(last.receipt ? { receipt: last.receipt } : {}), unchanged: true };
  }
  if (last && last.doneTaskId === taskId && !open) {
    if (!next || sameWhen(last.next, next)) {
      return { ok: true, doneTaskId: taskId, ...(last.nextTaskId ? { nextTaskId: last.nextTaskId } : {}), ...(last.receipt ? { receipt: last.receipt } : {}), unchanged: true };
    }
    // The same move with a new time for its next step: that step moves.
    if (last.nextTaskId && openStep(last.nextTaskId)) {
      const moved = owner.moveNext(last.nextTaskId, { dueDate: next.dueDate, dueTimeStart: next.dueTimeStart, dueTimeEnd: next.dueTimeEnd });
      return moved.ok ? { ok: true, doneTaskId: taskId, nextTaskId: last.nextTaskId, ...(last.receipt ? { receipt: last.receipt } : {}) } : moved;
    }
  }

  // A meeting cannot be over before it starts (he can still say so himself).
  if (open && input.by !== 'adamya' && open.task.dueDate && open.task.dueTimeStart
    && newYorkInstant(open.task.dueDate, open.task.dueTimeStart).getTime() > now.getTime()) {
    return fail(`“${clip(open.task.text, 80)}” is booked for ${dayAndTime(open.task as StepWhen)}, which has not come yet, so it cannot be finished. Send "stepDone" for it once it has taken place; if its time changed, tell Adamya.`, 409);
  }

  // 1. The finished step, at the time it ended. Nothing has changed yet when it cannot be completed.
  let receipt: DoneReceipt | undefined;
  let doneAt = finished?.completedAt ?? now.toISOString();
  if (open) {
    const result = applyDoneAt({ taskId, listType: open.listType, completedAt: stepEndedAt(open.task, input.at, now) });
    if (result.status === 'blocked') return fail('That step has open subtasks: finish or remove them first, then send this again.', 409, result.openSubtasks);
    if (result.status !== 'done') return fail('That step could not be completed (it was just done or removed). Read the job again and send what is still open.', 409);
    receipt = result.receipt;
    doneAt = receipt.completedAt;
    owner.stepFinished(open.task, doneAt);
  }

  // 2. The next step, as a real task, unless one of the owner's open steps already is it (same day and time).
  let nextTaskId: string | undefined;
  if (next) {
    const same = openTaskRefs().find((ref) => owner.steps.has(ref.task.id) && ref.task.id !== taskId && sameWhen({ dueDate: ref.task.dueDate ?? '', dueTimeStart: ref.task.dueTimeStart }, next));
    nextTaskId = same ? same.task.id : owner.makeNext(next, task);
  }

  // 3. What is kept of the move, so it can be shown and taken back.
  owner.keepMove({
    at: now.toISOString(), by: input.by, proof: clip(evidence, 300), doneTaskId: taskId, doneText: task.text, doneAt,
    ...(nextTaskId && next ? { nextTaskId, nextText: next.text.trim(), nextDueDate: next.dueDate, next } : {}),
    ...(receipt ? { receipt } : last?.doneTaskId === taskId && last.receipt ? { receipt: last.receipt } : {}),
  });

  // 4. A "did it take place?" question about the finished step is answered by the move.
  try {
    settleStepQuestions(owner.workId, taskId, WHY[input.by](evidence), now, opts.answering);
  } catch (error) {
    console.error('Task steps: the step question could not be settled:', error);
  }
  return { ok: true, doneTaskId: taskId, ...(nextTaskId ? { nextTaskId } : {}), ...(receipt ? { receipt } : {}) };
}

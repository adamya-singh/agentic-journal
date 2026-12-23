import { createHash, randomUUID } from 'crypto';
import type { ListType, Task } from '@/lib/types';
import { parseProgress, PROGRESS_LINE_MAX } from '@/lib/task-progress';
import { waitParty, type TaskWork } from '@/lib/task-work';
import { openTaskRefs } from '../brief/build';
import { applyDoneAt, type DoneReceipt } from '../done-at/apply';
import { handleDueDateSetup } from '../due-date-utils';
import { refreshActiveDailySnapshots, removeTaskIdsFromCurrent } from '../current/current-store-utils';
import { readCompletedTaskIndex, readGeneralTasks, writeGeneralTasks } from '../today/today-store-utils';
import type { OpenSubtask } from '../today/completion-utils';
import { readTaskProgress, recordTaskProgress } from '../progress/record';
import { confineWait, endWait, setWait, settleStepQuestions, waitNow, waitProblem, waitRefusal, workKept, type WaitKept, type WaitRefusal } from '../work/actions';
import { dayAndTime, newYorkInstant, sameWhen, stepEndedAt, whenProblem, type StepWhen } from './time';

// Finishing one thing sets up what follows. A step is an ordinary task: it is completed at the time it ended, with
// what shows it is finished, and what follows it is set in the same go: a dated task, a wait on someone outside, or
// nothing. What a step belongs to (a job, a project, neither) decides where the next one goes and which records a
// finished step leaves: that is its StepOwner.

/** Who finished a step: OpenClaw with something to show for it, an email that says so, or Adamya. */
export type StepBy = 'openclaw' | 'email' | 'adamya';

/** A dated next step. */
export type DatedStep = { kind: 'step'; text: string } & StepWhen;

/** What follows a finished step. `on` is one line: who the wait is on, and for what. */
export type StepNext = DatedStep | { kind: 'wait'; on: string } | { kind: 'nothing' };

/** The Next and Waiting on lines of a "## Progress" section. */
export interface ProgressFacts { next?: string; waitingOn?: string }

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
  /** Whether the move made the next task, or found it standing already. Undo removes only one it made; absent is made. */
  nextMade?: boolean;
  /** The next task as the move made it (madeAs): once it reads otherwise, Undo leaves it. */
  made?: string;
  next?: StepNext;
  /** Reopens the finished step. Absent when it was already done before the move (by hand), or stays open and waits. */
  receipt?: DoneReceipt;
  /** The step was done before the move, which only set what follows it: Undo takes that away and leaves it done. */
  already?: true;
  /**
   * What stood before and the move replaced, for Undo to put back: the wait, and the Progress lines. `after` is the
   * lines as the move left them: one that has changed since is left alone. An employer who wrote has ended the wait,
   * whatever becomes of the move, so an email's move keeps none. `work`: OpenClaw's work record of a task that was
   * completed, which is forgotten soon after its task is closed.
   */
  stood?: { wait?: WaitKept; progress: ProgressFacts; after: ProgressFacts; work?: TaskWork };
}

export type StepTask = Pick<Task, 'id' | 'text' | 'dueTimeStart'> & { listType: ListType };

/**
 * What a step belongs to, read for one call of finishStep. Its functions run while a caller may hold the owner's
 * store (an employer's email holds the applications), so none of them takes a lock on it, and none calls finishStep.
 */
export interface StepOwner {
  /** Its steps by task id, open and done, and how a refusal names it ("this job"). Left out: any task will do. */
  steps?: { of: string; ids: ReadonlySet<string> };
  /** Where OpenClaw's work on the step, its Progress and its wait are kept: a job's id, or the task's own. */
  workId: string;
  /** A step that leads to a wait stays open and shows as waiting, when nothing else would say so. */
  waitsOpen: boolean;
  /** Whether its time is when it takes place, not a deadline: it cannot be over before then. */
  takesPlace(step: Task): boolean;
  lastMove?: StepMove;
  /** The step was just completed: the owner's own records of that. */
  stepFinished?(step: StepTask, completedAt: string): void;
  /** An open task that already is the next step, by its id. */
  findNext(next: DatedStep, done: StepTask): string | undefined;
  /** Makes the task that follows `done`, under this id. When it throws, its own records are as they were before. */
  makeNext(next: DatedStep, done: StepTask, id: string): void;
  /** The step the last move led to gets another day or time. */
  moveNext(taskId: string, when: StepWhen): { ok: true } | { ok: false; error: string; status: number };
  keepMove(move: StepMove): void;
}

export interface FinishInput {
  taskId: string;
  /** When it ended (ISO); else the end of its booked time. */
  at?: string;
  /** When he began it (ISO), when that is known: the journal then shows it from there. */
  from?: string;
  /** One line saying what shows it is finished. */
  evidence: string;
  by: StepBy;
  /** Left out: not known yet. */
  next?: StepNext;
}

export interface FinishOptions {
  /** The question item Adamya is answering now, which his answer settles itself. */
  answering?: string;
  /** The progress line that says what was done, and the Next said with it. Left out: a job gets a line of its own. */
  said?: { did: string; next?: string };
}

export type FinishResult =
  | {
    ok: true; doneTaskId: string; nextTaskId?: string; receipt?: DoneReceipt; unchanged?: true;
    /** Who what follows waits on. */
    waitingOn?: string;
    /** The step is still open and shows as waiting. */
    stillOpen?: true;
    /** One sentence for Adamya: the wait his yes asked for could not be kept, and why. The step is done all the same. */
    waitDropped?: string;
    /** The Progress as it reads now, when the move wrote to it. */
    progress?: { listType: ListType; notesMarkdown: string };
  }
  /** `recorded`: what was said is in the Progress all the same. `done`: the step is done, and only what follows it failed. */
  | { ok: false; error: string; status: number; openSubtasks?: OpenSubtask[]; recorded?: true; done?: true };

export type FinishProblem = FinishResult & { ok: false };

const NEXT_SHAPE = '"nextStep": { "text": "<the next step, in a few words>", "dueDate": "YYYY-MM-DD", "dueTimeStart": "HH:MM", "dueTimeEnd": "HH:MM" } (New York time; the times are optional)';

const fail = (error: string, status = 400, openSubtasks?: OpenSubtask[]): FinishProblem =>
  ({ ok: false, error, status, ...(openSubtasks ? { openSubtasks } : {}) });
const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);

const WHY: Record<StepBy, (evidence: string) => string> = {
  openclaw: (evidence) => `OpenClaw showed the step is finished: ${clip(evidence, 120)}`,
  email: (evidence) => `the employer’s email shows the step is finished: ${clip(evidence, 120)}`,
  adamya: () => 'Adamya confirmed the step took place',
};
/** The Progress line of a move nobody wrote one for. */
const DID: Record<StepBy, (step: string, evidence: string) => string> = {
  openclaw: (step, evidence) => `${step} is done: ${evidence}`,
  email: (step, evidence) => `${step} is done, by the employer’s email: ${evidence}`,
  adamya: (step) => `Adamya confirmed: ${step} is done`,
};

/** Why the wait in his yes is not kept, in words for him. */
const DROPPED: Record<WaitRefusal, string> = {
  his: 'what is left is his own to do',
  off: 'you took this back from OpenClaw',
  closed: 'OpenClaw no longer works on this',
};

/** A task as it reads, for telling whether anyone changed it since a move made it. */
export const madeAs = (task: Task): string => createHash('sha1').update(JSON.stringify([
  task.text, (task.notesMarkdown ?? '').trim(), task.dueDate ?? '', task.dueTimeStart ?? '', task.dueTimeEnd ?? '',
  task.projects ?? [], task.parentTaskId ?? '', task.isDaily === true,
])).digest('hex').slice(0, 16);

/** A dated step as the Next line of a Progress says it. */
export const nextLine = (next: { text: string } & StepWhen) => clip(`${next.text.trim()}, ${dayAndTime(next)}`, PROGRESS_LINE_MAX);

/** An open task and the list it is on, for completing it. */
export function openStep(taskId: string): { task: Task; listType: ListType } | null {
  return openTaskRefs().find((ref) => ref.task.id === taskId) ?? null;
}

/** An open task gets another day or time, with the due-date bookkeeping an edit by hand gets; `edit` changes it further. */
export function setTaskWhen(taskId: string, when: StepWhen, edit?: (task: Task) => void): Task | null {
  const ref = openStep(taskId);
  if (!ref) return null;
  const data = readGeneralTasks(ref.listType);
  const task = data.tasks.find((one) => one.id === taskId);
  if (!task) return null;
  const previous = { ...task };
  task.dueDate = when.dueDate;
  if (when.dueTimeStart) task.dueTimeStart = when.dueTimeStart; else delete task.dueTimeStart;
  if (when.dueTimeStart && when.dueTimeEnd) task.dueTimeEnd = when.dueTimeEnd; else delete task.dueTimeEnd;
  edit?.(task);
  writeGeneralTasks(data, ref.listType);
  handleDueDateSetup(when.dueDate, ref.listType, task, previous);
  refreshActiveDailySnapshots();
  return task;
}

/** What follows, said again: the same day and time, the same wait, or nothing again. */
function sameNext(a: StepNext | undefined, b: StepNext): boolean {
  if (a?.kind === 'step' && b.kind === 'step') return sameWhen(a, b);
  if (a?.kind === 'wait' && b.kind === 'wait') return a.on.toLowerCase() === b.on.toLowerCase();
  return a?.kind === b.kind;
}

/** What is wrong with what follows as sent; null when nothing is. */
export function nextProblem(owner: StepOwner, taskId: string, next: StepNext): FinishProblem | null {
  if (next.kind === 'step') {
    const wrong = !next.text?.trim() ? 'It needs its text.' : whenProblem(next);
    return wrong ? fail(`Send ${NEXT_SHAPE}. ${wrong}`) : null;
  }
  if (next.kind === 'nothing') return null;
  if (!next.on) return fail('Say who the wait is on, and for what, in one line.');
  // The wait would be kept on the step itself, which is about to be completed.
  if (!owner.waitsOpen && owner.workId === taskId) return fail('This job has no workspace yet to keep a wait on. Send it again without the wait.', 409);
  const wrong = waitProblem(owner.workId, next.on);
  return wrong ? fail(wrong, 409) : null;
}

/** A meeting cannot be over before it starts (he can still say so himself). What has a deadline can be finished early. */
export function tooEarly(owner: StepOwner, task: Task, now: Date): FinishProblem | null {
  if (!task.dueDate || !task.dueTimeStart || !owner.takesPlace(task) || newYorkInstant(task.dueDate, task.dueTimeStart).getTime() <= now.getTime()) return null;
  return fail(`“${clip(task.text, 80)}” is booked for ${dayAndTime(task as StepWhen)}, which has not come yet, so it cannot be finished. Send "stepDone" for it once it has taken place; if its time changed, tell Adamya.`, 409);
}

const factsOf = ({ next, waitingOn }: ProgressFacts): ProgressFacts => ({ ...(next ? { next } : {}), ...(waitingOn ? { waitingOn } : {}) });

/** Takes away what a next step left when making it failed half way, so saying it again does not make a second one. */
function dropHalfMade(id: string): void {
  try {
    const half = openStep(id);
    if (!half) return;
    // Off the list first: what failed may be the very thing its other traces are kept in.
    const data = readGeneralTasks(half.listType);
    data.tasks = data.tasks.filter((task) => task.id !== id);
    writeGeneralTasks(data, half.listType);
    removeTaskIdsFromCurrent(half.listType, [id]);
    if (half.task.dueDate) handleDueDateSetup(half.task.dueDate, half.listType, { id, text: half.task.text }, half.task);
    refreshActiveDailySnapshots();
  } catch (error) {
    console.error('Task steps: a next step that was only half made could not be removed:', error);
  }
}

/** Finishes a step and sets what follows. Saying the same thing twice changes nothing. */
export function finishStep(owner: StepOwner, input: FinishInput, now = new Date(), opts: FinishOptions = {}): FinishResult {
  const { taskId } = input;
  const sent: StepNext | undefined = input.next?.kind === 'wait' ? { kind: 'wait', on: waitParty(input.next.on) } : input.next;
  const evidence = input.evidence.trim();
  if (!evidence) return fail('Say what shows it is finished ("proof"): a confirmation email’s subject, a confirmation page, the file. Without that it stays open.');
  // His yes finishes the step whatever becomes of the wait that was proposed with it.
  const refusal = input.by === 'adamya' && sent?.kind === 'wait' && sent.on ? waitRefusal(owner.workId, sent.on) : null;
  const waitDropped = refusal && sent?.kind === 'wait' ? `The wait on ${sent.on} is not kept: ${DROPPED[refusal]}` : undefined;
  const next = waitDropped ? undefined : sent;
  if (next) {
    const wrong = nextProblem(owner, taskId, next);
    if (wrong) return wrong;
  }
  const open = openStep(taskId);
  const finished = readCompletedTaskIndex().tasks[taskId];
  const task = open?.task ?? finished;
  if (!task || (owner.steps && !owner.steps.ids.has(taskId))) {
    if (!owner.steps) return fail(`No open task has the id ${taskId}.`, 404);
    const { of, ids } = owner.steps;
    const list = openTaskRefs().filter((ref) => ids.has(ref.task.id)).map((ref) => `${ref.task.id} (${clip(ref.task.text, 60)})`).join('; ') || 'none';
    return fail(`${taskId} is not a step of ${of}. Name the finished step by its task id. Open steps of ${of}: ${list}.`, 404);
  }
  // Reopened by hand since, and perhaps finished again: the last move's receipt is of a completion that is gone.
  const last: StepMove | undefined = owner.lastMove?.doneTaskId === taskId && owner.lastMove.receipt && owner.lastMove.receipt.completedAt !== finished?.completedAt
    ? { ...owner.lastMove, receipt: undefined, already: true } : owner.lastMove;
  const staysOpen = owner.waitsOpen && next?.kind === 'wait';
  const sofar = (move: StepMove) => ({
    ok: true as const, doneTaskId: move.doneTaskId, ...(move.nextTaskId ? { nextTaskId: move.nextTaskId } : {}), ...(move.receipt ? { receipt: move.receipt } : {}),
    ...(move.next?.kind === 'wait' ? { waitingOn: move.next.on, ...(owner.waitsOpen ? { stillOpen: true as const } : {}) } : {}),
  });

  // Said again: the same move changes nothing, and a second "next" task is never made.
  if (last && next && last.nextTaskId === taskId && sameNext(last.next, next)) return { ...sofar(last), unchanged: true };
  if (last && last.doneTaskId === taskId && staysOpen && open && sameNext(last.next, next) && waitNow(owner.workId).waiting?.on === next.on) {
    return { ...sofar(last), unchanged: true };
  }
  /** The step was finished by the last move, and only what follows it is said now. */
  const goesOn = last?.doneTaskId === taskId && !open ? last : undefined;
  if (goesOn) {
    if (!next || sameNext(goesOn.next, next)) return { ...sofar(goesOn), unchanged: true };
    if (goesOn.nextTaskId && openStep(goesOn.nextTaskId)) {
      if (next.kind !== 'step') {
        return fail(`“${clip(goesOn.nextText ?? '', 80)}” (${goesOn.nextTaskId}) already follows it and is still open. Send this for that one, once it is finished.`, 409);
      }
      // The same move with a new time for its next step: that step moves.
      const moved = owner.moveNext(goesOn.nextTaskId, { dueDate: next.dueDate, dueTimeStart: next.dueTimeStart, dueTimeEnd: next.dueTimeEnd });
      return moved.ok ? { ...sofar(goesOn), ok: true } : moved;
    }
  }

  const early = open && input.by !== 'adamya' ? tooEarly(owner, open.task, now) : null;
  if (early) return early;

  const done: StepTask = { ...task, listType: open?.listType ?? finished.listType };
  const { workId } = owner;
  // A task's Progress is in its own notes, and can only be written while it is open; a job's outlives its steps.
  const ownNotes = workId === taskId;
  const wait = waitNow(workId), progress = factsOf(readTaskProgress(workId));
  const work = ownNotes ? workKept(workId, input.by === 'email') : undefined;
  const write = () => {
    const did = opts.said?.did ?? (ownNotes ? undefined : DID[input.by](`“${clip(task.text, 120)}”`, clip(evidence, 300)));
    // Sent again after what follows could not be set: its line is there already.
    const there = !!goesOn && !goesOn.next && did !== undefined && readTaskProgress(workId).log.at(-1)?.endsWith(did);
    return did === undefined ? null : recordTaskProgress(workId, {
      ...(there ? {} : { did }),
      next: next?.kind === 'step' ? nextLine(next) : opts.said?.next ?? '',
      waitingOn: (next?.kind === 'wait' ? next.on : ownNotes ? '' : waitNow(workId).waiting?.on) ?? '',
    });
  };

  // 1. The finished step, at the time it ended. Nothing else has changed yet when it cannot be completed.
  let receipt: DoneReceipt | undefined;
  let doneAt = finished?.completedAt ?? now.toISOString();
  let written = ownNotes ? write() : null;
  // Without a time said, a meeting ended when it was booked to; what only had a deadline is finished now.
  const ended = stepEndedAt(owner.takesPlace(task) ? task : {}, input.at, now);
  if (staysOpen) doneAt = ended.toISOString();
  else if (open) {
    const result = applyDoneAt({ taskId, listType: open.listType, completedAt: ended, rangeStart: input.from ? new Date(input.from) : null });
    if (result.status !== 'done') {
      const refused = result.status === 'blocked'
        ? fail('It has open subtasks: finish or remove them first, then send this again.', 409, result.openSubtasks)
        : fail('It could not be completed (it was just done or removed). Read it again and send what is still open.', 409);
      if (!written) return refused;
      recordTaskProgress(workId, { next: progress.next ?? '', waitingOn: progress.waitingOn ?? '' });
      return { ...refused, recorded: true };
    }
    receipt = result.receipt;
    doneAt = receipt.completedAt;
    owner.stepFinished?.(done, doneAt);
  }

  // 2. The move, kept before what follows is set: when that fails he still has the Undo, and the same call sent again
  // finds the step finished and sets only what is missing. (Taking the completion back here instead would be more
  // writes, just when one has failed.) A step he finished himself stays done when OpenClaw's word on what follows it
  // is taken back.
  const already = !open && (last?.doneTaskId !== taskId || last.already || (last.by === 'adamya' && input.by !== 'adamya'));
  const kept = goesOn?.stood;
  const move = (follows: Partial<StepMove> = {}): StepMove => ({
    at: now.toISOString(), by: input.by, proof: clip(evidence, 300), doneTaskId: taskId, doneText: task.text, doneAt, ...follows,
    ...(already ? { already } : receipt ? { receipt } : goesOn?.receipt ? { receipt: goesOn.receipt } : {}),
    stood: {
      ...(input.by === 'email' ? {} : { wait: kept?.wait ?? wait }),
      progress: input.by === 'email' ? factsOf({ next: progress.next }) : kept?.progress ?? progress,
      after: written ? factsOf(parseProgress(written.notesMarkdown)) : progress,
      ...(goesOn ? kept?.work && { work: kept.work } : work && !staysOpen && { work }),
    },
  });
  if (receipt && next) owner.keepMove(move());

  // 3. What follows: a real task, unless one already is it; a wait on the work record; or nothing any more.
  let nextTaskId: string | undefined;
  try {
    let made: Pick<StepMove, 'nextMade' | 'made'> = { nextMade: false };
    if (next?.kind === 'step') {
      // The task this step already led to, when the step was reopened by hand and is finished again.
      const own = last?.doneTaskId === taskId && last.nextTaskId ? openStep(last.nextTaskId) : null;
      if (own && sameWhen({ dueDate: own.task.dueDate ?? '', dueTimeStart: own.task.dueTimeStart }, next)) {
        nextTaskId = own.task.id;
        made = { nextMade: last?.nextMade, made: last?.made };
      } else nextTaskId = owner.findNext(next, done);
      if (!nextTaskId) {
        const id = randomUUID();
        try {
          owner.makeNext(next, done, id);
        } catch (error) {
          dropHalfMade(id);
          throw error;
        }
        nextTaskId = id;
        const task = openStep(id)?.task;
        made = { nextMade: true, ...(task ? { made: madeAs(task) } : {}) };
      }
      // The wait this very step led to is over now that a date came of it, and so is one its employer just wrote about.
      if (input.by === 'email' || (goesOn?.next?.kind === 'wait' && goesOn.next.on === wait.waiting?.on)) endWait(workId, 'the next step has its date', now);
      else confineWait(workId, taskId);
    } else if (next?.kind === 'wait') setWait(workId, next.on, now, owner.waitsOpen);
    else if (next?.kind === 'nothing') endWait(workId, 'nothing follows the step', now);
    if (!ownNotes) written = write();
    owner.keepMove(move({ ...(nextTaskId && next?.kind === 'step' ? { nextTaskId, nextText: next.text.trim(), nextDueDate: next.dueDate, ...made } : {}), ...(next ? { next } : {}) }));
  } catch (error) {
    if (staysOpen) throw error;
    console.error('Task steps: the step is done, but what follows it could not be set:', error);
    return { ...fail(`“${clip(task.text, 80)}” is done, but what follows it could not be set. Try the same again: only that is left to do.`, 500), done: true, ...(written ? { recorded: true as const } : {}) };
  }

  // 4. A "did it take place?" question about the finished step is answered by the move.
  try {
    settleStepQuestions(workId, taskId, WHY[input.by](evidence), now, opts.answering);
  } catch (error) {
    console.error('Task steps: the step question could not be settled:', error);
  }
  return {
    ok: true, doneTaskId: taskId, ...(nextTaskId ? { nextTaskId } : {}), ...(receipt ? { receipt } : {}),
    ...(next?.kind === 'wait' ? { waitingOn: next.on } : {}), ...(staysOpen ? { stillOpen: true as const } : {}),
    ...(waitDropped ? { waitDropped } : {}), ...(written ? { progress: written } : {}),
  };
}

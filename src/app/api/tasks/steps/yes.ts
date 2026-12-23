import type { ListType } from '@/lib/types';
import { listingIdOf } from '@/lib/interviews/thread';
import { adoptedThreadOf } from '../../jobs/thread/load';
import { advanceThread, undoAdvance } from '../../jobs/thread/advance';
import { asMove } from '../../jobs/thread/steps';
import { readThreads } from '../../jobs/thread/store';
import { applyDoneAt, undoDoneAt, type DoneReceipt } from '../done-at/apply';
import { openStep, type StepMove, type StepNext } from './finish';
import { readMoves } from './store';
import { finishTask, undoTask } from './task';
import { moveStands } from './undo';

// His yes to a finished task that OpenClaw proposed (a "looks done" card, a late check, a "done, but when?" proposal): the same move as any
// other finished step, with the evidence he was shown, so the records are made and what follows is set with it.

export interface YesInput {
  taskId: string;
  listType: ListType;
  /** When it was done, as he was asked. */
  completedAt: Date;
  rangeStart?: Date | null;
  /** What the proposal showed him. */
  evidence: string;
  next?: StepNext;
  /** The Progress line that comes with it, for a task that is no step of a job. */
  said?: { did: string; next?: string };
}

export type YesResult =
  /** `receipt` undoes it (undoFinished); there is none when the task stays open and waits. */
  | { ok: true; receipt?: DoneReceipt; next?: StepNext; stillOpen?: true; waitDropped?: string }
  | { ok: false; error: string };

/** The task's last move, kept with its job or with the task itself. */
function moveOf(taskId: string, threadId: string | null): StepMove | undefined {
  const last = threadId ? readThreads()[listingIdOf(threadId)!]?.lastAdvance : undefined;
  return threadId ? last && asMove(last) : readMoves()[taskId];
}
/** It was finished by a move whose next step could not be made: his yes again makes it. */
function unfinished(taskId: string, threadId: string | null): boolean {
  const move = moveOf(taskId, threadId);
  return move?.doneTaskId === taskId && !!move.receipt && !move.next && moveStands(move);
}

export async function finishOnYes(input: YesInput, now = new Date()): Promise<YesResult> {
  const { taskId, completedAt, rangeStart, evidence, next } = input;
  const threadId = adoptedThreadOf(taskId);
  if (openStep(taskId) || unfinished(taskId, threadId)) {
    const step = { taskId, at: completedAt.toISOString(), ...(rangeStart ? { from: rangeStart.toISOString() } : {}) };
    // A job's step says which kind of step it is, and this one is made from the step it follows.
    const follows = next?.kind === 'step'
      ? { text: next.text, dueDate: next.dueDate, dueTimeStart: next.dueTimeStart, dueTimeEnd: next.dueTimeEnd } : next;
    const result = threadId
      ? await advanceThread({ listingId: listingIdOf(threadId)!, done: { ...step, proof: evidence }, by: 'adamya', ...(follows ? { next: follows } : {}) }, now)
      : finishTask({ ...step, evidence, by: 'adamya', ...(next ? { next } : {}) }, now, input.said ? { said: input.said } : {});
    if (result.ok) return { ok: true, ...(result.receipt ? { receipt: result.receipt } : {}), ...(next && !result.waitDropped ? { next } : {}),
      ...(result.stillOpen ? { stillOpen: true } : {}), ...(result.waitDropped ? { waitDropped: result.waitDropped } : {}) };
    if (result.openSubtasks) return { ok: false, error: 'Finish its subtasks first' };
    if (result.status !== 404) return { ok: false, error: result.error };
  }
  // Nothing a move can be made on (a daily task, a job whose posting is gone): it is only completed.
  const result = applyDoneAt({ taskId, listType: input.listType, completedAt, rangeStart });
  if (result.status === 'done') return { ok: true, receipt: result.receipt };
  return {
    ok: false,
    error: result.status === 'blocked' ? 'Finish its subtasks first'
      : result.status === 'not-found' ? 'That task is no longer on your lists' : 'That task is already done',
  };
}

/** Undo by a done receipt: the whole move the receipt came with, else only the completion. */
export async function undoFinished(receipt: DoneReceipt): Promise<{ ok: true; undone: boolean; kept?: string } | { ok: false; error: string; status: number }> {
  const threadId = adoptedThreadOf(receipt.taskId);
  const move = moveOf(receipt.taskId, threadId);
  if (move?.doneTaskId === receipt.taskId && move.receipt?.journalEntryId === receipt.journalEntryId) {
    const result = threadId ? await undoAdvance(listingIdOf(threadId)!) : undoTask(receipt.taskId);
    return result.ok ? { ok: true, undone: result.reopenedTaskId === receipt.taskId, ...(result.kept ? { kept: result.kept } : {}) } : result;
  }
  return { ok: true, undone: undoDoneAt(receipt).status === 'undone' };
}

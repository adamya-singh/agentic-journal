import type { ListType } from '@/lib/types';
import { listingIdOf } from '@/lib/interviews/thread';
import { adoptedThreadOf } from '../../jobs/thread/load';
import { advanceThread, undoAdvance } from '../../jobs/thread/advance';
import { readThreads } from '../../jobs/thread/store';
import { applyDoneAt, undoDoneAt, type DoneReceipt } from '../done-at/apply';
import { openStep, type StepNext } from './finish';
import { readMoves } from './store';
import { finishTask, undoTask } from './task';

// His yes to a finished task that OpenClaw proposed (a late check, a "done, but when?" proposal): the same move as any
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
}

export type YesResult =
  /** `receipt` undoes it (undoFinished); there is none when the task stays open and waits. */
  | { ok: true; receipt?: DoneReceipt; next?: StepNext; stillOpen?: true }
  | { ok: false; error: string };

export async function finishOnYes(input: YesInput, now = new Date()): Promise<YesResult> {
  const { taskId, completedAt, rangeStart, evidence, next } = input;
  if (openStep(taskId)) {
    const step = { taskId, at: completedAt.toISOString(), ...(rangeStart ? { from: rangeStart.toISOString() } : {}) };
    const threadId = adoptedThreadOf(taskId);
    // A job's step says which kind of step it is, and this one is made from the step it follows.
    const follows = next?.kind === 'step'
      ? { text: next.text, dueDate: next.dueDate, dueTimeStart: next.dueTimeStart, dueTimeEnd: next.dueTimeEnd } : next;
    const result = threadId
      ? await advanceThread({ listingId: listingIdOf(threadId)!, done: { ...step, proof: evidence }, by: 'adamya', ...(follows ? { next: follows } : {}) }, now)
      : finishTask({ ...step, evidence, by: 'adamya', ...(next ? { next } : {}) }, now);
    if (result.ok) return { ok: true, ...(result.receipt ? { receipt: result.receipt } : {}), ...(next ? { next } : {}), ...(result.stillOpen ? { stillOpen: true } : {}) };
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
export async function undoFinished(receipt: DoneReceipt): Promise<{ ok: true; undone: boolean } | { ok: false; error: string; status: number }> {
  const listingId = listingIdOf(adoptedThreadOf(receipt.taskId) ?? '');
  const move = listingId ? readThreads()[listingId]?.lastAdvance : readMoves()[receipt.taskId];
  if (move?.doneTaskId === receipt.taskId && move.receipt?.journalEntryId === receipt.journalEntryId) {
    const result = listingId ? await undoAdvance(listingId) : undoTask(receipt.taskId);
    return result.ok ? { ok: true, undone: result.reopenedTaskId === receipt.taskId } : result;
  }
  return { ok: true, undone: undoDoneAt(receipt).status === 'undone' };
}

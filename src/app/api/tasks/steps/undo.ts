import { undoDoneAt } from '../done-at/apply';
import type { Task } from '@/lib/types';
import { openTaskRefs } from '../brief/build';
import { readMerges } from '../merge/store';
import { readTaskProgress, recordTaskProgress } from '../progress/record';
import { removeTask } from '../remove/remove';
import { readCompletedTaskIndex } from '../today/today-store-utils';
import { putWaitBack, putWorkBack } from '../work/actions';
import { madeAs, openStep, type StepMove } from './finish';

// Taking a finished step's move back. The general half is here; what else the owner recorded (a job's ties and
// milestones, a project's stop) its own undo takes back around it.

/** `kept`: the next step stays, because it was changed since the move made it; one sentence for Adamya. */
export type Undone = { reopenedTaskId?: string; removedTaskId?: string; keptTaskId?: string; kept?: string };
export type UndoMoveResult = ({ ok: true } & Undone) | { ok: false; error: string; status: number };

const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);

/**
 * Whether the move is still how its step stands: done, and by this very completion. A step he reopened by hand, and
 * perhaps finished again, is his own doing, and the move has nothing left to take back. One that waits is still open.
 */
export function moveStands(move: StepMove, done = readCompletedTaskIndex().tasks): boolean {
  if (move.next?.kind === 'wait' && !move.receipt && !move.already) return true;
  return done[move.doneTaskId]?.completedAt === move.doneAt;
}

/** Why a move can no longer be taken back. Null when it can. */
export function undoProblem(move: StepMove): { ok: false; error: string; status: number } | null {
  const done = readCompletedTaskIndex().tasks;
  if (move.nextTaskId && done[move.nextTaskId]) {
    return { ok: false, error: `The next step, “${clip(move.nextText ?? '', 80)}”, is already done: reopen it first.`, status: 409 };
  }
  if (!moveStands(move, done)) return { ok: false, error: `“${clip(move.doneText, 80)}” was opened again since, so there is nothing to take back any more.`, status: 409 };
  return null;
}

/**
 * Whether the next step holds anything the move did not put there: another text, day, time or note, a subtask (open or
 * done), or a task merged into it. A move kept before its next step's looks were (`made`) cannot tell, so it counts as
 * changed. So do the lines the Journal writes into a task's notes: leaving a task too many is the safe mistake.
 */
function changedSince(move: StepMove, task: Task): boolean {
  return madeAs(task) !== move.made
    || openTaskRefs().some((ref) => ref.task.parentTaskId === task.id)
    || Object.values(readCompletedTaskIndex().tasks).some((one) => one.parentTaskId === task.id)
    || readMerges().some((merge) => merge.intoId === task.id && !merge.undoneAt);
}

/**
 * The finished step is open again, with OpenClaw's work on it; a next step the move made is removed, unless it was
 * changed since; and the wait and Progress the move replaced return.
 */
export function undoMove(move: StepMove, workId: string, now = new Date()): Undone {
  const reopened = !!move.receipt && undoDoneAt(move.receipt).status === 'undone';
  // A next step that stood before the move is not the move's to take away.
  const ref = move.nextTaskId && move.nextMade !== false ? openStep(move.nextTaskId) : null;
  const keep = !!ref && changedSince(move, ref.task);
  const removed = !!ref && !keep && removeTask(ref.task.id, ref.listType).removed;
  if (move.stood) {
    const { wait, progress, after, work } = move.stood;
    if (work && reopened) putWorkBack(workId, work, now);
    if (wait) putWaitBack(workId, wait, move.next?.kind === 'wait' ? move.next.on : undefined, now);
    const lines = readTaskProgress(workId);
    const back = (['next', 'waitingOn'] as const).filter((line) => lines[line] === after[line] && lines[line] !== progress[line]);
    if (back.length > 0) recordTaskProgress(workId, Object.fromEntries(back.map((line) => [line, progress[line] ?? ''])));
  }
  return {
    ...(reopened ? { reopenedTaskId: move.doneTaskId } : {}), ...(removed ? { removedTaskId: ref.task.id } : {}),
    ...(keep ? { keptTaskId: ref.task.id, kept: `“${clip(ref.task.text, 80)}” stays, because it was changed since` } : {}),
  };
}

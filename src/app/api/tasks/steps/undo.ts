import { undoDoneAt } from '../done-at/apply';
import { readTaskProgress, recordTaskProgress } from '../progress/record';
import { removeTask } from '../remove/remove';
import { readCompletedTaskIndex } from '../today/today-store-utils';
import { putWaitBack } from '../work/actions';
import { openStep, type StepMove } from './finish';

// Taking a finished step's move back. The general half is here; what else the owner recorded (a job's ties and
// milestones, a project's stop) its own undo takes back around it.

export type UndoMoveResult =
  | { ok: true; reopenedTaskId?: string; removedTaskId?: string }
  | { ok: false; error: string; status: number };

const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);

/** Why a move can no longer be taken back: its next step is done, and that is undone first. Null when it can. */
export function undoProblem(move: StepMove): { ok: false; error: string; status: number } | null {
  if (!move.nextTaskId || !readCompletedTaskIndex().tasks[move.nextTaskId]) return null;
  return { ok: false, error: `The next step, “${clip(move.nextText ?? '', 80)}”, is already done: reopen it first.`, status: 409 };
}

/** The finished step is open again, a next step the move made is removed, and the wait and Progress it replaced return. */
export function undoMove(move: StepMove, workId: string, now = new Date()): { reopenedTaskId?: string; removedTaskId?: string } {
  const reopened = !!move.receipt && undoDoneAt(move.receipt).status === 'undone';
  // A next step that stood before the move is not the move's to take away.
  const ref = move.nextTaskId && move.nextMade !== false ? openStep(move.nextTaskId) : null;
  const removed = !!ref && removeTask(ref.task.id, ref.listType, { recursive: true }).removed;
  if (move.stood) {
    const { wait, progress, after } = move.stood;
    if (wait) putWaitBack(workId, wait, move.next?.kind === 'wait' ? move.next.on : undefined, now);
    const lines = readTaskProgress(workId);
    const back = (['next', 'waitingOn'] as const).filter((line) => lines[line] === after[line] && lines[line] !== progress[line]);
    if (back.length > 0) recordTaskProgress(workId, Object.fromEntries(back.map((line) => [line, progress[line] ?? ''])));
  }
  return { ...(reopened ? { reopenedTaskId: move.doneTaskId } : {}), ...(removed ? { removedTaskId: ref.task.id } : {}) };
}

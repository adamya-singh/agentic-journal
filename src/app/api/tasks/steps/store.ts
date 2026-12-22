import * as fs from 'fs';
import * as path from 'path';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { MOVED_SHOWN_MS } from '@/lib/sunrise/step-advance-view';
import type { StepMove } from './finish';

// The last move of each task that is no step of a job (a job keeps its own in threads.json), by the finished task's
// id. Kept only while the page still shows it with its Undo.
const COMMENT = 'Tasks that were finished with what follows them, by task id: what shows it, the next task or the wait, and what undoes it (POST /api/tasks/steps/undo). Forgotten after a week.';

export interface TaskMove extends StepMove {
  /** The project whose timeline got the next task as a stop. */
  stopIn?: string;
}
interface MovesFile { _comment?: string; version: 1; moves: Record<string, TaskMove> }

const movesFilePath = () => path.join(tasksDataDir(), 'step-moves.json');

export function readMoves(): Record<string, TaskMove> {
  try {
    const file = JSON.parse(fs.readFileSync(movesFilePath(), 'utf-8')) as Partial<MovesFile>;
    return file.moves && typeof file.moves === 'object' ? file.moves : {};
  } catch {
    return {};
  }
}

export function mutateMoves<T>(run: (moves: Record<string, TaskMove>) => T, now = new Date()): T {
  const moves = readMoves();
  const result = run(moves);
  for (const [id, move] of Object.entries(moves)) if (now.getTime() - Date.parse(move.at) > MOVED_SHOWN_MS) delete moves[id];
  writeJsonFileAtomic(movesFilePath(), { _comment: COMMENT, version: 1, moves } satisfies MovesFile);
  return result;
}

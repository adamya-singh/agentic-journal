import { LABEL_MAX, STOPS_MAX, type ProjectStop, type TaskProject } from '@/lib/task-project';
import { buildNewTask, insertNewTask } from '../add/create';
import { mergedInto } from '../merge/store';
import { mutateProjects, readProjects } from '../project/store';
import type { Task } from '@/lib/types';
import {
  finishStep, madeAs, nextProblem, openStep, setTaskWhen, tooEarly,
  type FinishInput, type FinishOptions, type FinishProblem, type FinishResult, type StepNext, type StepOwner,
} from './finish';
import { mutateMoves, readMoves } from './store';
import { sameWhen } from './time';
import { undoMove, undoProblem, type UndoMoveResult } from './undo';

// A task that is no step of a job, as what a step belongs to: itself, or the project it is a stop of. What follows it
// is a new task on the same list, and in a project the stop right after it. A wait keeps the task open, since nothing
// but the task itself would say it waits.

/** Where a task is on its project's timeline; null for a task in no project. */
function stopOf(projects: Record<string, TaskProject>, taskId: string): { project: TaskProject; at: number } | null {
  for (const project of Object.values(projects)) {
    const at = project.stops.findIndex((stop) => !!stop.taskId && mergedInto(stop.taskId) === taskId);
    if (at >= 0) return { project, at };
  }
  return null;
}

/** A stop's two or three words, from a task's: without its [Section] and what is in brackets, cut at a word. */
function stopLabel(text: string): string {
  const words = text.replace(/^\s*\[[^\]]*\]\s*/, '').replace(/\s*\([^)]*\)?/g, '').replace(/\s+/g, ' ').trim() || text.trim();
  if (words.length <= LABEL_MAX) return words;
  const cut = words.slice(0, LABEL_MAX), space = cut.lastIndexOf(' ');
  return (space > LABEL_MAX * 0.4 ? cut.slice(0, space) : cut).replace(/[\s,;:–—-]+$/, '');
}

function taskOwner(taskId: string, now: Date): StepOwner {
  const last = readMoves()[taskId];
  let stopIn = last?.stopIn;
  return {
    workId: taskId,
    waitsOpen: true,
    // From one time to another is when it is on; one time alone is when it is due.
    takesPlace: (step) => !!step.dueTimeEnd,
    ...(last ? { lastMove: last } : {}),
    findNext(next) {
      // The next stop that is an open task, when it already is this day and time.
      const mine = stopOf(readProjects(), taskId);
      for (const stop of mine?.project.stops.slice(mine.at + 1) ?? []) {
        const open = stop.taskId ? openStep(mergedInto(stop.taskId)) : null;
        if (open) return sameWhen({ dueDate: open.task.dueDate ?? '', dueTimeStart: open.task.dueTimeStart }, next) ? open.task.id : undefined;
      }
      return undefined;
    },
    makeNext(next, done, id) {
      const built = buildNewTask({ task: next.text.trim(), listType: done.listType, dueDate: next.dueDate, dueTimeStart: next.dueTimeStart, dueTimeEnd: next.dueTimeEnd });
      if (!built.ok) throw new Error(built.error);
      built.task.id = id;
      const inserted = insertNewTask(built.task, built.listType, '');
      if (!inserted.ok) throw new Error(inserted.error);
      if (stopOf(readProjects(), taskId)) {
        stopIn = mutateProjects((projects) => {
          const mine = stopOf(projects, taskId);
          // A full timeline is left as it is; the task stands by itself.
          if (!mine || mine.project.stops.length >= STOPS_MAX) return undefined;
          const stop: ProjectStop = { label: stopLabel(built.task.text), taskId: built.task.id };
          mine.project.stops.splice(mine.at + 1, 0, stop);
          mine.project.updatedAt = now.toISOString();
          return mine.project.id;
        });
      }
    },
    moveNext(nextId, when) {
      const before = openStep(nextId)?.task;
      const asMade = !!before && madeAs(before) === last?.made;
      const moved = setTaskWhen(nextId, when);
      if (!moved) return { ok: false, error: `${nextId} is no longer an open task.`, status: 404 };
      mutateMoves((moves) => {
        const move = moves[taskId];
        if (move?.next?.kind !== 'step') return;
        move.next = { kind: 'step', text: move.next.text, ...when };
        move.nextDueDate = when.dueDate;
        if (asMade) move.made = madeAs(moved);
      }, now);
      return { ok: true };
    },
    keepMove(move) {
      mutateMoves((moves) => { moves[taskId] = { ...move, ...(stopIn ? { stopIn } : {}) }; }, now);
    },
  };
}

/** Why an open task cannot be proposed as finished, or what is wrong with what would follow it; null when nothing is. */
export function taskProblem(task: Task, next: StepNext | undefined, now: Date): FinishProblem | null {
  const owner = taskOwner(task.id, now);
  return (next ? nextProblem(owner, task.id, next) : null) ?? tooEarly(owner, task, now);
}

/** Finishes a task that is no step of a job and sets what follows. */
export function finishTask(input: FinishInput, now = new Date(), opts: FinishOptions = {}): FinishResult {
  const owner = taskOwner(input.taskId, now);
  // One he finished himself is his, and nothing is set after it.
  if (!owner.lastMove && !openStep(input.taskId)) return { ok: false, error: `No open task has the id ${input.taskId}.`, status: 404 };
  return finishStep(owner, input, now, opts);
}

/** Takes the last move of such a task back: it is open again or waits no more, and the task and stop it led to go, unless that task was changed since. */
export function undoTask(taskId: string, now = new Date()): UndoMoveResult {
  const move = readMoves()[taskId];
  if (!move) return { ok: false, error: 'There is nothing to take back on this task any more.', status: 404 };
  const problem = undoProblem(move);
  if (problem) return problem;
  const undone = undoMove(move, taskId, now);
  if (move.stopIn && undone.removedTaskId) {
    mutateProjects((projects) => {
      const project = projects[move.stopIn!];
      if (!project) return;
      project.stops = project.stops.filter((stop) => stop.taskId !== undone.removedTaskId);
      project.updatedAt = now.toISOString();
    });
  }
  // With the next task left in place, the move is remembered: finished again, the step leads to that one, not to a second.
  if (!undone.keptTaskId) mutateMoves((moves) => { delete moves[taskId]; }, now);
  return { ok: true, ...undone };
}

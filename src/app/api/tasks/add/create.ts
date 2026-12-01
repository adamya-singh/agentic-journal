// Making a task, shared by POST /api/tasks/add and the far side's writer (src/lib/far-side/writer.ts), which OpenClaw
// runs from the command line. `buildNewTask` checks the request and builds the Task; `insertNewTask` appends it to its
// General list (a subtask after its parent's subtree), sets up a due date and refreshes the day's snapshots.
import { randomUUID } from 'crypto';
import { handleDueDateSetup } from '../due-date-utils';
import type { ListType, Task, TasksData } from '@/lib/types';
import { normalizeProjectList } from '@/lib/projects';
import { validateDueTimeRange } from '@/lib/due-time';
import { withCliFileLock } from '@/lib/cli-file-lock';
import { getDescendantTaskIds, validateParentTaskAssignment, buildChildrenByParentId } from '@/lib/tasks';
import { getGeneralTasksFilePath, readGeneralTasks, writeGeneralTasks } from '../today/today-store-utils';
import { ensureCurrentSystemThroughToday, refreshActiveDailySnapshots } from '../current/current-store-utils';

export const NOTES_MAX_LENGTH = 20000;

export type BuiltTask = { ok: true; task: Task; listType: ListType; parentTaskId: string } | { ok: false; error: string };

/**
 * The add route's body checked and turned into a Task with a new id:
 * { task, listType?, dueDate?, dueTimeStart?, dueTimeEnd?, isDaily?, projects?, notesMarkdown?, parentTaskId? }.
 */
export function buildNewTask(body: Record<string, unknown>): BuiltTask {
  const { task, listType = 'have-to-do', dueDate, dueTimeStart, dueTimeEnd, isDaily, projects, notesMarkdown, parentTaskId } = body;

  if (listType !== 'have-to-do' && listType !== 'want-to-do') {
    return { ok: false, error: 'Invalid listType. Must be "have-to-do" or "want-to-do"' };
  }
  if (!task || typeof task !== 'string') {
    return { ok: false, error: 'Task parameter is required and must be a string' };
  }
  const trimmedTask = task.trim();
  if (trimmedTask.length === 0) {
    return { ok: false, error: 'Task cannot be empty' };
  }
  if (projects !== undefined && !Array.isArray(projects)) {
    return { ok: false, error: 'projects must be an array of strings when provided' };
  }
  if (notesMarkdown !== undefined && typeof notesMarkdown !== 'string') {
    return { ok: false, error: 'notesMarkdown must be a string when provided' };
  }
  if (dueTimeStart !== undefined && typeof dueTimeStart !== 'string') {
    return { ok: false, error: 'dueTimeStart must be a string in HH:mm format when provided' };
  }
  if (dueTimeEnd !== undefined && typeof dueTimeEnd !== 'string') {
    return { ok: false, error: 'dueTimeEnd must be a string in HH:mm format when provided' };
  }
  if (parentTaskId !== undefined && typeof parentTaskId !== 'string') {
    return { ok: false, error: 'parentTaskId must be a string when provided' };
  }

  const normalizedNotes = typeof notesMarkdown === 'string' ? notesMarkdown.trim() : '';
  const normalizedParentTaskId = typeof parentTaskId === 'string' ? parentTaskId.trim() : '';
  const normalizedDueDate = typeof dueDate === 'string' ? dueDate.trim() : '';
  const normalizedDueTimeStart = typeof dueTimeStart === 'string' ? dueTimeStart.trim() : '';
  const normalizedDueTimeEnd = typeof dueTimeEnd === 'string' ? dueTimeEnd.trim() : '';
  const dueTimeStartValue = normalizedDueTimeStart.length > 0 ? normalizedDueTimeStart : undefined;
  const dueTimeEndValue = normalizedDueTimeEnd.length > 0 ? normalizedDueTimeEnd : undefined;

  if (!normalizedDueDate && (dueTimeStartValue || dueTimeEndValue)) {
    return { ok: false, error: 'dueTimeStart/dueTimeEnd require dueDate' };
  }
  const dueTimeValidation = validateDueTimeRange(dueTimeStartValue, dueTimeEndValue);
  if (!dueTimeValidation.valid) {
    return { ok: false, error: dueTimeValidation.error };
  }
  if (normalizedNotes.length > NOTES_MAX_LENGTH) {
    return { ok: false, error: `notesMarkdown cannot exceed ${NOTES_MAX_LENGTH} characters` };
  }

  const newTask: Task = { id: randomUUID(), text: trimmedTask };
  if (normalizedDueDate) newTask.dueDate = normalizedDueDate;
  if (dueTimeStartValue) newTask.dueTimeStart = dueTimeStartValue;
  if (dueTimeEndValue) newTask.dueTimeEnd = dueTimeEndValue;
  if (isDaily === true) newTask.isDaily = true;
  const normalizedProjects = normalizeProjectList(projects as string[] | undefined);
  if (normalizedProjects.length > 0) newTask.projects = normalizedProjects;
  if (normalizedNotes.length > 0) newTask.notesMarkdown = normalizedNotes;
  if (normalizedParentTaskId.length > 0) newTask.parentTaskId = normalizedParentTaskId;
  return { ok: true, task: newTask, listType, parentTaskId: normalizedParentTaskId };
}

export type InsertedTask = { ok: true; taskCount: number } | { ok: false; error: string };

/**
 * Appends a built task to its General list. General lists are unordered backlogs; priority exists only in Current.
 * `cliLock` holds the agentic-journal CLI's lock on the list while it is read and written, for a caller in a second
 * process (the far-side CLI) that may run while OpenClaw's CLI rewrites the same list.
 */
export function insertNewTask(newTask: Task, listType: ListType, parentTaskId: string, opts: { cliLock?: boolean } = {}): InsertedTask {
  ensureCurrentSystemThroughToday();
  const write = (): InsertedTask => {
    const data = readGeneralTasks(listType) as TasksData;

    const parentValidation = validateParentTaskAssignment(data.tasks, newTask.id, parentTaskId);
    if (!parentValidation.valid) return { ok: false, error: parentValidation.error };

    if (parentTaskId.length > 0) {
      const childrenByParentId = buildChildrenByParentId(data.tasks);
      const subtreeIds = new Set([parentTaskId, ...getDescendantTaskIds(parentTaskId, childrenByParentId)]);
      let insertAt = data.tasks.findIndex((existingTask) => existingTask.id === parentTaskId);
      data.tasks.forEach((existingTask, index) => {
        if (subtreeIds.has(existingTask.id)) insertAt = Math.max(insertAt, index);
      });
      data.tasks.splice(insertAt + 1, 0, newTask);
    } else {
      data.tasks.push(newTask);
    }

    writeGeneralTasks(data, listType);
    return { ok: true, taskCount: data.tasks.length };
  };
  const result = opts.cliLock ? withCliFileLock(getGeneralTasksFilePath(listType), write) : write();
  if (!result.ok) return result;

  // A dated task gets its due-date journal and staged entry.
  if (newTask.dueDate) handleDueDateSetup(newTask.dueDate, listType, newTask);
  refreshActiveDailySnapshots();
  return result;
}

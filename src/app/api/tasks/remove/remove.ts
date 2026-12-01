// Removing a task, shared by POST /api/tasks/remove and the far side's writer (src/lib/far-side/writer.ts), which
// OpenClaw runs from the command line to withdraw a task it wrote. The task (and, when asked, its subtasks) leaves its
// General list, a due date's journal entries, Today's overrides and the Current queue.
import type { ListType, Task, TasksData } from '@/lib/types';
import { getDescendantTaskIds, buildChildrenByParentId } from '@/lib/tasks';
import { withCliFileLock } from '@/lib/cli-file-lock';
import { handleDueDateSetup } from '../due-date-utils';
import {
  getGeneralTasksFilePath,
  readGeneralTasks,
  removeTaskIdsFromTodayOverrides,
  writeGeneralTasks,
} from '../today/today-store-utils';
import { ensureCurrentSystemThroughToday, removeTaskIdsFromCurrent, refreshActiveDailySnapshots } from '../current/current-store-utils';

export type RemoveTaskResult =
  | { removed: false; reason: 'not-found' }
  | { removed: false; reason: 'has-subtasks'; descendantCount: number }
  | { removed: true; removedTask: Task; removedIds: string[]; descendantCount: number; taskCount: number };

/**
 * Removes one task from a General list. A task with subtasks is removed only with `recursive`. `cliLock` holds the
 * agentic-journal CLI's lock on the list while it is read and written (for a caller in a second process).
 */
export function removeTask(taskId: string, listType: ListType, opts: { recursive?: boolean; cliLock?: boolean } = {}): RemoveTaskResult {
  ensureCurrentSystemThroughToday();
  const take = (): RemoveTaskResult => {
    const data = readGeneralTasks(listType) as TasksData;
    const removedTask = data.tasks.find((task) => task.id === taskId) ?? null;
    if (!removedTask) return { removed: false, reason: 'not-found' };

    const childrenByParentId = buildChildrenByParentId(data.tasks);
    const descendantTaskIds = getDescendantTaskIds(taskId, childrenByParentId);
    if (descendantTaskIds.length > 0 && opts.recursive !== true) {
      return { removed: false, reason: 'has-subtasks', descendantCount: descendantTaskIds.length };
    }

    const removedIds = [taskId, ...descendantTaskIds];
    const removedIdSet = new Set(removedIds);
    const removedTasks = data.tasks.filter((task) => removedIdSet.has(task.id));
    data.tasks = data.tasks.filter((task) => !removedIdSet.has(task.id));

    for (const task of removedTasks) {
      if (task.dueDate) {
        handleDueDateSetup(task.dueDate, listType, { id: task.id, text: task.text }, task);
      }
    }

    writeGeneralTasks(data, listType);
    return { removed: true, removedTask, removedIds, descendantCount: descendantTaskIds.length, taskCount: data.tasks.length };
  };
  const result = opts.cliLock ? withCliFileLock(getGeneralTasksFilePath(listType), take) : take();
  if (!result.removed) return result;

  removeTaskIdsFromTodayOverrides(result.removedIds, listType);
  removeTaskIdsFromCurrent(listType, result.removedIds);
  refreshActiveDailySnapshots();
  return result;
}

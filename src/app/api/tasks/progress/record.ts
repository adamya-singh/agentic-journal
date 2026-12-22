import { parseProgress, recordProgress, type ProgressEntry, type ProgressView } from '@/lib/task-progress';
import type { ListType, Task } from '@/lib/types';
import { withCliFileLock } from '@/lib/cli-file-lock';
import { getGeneralTasksFilePath, readCompletedTaskIndex, readGeneralTasks, writeGeneralTasks } from '../today/today-store-utils';
import { scheduleBriefFills } from '../brief-agent/worker';
import { listingIdOf } from '@/lib/interviews/thread';
import { mutateThreads, readThreads } from '../../jobs/thread/store';

/** The task with this id; subtasks are their own entries in the list (with parentTaskId), a nested one is found too. */
function findTask(tasks: Task[], taskId: string): Task | undefined {
  for (const task of tasks) {
    if (task.id === taskId) return task;
    const nested = task.childTasks?.length ? findTask(task.childTasks, taskId) : undefined;
    if (nested) return nested;
  }
  return undefined;
}

/** What holds a task's Progress as it stands: its own notes, open or finished, or what its job thread keeps. */
export function progressNotes(taskId: string): { listType: ListType; notesMarkdown: string } {
  const listingId = listingIdOf(taskId);
  if (listingId) return { listType: 'have-to-do', notesMarkdown: readThreads()[listingId]?.progress ?? '' };
  for (const listType of ['have-to-do', 'want-to-do'] as const) {
    const task = findTask(readGeneralTasks(listType).tasks, taskId);
    if (task) return { listType, notesMarkdown: task.notesMarkdown ?? '' };
  }
  const finished = readCompletedTaskIndex().tasks[taskId];
  return { listType: finished?.listType ?? 'have-to-do', notesMarkdown: finished?.notesMarkdown ?? '' };
}

export const readTaskProgress = (taskId: string): ProgressView => parseProgress(progressNotes(taskId).notesMarkdown);

/**
 * Adds one entry to a task's "## Progress" notes and has its brief filled again. Shared by POST /api/tasks/progress
 * and the task worker's `progress` update, so both write the same way. Null when no open task (or adopted job
 * thread) has the id.
 */
export function recordTaskProgress(taskId: string, entry: ProgressEntry): { listType: ListType; notesMarkdown: string } | null {
  // A job's thread keeps its progress beside the casebook, not in a task's notes: its steps come and go.
  const listingId = listingIdOf(taskId);
  if (listingId) {
    return mutateThreads((threads) => {
      const thread = threads[listingId];
      if (!thread?.adoptedAt) return null;
      thread.progress = recordProgress(thread.progress, entry, new Date());
      return { listType: 'have-to-do' as const, notesMarkdown: thread.progress };
    });
  }
  for (const listType of ['have-to-do', 'want-to-do'] as const) {
    // OpenClaw's CLI may be rewriting the same list in the same turn: the read and the write share its lock.
    const notesMarkdown = withCliFileLock(getGeneralTasksFilePath(listType), () => {
      const data = readGeneralTasks(listType);
      const task = findTask(data.tasks, taskId);
      if (!task) return null;
      task.notesMarkdown = recordProgress(task.notesMarkdown, entry, new Date());
      writeGeneralTasks(data, listType);
      return task.notesMarkdown;
    });
    if (notesMarkdown === null) continue;
    scheduleBriefFills({ force: taskId });
    return { listType, notesMarkdown };
  }
  return null;
}

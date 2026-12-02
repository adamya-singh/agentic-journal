import type { Task } from '@/lib/types';
import { buildTimeline, projectOfTask, type ProjectTasks, type ProjectTimeline, type TaskProject } from '@/lib/task-project';
import { journalTasks } from '../../jobs/thread/load';
import { mergedInto } from '../merge/store';
import { readTaskWorkFile } from '../work/store';
import { readProjects } from './store';

/** What the journal knows of every task, open (nested ones too) and finished, and which open ones only wait. */
export function projectTasks(): ProjectTasks {
  const { open, done } = journalTasks();
  const out: ProjectTasks = { open: {}, done: {}, waiting: {} };
  const walk = (tasks: Task[]) => tasks.forEach((task) => {
    out.open[task.id] = { text: task.text, ...(task.dueDate ? { dueDate: task.dueDate } : {}) };
    if (task.childTasks?.length) walk(task.childTasks);
  });
  walk(open as Task[]);
  for (const [id, task] of Object.entries(done)) out.done[id] = { ...(task.completedAt ? { completedAt: task.completedAt } : {}) };
  try {
    for (const [id, record] of Object.entries(readTaskWorkFile().records)) {
      if (record.status === 'waiting' && record.waiting?.on) out.waiting![id] = record.waiting.on;
    }
  } catch { /* the stops say their dates instead */ }
  return out;
}

/** A project whose stops name tasks that were since merged into others follows them to where they went. */
const followMerges = (project: TaskProject): TaskProject => ({
  ...project,
  stops: project.stops.map((stop) => (stop.taskId ? { ...stop, taskId: mergedInto(stop.taskId) } : stop)),
});

/**
 * The timeline of the project each of these tasks is in, by task id; tasks in no project are left out.
 * Nothing but the small projects file is read while there are no projects, or none of these tasks is in one.
 */
export function timelinesFor(taskIds: string[], now = Date.now()): Map<string, ProjectTimeline> {
  const out = new Map<string, ProjectTimeline>();
  const projects = Object.values(readProjects()).map(followMerges);
  if (projects.length === 0) return out;
  const mine = taskIds.flatMap((taskId) => { const project = projectOfTask(projects, taskId); return project ? [{ taskId, project }] : []; });
  if (mine.length === 0) return out;
  const tasks = projectTasks();
  for (const { taskId, project } of mine) out.set(taskId, buildTimeline(project, tasks, taskId, now));
  return out;
}

/** The project a task is in, with its timeline drawn for that task; null when it is in none. */
export function projectFor(taskId: string, now = Date.now()): { project: TaskProject; timeline: ProjectTimeline } | null {
  const project = projectOfTask(Object.values(readProjects()).map(followMerges), taskId);
  return project ? { project, timeline: buildTimeline(project, projectTasks(), taskId, now) } : null;
}

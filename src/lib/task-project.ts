// A project: several tasks that depend on or relate to each other (file the diploma application, order the
// regalia, claim the tickets), with the dates between them that are nobody's task (finals, the conferral).
// It is kept as one ordered timeline of stops. Every task of the project shows that same timeline in its brief
// and above its workspace; a stop that is a task turns green when that task is done.
// (Not the old "projects" tags on tasks, lib/projects.ts, which only group tasks under a name.)
// Pure: the store is app/api/tasks/project/store.ts.
import { z } from 'zod';

export const STOPS_MAX = 12;
export const LABEL_MAX = 28;

const StopSchema = z.object({
  /** Two or three words: "Diploma App", "Fall Finals". */
  label: z.string().trim().min(1).max(LABEL_MAX),
  /** When it is, in a few words, for a stop with no exact day: "Mar 2027", "Open now". */
  when: z.string().trim().max(24).optional(),
  /** Its day. A stop with no task counts as passed once this day is over. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** The journal task this stop is. It is done when that task is. */
  taskId: z.string().trim().min(1).max(200).optional(),
  /** For a stop with no task: it took place. */
  done: z.boolean().optional(),
});
export type ProjectStop = z.infer<typeof StopSchema>;

export const ProjectInputSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/).optional(),
  name: z.string().trim().min(1).max(80),
  stops: z.array(StopSchema).min(2).max(STOPS_MAX),
});
export type ProjectInput = z.infer<typeof ProjectInputSchema>;

export interface TaskProject { id: string; name: string; stops: ProjectStop[]; createdAt: string; updatedAt: string }

/** An id from a name: "Graduate, January 2027" is "graduate-january-2027". */
export const projectId = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'project';

const taskIds = (project: Pick<TaskProject, 'stops'>) => project.stops.flatMap((stop) => (stop.taskId ? [stop.taskId] : []));

/** The project a task is a stop of. A task is in one project at most. */
export function projectOfTask(projects: Iterable<TaskProject>, taskId: string): TaskProject | null {
  for (const project of projects) if (project.stops.some((stop) => stop.taskId === taskId)) return project;
  return null;
}

/**
 * What is wrong with a project about to be kept, in words OpenClaw can act on; empty when it can be kept.
 * `known` says whether a task id is a journal task (open or finished).
 */
export function projectProblems(input: ProjectInput, id: string, others: Iterable<TaskProject>, known: (taskId: string) => boolean): string[] {
  const problems: string[] = [];
  const ids = taskIds(input);
  if (ids.length === 0) problems.push('A project needs at least one stop that is a task ("taskId").');
  const twice = ids.filter((taskId, i) => ids.indexOf(taskId) !== i);
  if (twice.length) problems.push(`A task can be one stop only: ${[...new Set(twice)].join(', ')}.`);
  const unknown = ids.filter((taskId) => !known(taskId));
  if (unknown.length) problems.push(`No journal task has the id ${unknown.join(', ')}.`);
  for (const other of others) {
    if (other.id === id) continue;
    const shared = taskIds(other).filter((taskId) => ids.includes(taskId));
    if (shared.length) problems.push(`Already in the project "${other.name}" (${other.id}): ${shared.join(', ')}. A task is in one project.`);
  }
  return problems;
}

/** What the journal knows of the tasks a timeline names. */
export interface ProjectTasks {
  open: Record<string, { text: string; dueDate?: string }>;
  done: Record<string, { completedAt?: string }>;
  /** Open tasks that only wait on someone outside, and on whom. */
  waiting?: Record<string, string>;
}

export interface TimelineStop {
  /** The task's id for a stop that is a task. */
  key: string;
  kind: 'task' | 'date';
  label: string;
  /** The line under the label: a date, "done Dec 2", "waiting on …". */
  note: string;
  /** Done, where the project is now (the first stop not done), or still ahead. */
  state: 'did' | 'now' | '';
  /** An open task: its workspace can be opened from the stop. */
  taskId?: string;
  /** The task whose workspace this timeline is drawn in. */
  here?: true;
}

export interface ProjectTimeline { id: string; name: string; stops: TimelineStop[]; done: number }

const NEW_YORK = 'America/New_York';
const dayOf = (at: number) => new Intl.DateTimeFormat('en-CA', { timeZone: NEW_YORK, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
/** "2027-01-18" as "Jan 18", with the year when it is not this one and more than half a year off. */
function dateWords(date: string, now: number): string {
  const at = Date.parse(`${date}T12:00:00Z`);
  if (!Number.isFinite(at)) return date;
  const far = Math.abs(at - now) > 183 * 864e5;
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(far ? { year: 'numeric' } : {}), timeZone: 'UTC' });
}
/** Who a wait is on, short enough for a stop: the first party named. */
function party(on: string): string {
  const first = on.split(/\s*[(,;:]|\s+and\s+|\s+for\s+|\s+to\s+/i)[0].trim() || on.trim();
  return first.length <= 30 ? first : `${first.slice(0, 29).trimEnd()}…`;
}

/**
 * The timeline as it is drawn. A stop that is a task is done when the task is; a stop with no task is done when
 * marked, or once its day is over. A task that is neither open nor finished (let go, removed) is left out.
 * The first stop not done is where the project is now.
 */
export function buildTimeline(project: TaskProject, tasks: ProjectTasks, forTaskId: string | null, now = Date.now()): ProjectTimeline {
  const today = dayOf(now);
  const stops: TimelineStop[] = [];
  let at = false;
  project.stops.forEach((stop, i) => {
    let done: boolean, note: string, openTask = false;
    if (stop.taskId) {
      const finished = tasks.done[stop.taskId], open = tasks.open[stop.taskId];
      if (!finished && !open) return;
      done = !open;
      openTask = !!open;
      if (done) {
        const when = Date.parse(finished?.completedAt ?? '');
        note = Number.isFinite(when) ? `done ${dateWords(dayOf(when), now)}` : 'done';
      } else if (tasks.waiting?.[stop.taskId]) note = `waiting on ${party(tasks.waiting[stop.taskId])}`;
      else note = stop.when || (open!.dueDate ? `due ${dateWords(open!.dueDate, now)}` : stop.date ? dateWords(stop.date, now) : '');
    } else {
      done = stop.done === true || (!!stop.date && stop.date < today);
      note = stop.when || (stop.date ? dateWords(stop.date, now) : '');
    }
    stops.push({
      key: stop.taskId ?? `stop-${i}`, kind: stop.taskId ? 'task' : 'date', label: stop.label, note,
      state: done ? 'did' : at ? '' : 'now',
      ...(openTask ? { taskId: stop.taskId } : {}),
      ...(stop.taskId && stop.taskId === forTaskId ? { here: true as const } : {}),
    });
    if (!done) at = true;
  });
  return { id: project.id, name: project.name, stops, done: stops.filter((stop) => stop.state === 'did').length };
}

/** The project in plain lines, for OpenClaw: what a chat about one of its tasks, or the fill of its brief, is told. */
export function projectContext(timeline: ProjectTimeline): string[] {
  return [
    `Project: ${timeline.name} (project id: ${timeline.id}). This task is one stop of its timeline, which every task of the project shows:`,
    ...timeline.stops.map((stop) =>
      `- [${stop.state === 'did' ? 'x' : ' '}] ${stop.label}${stop.note ? ` · ${stop.note}` : ''}${stop.kind === 'task' ? ` (task ${stop.key}${stop.here ? ', this task' : ''})` : ' (no task)'}`),
  ];
}

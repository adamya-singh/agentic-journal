// Worlds for the School results. The Canvas sync is played as the agent runs it: it reads the Journal with the
// Journal CLI's find-tasks, writes its batch file, and runs the skill's sync_batch.py (a dry-run, then --apply).
// The course and its assignment are made up.
import { world, type Answer, type Doors } from '../kit/checks';

export const COURSE = '[Signal Lab]';
export const PSET = { title: 'Problem Set 4', url: 'https://rutgers.instructure.com/courses/900417/assignments/7004404' };
export const LAB = { title: 'Lab Report 2', url: 'https://rutgers.instructure.com/courses/900417/assignments/7004405' };
type Work = typeof PSET;

type Deadline = { dueDate: string | null; dueTimeStart: string | null; dueTimeEnd: string | null };
export const due = (dueDate: string, dueTimeStart: string | null = '23:59'): Deadline => ({ dueDate, dueTimeStart, dueTimeEnd: null });

/** One action of a sync batch about one assignment. */
export const actionOn = (work: Work, kind: string, deadline: Deadline, more: object = {}) => ({
  kind, courseLabel: COURSE, title: work.title, distinctiveQuery: work.title, assignmentUrl: work.url, deadline,
  expectedMatches: [], text: `${COURSE} ${work.title}`, ...more,
});

/** One action of a sync batch about Problem Set 4. */
export const action = (kind: string, deadline: Deadline, more: object = {}) => actionOn(PSET, kind, deadline, more);

/** One Canvas sync run with these actions; the helper's applied answer. */
export async function canvasSync(d: Doors, ...actions: object[]): Promise<Answer> {
  const file = await d.agentFile('canvas-sync-batch.json', JSON.stringify({ actions }));
  return d.cli('canvas-to-journal-sync', 'sync_batch.py', '--batch-file', file);
}

/** What the sync's find-tasks gives for a query, as the snapshots it copies into expectedMatches. */
export async function found(d: Doors, query: string): Promise<{ status: string; task: { id: string } }[]> {
  const { data } = await d.cliOnce('agentic-journal', 'tools.py', 'find-tasks', '--query', query, '--list-type', 'have-to-do');
  return data.matches.map((m: Answer) => ({ status: m.status, task: m.task }));
}

export interface Listed { id: string; text: string; dueDate?: string; dueTimeStart?: string; notesMarkdown?: string }

/** His open tasks for the course, as his have-to-do list shows them. */
export const courseTasks = async (d: Doors) =>
  ((await d.get('/api/tasks/list?listType=have-to-do')).tasks as Listed[]).filter((t) => t.text.startsWith(COURSE));

/** Whether a task links an assignment (Problem Set 4 unless named) on Canvas. */
export const links = (t: Listed | undefined, work: Work = PSET) => !!t?.notesMarkdown?.includes(`](${work.url})`);

/**
 * Problem Set 4 and Lab Report 2, both due in six days, synced as two tasks; he drags the lab onto the problem set
 * in Sunrise, so one task hands in both. The task's id.
 */
export const foldedTask = world(async (d) => {
  const deadline = due(d.today(6));
  await canvasSync(d, action('add', deadline), actionOn(LAB, 'add', deadline));
  const tasks = await courseTasks(d);
  const [into, from] = [PSET, LAB].map((work) => tasks.find((t) => links(t, work))!);
  await d.post('/api/tasks/merge', { fromId: from.id, intoId: into.id, note: '' });
  return into.id;
});

// Worlds for the School results. The Canvas sync is played as the agent runs it: it reads the Journal with the
// Journal CLI's find-tasks, writes its batch file, and runs the skill's sync_batch.py (a dry-run, then --apply).
// The course and its assignment are made up.
import type { Answer, Doors } from '../kit/checks';

export const COURSE = '[Signal Lab]';
export const PSET = { title: 'Problem Set 4', url: 'https://rutgers.instructure.com/courses/900417/assignments/7004404' };

type Deadline = { dueDate: string | null; dueTimeStart: string | null; dueTimeEnd: string | null };
export const due = (dueDate: string, dueTimeStart: string | null = '23:59'): Deadline => ({ dueDate, dueTimeStart, dueTimeEnd: null });

/** One action of a sync batch about Problem Set 4. */
export const action = (kind: string, deadline: Deadline, more: object = {}) => ({
  kind, courseLabel: COURSE, title: PSET.title, distinctiveQuery: PSET.title, assignmentUrl: PSET.url, deadline,
  expectedMatches: [], text: `${COURSE} ${PSET.title}`, ...more,
});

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

/** Whether a task links Problem Set 4 on Canvas. */
export const links = (t: Listed | undefined) => !!t?.notesMarkdown?.includes(`](${PSET.url})`);

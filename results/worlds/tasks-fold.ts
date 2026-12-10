// Worlds for the Tasks results about the Journal folding two tasks into one by itself: two Canvas assignments of one
// module, due the same day, whose notes both say the module's one piece of work (watch the guest talk, then post a
// reflection on the discussion board).
import { world, type Doors } from '../kit/checks';
import { listed } from './tasks';

const COURSE = 'https://rutgers.instructure.com/courses/312345';
export const TALK = 'https://www.youtube.com/watch?v=Zx9qPqM1Yk0';
export const BOARD = `${COURSE}/discussion_topics/555`;

const notes = (assignment: string) => [
  `Canvas assignment: ${assignment}`,
  '',
  'Module 9 says: watch the guest talk on map design, then post your reflection on the discussion board. That one post is',
  'graded for both the Plus 1 and the reflection.',
  `- Watch the talk: ${TALK}`,
  `- Post the reflection on the discussion board: ${BOARD}`,
].join('\n');

/** The two Info Viz assignments of Module 9, due in three days, each with its own Canvas link. */
export const moduleNine = world(async (d) => {
  const add = async (task: string, assignment: string) =>
    (await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(3), notesMarkdown: notes(assignment) })).taskId as string;
  const tasks = [
    { link: `${COURSE}/assignments/1001`, id: await add('[Info Viz] Plus 1 for the guest talk', `${COURSE}/assignments/1001`) },
    { link: `${COURSE}/assignments/1002`, id: await add('[Info Viz] Guest talk reflection post', `${COURSE}/assignments/1002`) },
  ];
  return { tasks };
});

/** Which of the two is still open, by id; the other was folded into it. */
export async function stillOpen(d: Doors, ids: string[]): Promise<string[]> {
  const open: string[] = [];
  for (const id of ids) if (await listed(d, id)) open.push(id);
  return open;
}

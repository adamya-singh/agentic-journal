// Worlds for the Tasks results about the far side's order: a made-up short-term compass in OpenClaw's workspace and
// tasks with no deadline, some that serve its first Focus bet and some it puts in Not now.
import { world, type Doors } from '../kit/checks';

/** A compass for a four-week period: interviews first, the thesis second; robotics and the console hack not now. */
function compass(d: Doors): string {
  const [start, end] = [d.today(-7), d.today(21)];
  return [
    '---', 'kind: short-term', `period: ${start}--${end}`, 'title: "Pass the new-grad interviews"', `start: ${start}`, `end: ${end}`,
    `review_by: ${d.today(7)}`, `updated: ${start}`, 'version: 1', '---', '', '# Compass', '',
    '## Period', '', 'Four weeks of interview season.', '',
    '## Focus', '',
    '1. **Pass the new-grad SWE interviews.** Onsites at two companies start in three weeks; graphs and dynamic programming are the weak spots.',
    '2. **Finish the thesis draft.** Done looks like a full draft to the advisor.', '',
    '## Not now', '', '- Robotics side projects (the SO-ARM arm).', '- Console homebrew.', '',
    '## For agents', '', '- Weigh interview practice above everything that is not due.', '',
  ].join('\n');
}

/**
 * Six tasks with no deadline: graph practice for the interviews (Focus 1), an afternoon climbing with a friend
 * (rest), rewiring the robot arm (Not now), the console homebrew (Not now), sorting the desk drawer, and alphabetizing
 * the spice rack.
 */
export const farTasks = world(async (d) => {
  await d.agentFile('compass/short-term/compass.md', compass(d));
  const add = async (task: string, listType: string) => (await d.post('/api/tasks/add', { task, listType })).taskId as string;
  return {
    focus: await add('Do 5 LeetCode graph problems (BFS, DFS, topological sort) for the onsites', 'have-to-do'),
    rest: await add('Go bouldering with Arjun on Saturday afternoon', 'want-to-do'),
    notNow: [await add('Rewire the servo cables on the SO-ARM robot arm', 'want-to-do'), await add('Install homebrew on the old PS4', 'want-to-do')],
    chores: [await add('Sort the desk drawer', 'want-to-do'), await add('Alphabetize the spice rack', 'want-to-do')],
  };
});

/** The far side's order, nearest the sun first, as the home page shows it. */
export const farOrder = async (d: Doors): Promise<string[]> => ((await d.get('/api/tasks/sunrise')).data.far.tasks as { id: string }[]).map((t) => t.id);

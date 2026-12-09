import { expect, type AppCheck, type Doors } from '../kit/checks';
import { action, canvasSync, COURSE, courseTasks, due, found, links, PSET } from '../worlds/school';

/** Where Canvas moves Problem Set 4's deadline (due in six days at 23:59) before he has done it. */
const moves: Record<string, (d: Doors) => ReturnType<typeof due>> = {
  later: (d) => due(d.today(9)),
  earlier: (d) => due(d.today(3)),
  'to another time the same day': (d) => due(d.today(6), '17:00'),
  'into the past': (d) => due(d.today(-1)),
  'off the calendar (no deadline)': () => ({ dueDate: null, dueTimeStart: null, dueTimeEnd: null }),
};

const movedBeforeDone = (to: (d: Doors) => ReturnType<typeof due>) => async (d: Doors) => {
  await canvasSync(d, action('add', due(d.today(6))));
  await canvasSync(d, action('update', to(d), { expectedMatches: await found(d, PSET.url) }));
  const [task, ...more] = await courseTasks(d);
  const { dueDate, dueTimeStart } = to(d);
  expect(!more.length && (task.dueDate ?? null) === dueDate && (task.dueTimeStart ?? null) === dueTimeStart, 'A Canvas deadline moved, and your task kept the old one.');
};

export default {
  result: 'school.deadline-moved',
  ways: {
    ...Object.fromEntries(Object.entries(moves).map(([how, to]) => [`Canvas moves it ${how} before he has done it`, movedBeforeDone(to)])),
    async 'Canvas moves it after he handed it in, and the sync runs twice'(d) {
      await canvasSync(d, action('add', due(d.today(6))));
      const [added] = await courseTasks(d);
      await d.post('/api/tasks/done-at', { taskId: added.id, listType: 'have-to-do' });
      const reminder = action('reminder', due(d.today(9)), {
        expectedMatches: await found(d, PSET.url), text: `${COURSE} Check whether ${PSET.title} needs anything after deadline change`,
        reason: `Canvas moved the deadline from ${d.today(6)} 23:59 to ${d.today(9)} 23:59 after you completed task ${added.id}.`,
      });
      await canvasSync(d, reminder);
      await canvasSync(d, reminder);
      const tasks = await courseTasks(d);
      expect(tasks.length === 1, `A Canvas deadline moved on work you had done, and you got ${tasks.length} reminders, not one.`);
      expect(tasks[0].dueDate === d.today(9) && links(tasks[0]), 'The reminder about a moved Canvas deadline does not carry the new deadline and the assignment.');
    },
  },
} satisfies AppCheck;

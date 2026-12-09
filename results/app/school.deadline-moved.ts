import { expect, type AppCheck } from '../kit/checks';
import { action, canvasSync, COURSE, courseTasks, due, found, links, PSET } from '../worlds/school';

export default {
  result: 'school.deadline-moved',
  ways: {
    async 'Canvas moves it before he has done it'(d) {
      await canvasSync(d, action('add', due(d.today(6))));
      await canvasSync(d, action('update', due(d.today(9)), { expectedMatches: await found(d, PSET.url) }));
      const tasks = await courseTasks(d);
      expect(tasks.length === 1 && tasks[0].dueDate === d.today(9), 'A Canvas deadline moved, and your task kept the old one.');
    },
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

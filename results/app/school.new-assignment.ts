import { expect, type AppCheck } from '../kit/checks';
import { action, canvasSync, courseTasks, due, links } from '../worlds/school';

export default {
  result: 'school.new-assignment',
  ways: {
    async 'two syncs in a row hand in the new assignment'(d) {
      const deadline = due(d.today(6));
      await canvasSync(d, action('add', deadline));
      await canvasSync(d, action('add', deadline));
      const tasks = await courseTasks(d);
      expect(tasks.length === 1, `The new Canvas assignment is in your tasks ${tasks.length} times, not once.`);
      expect(tasks[0].dueDate === deadline.dueDate && tasks[0].dueTimeStart === deadline.dueTimeStart,
        'The task for the new Canvas assignment does not have its deadline.');
      expect(links(tasks[0]), 'The task for the new Canvas assignment does not link to it.');
    },
  },
} satisfies AppCheck;

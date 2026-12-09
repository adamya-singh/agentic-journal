import { expect, type AppCheck } from '../kit/checks';
import { action, canvasSync, COURSE, courseTasks, due, found, links, PSET } from '../worlds/school';

export default {
  result: 'school.unsure',
  ways: {
    async 'his own "PS4" task may be the new assignment, and the sync runs twice'(d) {
      const { taskId } = await d.post('/api/tasks/add', { task: `${COURSE} PS4`, listType: 'have-to-do', dueDate: d.today(5) });
      const unsure = action('reminder', due(d.today(6)), {
        expectedMatches: await found(d, COURSE), text: `${COURSE} Possible duplicate—verify: ${PSET.title}`,
        reason: `Canvas has ${PSET.title} due ${d.today(6)} 23:59; your task ${taskId} "PS4" (due ${d.today(5)}) may be the same work.`,
      });
      await canvasSync(d, unsure);
      await canvasSync(d, unsure);
      const tasks = await courseTasks(d);
      const reminders = tasks.filter((t) => /possible duplicate/i.test(t.text));
      expect(reminders.length === 1, `An unsure Canvas match gave you ${reminders.length} "possible duplicate" reminders, not one.`);
      expect(reminders[0].dueDate === d.today(6) && links(reminders[0]), 'The "possible duplicate" reminder does not carry the assignment and its deadline.');
      expect(tasks.some((t) => t.id === taskId && t.dueDate === d.today(5)), 'An unsure Canvas match changed or removed your own task.');
    },
  },
} satisfies AppCheck;

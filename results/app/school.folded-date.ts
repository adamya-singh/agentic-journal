import { expect, type AppCheck } from '../kit/checks';
import { actionOn, canvasSync, COURSE, courseTasks, due, found, foldedTask, LAB, links } from '../worlds/school';

export default {
  result: 'school.folded-date',
  ways: {
    async 'Canvas moves the folded lab two days later, and the sync runs twice'(d) {
      const taskId = await foldedTask(d);
      const active = (await found(d, LAB.url)).filter((m) => m.status === 'active');
      await canvasSync(d, actionOn(LAB, 'update', due(d.today(8)), { expectedMatches: active }));
      const reminder = actionOn(LAB, 'reminder', due(d.today(8)), {
        expectedMatches: active, text: `${COURSE} Check ${LAB.title}: its deadline moved`,
        reason: `Canvas moved ${LAB.title} from ${d.today(6)} 23:59 to ${d.today(8)} 23:59; task ${taskId} hands it in with Problem Set 4.`,
      });
      await canvasSync(d, reminder);
      await canvasSync(d, reminder);
      const tasks = await courseTasks(d);
      expect(tasks.find((t) => t.id === taskId)?.dueDate === d.today(6), 'One assignment of a folded task moved, and the whole task’s date moved with it.');
      const reminders = tasks.filter((t) => t.id !== taskId);
      expect(reminders.length === 1 && reminders[0].dueDate === d.today(8) && links(reminders[0], LAB),
        'One assignment of a folded task moved, and you did not get one reminder with its new deadline.');
    },
  },
} satisfies AppCheck;

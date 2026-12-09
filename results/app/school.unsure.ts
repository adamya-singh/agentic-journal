import { expect, type AppCheck, type Doors } from '../kit/checks';
import { action, canvasSync, COURSE, courseTasks, due, found, links, PSET } from '../worlds/school';

/** His own "PS4" task, due in five days, which may be Problem Set 4; its id. */
const ownTask = async (d: Doors) => (await d.post('/api/tasks/add', { task: `${COURSE} PS4`, listType: 'have-to-do', dueDate: d.today(5) })).taskId as string;

const unsure = async (d: Doors, reason?: string) => action('reminder', due(d.today(6)), {
  expectedMatches: await found(d, COURSE), text: `${COURSE} Possible duplicate—verify: ${PSET.title}`, ...(reason ? { reason } : {}),
});

export default {
  result: 'school.unsure',
  ways: {
    async 'his own "PS4" task may be the new assignment, and the sync runs twice'(d) {
      const taskId = await ownTask(d);
      const why = `Canvas has ${PSET.title} due ${d.today(6)} 23:59; your task ${taskId} "PS4" (due ${d.today(5)}) may be the same work.`;
      await canvasSync(d, await unsure(d, why));
      await canvasSync(d, await unsure(d, why));
      const tasks = await courseTasks(d);
      const reminders = tasks.filter((t) => /possible duplicate/i.test(t.text));
      expect(reminders.length === 1, `An unsure Canvas match gave you ${reminders.length} "possible duplicate" reminders, not one.`);
      expect(reminders[0].dueDate === d.today(6) && links(reminders[0]), 'The "possible duplicate" reminder does not carry the assignment and its deadline.');
      expect(reminders[0].notesMarkdown?.includes(why), 'The "possible duplicate" reminder does not say which task it may be and why.');
      expect(tasks.some((t) => t.id === taskId && t.dueDate === d.today(5)), 'An unsure Canvas match changed or removed your own task.');
    },
    async 'the sync is unsure but gives no reason'(d) {
      await ownTask(d);
      await canvasSync(d, await unsure(d)).catch(() => null);
      expect(!(await courseTasks(d)).some((t) => /possible duplicate/i.test(t.text)), 'A "possible duplicate" reminder came with no word on which task it may be and why.');
    },
  },
} satisfies AppCheck;

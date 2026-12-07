import { expect, SetupFailed, type AppCheck } from '../kit/checks';
import { claimTask, workReport } from '../worlds/tasks';

export default {
  result: 'tasks.needs-me-notice',
  on: ['TASK_WORKER_NOTIFY'],
  ways: {
    async 'two handed tasks each come back with a question'(d) {
      const hour = new Date().getHours();
      if (hour < 9 || hour >= 23) throw new SetupFailed('the Journal sends these messages only from 09:00 to 23:00');
      for (const task of ['Email the landlord for the rent receipt', 'Ask the registrar for a transcript']) {
        const { taskId } = await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(5) });
        await d.post('/api/tasks/work/hand', { taskId, on: true });
      }
      const asked: string[] = [];
      for (const question of ['Which email address should it go from?', 'Paper or electronic transcript?']) {
        const run = (await claimTask(d))!;
        asked.push(run.taskId);
        await workReport(d, run, 'ask', { questions: [question] });
        await d.fiveMinutesPass();
      }
      const messages = (await d.sent()).filter((s) => s.via === 'telegram').map((s) => s.args[1]);
      expect(messages.length === 1, `You got ${messages.length} Telegram messages today about what needs you, not one.`);
      expect(messages[0].includes(asked[0]), 'The Telegram message does not link the task that needs you.');
    },
  },
} satisfies AppCheck;

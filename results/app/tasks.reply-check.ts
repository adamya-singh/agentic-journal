import { expect, SetupFailed, type AppCheck } from '../kit/checks';
import { claimTask, handedTask, workReport } from '../worlds/tasks';

export default {
  result: 'tasks.reply-check',
  on: ['TASK_WORKER_NOTIFY'],
  clock: '12:00',
  ways: {
    async 'the office replies two days after the email'(d) {
      const hour = d.now().getHours();
      if (hour < 9 || hour >= 23) throw new SetupFailed('the Journal sends these messages only from 09:00 to 23:00');
      const { taskId } = await handedTask(d);
      await workReport(d, (await claimTask(d))!, 'waiting', { on: 'Maple Court office' });
      await d.daysPass(2);
      const run = await claimTask(d);
      expect(run?.taskId === taskId, 'Two days after the email, nobody looks for the Maple Court office’s reply.');
      await workReport(d, run!, 'progress', { did: 'The Maple Court office replied by email with the November receipt attached.' });
      await workReport(d, run!, 'ask', { questions: ['The office sent the receipt. Save it with your rent records?'] });
      await d.fiveMinutesPass();
      const told = (await d.sent()).some((s) => s.via === 'telegram' && s.args[1].includes(taskId));
      expect(told, 'The Maple Court office replied, and you were not told.');
    },
  },
} satisfies AppCheck;

import { expect, type AppCheck } from '../kit/checks';
import { claimTask, handedTask, workReport } from '../worlds/tasks';

export default {
  result: 'tasks.no-reask',
  ways: {
    async 'he leaves the question open and hands the task over again'(d) {
      const { taskId } = await handedTask(d);
      await workReport(d, (await claimTask(d))!, 'ask', { questions: ['Which email address should the request go from?'] });
      await d.daysPass(2);
      await d.post('/api/tasks/work/hand', { taskId, on: true });
      const run = await claimTask(d);
      expect(run?.taskId !== taskId, 'While your answer to its question was still open, the task went back to the agent to ask again.');
    },
  },
} satisfies AppCheck;

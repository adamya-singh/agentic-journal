import { expect, SetupFailed, type AppCheck } from '../kit/checks';
import { claimTask, handedTask } from '../worlds/tasks';

export default {
  result: 'system.recovery',
  ways: {
    async 'OpenClaw dies while working a handed task'(d) {
      const { taskId } = await handedTask(d);
      if ((await claimTask(d))?.taskId !== taskId) throw new SetupFailed('setup failed: the worker did not take the handed task');
      await d.daysPass(1);
      await d.fiveMinutesPass();
      await d.daysPass(1);
      expect((await claimTask(d))?.taskId === taskId, 'A handed task whose worker run died was never picked up again.');
    },
  },
} satisfies AppCheck;

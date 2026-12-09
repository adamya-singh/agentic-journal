import { expect, type AppCheck } from '../kit/checks';
import { quietWeek, toHim } from '../worlds/system';

// The Journal's own scheduled passes; OpenClaw's crons (capture, feed, far side, practice) need the real agent.
export default {
  result: 'system.quiet-crons',
  on: ['TASK_WORKER_NOTIFY', 'FAR_SLICE_NOTIFY', 'JOB_REVIEW_NOTIFY', 'JOB_MESSAGE_NOTIFY'],
  ways: {
    async 'two days pass with nothing new for him'(d) {
      await quietWeek(d);
      for (let day = 0; day < 2; day++) {
        await d.fiveMinutesPass();
        await d.daysPass(1);
      }
      await d.fiveMinutesPass();
      expect((await toHim(d)).length === 0, 'A scheduled run with nothing new for you sent you a message.');
    },
  },
} satisfies AppCheck;

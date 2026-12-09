import { expect, type AppCheck } from '../kit/checks';
import { claim, question, queuedPosting, report } from '../worlds/jobs';

export default {
  result: 'jobs.plus-day',
  ways: {
    async 'he presses +1 day on an application waiting on a question'(d) {
      const { jobId } = await queuedPosting(d);
      await report(d, (await claim(d))!, 'record-questions', { questions: [question('why', 'Why do you want to work at Bluefin Analytics?')] });
      await d.post('/api/jobs/applications/autopilot', { action: 'extend', listingId: jobId, hours: 24 });
      expect(!(await claim(d)), 'After you pressed +1 day the worker could draft the answers at once.');
      await d.daysPass(1);
      expect((await claim(d))?.jobId === jobId, 'A day after you pressed +1 day the worker still could not draft the answers.');
    },
  },
} satisfies AppCheck;

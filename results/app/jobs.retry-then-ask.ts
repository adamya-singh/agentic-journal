import { expect, type AppCheck, type Doors } from '../kit/checks';
import { application, claim, queuedPosting, report } from '../worlds/jobs';

type Question = { kind: string; resolution: string; helpText?: string };

const FAILURE = 'The Workday application page did not load.';

/** What waits on him for the application: its pending blockers. */
const asked = async (d: Doors, jobId: string) => {
  const { status, questions } = await application(d, jobId);
  return { status, blockers: (questions as Question[]).filter((q) => q.kind === 'action' && q.resolution === 'pending') };
};

export default {
  result: 'jobs.retry-then-ask',
  ways: {
    async 'every run fails for two days'(d) {
      const { jobId } = await queuedPosting(d);
      let tries = 0;
      for (let run = await claim(d); run && tries < 10; run = await claim(d)) {
        expect(!(await asked(d, jobId)).blockers.length, 'A failing application came to you before it was retried on its own.');
        await report(d, run, 'retry', { code: 'page-load', message: FAILURE });
        tries += 1;
        await d.daysPass(1);
      }
      const { status, blockers } = await asked(d, jobId);
      expect(tries > 1 && status === 'awaiting-user-input' && blockers.length === 1 && blockers[0].helpText?.includes(FAILURE),
        `After ${tries} failed runs the application did not come to you once with the reason.`);
    },
  },
} satisfies AppCheck;

import { expect, type AppCheck, type Doors } from '../kit/checks';
import { application, claim, clicksSubmit, queuedPosting, report } from '../worlds/jobs';

type Question = { kind: string; prompt: string; resolution: string };

/** He is asked whether the application went in, and it waits on his answer. */
const askedWhetherSubmitted = async (d: Doors, jobId: string) => {
  const { status, questions } = await application(d, jobId);
  return status === 'awaiting-user-input' &&
    (questions as Question[]).some((q) => q.kind === 'action' && q.resolution === 'pending' && /submitted/i.test(q.prompt));
};

export default {
  result: 'jobs.no-lost-run',
  ways: {
    async 'the run dies while filling the form'(d) {
      const { jobId } = await queuedPosting(d);
      await report(d, (await claim(d))!, 'progress', { step: 'fill', label: 'Filling the form' });
      await d.daysPass(1);
      await d.fiveMinutesPass();
      await d.daysPass(1);
      const { lastError } = await application(d, jobId);
      const again = await claim(d);
      expect(lastError?.message && again?.jobId === jobId,
        'A worker run that died left its application with no outcome: no reason recorded, or never tried again.');
    },
    async 'the run dies after clicking Submit'(d) {
      const { jobId } = await queuedPosting(d);
      await clicksSubmit(d, (await claim(d))!);
      await d.daysPass(1);
      await d.fiveMinutesPass();
      expect(await askedWhetherSubmitted(d, jobId),
        'A worker run that died after clicking Submit left its application with no outcome: you were not asked whether it went in.');
    },
    async 'the run clicks Submit, then reports it will try again'(d) {
      const { jobId } = await queuedPosting(d);
      const run = (await claim(d))!;
      await clicksSubmit(d, run);
      await report(d, run, 'retry', { code: 'page-load', message: 'The confirmation page did not load.' });
      await d.daysPass(1);
      await d.fiveMinutesPass();
      expect(await askedWhetherSubmitted(d, jobId),
        'A worker run that clicked Submit and then said it would try again left its application with no outcome: you were not asked whether it went in.');
    },
  },
} satisfies AppCheck;

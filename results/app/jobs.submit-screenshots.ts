import { expect, type AppCheck } from '../kit/checks';
import { application, captures, claim, queuedPosting, report, submits } from '../worlds/jobs';

export default {
  result: 'jobs.submit-screenshots',
  ways: {
    async 'pages captured on a failed run, then submitted on the next'(d) {
      const { jobId } = await queuedPosting(d);
      const first = (await claim(d))!;
      await captures(d, first);
      await report(d, first, 'retry', { code: 'page-crash', message: 'The browser tab crashed before Submit.' });
      await d.daysPass(1);
      const next = (await claim(d))!;
      const stale = await report(d, next, 'submission-attempted').then(() => true, () => false);
      expect(!stale, 'Submit could be pressed with screenshots from an earlier attempt, not the one that submits.');
      await submits(d, next);
      const { screenshotCapture: shots, attemptCount } = await application(d, jobId);
      expect(shots?.completedAt && shots.attemptCount === attemptCount && shots.screenshots.length > 0,
        'The submitted application has no screenshots of its filled pages from the attempt that submitted it.');
    },
  },
} satisfies AppCheck;

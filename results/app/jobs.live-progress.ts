import { expect, type AppCheck } from '../kit/checks';
import { application, claim, queuedPosting, report } from '../worlds/jobs';

export default {
  result: 'jobs.live-progress',
  ways: {
    async 'the worker reaches question 5 of 12'(d) {
      const { jobId } = await queuedPosting(d);
      await report(d, (await claim(d))!, 'progress', { step: 'answer-questions', label: 'Question 5 of 12' });
      const { status, progress } = await application(d, jobId);
      expect(status === 'in-progress' && progress?.step === 'answer-questions' && progress.label === 'Question 5 of 12',
        'While the application is being worked, it does not show which step it is on.');
    },
  },
} satisfies AppCheck;

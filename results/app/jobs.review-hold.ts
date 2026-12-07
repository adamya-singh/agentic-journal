import { expect, type AppCheck } from '../kit/checks';
import { application, claim, draftedApplication } from '../worlds/jobs';

type Review = { listingId: string; status: string };

export default {
  result: 'jobs.review-hold',
  ways: {
    async 'the worker drafts an ordinary and an eligibility answer'(d) {
      const { jobId } = await draftedApplication(d);
      const { status } = await application(d, jobId);
      const waiting = ((await d.get('/api/jobs/applications/list')).reviewItems as Review[])
        .filter((r) => r.listingId === jobId && r.status === 'pending');
      expect(status === 'awaiting-user-input' && waiting.length === 2, 'The drafted answers do not wait for your review.');
      expect(!(await claim(d)), 'The worker can take the application back to submit before you reviewed its drafted answers.');
      await d.daysPass(2);
      expect(!(await claim(d)), 'Once the review deadline passed, the worker can submit an eligibility answer you never reviewed.');
    },
  },
} satisfies AppCheck;

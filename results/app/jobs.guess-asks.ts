import { expect, type AppCheck } from '../kit/checks';
import { draftedApplication } from '../worlds/jobs';

type Review = { listingId: string; status: string; answerUsed: string; clarificationPrompt: string };

export default {
  result: 'jobs.guess-asks',
  ways: {
    async 'the worker guesses two answers'(d) {
      const { jobId } = await draftedApplication(d);
      const asks = ((await d.get('/api/jobs/applications/list')).reviewItems as Review[])
        .filter((r) => r.listingId === jobId && r.status === 'pending');
      expect(asks.length === 2 && asks.every((r) => r.clarificationPrompt.includes(r.answerUsed)),
        'A guess on your application does not come back to you as a question naming what it picked.');
    },
  },
} satisfies AppCheck;

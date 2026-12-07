import { expect, type AppCheck } from '../kit/checks';
import { application, claim, queuedPosting, report } from '../worlds/jobs';

type Question = { id: string; kind: string; resolution: string };
const BLOCKER = 'Approve the Workday sign-in with the passkey on your phone.';

export default {
  result: 'jobs.blocker-again',
  ways: {
    async 'the same sign-in blocks the next run'(d) {
      const { jobId } = await queuedPosting(d);
      await report(d, (await claim(d))!, 'awaiting-action', { prompt: BLOCKER });
      const blocker = ((await application(d, jobId)).questions as Question[])[0];
      await d.post('/api/jobs/applications/answers', { listingId: jobId, responses: [{ questionId: blocker.id, answer: 'Approved it.' }] });
      await report(d, (await claim(d))!, 'awaiting-action', { prompt: BLOCKER });
      const { status, questions } = await application(d, jobId);
      const waiting = (questions as Question[]).filter((q) => q.kind === 'action' && q.resolution === 'pending');
      expect(status === 'awaiting-user-input' && waiting.length === 1,
        `After you answered it, the blocker reported again waits on you ${waiting.length} times, not once.`);
    },
  },
} satisfies AppCheck;

import { expect, type AppCheck } from '../kit/checks';
import { application, claim, clicksSubmit, employerEmails, queuedPosting, report } from '../worlds/jobs';

type Question = { kind: string; resolution: string };

export default {
  result: 'jobs.email-confirms-submit',
  ways: {
    async 'Submit went unconfirmed, then the employer wrote'(d) {
      const { jobId } = await queuedPosting(d);
      const run = (await claim(d))!;
      await clicksSubmit(d, run);
      await report(d, run, 'ambiguous-submission');
      await employerEmails(d, {
        listingId: jobId, stage: 'received', subject: 'We received your application', receivedAt: new Date().toISOString(),
      });
      const { status, questions } = await application(d, jobId);
      const asked = (questions as Question[]).some((q) => q.kind === 'action' && q.resolution === 'pending');
      expect(status === 'submitted' && !asked, 'After the employer wrote, you still have to confirm the application went through.');
    },
  },
} satisfies AppCheck;

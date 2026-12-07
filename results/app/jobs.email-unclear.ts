import { expect, type AppCheck } from '../kit/checks';
import { application, appliedJob, employerEmails } from '../worlds/jobs';

type Waiting = { suggestedListingIds: string[]; suggestedStage?: string };

export default {
  result: 'jobs.email-unclear',
  ways: {
    async 'a rejection the agent is unsure of'(d) {
      const jobId = await appliedJob(d, 'Bluefin Analytics');
      await employerEmails(d, { listingId: jobId, stage: 'rejected', confidence: 0.6, subject: 'An update on your candidacy' });
      await d.fiveMinutesPass();
      const pending = (await d.get('/api/jobs/applications/list')).emailUpdates.pending as Waiting[];
      expect(pending.some((p) => p.suggestedListingIds.includes(jobId) && p.suggestedStage === 'rejected'),
        'The unclear email does not wait for you with its guess.');
      expect((await application(d, jobId)).employerStage === undefined, 'The unclear email was applied without you.');
    },
  },
} satisfies AppCheck;

import { expect, type AppCheck } from '../kit/checks';
import { appliedJob, employerEmails, posting } from '../worlds/jobs';

export default {
  result: 'jobs.overview-counts',
  ways: {
    async 'three sent applications and one still queued'(d) {
      const invited = await appliedJob(d, 'Bluefin Analytics');
      const rejected = await appliedJob(d, 'Copperline Systems');
      await appliedJob(d, 'Driftwood Labs');
      await d.post('/api/jobs/add', posting('Ember Health', 'Software Engineer, New Grad'));
      await employerEmails(d, { listingId: invited, stage: 'interview' }, { listingId: rejected, stage: 'rejected' });
      const { submitted, counts, awaiting } = (await d.get('/api/jobs/overview')).metrics;
      const shown = `${submitted} sent, ${counts.interview} interview, ${counts.rejected} rejected, ${awaiting} waiting`;
      expect(shown === '3 sent, 1 interview, 1 rejected, 1 waiting',
        `The Overview shows ${shown}; the postings are 3 sent, 1 interview, 1 rejected, 1 waiting.`);
    },
  },
} satisfies AppCheck;

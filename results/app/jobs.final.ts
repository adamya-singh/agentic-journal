import { expect, type AppCheck } from '../kit/checks';
import { application, claim, posting, queuedPosting, report, submits } from '../worlds/jobs';

export default {
  result: 'jobs.final',
  ways: {
    async 'one submitted, one closed, both saved again'(d) {
      const { jobId: sent } = await queuedPosting(d);
      await submits(d, (await claim(d))!);
      const { listing } = await d.post('/api/jobs/add', posting('Copperline Systems', 'Software Engineer, New Grad'));
      await report(d, (await claim(d))!, 'closed', { reason: 'The posting no longer accepts applications.' });
      for (const id of [sent, listing.id]) await d.post('/api/jobs/update', { id, status: 'saved' });
      expect(!(await claim(d)), 'The worker was given a submitted or closed application to apply to again.');
      const statuses = `${(await application(d, sent)).status}, ${(await application(d, listing.id)).status}`;
      expect(statuses === 'submitted, closed', `Saving the postings again re-opened them: they read ${statuses}.`);
    },
  },
} satisfies AppCheck;

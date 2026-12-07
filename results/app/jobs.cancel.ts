import { expect, type AppCheck } from '../kit/checks';
import { application, claim, draftedApplication } from '../worlds/jobs';

export default {
  result: 'jobs.cancel',
  ways: {
    async 'cancel a drafted application'(d) {
      const { jobId } = await draftedApplication(d);
      await d.post('/api/jobs/applications/reviews', { listingId: jobId, action: 'cancel-application', reason: 'Not a fit after all.' });
      const listing = (await d.get('/api/jobs/list')).listings.find((l: { id: string }) => l.id === jobId);
      expect(listing.status === 'archived', 'The cancelled application’s posting is not archived.');
      await d.post('/api/jobs/update', { id: jobId, status: 'saved' });
      expect(!(await claim(d)) && (await application(d, jobId)).status === 'closed',
        'Saving the posting again re-opened the application you cancelled.');
    },
  },
} satisfies AppCheck;

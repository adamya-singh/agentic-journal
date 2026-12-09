import { expect, type AppCheck } from '../kit/checks';
import { posting, submits } from '../worlds/jobs';

export default {
  result: 'jobs.resume',
  ways: {
    async 'an ML posting, then a backend one'(d) {
      await d.post('/api/jobs/applications/control', { action: 'start' });
      /** The resume the worker's claim tells it to upload (`applications.py stage-resume --variant`). */
      const resumeFor = async (company: string, title: string) => {
        await d.post('/api/jobs/add', posting(company, title));
        const { claim } = await d.post('/api/jobs/applications/claim', {});
        await submits(d, { jobId: claim.listing.id, lease: claim.leaseToken });
        return claim.application.resumeVariant;
      };
      expect(await resumeFor('Bluefin Analytics', 'Machine Learning Engineer, New Grad') === 'mle',
        'The worker was told to upload the SWE resume to a machine learning posting.');
      expect(await resumeFor('Copperline Systems', 'Backend Engineer, New Grad') === 'swe',
        'The worker was told to upload the MLE resume to a backend posting.');
    },
    async 'he picks the SWE resume for an ML posting'(d) {
      const { listing } = await d.post('/api/jobs/add', posting('Bluefin Analytics', 'Machine Learning Engineer, New Grad'));
      await d.post('/api/jobs/applications/answers', { listingId: listing.id, resumeVariant: 'swe' });
      await d.post('/api/jobs/applications/control', { action: 'start' });
      const { claim } = await d.post('/api/jobs/applications/claim', {});
      expect(claim.application.resumeVariant === 'swe', 'The worker was not told to upload the resume you picked.');
    },
  },
} satisfies AppCheck;

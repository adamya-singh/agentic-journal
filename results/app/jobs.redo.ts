import { expect, type AppCheck } from '../kit/checks';
import { claim, draftedApplication } from '../worlds/jobs';

type Question = { id: string; resolution: string; redoRequest?: { instructions: string } };

export default {
  result: 'jobs.redo',
  ways: {
    async 'redo a drafted answer'(d) {
      const { jobId, why, degree } = await draftedApplication(d);
      await d.post('/api/jobs/applications/reviews', { reviewId: degree, action: 'confirm' });
      await d.post('/api/jobs/applications/reviews', { reviewId: why, action: 'redo', instructions: 'Mention the analytics course I took.' });
      const run = await claim(d);
      const back = run?.jobId === jobId && ((await d.get('/api/jobs/applications/list')).applications[jobId].questions as Question[])
        .find((q) => q.id === 'why');
      expect(back && back.resolution === 'pending' && back.redoRequest?.instructions === 'Mention the analytics course I took.',
        'The answer you sent back is not with the worker to redo with your note.');
    },
  },
} satisfies AppCheck;

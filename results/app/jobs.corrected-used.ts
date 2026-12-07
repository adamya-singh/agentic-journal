import { expect, type AppCheck } from '../kit/checks';
import { application, claim, draftedApplication, submits } from '../worlds/jobs';

type Sent = { prompt: string; answer?: string };

export default {
  result: 'jobs.corrected-used',
  ways: {
    async 'corrected in the review'(d) {
      const { jobId, why, degree } = await draftedApplication(d);
      await d.post('/api/jobs/applications/reviews', { reviewId: why, action: 'correct', answer: 'I use Bluefin dashboards every week.' });
      await d.post('/api/jobs/applications/reviews', { reviewId: degree, action: 'confirm' });
      await submits(d, (await claim(d))!);
      const sent = ((await application(d, jobId)).submissionSnapshot?.answers ?? []) as Sent[];
      expect(sent.find((a) => a.prompt.startsWith('Why'))?.answer === 'I use Bluefin dashboards every week.',
        'The submitted application has the drafted answer, not your correction.');
    },
  },
} satisfies AppCheck;

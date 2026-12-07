import { expect, type AppCheck, type Doors } from '../kit/checks';
import { claim, clicksSubmit, draftedApplication, report } from '../worlds/jobs';

type Question = { id: string; resolution: string; redoRequest?: { instructions: string } };
const NOTE = 'Mention the analytics course I took.';

/** He sends the "Why Bluefin?" answer back with a note; the worker's next claim must carry it. */
async function redone(d: Doors, jobId: string, why: string): Promise<boolean> {
  if (!(await d.post('/api/jobs/applications/reviews', { reviewId: why, action: 'redo', instructions: NOTE }).then(() => true, () => false))) return false;
  const run = await claim(d);
  const back = run?.jobId === jobId && ((await d.get('/api/jobs/applications/list')).applications[jobId].questions as Question[])
    .find((q) => q.id === 'why');
  return !!back && back.resolution === 'pending' && back.redoRequest?.instructions === NOTE;
}

export default {
  result: 'jobs.redo',
  ways: {
    async 'redo a drafted answer'(d) {
      const { jobId, why, degree } = await draftedApplication(d);
      await d.post('/api/jobs/applications/reviews', { reviewId: degree, action: 'confirm' });
      expect(await redone(d, jobId, why), 'The answer you sent back is not with the worker to redo with your note.');
    },
    async 'redo after the employer stopped the Submit'(d) {
      const { jobId, why, degree } = await draftedApplication(d);
      await d.post('/api/jobs/applications/reviews', { reviewId: degree, action: 'confirm' });
      await d.daysPass(2);
      const run = (await claim(d))!;
      await clicksSubmit(d, run);
      await report(d, run, 'awaiting-action', { prompt: 'Solve the CAPTCHA the Submit page shows.' });
      expect(await redone(d, jobId, why), 'After the employer stopped the Submit, the answer you sent back is not with the worker to redo with your note.');
    },
  },
} satisfies AppCheck;

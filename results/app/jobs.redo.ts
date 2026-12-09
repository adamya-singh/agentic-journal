import { expect, type AppCheck, type Doors } from '../kit/checks';
import { claim, clicksSubmit, draftedApplication, drafts, report } from '../worlds/jobs';

type Question = { id: string; resolution: string; redoRequest?: { instructions: string } };
type Review = { listingId: string; questionId: string; status: string; answerUsed: string; redoneFrom?: { instructions: string } };
const WHY = 'Why do you want to work at Bluefin Analytics?';
const NOTE = 'Mention the analytics course I took.';
const REDRAFT = 'I took an analytics course and want to build the tools it used.';

/** He sends the "Why Bluefin?" answer back with a note; the worker's next claim carries it and drafts again. */
async function redone(d: Doors, jobId: string, why: string, broken: string) {
  const sent = await d.post('/api/jobs/applications/reviews', { reviewId: why, action: 'redo', instructions: NOTE }).then(() => true, () => false);
  const run = sent ? await claim(d) : null;
  const back = run?.jobId === jobId && ((await d.get('/api/jobs/applications/list')).applications[jobId].questions as Question[])
    .find((q) => q.id === 'why');
  expect(back && back.resolution === 'pending' && back.redoRequest?.instructions === NOTE, `${broken}: it is not with the worker to redo with your note.`);
  await drafts(d, run!, { why: WHY }, { why: REDRAFT });
  const waiting = ((await d.get('/api/jobs/applications/list')).reviewItems as Review[])
    .filter((r) => r.listingId === jobId && r.questionId === 'why' && r.status === 'pending');
  expect(waiting.length === 1 && waiting[0].answerUsed === REDRAFT && waiting[0].redoneFrom?.instructions === NOTE,
    `${broken}: its new draft did not come back for your review beside your note.`);
}

export default {
  result: 'jobs.redo',
  ways: {
    async 'redo a drafted answer'(d) {
      const { jobId, why, degree } = await draftedApplication(d);
      await d.post('/api/jobs/applications/reviews', { reviewId: degree, action: 'confirm' });
      await redone(d, jobId, why, 'The answer you sent back');
    },
    async 'redo after the employer stopped the Submit'(d) {
      const { jobId, why, degree } = await draftedApplication(d);
      await d.post('/api/jobs/applications/reviews', { reviewId: degree, action: 'confirm' });
      await d.daysPass(2);
      const run = (await claim(d))!;
      await clicksSubmit(d, run);
      await report(d, run, 'awaiting-action', { prompt: 'Solve the CAPTCHA the Submit page shows.' });
      await redone(d, jobId, why, 'After the employer stopped the Submit, the answer you sent back');
    },
  },
} satisfies AppCheck;

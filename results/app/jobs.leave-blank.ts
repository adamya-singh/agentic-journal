import { expect, type AppCheck, type Doors } from '../kit/checks';
import { answers, application, claim, drafts, question, queuedPosting, report, submits, type Run } from '../worlds/jobs';

const PORTFOLIO = { id: 'portfolio', prompt: 'Portfolio website (optional)' };

const asked = (retainLease: boolean) => ({ retainLease, questions: [{ ...question(PORTFOLIO.id, PORTFOLIO.prompt), required: false }] });

/** The worker finds the optional portfolio field; `leaveBlank` is how he says to leave it empty. */
async function leftBlank(d: Doors, leaveBlank: (jobId: string, run: Run) => Promise<unknown>) {
  const { jobId } = await queuedPosting(d);
  await leaveBlank(jobId, (await claim(d))!);
  // The next run finds Simplify's autofill in the field again, then submits.
  const next = (await claim(d))!;
  await report(d, next, 'record-questions', { retainLease: true, questions: [{
    ...question(PORTFOLIO.id, PORTFOLIO.prompt), required: false, resolution: 'answered', answer: 'https://adamya.example.com',
  }] });
  await submits(d, next);
  const sent = ((await application(d, jobId)).submissionSnapshot?.answers ?? []) as { prompt: string; answer?: unknown }[];
  expect(sent.some((a) => a.prompt === PORTFOLIO.prompt && a.answer === undefined),
    'A field you said to leave blank was submitted filled in.');
}

export default {
  result: 'jobs.leave-blank',
  ways: {
    'asked, he skips it': (d) => leftBlank(d, async (jobId, run) => {
      await report(d, run, 'record-questions', asked(false));
      await answers(d, jobId, [{ questionId: PORTFOLIO.id, skip: true }]);
    }),
    'drafted, he presses Leave blank': (d) => leftBlank(d, async (_jobId, run) => {
      await report(d, run, 'record-questions', asked(true));
      await drafts(d, run, { [PORTFOLIO.id]: PORTFOLIO.prompt }, { [PORTFOLIO.id]: 'https://bluefin-fan.example.com' });
      const review = ((await d.get('/api/jobs/applications/list')).reviewItems as { id: string }[])[0];
      await d.post('/api/jobs/applications/reviews', { reviewId: review.id, action: 'leave-blank' });
    }),
  },
} satisfies AppCheck;

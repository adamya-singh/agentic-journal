import { expect, type AppCheck } from '../kit/checks';
import { application, claim, drafts, PNG, question, queuedPosting, report } from '../worlds/jobs';

const WHY = 'Why do you want to work at Bluefin Analytics?';

export default {
  result: 'jobs.answer-screenshot',
  ways: {
    async 'the worker drafts an answer and screenshots it on the form'(d) {
      const { jobId } = await queuedPosting(d);
      const run = (await claim(d))!;
      await report(d, run, 'record-questions', { retainLease: true, questions: [question('why', WHY)] });
      const form = new FormData();
      for (const [name, value] of Object.entries({ listingId: jobId, leaseToken: run.lease, questionId: 'why' })) form.set(name, value);
      form.set('image', new Blob([PNG], { type: 'image/png' }), 'why.png');
      await d.post('/api/jobs/applications/question-screenshots', form);
      await drafts(d, run, { why: WHY }, { why: 'I like data tools.' });
      const shot = (await application(d, jobId)).questions[0].answerScreenshot;
      const shown = shot && await d.get(`/api/jobs/applications/question-screenshots/${jobId}/${shot.id}`).then(Boolean, () => false);
      expect(shown, 'The drafted answer you review does not show the screenshot of that question on the form.');
    },
  },
} satisfies AppCheck;

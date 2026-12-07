import { expect, type AppCheck } from '../kit/checks';
import { application, claim, posting, question, queuedPosting, report, submits } from '../worlds/jobs';

const HEARD = 'How did you hear about this role?';

export default {
  result: 'jobs.answer-scope',
  ways: {
    async 'answered for one company, asked again by another'(d) {
      const { jobId: first } = await queuedPosting(d);
      await report(d, (await claim(d))!, 'record-questions', { questions: [question('heard', HEARD)] });
      await d.post('/api/jobs/applications/answers', { listingId: first, responses: [{ questionId: 'heard', answer: 'The Bluefin engineering blog' }] });
      await submits(d, (await claim(d))!);
      const { listing } = await d.post('/api/jobs/add', posting('Copperline Systems', 'Software Engineer, New Grad'));
      await report(d, (await claim(d))!, 'record-questions', { questions: [question('heard', HEARD)] });
      const asked = (await application(d, listing.id)).questions[0];
      expect(asked.resolution === 'pending' && asked.answer === undefined,
        'Your answer for Bluefin Analytics was filled in on the Copperline Systems application.');
    },
  },
} satisfies AppCheck;

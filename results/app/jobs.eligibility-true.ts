import { expect, type AppCheck } from '../kit/checks';
import { answers, application, claim, posting, question, queuedPosting, report, submits } from '../worlds/jobs';

const GRADUATION = question('graduation', 'When do you expect to graduate?');

export default {
  result: 'jobs.eligibility-true',
  ways: {
    async 'an old May 2027 answer, then the next application asks again'(d) {
      const { jobId } = await queuedPosting(d);
      await report(d, (await claim(d))!, 'record-questions', { questions: [GRADUATION] });
      await answers(d, jobId, [{ questionId: 'graduation', answer: 'May 2027' }]);
      await submits(d, (await claim(d))!);
      const { listing } = await d.post('/api/jobs/add', posting('Copperline Systems', 'Software Engineer, New Grad'));
      const { claim: next } = await d.post('/api/jobs/applications/claim', {});
      expect(next.candidateContext.expectedGraduation === '2027-01', 'The worker is not told your confirmed graduation date, January 2027.');
      await report(d, { jobId: listing.id, lease: next.leaseToken }, 'record-questions', { questions: [GRADUATION] });
      expect((await application(d, listing.id)).questions[0].answer !== 'May 2027',
        'The old May 2027 graduation date was filled in again instead of your confirmed January 2027.');
    },
  },
} satisfies AppCheck;

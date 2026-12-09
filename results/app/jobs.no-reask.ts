import { expect, type AppCheck } from '../kit/checks';
import { answers, application, claim, posting, question, queuedPosting, report, submits } from '../worlds/jobs';

type Question = { prompt: string; resolution: string };

const ASKED = [question('phone', 'Phone number'), question('relocate', 'Are you willing to relocate?', ['Yes', 'No'])];

export default {
  result: 'jobs.no-reask',
  ways: {
    async 'answered on one application, asked by the next'(d) {
      const { jobId } = await queuedPosting(d);
      await report(d, (await claim(d))!, 'record-questions', { questions: ASKED });
      await answers(d, jobId, [{ questionId: 'phone', answer: '732-555-0142' }, { questionId: 'relocate', answer: 'Yes' }]);
      await submits(d, (await claim(d))!);
      const { listing } = await d.post('/api/jobs/add', posting('Copperline Systems', 'Software Engineer, New Grad'));
      await report(d, (await claim(d))!, 'record-questions', { questions: ASKED });
      const { status, questions } = await application(d, listing.id);
      const again = (questions as Question[]).filter((q) => q.resolution !== 'answered').map((q) => q.prompt);
      expect(status !== 'awaiting-user-input' && !again.length,
        `You were asked again what you already answered: ${again.join('; ') || 'the application waits on you'}.`);
    },
  },
} satisfies AppCheck;

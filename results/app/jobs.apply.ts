import { expect, type AppCheck } from '../kit/checks';
import { application, claim, question, queuedPosting, report, submits } from '../worlds/jobs';

type Question = { prompt: string; resolution: string };

export default {
  result: 'jobs.apply',
  ways: {
    async 'the worker applies'(d) {
      const { jobId } = await queuedPosting(d);
      const run = await claim(d);
      expect(run?.jobId === jobId, 'The worker was not given the queued posting to apply to.');
      await submits(d, run!);
      const listing = (await d.get('/api/jobs/list')).listings.find((l: { id: string }) => l.id === jobId);
      expect(listing?.status === 'applied', 'The worker submitted the application but the posting does not read applied.');
    },
    async 'the worker stops at questions'(d) {
      const { jobId } = await queuedPosting(d);
      const run = (await claim(d))!;
      const asked = ['Do you have a portfolio link?', 'Describe a project you are proud of.'];
      await report(d, run, 'record-questions', { questions: asked.map((prompt, i) => question(`q${i}`, prompt)) });
      const { status, questions } = await application(d, jobId);
      const waiting = (questions as Question[]).filter((q) => q.resolution === 'pending').map((q) => q.prompt);
      expect(status === 'awaiting-user-input' && waiting.join('|') === asked.join('|'),
        'The application does not wait on you with exactly the questions the worker found.');
    },
  },
} satisfies AppCheck;

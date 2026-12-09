import { expect, type AppCheck } from '../kit/checks';
import { application, claim, drafts, queuedPosting, report } from '../worlds/jobs';

type Question = { id: string; answer?: unknown; resolution: string };

const PROMPTS = { start: 'Northwind Robotics (Software Intern) - Start Date', end: 'Northwind Robotics (Software Intern) - End Date' };

export default {
  result: 'jobs.employment-dates',
  ways: {
    async 'Simplify has the start date and not the end date'(d) {
      const { jobId } = await queuedPosting(d);
      const run = (await claim(d))!;
      const { attemptCount } = await application(d, jobId);
      const source = { experienceId: 'northwind-intern', field: 'start', value: '2025-05', attemptCount };
      await report(d, run, 'record-questions', { retainLease: true, questions: [
        { id: 'start', prompt: PROMPTS.start, required: true, kind: 'text', resolution: 'pending', dateSource: source },
        { id: 'end', prompt: PROMPTS.end, required: true, kind: 'text', resolution: 'pending' },
      ] });
      for (const answer of [{ start: '2025-06' }, { end: '2025-08' }, { start: '05/2025' }]) {
        await drafts(d, run, PROMPTS, answer).catch(() => undefined);
      }
      const dates = ((await application(d, jobId)).questions as Question[]).map((q) => `${q.id}: ${q.answer ?? q.resolution}`).join(', ');
      expect(dates === 'start: 05/2025, end: pending',
        `The work dates are ${dates}: the start date must be Simplify's and the end date, which Simplify lacks, must wait for you.`);
    },
  },
} satisfies AppCheck;

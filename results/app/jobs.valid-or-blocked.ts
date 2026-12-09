import { expect, type AppCheck } from '../kit/checks';
import { application, claim, drafts, queuedPosting, report } from '../worlds/jobs';

type Question = { id: string; answer?: unknown };

const PROMPTS = { team: 'Which team do you prefer?', why: 'Why Bluefin Analytics?' };

export default {
  result: 'jobs.valid-or-blocked',
  ways: {
    async 'the worker drafts a choice the form lacks and an answer over its limit'(d) {
      const { jobId } = await queuedPosting(d);
      const run = (await claim(d))!;
      await report(d, run, 'record-questions', { retainLease: true, questions: [
        { id: 'team', prompt: PROMPTS.team, required: true, kind: 'single-select', resolution: 'pending',
          options: ['Data', 'Platform'].map((o) => ({ value: o, label: o })) },
        { id: 'why', prompt: PROMPTS.why, required: true, kind: 'text', resolution: 'pending', helpText: 'Maximum 100 characters' },
      ] });
      const tries = [{ team: 'Machine Learning' }, { why: 'I like data tools. '.repeat(10).trim() }, { team: 'Data', why: 'I like data tools.' }];
      for (const answer of tries) await drafts(d, run, PROMPTS, answer).catch(() => undefined);
      const kept = ((await application(d, jobId)).questions as Question[]).map((q) => `${q.id}: ${q.answer}`).join(', ');
      expect(kept === 'team: Data, why: I like data tools.',
        `An answer that does not fit the form’s choices or length was kept to be submitted (${kept}).`);
    },
  },
} satisfies AppCheck;

import { expect, type AppCheck } from '../kit/checks';
import { application, claim, drafts, question, queuedPosting, report } from '../worlds/jobs';

const WHY = 'Why do you want to work at Bluefin Analytics?';
const ANSWER = 'I like data tools.';

export default {
  result: 'jobs.qa-doc',
  ways: {
    async 'a draft whose Q&A Doc line does not say it is the agent’s, for which job'(d) {
      const { jobId } = await queuedPosting(d);
      const run = (await claim(d))!;
      await report(d, run, 'record-questions', { retainLease: true, questions: [question('why', WHY)] });
      const docAppend = { status: 'saved', attemptedAt: new Date().toISOString(), entry: `${WHY} ${ANSWER}` };
      const unmarked = await report(d, run, 'record-auto-answers', {
        answers: [{ questionId: 'why', answer: ANSWER, confidence: 0.8, assumptions: [], docAppend }],
      }).then(() => true, () => false);
      await drafts(d, run, { why: WHY }, { why: ANSWER }).catch(() => undefined);
      const entry = (await application(d, jobId)).questions[0].generatedAnswer?.docAppend.entry as string | undefined;
      expect(!unmarked && entry === `openclaw - ${WHY} (Bluefin Analytics — Software Engineer, New Grad) ${ANSWER}`,
        'A drafted answer was kept without its Q&A Doc line marked as the agent’s, with the company and role.');
    },
  },
} satisfies AppCheck;

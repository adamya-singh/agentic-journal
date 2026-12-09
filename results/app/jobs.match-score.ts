import { expect, type AppCheck } from '../kit/checks';
import { application, claim, queuedPosting, report, submits } from '../worlds/jobs';

export default {
  result: 'jobs.match-score',
  ways: {
    async 'Simplify shows 82, then the application goes in'(d) {
      const { jobId } = await queuedPosting(d);
      const run = (await claim(d))!;
      await report(d, run, 'record-resume-match', { score: 82, label: 'Strong Resume Match', keywordsMatched: 4, keywordsTotal: 5 });
      await submits(d, run);
      expect((await application(d, jobId)).resumeMatch?.score === 82, 'The application does not show the resume match score Simplify showed.');
    },
  },
} satisfies AppCheck;

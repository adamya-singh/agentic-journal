import { expect, type AppCheck } from '../kit/checks';
import { application, claim, clicksSubmit, queuedPosting, report } from '../worlds/jobs';

type Question = { kind: string; resolution: string };

export default {
  result: 'jobs.submitted-proof',
  ways: {
    async 'Submit is clicked and the employer shows no confirmation'(d) {
      const { jobId } = await queuedPosting(d);
      const run = (await claim(d))!;
      await clicksSubmit(d, run);
      const unproven = await report(d, run, 'submitted', {}).then(() => true, () => false);
      expect(!unproven && (await application(d, jobId)).status !== 'submitted',
        'The application reads Submitted with no confirmation from the employer.');
      const again = await report(d, run, 'submission-attempted').then(() => true, () => false);
      await report(d, run, 'ambiguous-submission');
      const { status, questions } = await application(d, jobId);
      const asked = (questions as Question[]).some((q) => q.kind === 'action' && q.resolution === 'pending');
      expect(status === 'awaiting-user-input' && asked, 'You were not asked whether the application went in.');
      expect(!again && !(await claim(d)), 'Submit could be pressed a second time on the same application.');
    },
  },
} satisfies AppCheck;

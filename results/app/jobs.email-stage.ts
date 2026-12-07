import { expect, type AppCheck } from '../kit/checks';
import { application, appliedJob, employerEmails } from '../worlds/jobs';

export default {
  result: 'jobs.email-stage',
  ways: {
    async 'an interview invitation and a rejection'(d) {
      const invited = await appliedJob(d, 'Bluefin Analytics');
      const rejected = await appliedJob(d, 'Copperline Systems');
      const quiet = await appliedJob(d, 'Driftwood Labs');
      await employerEmails(d,
        { listingId: invited, stage: 'interview', subject: 'Schedule your Bluefin interview' },
        { listingId: rejected, stage: 'rejected', subject: 'Your Copperline application' });
      const stage = async (jobId: string) => (await application(d, jobId)).employerStage;
      expect(await stage(invited) === 'interview', 'An interview invitation did not move its application to Interview.');
      expect(await stage(rejected) === 'rejected', 'A rejection did not move its application to Rejected.');
      expect(await stage(quiet) === undefined, 'An application nobody wrote about changed stage.');
    },
  },
} satisfies AppCheck;

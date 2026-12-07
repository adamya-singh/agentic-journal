import { expect, type AppCheck } from '../kit/checks';
import { appliedJobWithOa, employerEmails } from '../worlds/jobs';

type Step = { taskId: string; kind: string; open: boolean };

export default {
  result: 'jobs.thread',
  ways: {
    async 'OA done, interview next'(d) {
      const { jobId, taskId } = await appliedJobWithOa(d);
      await d.post('/api/tasks/today/complete', { taskId, listType: 'have-to-do', date: d.today(), completed: true });
      await employerEmails(d, { listingId: jobId, stage: 'interview', subject: 'Schedule your Northwind interview' });
      const steps = (await d.get(`/api/jobs/thread?id=job-${jobId}`)).data.steps as Step[];
      expect(steps.some((s) => s.taskId === taskId && !s.open), 'The job’s thread does not show the finished OA step.');
      expect(steps.some((s) => s.kind === 'interview' && s.open), 'The job’s thread does not show the interview as its next step.');
    },
  },
} satisfies AppCheck;

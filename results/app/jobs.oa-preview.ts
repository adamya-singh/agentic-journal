import { expect, type AppCheck } from '../kit/checks';
import { appliedJob, employerEmails, oaTaskId } from '../worlds/jobs';
import { listed } from '../worlds/tasks';

const PAGE = '# Northwind Robotics coding assessment\n\nThree questions in Python, Java or C++, 90 minutes. One attempt: the timer starts when you press Begin.\n';
const SUMMARY = 'Three coding questions in 90 minutes; one attempt, the timer starts at Begin.';

export default {
  result: 'jobs.oa-preview',
  ways: {
    async 'OpenClaw saves what the OA page shows'(d) {
      const jobId = await appliedJob(d, 'Northwind Robotics');
      await employerEmails(d, {
        listingId: jobId, stage: 'assessment', subject: 'Your Northwind online assessment',
        assessmentUrl: 'https://assess.example.com/northwind/start?invite=91c2',
      });
      const taskId = (await oaTaskId(d, jobId))!;
      const page = await d.agentFile('oa-preview/northwind.md', PAGE);
      await d.journal('oa-preview.ts', 'save', '--listing', jobId, '--file', page, '--summary', SUMMARY);
      const task = await listed(d, taskId);
      expect(task, 'Saving what the OA page shows took the OA task off your list, as if the OA were started.');
      expect(task.notesMarkdown?.includes(SUMMARY), 'The OA task does not say what the OA page shows.');
    },
  },
} satisfies AppCheck;

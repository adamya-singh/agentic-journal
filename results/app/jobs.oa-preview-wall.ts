import { expect, type AppCheck } from '../kit/checks';
import { appliedJob, employerEmails, oaTaskId } from '../worlds/jobs';
import { listed } from '../worlds/tasks';

const WALL = 'The link has expired: the page asks you to request a new invitation from Northwind.';

export default {
  result: 'jobs.oa-preview-wall',
  ways: {
    async 'OpenClaw opens an expired OA link'(d) {
      const jobId = await appliedJob(d, 'Northwind Robotics');
      await employerEmails(d, {
        listingId: jobId, stage: 'assessment', subject: 'Your Northwind online assessment',
        assessmentUrl: 'https://assess.example.com/northwind/start?invite=91c2',
      });
      const taskId = (await oaTaskId(d, jobId))!;
      const page = await d.agentFile('oa-preview/northwind.md', '# This invitation has expired\n\nAsk your recruiter for a new link.\n');
      await d.journal('oa-preview.ts', 'save', '--listing', jobId, '--file', page, '--status', 'blocked', '--summary', WALL);
      const notes = (await listed(d, taskId))?.notesMarkdown ?? '';
      expect(/could not see the assessment/i.test(notes) && notes.includes(WALL), 'The OA task does not say plainly what stopped the preview.');
    },
  },
} satisfies AppCheck;

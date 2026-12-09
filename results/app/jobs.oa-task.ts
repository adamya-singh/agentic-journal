import { expect, type AppCheck } from '../kit/checks';
import { appliedJob, employerEmails, oaTaskId } from '../worlds/jobs';
import { haveToDo, listed } from '../worlds/tasks';

export default {
  result: 'jobs.oa-task',
  ways: {
    async 'an OA invitation with a link and a deadline'(d) {
      const jobId = await appliedJob(d, 'Bluefin Analytics');
      const link = 'https://assess.example.com/bluefin/start?invite=7f3a';
      await employerEmails(d, {
        listingId: jobId, stage: 'assessment', subject: 'Your Bluefin coding challenge',
        assessmentUrl: link, deadline: `${d.today(3)}T12:00:00-05:00`,
      });
      const taskId = await oaTaskId(d, jobId);
      const task = taskId && await listed(d, taskId);
      expect(task, 'The OA email did not give you an OA task.');
      expect(task.notesMarkdown?.includes(link), 'The OA task does not have the link to start the assessment.');
      expect(task.dueDate === d.today(3), 'The OA task is not due on the date the email gives.');
    },
    async 'three copies of the same OA email'(d) {
      const jobId = await appliedJob(d, 'Bluefin Analytics');
      const copy = {
        listingId: jobId, stage: 'assessment', subject: 'Your Bluefin coding challenge',
        assessmentUrl: 'https://assess.example.com/bluefin/start?invite=7f3a', deadline: `${d.today(3)}T12:00:00-05:00`,
      };
      for (let i = 0; i < 3; i++) await employerEmails(d, copy);
      const tasks = (await haveToDo(d)).filter((t) => t.notesMarkdown?.includes('Online assessment from **Bluefin Analytics**'));
      expect(tasks.length === 1, `Three copies of one OA email gave you ${tasks.length} OA tasks.`);
    },
  },
} satisfies AppCheck;

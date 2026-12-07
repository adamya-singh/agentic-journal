import { expect, type AppCheck, type Doors } from '../kit/checks';
import { appliedJob, employerEmails, oaTaskId } from '../worlds/jobs';

/** Where the task card's Start here goes. */
const startHere = async (d: Doors, taskId: string) => (await d.get(`/api/tasks/brief?id=${taskId}`)).data.next?.href;

export default {
  result: 'home.card-link',
  ways: {
    async 'a Canvas homework whose notes also link the course'(d) {
      const assignment = 'https://rutgers.instructure.com/courses/31842/assignments/402117';
      const { taskId } = await d.post('/api/tasks/add', {
        task: 'Homework 4', listType: 'have-to-do', dueDate: d.today(2),
        notesMarkdown: `Course: [Linear Algebra](https://rutgers.instructure.com/courses/31842)\nAssignment: [Homework 4](${assignment})`,
      });
      expect(await startHere(d, taskId) === assignment, 'Start here on a homework does not open the homework itself.');
    },
    async 'an online assessment from a job'(d) {
      const jobId = await appliedJob(d, 'Bluefin Analytics');
      const link = 'https://assess.example.com/bluefin/start?invite=7f3a';
      await employerEmails(d, { listingId: jobId, stage: 'assessment', subject: 'Your Bluefin coding challenge', assessmentUrl: link });
      expect(await startHere(d, (await oaTaskId(d, jobId))!) === link, 'Start here on an OA does not open the assessment.');
    },
  },
} satisfies AppCheck;

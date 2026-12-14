import { expect, type AppCheck } from '../kit/checks';
import { onSky, sky } from '../worlds/home';
import { bookingStep, newYork } from '../worlds/jobs';

export default {
  result: 'tasks.waiting-on-them',
  ways: {
    async 'he sent the housing form a day late and tells the chat only the reply is left'(d) {
      const { taskId } = await d.post('/api/tasks/add', { task: 'Send the housing form to the Busch housing office', listType: 'have-to-do', dueDate: d.today(-1) });
      // The task chat records it, through the progress door it is told to use.
      await d.post('/api/tasks/progress', { taskId, did: 'He emailed the signed form to the Busch housing office.', waitingOn: 'Busch housing office', partDone: true });
      const shown = ((await sky(d)).horizon.waiting as { id: string; waitingOn?: string }[]).find((t) => t.id === taskId);
      expect(shown?.waitingOn === 'Busch housing office', 'A task where only the housing office’s reply is left does not show as waiting on them.');
      expect(!(await onSky(d, taskId)), 'A task where only the housing office’s reply is left still shows as yours to do or overdue.');
    },
    async 'a job waits on the recruiter while OpenClaw asks whether his booking took place'(d) {
      // He picked a pre-screen slot on the employer's page; only the recruiter's calendar invite is left. With no
      // proof, the job's chat records the wait and asks him whether the booking step took place.
      const { job, stepId, stepText } = await bookingStep(3)(d);
      const recruiter = 'Lakeview Systems recruiting to send the calendar invite';
      const { asked } = (await d.post('/api/tasks/progress', {
        taskId: job, did: 'Adamya picked a pre-screen slot on the Lakeview Systems scheduling page.', waitingOn: recruiter, partDone: true,
        happened: { taskId: stepId, at: newYork(d.today(-2), '19:31') },
      })).data;
      expect(asked, 'OpenClaw said the booking took place, and you were not asked to confirm it.');
      const shown = ((await sky(d)).horizon.waiting as { id: string; waitingOn?: string }[]).find((t) => t.id === stepId);
      expect(shown?.waitingOn === recruiter, `“${stepText}”, where only the recruiter’s invite is left and OpenClaw’s question is open, does not show as waiting on them.`);
      expect(!(await onSky(d, stepId)), `“${stepText}”, where only the recruiter’s invite is left, still shows as yours to do or overdue while OpenClaw’s question is open.`);
    },
  },
} satisfies AppCheck;

import { expect, type AppCheck } from '../kit/checks';
import { approvedEmail, claimTask, items, workReport } from '../worlds/tasks';

export default {
  result: 'tasks.sent-once',
  ways: {
    async 'the run stops while sending the approved email, and he says it went'(d) {
      const { taskId, itemId } = await approvedEmail(d);
      const run = (await claimTask(d))!;
      await workReport(d, run, 'attempted', { what: 'Sending the approved email to the Maple Court office', itemId });
      await workReport(d, run, 'retry', { why: 'The browser closed before the send was confirmed.' });
      const asked = (await items(d, taskId)).find((i) => i.kind === 'sent-check' && i.status === 'pending');
      expect(asked && asked.text.startsWith('Did this go out?'), 'When the agent could not tell whether the email went out, you were not asked "Did this go out?".');
      await d.post('/api/tasks/work/answer', { taskId, itemId: asked.id, decision: 'answer', answer: 'Yes, it went.' });
      const next = (await claimTask(d))!;
      const again = await workReport(d, next, 'attempted', { what: 'Sending the approved email again', itemId }).then(() => true, () => false);
      expect(!again, 'An approved email the agent had already tried to send was let go out a second time.');
    },
  },
} satisfies AppCheck;

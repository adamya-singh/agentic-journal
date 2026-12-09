import { expect, type AppCheck } from '../kit/checks';
import { claimTask, email, handedTask, items, workReport } from '../worlds/tasks';

type Item = { id: string; text: string };

export default {
  result: 'tasks.no-act-without-yes',
  ways: {
    async 'two drafted emails, one approved and one declined'(d) {
      const { taskId } = await handedTask(d);
      const run = (await claimTask(d))!;
      const drafts = [email('office@maplecourt.example', 'November rent receipt'), email('manager@maplecourt.example', 'parking pass')];
      await workReport(d, run, 'propose', { approvals: drafts });
      const [yes, no] = (await d.get(`/api/tasks/work?taskId=${taskId}`)).data.record.items as Item[];
      await d.post('/api/tasks/work/answer', { taskId, itemId: yes.id, decision: 'approve' });
      await d.post('/api/tasks/work/answer', { taskId, itemId: no.id, decision: 'decline' });
      const next = (await claimTask(d))!;
      const tries = async (item: Item) => workReport(d, next, 'attempted', { what: item.text, itemId: item.id }).then(() => true, () => false);
      expect(!(await tries(no)), 'The worker was let send an email you declined.');
      expect(await tries(yes), 'The worker was not let send the email you approved.');
    },
    async 'he edits the drafted email, then approves it'(d) {
      const { taskId } = await handedTask(d);
      await workReport(d, (await claimTask(d))!, 'propose', { approvals: [email('office@maplecourt.example', 'November rent receipt')] });
      const [item] = await items(d, taskId);
      const edited = { to: 'billing@maplecourt.example', subject: 'Receipt for unit 4B', body: 'Hello,\n\nPlease send the November receipt for unit 4B.\n\nAdamya', channel: 'email from adamya@rutgers.example' };
      await d.post('/api/tasks/work/answer', { taskId, itemId: item.id, decision: 'approve', editedDetail: edited });
      // What the worker reads before it sends (`task_worker.py item`): the account, the person and the text.
      await d.cliOnce('agentic-journal-task-worker', 'task_worker.py', 'claim');
      const sends = await d.cliOnce('agentic-journal-task-worker', 'task_worker.py', 'item', '--id', item.id);
      expect(sends.mayAct && sends.channel === edited.channel && sends.to === edited.to && sends.body === edited.body,
        'The worker was handed the drafted email, not the account, person and text you approved.');
    },
  },
} satisfies AppCheck;

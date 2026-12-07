import { expect, type AppCheck } from '../kit/checks';
import { claimTask, email, handedTask, workReport } from '../worlds/tasks';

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
  },
} satisfies AppCheck;

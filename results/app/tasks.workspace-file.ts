import { expect, type AppCheck } from '../kit/checks';

const FIRST = 'Hello,\n\nCould you send me the November rent receipt?\n\nThank you,\nAdamya\n';
const SECOND = 'Hello,\n\nCould you send me the November and December rent receipts?\n\nThank you,\nAdamya\n';

export default {
  result: 'tasks.workspace-file',
  ways: {
    async 'OpenClaw writes a draft, shows it, then writes it again'(d) {
      const { taskId } = await d.post('/api/tasks/add', { task: 'Get the November rent receipt', listType: 'have-to-do', dueDate: d.today(5) });
      await d.agentFile('rent-receipt/email-draft.md', FIRST);
      await d.post('/api/tasks/workspace', { taskId, action: 'block', block: { kind: 'file', id: 'email-draft', path: 'rent-receipt/email-draft.md' } });
      const shown = () => d.get(`/api/tasks/files?id=${taskId}&block=email-draft&raw=1`).catch(() => null);
      expect(await shown() === FIRST, 'The task workspace does not show the file OpenClaw wrote.');
      await d.agentFile('rent-receipt/email-draft.md', SECOND);
      expect(await shown() === SECOND, 'After OpenClaw wrote the file again, the task workspace still shows the old one.');
    },
  },
} satisfies AppCheck;

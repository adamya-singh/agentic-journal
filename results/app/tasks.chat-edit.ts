import { expect, type AppCheck } from '../kit/checks';
import { handedTask } from '../worlds/tasks';

type Block = { id: string; kind: string; body?: string };

export default {
  result: 'tasks.chat-edit',
  ways: {
    async 'he asks the chat to draft the email in the Work tab'(d) {
      const { taskId } = await handedTask(d);
      // OpenClaw's change, through the workspace door its chat is told to use.
      const body = 'Hello,\n\nCould you send me the receipt for my November rent?\n\nThank you,\nAdamya';
      await d.post('/api/tasks/workspace', {
        taskId, action: 'block', block: { kind: 'letter', id: 'receipt-email', to: 'office@maplecourt.example', subject: 'November rent receipt', body },
      });
      const shown = (await d.get(`/api/tasks/hook-work?id=${taskId}`)).data?.blocks as Block[] | undefined;
      expect(shown?.some((b) => b.id === 'receipt-email' && b.body === body), 'The email the chat wrote is not in the Work tab.');
    },
    async 'he asks the chat to write the email as a file'(d) {
      const { taskId } = await handedTask(d);
      // OpenClaw makes the file in its workspace folder and shows it, through the workspace door its chat is told to use.
      const body = 'Hello,\n\nCould you send me the receipt for my November rent?\n\nThank you,\nAdamya\n';
      await d.agentFile('rent-receipt/receipt-email.md', body);
      await d.post('/api/tasks/workspace', { taskId, action: 'block', block: { kind: 'file', id: 'receipt-email', path: 'rent-receipt/receipt-email.md' } });
      const shown = await d.get(`/api/tasks/files?id=${taskId}&block=receipt-email&raw=1`).catch(() => null);
      expect(shown === body, 'The file the chat wrote is not in the task workspace.');
    },
  },
} satisfies AppCheck;

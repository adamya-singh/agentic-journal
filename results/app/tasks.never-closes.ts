import { expect, type AppCheck } from '../kit/checks';
import { claimTask, handedTask, items, listed, workReport } from '../worlds/tasks';

export default {
  result: 'tasks.never-closes',
  ways: {
    async 'the worker finds the receipt already came'(d) {
      const { taskId } = await handedTask(d);
      const before = JSON.stringify(await listed(d, taskId));
      const evidence = 'The Maple Court office emailed the November receipt on Dec 2 (inbox, subject "Your receipt").';
      await workReport(d, (await claimTask(d))!, 'looks-done', { text: evidence });
      expect(JSON.stringify(await listed(d, taskId)) === before, 'A task that looked finished was closed, re-dated or changed without you.');
      const asked = (await items(d, taskId)).find((i) => i.status === 'pending' && i.text.includes(evidence));
      expect(asked, 'A task that looks finished did not show you the evidence and ask you.');
    },
  },
} satisfies AppCheck;

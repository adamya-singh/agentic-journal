import { expect, type AppCheck } from '../kit/checks';
import { agentAdds, farShown, farTask } from '../worlds/home';

export default {
  result: 'home.agent-mark',
  ways: {
    async 'the agent adds a task, he approves it, and the agent tries to take it back'(d) {
      const [{ taskId }] = await agentAdds(d, farTask('inbox:library:fine', 'Pay the library fine', 'The library emailed about a fine.'));
      expect((await farShown(d, taskId))?.theirs === true, 'A task the agent added does not say so.');
      await d.post('/api/tasks/far/approve', { taskId });
      await d.journal('far-side.ts', 'withdraw', '--key', 'inbox:library:fine', '--why', 'The fine looks paid.').catch(() => null);
      const shown = await farShown(d, taskId);
      expect(shown && !shown.theirs, 'After you pressed Approve, the task is still not yours.');
    },
  },
} satisfies AppCheck;

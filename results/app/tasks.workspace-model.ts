import { expect, type AppCheck } from '../kit/checks';
import { chats, handedTask } from '../worlds/tasks';

export default {
  result: 'tasks.workspace-model',
  ways: {
    async 'Deep 2 at high effort, then a message'(d) {
      const { taskId } = await handedTask(d);
      await d.post('/api/tasks/brief-chat', { action: 'model', taskId, model: 'acme/deep-2' });
      await d.post('/api/tasks/brief-chat', { action: 'thinking', taskId, thinking: 'high' });
      await chats(d, taskId, 'Draft the email to the landlord.');
      const turn = (await d.sent()).find((s) => s.via === 'openclaw' && s.args[0] === 'agent')?.args ?? [];
      const flag = (name: string) => (turn.includes(name) ? turn[turn.indexOf(name) + 1] : undefined);
      expect(flag('--model') === 'acme/deep-2' && flag('--thinking') === 'high',
        `The chat's next turn ran on ${flag('--model') ?? 'the default model'} at ${flag('--thinking') ?? 'the default effort'}, not Deep 2 at high.`);
    },
  },
} satisfies AppCheck;

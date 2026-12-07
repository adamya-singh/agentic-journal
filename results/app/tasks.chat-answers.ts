import { expect, type AppCheck } from '../kit/checks';
import { chats, handedTask } from '../worlds/tasks';

export default {
  result: 'tasks.chat-answers',
  ways: {
    async 'he writes while OpenClaw cannot answer'(d) {
      const { taskId } = await handedTask(d);
      const thread = await chats(d, taskId, 'What does the landlord need from me?');
      const answered = thread.messages.some((m) => m.role === 'openclaw') || /\w+ \w+/.test(thread.error ?? '');
      expect(!thread.pending && answered, 'The task chat stayed silent: no reply and no failure message.');
    },
  },
} satisfies AppCheck;

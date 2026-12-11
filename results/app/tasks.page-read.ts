import { expect, type AppCheck, type Doors } from '../kit/checks';
import { examTask, fillsIn } from '../worlds/tasks';

/** What the chat was told with his message: the n-th OpenClaw turn's message (from 1), once it went out. */
async function told(d: Doors, n: number): Promise<string> {
  for (let tries = 0; tries < 60; tries++) {
    const turn = (await d.sent()).filter((s) => s.via === 'openclaw' && s.args[0] === 'agent')[n - 1]?.args;
    if (turn) return turn[turn.indexOf('--message') + 1] ?? '';
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return '';
}
const onPage = { kind: 'file', label: 'Practice midterm', block: 'exam' };
const send = (d: Doors, taskId: string, text: string, threadId?: string) =>
  d.post('/api/tasks/brief-chat', { action: 'send', taskId, text, about: onPage, ...(threadId ? { threadId } : {}) });

export default {
  result: 'tasks.page-read',
  ways: {
    async 'he answers on the page and asks the chat to check it'(d) {
      const { taskId, block } = await examTask(d);
      await fillsIn(d, taskId, block, { answers: { q1: 'Vanishing gradients through the sigmoid layers' } });
      await send(d, taskId, 'Check my answer on this page.');
      const message = await told(d, 1);
      expect(message !== '', 'Asking the chat about the page sent OpenClaw nothing.');
      expect(message.includes('Vanishing gradients through the sigmoid layers'), 'The chat was not told what he filled in on the page he asked about.');
    },
    // In the test Journal OpenClaw never answers, so each turn of a chat is told the workspace in full; that a turn told
    // only where he is (nothing else changed) also carries his answers is checked in scripts/task-page.test.ts.
    async 'he changes his answer and asks the same chat again'(d) {
      const { taskId, block } = await examTask(d);
      await fillsIn(d, taskId, block, { answers: { q1: 'Overfitting' } });
      const { id } = (await send(d, taskId, 'Check my answer on this page.')).data as { id: string };
      await told(d, 1);
      for (let tries = 0; tries < 60 && (await d.get(`/api/tasks/brief-chat?id=${taskId}&list=1&thread=${id}`)).data.thread.pending; tries++) await new Promise((r) => setTimeout(r, 500));
      await fillsIn(d, taskId, block, { answers: { q1: 'Vanishing gradients, so the early layers barely learn' } });
      await send(d, taskId, 'I changed it. Is it right now?', id);
      const message = await told(d, 2);
      expect(message !== '', 'Asking the chat again sent OpenClaw nothing.');
      expect(message.includes('Vanishing gradients, so the early layers barely learn'), 'Asked again in the same chat, it was not told his new answer on the page.');
    },
  },
} satisfies AppCheck;

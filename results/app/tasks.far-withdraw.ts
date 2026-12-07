import { expect, type AppCheck } from '../kit/checks';
import { sky } from '../worlds/home';

/** A task OpenClaw adds to the far side, as its skill writes one. */
const farTask = (key: string, title: string, why: string) => ({
  key, source: 'inbox', title, what: title, why, next: 'Reply to the email.',
});

export default {
  result: 'tasks.far-withdraw',
  ways: {
    async 'OpenClaw takes back its tasks, one of them approved'(d) {
      const own = (await d.post('/api/tasks/add', { task: 'Sort the winter clothes', listType: 'have-to-do' })).taskId as string;
      const file = await d.agentFile('far-tasks.json', JSON.stringify([
        farTask('inbox:bursar:refund', 'Ask the bursar about the housing refund', 'The refund has not arrived.'),
        farTask('inbox:library:fine', 'Pay the library fine', 'The library emailed about a fine.'),
      ]));
      const [refund, fine] = ((await d.journal('far-side.ts', 'add', '--file', file)).data.tasks as { taskId: string }[]).map((t) => t.taskId);
      await d.post('/api/tasks/far/approve', { taskId: fine });
      await d.journal('far-side.ts', 'withdraw', '--key', 'inbox:bursar:refund', '--why', 'The bursar sent the refund.');
      await d.journal('far-side.ts', 'withdraw', '--key', 'inbox:library:fine', '--why', 'The fine looks paid.').catch(() => {});
      const ids = ((await sky(d)).far.tasks as { id: string }[]).map((t) => t.id);
      expect(!ids.includes(refund), 'A far-side task whose reason is gone was not withdrawn.');
      expect(ids.includes(fine) && ids.includes(own), 'One of your own tasks was withdrawn from the far side.');
    },
  },
} satisfies AppCheck;

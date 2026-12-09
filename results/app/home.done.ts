import { expect, type AppCheck, type Doors } from '../kit/checks';
import { openTask, sky } from '../worlds/home';
import { listed } from '../worlds/tasks';

/** He marks the task done at `at` one way, and later presses that way's undo. */
async function doneAndUndone(d: Doors, at: Date, done: (taskId: string) => Promise<() => Promise<unknown>>) {
  const { taskId } = await openTask(d);
  const undo = await done(taskId);
  const cleared = (await sky(d)).horizon.cleared.find((c: { id: string }) => c.id === taskId);
  expect(!(await listed(d, taskId)) && cleared, 'The task you marked done is still open.');
  expect(cleared.day === at.toLocaleDateString('en-US', { weekday: 'short' }), 'The task is done, but not at the time you said.');
  await undo();
  expect(await listed(d, taskId) && !(await sky(d)).horizon.cleared.some((c: { id: string }) => c.id === taskId),
    'Undo did not bring the task back.');
}

export default {
  result: 'home.done',
  ways: {
    async 'the sky’s Done, at yesterday 3 PM'(d) {
      const at = new Date(`${d.today(-1)}T15:00:00`);
      await doneAndUndone(d, at, async (taskId) => {
        const { receipt } = await d.post('/api/tasks/done-at', { taskId, listType: 'have-to-do', completedAt: at.toISOString() });
        return () => d.post('/api/tasks/done-at/undo', receipt);
      });
    },
    async 'the task workspace’s Done'(d) {
      await doneAndUndone(d, new Date(), async (taskId) => {
        const body = { taskId, listType: 'have-to-do', date: d.today() };
        await d.post('/api/tasks/today/complete', { ...body, completed: true });
        return () => d.post('/api/tasks/today/complete', { ...body, completed: false });
      });
    },
    async 'the sky’s Done, at a time that has not come yet'(d) {
      const { taskId } = await openTask(d);
      const at = new Date(`${d.today(1)}T09:00:00`).toISOString();
      await d.post('/api/tasks/done-at', { taskId, listType: 'have-to-do', completedAt: at }).catch(() => null);
      expect(await listed(d, taskId), 'A task was marked done at a time in the future.');
    },
  },
} satisfies AppCheck;

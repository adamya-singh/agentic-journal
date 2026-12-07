import { expect, type AppCheck, type Doors } from '../kit/checks';
import { claimTask, handedTask, workReport } from '../worlds/tasks';

/** The next reply check of the task, as the Journal lists what waits on someone; undefined when none is scheduled. */
async function nextCheck(d: Doors, taskId: string): Promise<string | undefined> {
  const waiting = (await d.get('/api/tasks/work')).data.waiting as { taskId: string; checkAfter: string }[];
  return waiting.find((w) => w.taskId === taskId)?.checkAfter;
}

const scheduled = async (d: Doors, taskId: string) => {
  const at = await nextCheck(d, taskId);
  expect(at && Date.parse(at) > Date.now(), 'A task that waits on the Maple Court office has no reply check scheduled.');
};

export default {
  result: 'tasks.waiting-tracked',
  ways: {
    async 'the task worker sent the email and waits'(d) {
      const { taskId } = await handedTask(d);
      await workReport(d, (await claimTask(d))!, 'waiting', { on: 'Maple Court office' });
      await scheduled(d, taskId);
    },
    async 'a task chat sent the email and records that it waits'(d) {
      const { taskId } = await d.post('/api/tasks/add', { task: 'Get the November rent receipt', listType: 'have-to-do', dueDate: d.today(5) });
      await d.post('/api/tasks/progress', { taskId, did: 'Emailed the office for the receipt.', waitingOn: 'Maple Court office' });
      await scheduled(d, taskId);
    },
  },
} satisfies AppCheck;

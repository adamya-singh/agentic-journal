import { expect, type AppCheck, type Doors } from '../kit/checks';
import { onSky, overdueTask, sky } from '../worlds/home';

/** The overdue task is by the sun; he presses one of its two buttons; it is gone from the sky. */
async function pressed(d: Doors, press: (taskId: string) => Promise<unknown>) {
  const { taskId } = await overdueTask(d);
  const { horizon } = await sky(d);
  expect(horizon.holds.some((item: { id: string }) => item.id === taskId), 'An overdue task is not by the sun.');
  await press(taskId);
  expect(!(await onSky(d, taskId)), 'Pressing Done or Let go left the overdue task in the sky.');
}

export default {
  result: 'home.overdue-actions',
  ways: {
    'Done': (d) => pressed(d, (taskId) => d.post('/api/tasks/done-at', { taskId, listType: 'have-to-do' })),
    'Let go': (d) => pressed(d, (taskId) => d.post('/api/tasks/let-go', { taskId, listType: 'have-to-do', reason: 'Paid it at the bank.' })),
  },
} satisfies AppCheck;

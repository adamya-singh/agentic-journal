// Worlds for the Home results, built through doors only, and the home page's one read of its sky.
import { world, type Doors } from '../kit/checks';

type Item = { id: string };

/** What the home page draws, in its one read (GET /api/tasks/sunrise). */
export const sky = async (d: Doors) => (await d.get('/api/tasks/sunrise')).data;

/** Whether a task is anywhere on the sky's dated side: by the sun, on the rings, further out or overdue. */
export async function onSky(d: Doors, taskId: string): Promise<boolean> {
  const { horizon } = await sky(d);
  return [horizon.holds, horizon.items, horizon.further, horizon.stale].flat().some((item: Item) => item.id === taskId);
}

/** A task he let slip two days past its date. */
export const overdueTask = world(async (d) => {
  const { taskId } = await d.post('/api/tasks/add', { task: 'Pay the electric bill', listType: 'have-to-do', dueDate: d.today(-2) });
  return { taskId: taskId as string };
});

/** Two tasks with no deadline (one he has to do, one he wants to), and one with a date. */
export const undatedTasks = world(async (d) => {
  const add = async (task: string, listType: string, dueDate?: string) =>
    (await d.post('/api/tasks/add', { task, listType, ...(dueDate ? { dueDate } : {}) })).taskId as string;
  return {
    undated: [await add('Sort the winter clothes', 'have-to-do'), await add('Learn to make sourdough', 'want-to-do')],
    dated: await add('Renew the passport', 'have-to-do', d.today(10)),
  };
});

/** An open task due in a few days. */
export const openTask = world(async (d) => {
  const { taskId } = await d.post('/api/tasks/add', { task: 'Book the dentist appointment', listType: 'have-to-do', dueDate: d.today(3) });
  return { taskId: taskId as string };
});

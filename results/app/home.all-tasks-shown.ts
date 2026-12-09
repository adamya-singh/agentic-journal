import { expect, type AppCheck } from '../kit/checks';
import { sky } from '../worlds/home';

/** Days from today of his dated tasks: five overdue, one long past, one tomorrow, seven a month or more out. */
const DUE = [-2, -2, -3, -3, -4, -45, 1, 30, 32, 34, 36, 38, 40, 42];

export default {
  result: 'home.all-tasks-shown',
  ways: {
    async 'fifteen dated tasks, from long overdue to six weeks out'(d) {
      const ids: string[] = [];
      for (const [i, days] of DUE.entries()) {
        ids.push((await d.post('/api/tasks/add', { task: `Errand number ${i + 1}`, listType: 'have-to-do', dueDate: d.today(days) })).taskId);
      }
      ids.push((await d.post('/api/tasks/add', { task: 'Try the new climbing gym', listType: 'want-to-do', dueDate: d.today(3) })).taskId);
      const { horizon } = await sky(d);
      const shown = new Set([horizon.holds, horizon.items, horizon.further, horizon.stale, horizon.waiting].flat().map((t: { id: string }) => t.id));
      expect(ids.every((id) => shown.has(id)), 'A dated task of yours is not in the sky.');
    },
  },
} satisfies AppCheck;

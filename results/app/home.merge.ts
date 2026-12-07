import { expect, type AppCheck } from '../kit/checks';
import { haveToDo, twoTasks } from '../worlds/tasks';

export default {
  result: 'home.merge',
  ways: {
    async 'drag one task onto another, then Undo'(d) {
      const { intoId, fromId } = await twoTasks(d);
      const before = JSON.stringify(await haveToDo(d));
      const { mergeId } = (await d.post('/api/tasks/merge', { fromId, intoId, note: '' })).data;
      const ids = (await haveToDo(d)).map((t) => t.id);
      expect(ids.includes(intoId) && !ids.includes(fromId), 'After the merge the two tasks are not one task.');
      await d.post('/api/tasks/merge', { action: 'undo', mergeId });
      expect(JSON.stringify(await haveToDo(d)) === before, 'Undo did not bring both tasks back as they were.');
    },
  },
} satisfies AppCheck;

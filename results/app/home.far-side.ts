import { expect, type AppCheck } from '../kit/checks';
import { sky, undatedTasks } from '../worlds/home';

type Slice = { key: string; name: string };
type FarTask = { id: string; slice: string };

export default {
  result: 'home.far-side',
  ways: {
    async 'two tasks with no deadline and one with a date'(d) {
      const { undated, dated } = await undatedTasks(d);
      const { far } = await sky(d);
      const ids = (far.tasks as FarTask[]).map((t) => t.id);
      expect(undated.every((id) => ids.includes(id)), 'A task with no deadline is missing from the far side.');
      expect(!ids.includes(dated), 'A task with a date is on the far side.');
      const named = new Map((far.slices as Slice[]).map((s) => [s.key, s.name]));
      expect((far.tasks as FarTask[]).every((t) => named.get(t.slice)), 'A far-side task is not in a named slice.');
    },
  },
} satisfies AppCheck;

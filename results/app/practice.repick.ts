import { expect, type AppCheck } from '../kit/checks';
import { change, leetcode } from '../worlds/practice';

export default {
  result: 'practice.repick',
  ways: {
    async 'he asks for a different problem, tries it, and asks again'(d) {
      const first = (await leetcode(d)).pick.slug;
      await change(d, { action: 'repick' });
      const second = (await leetcode(d)).pick.slug;
      expect(second !== first, 'Asking for a different problem did not give you one.');
      await d.post('/api/leetcode', { action: 'report', outcome: 'hint', minutes: 30 });
      const refused = !(await change(d, { action: 'repick' }));
      expect(refused && (await leetcode(d)).pick.slug === second, 'After you tried today’s problem, asking for a different one replaced it.');
    },
  },
} satisfies AppCheck;

import { expect, type AppCheck } from '../kit/checks';
import { anotherCandidate, leetcode, morningPick } from '../worlds/practice';

export default {
  result: 'practice.pick-stays',
  ways: {
    async 'he reports today’s problem, then a late morning pass picks another'(d) {
      const { pick } = await leetcode(d);
      const other = await anotherCandidate(d, 'leetcode', pick.slug);
      await d.post('/api/leetcode', { action: 'report', outcome: 'hint', minutes: 25 });
      const taken = await morningPick(d, 'leetcode', other.slug, other.topic);
      expect(!taken && (await leetcode(d)).pick.slug === pick.slug, 'Today’s problem changed under you after you had tried it.');
    },
  },
} satisfies AppCheck;

import { expect, type AppCheck } from '../kit/checks';
import { leetcode, morningPick, practiceCli } from '../worlds/practice';

// What the Journal holds the pick to; the intro is the agent's (checked live).
export default {
  result: 'practice.leetcode-pick',
  ways: {
    async 'no morning pass has run yet'(d) {
      const { candidates } = (await practiceCli(d, 'leetcode', 'digest')).data;
      const { pick } = await leetcode(d);
      expect(pick && !pick.paid && pick.why, 'Today’s LeetCode problem is missing, needs Premium, or does not say why it was picked.');
      expect(pick.topic === candidates[0].topic, 'Today’s LeetCode problem is not for the topic that pays most.');
    },
    async 'the morning pass picks a Premium problem'(d) {
      const { pick } = await leetcode(d);
      const taken = await morningPick(d, 'leetcode', 'walls-and-gates', 'graphs', 'Graphs pay most today.');
      expect(!taken && (await leetcode(d)).pick.slug === pick.slug, 'A LeetCode problem that needs Premium became today’s problem.');
    },
  },
} satisfies AppCheck;

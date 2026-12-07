import { expect, SetupFailed, type AppCheck } from '../kit/checks';
import { leetcode } from '../worlds/practice';

export default {
  result: 'practice.untried-rotates',
  ways: {
    async 'he opens LeetCode four mornings running and never tries the problem'(d) {
      const picks: string[] = [];
      for (let day = 0; day < 4; day++) {
        if (day) await d.daysPass(1);
        picks.push((await leetcode(d)).pick.slug);
      }
      if (picks.slice(1, 3).some((slug) => slug !== picks[0])) throw new SetupFailed('setup failed: the first three mornings did not pick one problem');
      expect(picks[3] !== picks[0], 'A problem left untried for three days was picked again on the fourth.');
    },
  },
} satisfies AppCheck;

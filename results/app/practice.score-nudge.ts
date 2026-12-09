import { expect, type AppCheck } from '../kit/checks';
import { leetcode, practiceCli } from '../worlds/practice';

// Only the reason is the Journal's: it takes any move the agent makes (the one point and two topics are the skill's rule).
export default {
  result: 'practice.score-nudge',
  ways: {
    async 'the morning pass moves his graphs score on what his account shows'(d) {
      const why = 'His account shows three hard graph problems solved this week, none in the pool.';
      const before = (await leetcode(d)).topics.find((t) => t.id === 'graphs')!.score;
      await practiceCli(d, 'leetcode', 'score', '--topic', 'graphs', '--to', String(before + 1), '--why', why);
      const shown = (await leetcode(d)).changes.find((c) => c.topic === 'graphs' && c.by === 'openclaw');
      expect(shown?.to === before + 1 && shown.why === why, 'A topic score the agent moved does not show its reason.');
    },
  },
} satisfies AppCheck;

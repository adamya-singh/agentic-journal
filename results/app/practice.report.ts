import { expect, type AppCheck } from '../kit/checks';
import { leetcode, scoreOn } from '../worlds/practice';

export default {
  result: 'practice.report',
  ways: {
    async 'he solves today’s problem alone and reports it twice'(d) {
      const { topic } = (await leetcode(d)).pick;
      const before = await scoreOn(d, topic);
      const report = { action: 'report', outcome: 'alone', minutes: 15 };
      await d.post('/api/leetcode', report);
      const once = await scoreOn(d, topic);
      expect(once !== before, 'Reporting how a problem went did not move its topic score.');
      await d.post('/api/leetcode', report);
      expect(await scoreOn(d, topic) === once, 'A second report the same day counted twice in the topic score.');
    },
  },
} satisfies AppCheck;

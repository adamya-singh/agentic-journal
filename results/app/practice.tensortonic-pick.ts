import { expect, type AppCheck } from '../kit/checks';
import { morningPick, workspace } from '../worlds/practice';

// What the Journal holds the pick to; "the same way" (the topic that pays most) is checked for LeetCode.
export default {
  result: 'practice.tensortonic-pick',
  ways: {
    async 'he has no Pro, and the morning pass picks a Pro problem'(d) {
      const { pick } = await workspace(d, 'tensortonic');
      expect(pick && !pick.paid, 'Today’s TensorTonic problem is missing, or one you cannot open without Pro.');
      const taken = await morningPick(d, 'tensortonic', 'numpy-tile-diff', 'tensors');
      expect(!taken && (await workspace(d, 'tensortonic')).pick.slug === pick.slug, 'A TensorTonic Pro problem became today’s problem though you have no Pro.');
    },
    async 'he has Pro, and the morning pass picks a Pro problem'(d) {
      await d.post('/api/tensortonic', { action: 'plan', paid: true });
      const taken = await morningPick(d, 'tensortonic', 'numpy-tile-diff', 'tensors');
      expect(taken && (await workspace(d, 'tensortonic')).pick.slug === 'numpy-tile-diff', 'With Pro, a TensorTonic Pro problem could not be today’s problem.');
    },
  },
} satisfies AppCheck;

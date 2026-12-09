import { expect, type AppCheck } from '../kit/checks';
import { addsItems, builtCard, learn, onGrid } from '../worlds/practice';

// The easy item among them is the skill's rule: the Journal counts items, not their difficulty.
export default {
  result: 'practice.card-enough',
  ways: {
    async 'the build has only two items on Kepler’s laws, then writes a third'(d) {
      const id = await builtCard([4, 4, 2])(d);
      await learn(d, 'ready', '--id', id).catch(() => null);
      expect((await onGrid(d, id))?.status !== 'ready', 'A card became ready with a topic that has too few items.');
      await addsItems(d, id, [['kepler', 3]]);
      await learn(d, 'ready', '--id', id);
      expect((await onGrid(d, id))?.status === 'ready', 'A card with enough items on every topic could not become ready.');
    },
  },
} satisfies AppCheck;

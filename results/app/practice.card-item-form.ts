import { expect, type AppCheck } from '../kit/checks';
import { builtCard, item, learn, onGrid } from '../worlds/practice';

// Only "complete on its own" is the Journal's: it refuses an item whose numbers were never filled in. Asking it the
// way the test does, and the answer's order, are the agent's.
export default {
  result: 'practice.card-item-form',
  ways: {
    async 'the build writes a variation whose numbers were never filled in'(d) {
      const id = await builtCard()(d);
      const unfilled = { ...item('delta-v', 4), question: [{ kind: 'text', text: 'A probe at <<r1>> km burns to reach <<r2>> km. Find the total delta-v.' }] };
      const file = await d.agentFile(`learn/${id}-unfilled.json`, JSON.stringify([unfilled]));
      await learn(d, 'items', '--id', id, '--file', file).catch(() => null);
      expect((await onGrid(d, id))?.items === 10, 'A card item with numbers never filled in was put on your card.');
    },
  },
} satisfies AppCheck;

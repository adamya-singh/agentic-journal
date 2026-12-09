import { expect, type AppCheck } from '../kit/checks';
import { builtCard, cardView, learn, onGrid } from '../worlds/practice';

export default {
  result: 'practice.card-tries-kept',
  ways: {
    async 'he tries today’s item, then the build drops it'(d) {
      const id = await builtCard()(d);
      await learn(d, 'ready', '--id', id);
      const { pick } = await cardView(d, id);
      await d.post(`/api/learn/${id}`, { action: 'report', outcome: 'hint', minutes: 9 });
      await learn(d, 'drop', '--id', id, '--slug', pick.slug).catch(() => null);
      expect((await onGrid(d, id))?.tried === 1, 'Your try on a card item was lost when the card was fixed.');
    },
  },
} satisfies AppCheck;

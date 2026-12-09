import { expect, type AppCheck } from '../kit/checks';
import { builtCard, cardView, learn } from '../worlds/practice';

type Summary = { id: string; status: string; tried: number };

export default {
  result: 'practice.learn-page',
  ways: {
    async 'he asks for a card, it is built, and he tries today’s item'(d) {
      const id = await builtCard()(d);
      await learn(d, 'ready', '--id', id);
      const { pick } = await cardView(d, id);
      await d.post(`/api/learn/${id}`, { action: 'report', outcome: 'alone', minutes: 7 });
      const card = ((await d.get('/api/learn')).data.cards as Summary[]).find((c) => c.id === id);
      expect(card?.status === 'ready', 'The Learn page does not show your card.');
      const { attempts } = await cardView(d, id);
      expect(card.tried === 1 && attempts.some((a: { slug: string }) => a.slug === pick.slug), 'The Learn page does not show your try on the card.');
    },
  },
} satisfies AppCheck;

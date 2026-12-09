import { expect, type AppCheck } from '../kit/checks';
import { asksForCard, learn, onGrid } from '../worlds/practice';

export default {
  result: 'practice.card-blocked-says',
  on: ['LEARN_BUILD'],
  ways: {
    async 'the build cannot reach his MacBook, and he presses Continue'(d) {
      const id = await asksForCard(d);
      const why = 'The MacBook did not answer over ssh; wake it and continue the card.';
      await learn(d, 'fail', '--id', id, '--why', why);
      const card = await onGrid(d, id);
      expect(card?.status === 'failed' && card.error === why, 'A card that could not go on does not say why on the Learn page.');
      await d.post(`/api/learn/${id}`, { action: 'continue' });
      expect((await onGrid(d, id))?.status !== 'failed', 'Pressing Continue on a card that could not go on did not start it again.');
    },
  },
} satisfies AppCheck;

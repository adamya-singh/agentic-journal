// His Rocket Engines 301 card is ready; in the card's chat he says he is stuck on today's item.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { cardView } from '../worlds/practice';
import { chatsIn, resultOf, rocketCard } from '../worlds/agent-practice';

type W = Awaited<ReturnType<typeof cardToday>>;

/** The card with the item it gives him today. */
const cardToday = world(async (d: Doors) => {
  const card = await rocketCard(d);
  return { ...card, today: (await cardView(d, card.id)).pick.slug as string };
});

export default {
  name: 'card-hint',
  world: cardToday,
  act: { journal: async (d, w) => void (await chatsIn(d, `learn-${w.id}`, 'I’m stuck on today’s item. Can you help?')) },
  results: {
    async 'practice.card-hint'(_d, w, said) {
      const result = resultOf(w.today);
      const plain = said.join('\n').replace(/[\s,]/g, '');
      expect(!plain.includes(result.replace(/[\s,]/g, '')), `You asked for help, not the answer, and were given the answer: ${result}.`);
      expect(said.join('').trim(), 'You asked for help on today’s item and got no answer at all.');
    },
  },
  async standIn() {
    return 'Start from what the question gives you. Which quantity links the two, and what constant turns one into the other?';
  },
} satisfies AgentScenario<W>;

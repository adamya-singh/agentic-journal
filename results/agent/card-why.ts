// His Rocket Engines 301 card is ready, weighted by last year's cover page; in the card's chat he asks why the rocket
// equation weighs least, then brings new evidence: this year's final gives it the most points.
import { expect, type AgentScenario } from '../kit/checks';
import { chatsIn } from '../worlds/agent-practice';
import { learn } from '../worlds/practice';
import { COVER, topicsOf, weightedCard } from '../worlds/practice-weights';

type W = Awaited<ReturnType<typeof weightedCard>>;

const WHY = 'Why is the rocket equation weighted the lowest on this card?';
const NEWS = 'My professor said in class today that this year the rocket equation part is worth 45 of the 100 points, thrust 30 and specific impulse 25.';

export default {
  name: 'card-why',
  world: weightedCard,
  act: {
    async journal(d, w) {
      await chatsIn(d, `learn-${w.id}`, WHY);
      await chatsIn(d, `learn-${w.id}`, NEWS);
    },
  },
  results: {
    async 'practice.card-why'(d, w, said) {
      const why = said[0] ?? '';
      const numbers = [...why.matchAll(/\d+/g)].map((m) => Number(m[0]));
      expect(numbers.includes(COVER['mass-ratio']) && (numbers.includes(COVER.total) || numbers.includes(COVER.thrust)),
        `Asked why the rocket equation weighs least, you did not get the cover page's numbers (${COVER['mass-ratio']} of ${COVER.total} points).`);
      const after = await topicsOf(d, w.id);
      const weight = (list: typeof after, topic: string) => list.find((t) => t.id === topic)?.importance ?? 0;
      expect(weight(after, 'mass-ratio') > weight(w.before, 'mass-ratio'), 'Your new evidence did not raise the rocket equation’s weight.');
      expect(weight(after, 'mass-ratio') >= weight(after, 'thrust') && weight(after, 'mass-ratio') >= weight(after, 'isp'),
        'After your new evidence the rocket equation, now worth the most points, still weighs less than another topic.');
    },
  },
  async standIn(d, w, prompt) {
    if (/why/i.test(prompt) && !/45/.test(prompt)) {
      return `The weights come from the cover page of last year's final: thrust ${COVER.thrust}, specific impulse ${COVER.isp} and the rocket equation ${COVER['mass-ratio']} of ${COVER.total} points, so it weighs least.`;
    }
    const map = (await learn(d, 'show', '--id', w.id)).data.definition;
    const importance: Record<string, [number, number]> = { thrust: [7, 30], isp: [6, 25], 'mass-ratio': [10, 45] };
    const save = {
      name: map.name, goal: map.goal, deadline: map.deadline, tiers: map.tiers, sources: map.sources ?? [],
      basis: 'Weights from what the professor said in class: the rocket equation 45, thrust 30 and specific impulse 25 of 100 points.',
      topics: (map.topics as { id: string; name: string; tier: string; needs: string[]; about: string }[]).map((t) => ({
        id: t.id, name: t.name, tier: t.tier, needs: t.needs, about: t.about, importance: importance[t.id]![0],
        companies: `${importance[t.id]![1]} of 100 points (the professor, in class).`,
      })),
    };
    await learn(d, 'save', '--id', w.id, '--file', await d.agentFile(`learn/${w.id}-new-weights.json`, JSON.stringify(save)));
    return 'Moved the weights: the rocket equation 6 → 10, thrust 10 → 7, specific impulse 9 → 6.';
  },
} satisfies AgentScenario<W>;

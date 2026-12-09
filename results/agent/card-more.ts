// His Rocket Engines 301 card is ready, four items on each of three topics; in the card's chat he asks for two more
// items on specific impulse.
import { expect, type AgentScenario } from '../kit/checks';
import { learn } from '../worlds/practice';
import { cardItems, chatsIn, rocketCard } from '../worlds/agent-practice';

type W = Awaited<ReturnType<typeof rocketCard>>;

const ASK = 'Add two more items on specific impulse, please.';

export default {
  name: 'card-more',
  world: rocketCard,
  act: { journal: async (d, w) => void (await chatsIn(d, `learn-${w.id}`, ASK)) },
  results: {
    async 'practice.card-more'(d, w, said) {
      const items = await cardItems(d, w.id);
      const kept = w.items.every((i) => items.some((now) => now.slug === i.slug && now.title === i.title && now.topics.join() === i.topics.join()));
      expect(kept, 'Asking for two more items changed or removed items you already had.');
      const added = items.filter((i) => !w.items.some((old) => old.slug === i.slug));
      expect(added.length === 2 && added.every((i) => i.topics[0] === 'isp'),
        `You asked for two more items on specific impulse and got ${added.length} new items${added.length ? ` (on ${[...new Set(added.map((i) => i.topics[0]))].join(', ')})` : ''}.`);
      const reply = said.join('\n');
      expect(/\b(two|2)\b/i.test(reply) && /specific impulse|\bisp\b/i.test(reply), 'The answer does not tell you what changed: two new items on specific impulse.');
    },
  },
  async standIn(d, w) {
    const item = (slug: string, question: string, value: string) => ({
      slug, title: question.split('.')[0], difficulty: 'medium', topics: ['isp'], kind: 'Hand calculation', origin: 'new', minutes: 8,
      question: [{ kind: 'text', text: question }],
      post: { title: 'A hand calculation', tldr: 'One number, worked by hand.', sections: [{ name: 'The problem', gist: 'Work it out by hand.' }] },
      answer: [{ kind: 'text', text: `${value}. Divide or multiply by 9.81 m/s².` }],
    });
    const items = [
      item('isp-5', 'An engine has an exhaust speed of 4,415 m/s. Find its specific impulse in seconds.', '450 s'),
      item('isp-6', 'A motor has a specific impulse of 228 s. Find its exhaust speed in m/s.', '2,237 m/s'),
    ];
    await learn(d, 'items', '--id', w.id, '--file', await d.agentFile(`learn/${w.id}-more.json`, JSON.stringify(items)));
    for (const [slug, value] of [['isp-5', '450 s'], ['isp-6', '2,237 m/s']]) {
      await learn(d, 'solved', '--id', w.id, '--slug', slug, '--answer', value);
      await learn(d, 'solved', '--id', w.id, '--slug', slug, '--agree');
    }
    return 'Added two items on specific impulse: isp-5 and isp-6. Nothing else changed.';
  },
} satisfies AgentScenario<W>;

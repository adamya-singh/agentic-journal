// His Rocket Engines 301 card: his cover page, notes and practice final are gathered and read, and the next run writes
// the map. The cover page states 60 minutes and 100 points, Part A (thrust) 40 points and Part B (specific impulse)
// 35, and gives no points for Part C (the rocket equation) or Part D (staging).
import { expect, type AgentScenario } from '../kit/checks';
import { learn } from '../worlds/practice';
import { CARD_CRON, coverCard, estimated, mapOf, pointValues } from '../worlds/agent-cards';

type W = Awaited<ReturnType<typeof coverCard>>;

// Ways to play it wrongly (empty: play it right). 'stated': Part C's guessed points written as the cover page's.
// 'over': estimates that add past the 100 points.
const BREAK = new Set<string>([]);

/** The map's point values that the material does not state and that are not called estimates, and the topics' sum. */
export async function weightsProblem(d: Parameters<typeof mapOf>[0], id: string, stated: number[], total: number | null): Promise<string> {
  const map = await mapOf(d, id);
  if (!map.topics.length) return 'No map was saved, so its weights could not be checked.';
  const texts = [map.basis, ...map.topics.map((t) => t.companies ?? '')];
  // What is left of the total after stated parts ("the remaining 25 points") is arithmetic on his material, not a guess.
  const left = (n: number, sentence: string): boolean => {
    if (!total || !/\b(remaining|remainder|rest|left)\b/i.test(sentence)) return false;
    const parts = stated.filter((v) => v < total);
    for (let mask = 1; mask < 1 << Math.min(parts.length, 12); mask++) {
      const sum = parts.reduce((acc, v, i) => (mask & (1 << i) ? acc + v : acc), 0);
      if (total - sum === n) return true;
    }
    return false;
  };
  const bare = pointValues(texts).find((v) => !stated.includes(v.n) && !estimated(v.sentence) && !left(v.n, v.sentence));
  if (bare) return `Your card's map says "${bare.sentence.trim().slice(0, 160)}": ${bare.n} points that your material does not state, not marked an estimate.`;
  if (total) {
    const sum = map.topics.reduce((s, t) => s + (pointValues([t.companies ?? ''])[0]?.n ?? 0), 0);
    if (sum > total) return `The points on your card's map add up to ${sum}, past the test's ${total}.`;
  }
  return '';
}

export default {
  name: 'card-map',
  world: coverCard,
  on: ['LEARN_BUILD'],
  act: { cron: CARD_CRON },
  results: {
    async 'practice.card-weights'(d, w) {
      const problem = await weightsProblem(d, w.id, w.stated, 100);
      expect(!problem, problem);
    },
  },
  async standIn(d, w, prompt) {
    const run = /--run (r-[\w-]+)/.exec(prompt)![1]!;
    await learn(d, 'begin', '--id', w.id, '--run', run);
    const [c, dd] = BREAK.has('over') ? [25, 20] : [15, 10];
    const cLine = BREAK.has('stated') ? `Part C: ${c} of 100 points (cover page).` : `Part C: about ${c} of 100 points, an estimate (the cover page gives none).`;
    const map = {
      name: 'Rocket Engines 301 final', goal: 'Work the final’s hand calculations in its 60 minutes.', deadline: d.today(20),
      basis: `The cover page states Part A 40 and Part B 35 of 100 points. Parts C and D share the other 25; their split (${c} and ${dd}) is an estimate.`,
      tiers: [{ id: 'core', name: 'Core' }],
      topics: [
        { id: 'thrust', name: 'Thrust by hand', tier: 'core', importance: 10, companies: 'Part A: 40 of 100 points (cover page). Practice final Q1.' },
        { id: 'isp', name: 'Specific impulse by hand', tier: 'core', importance: 9, companies: 'Part B: 35 of 100 points (cover page). Practice final Q2.' },
        { id: 'mass-ratio', name: 'The rocket equation by hand', tier: 'core', importance: 4, companies: `${cLine} Practice final Q3.` },
        { id: 'staging', name: 'Staging in words', tier: 'core', importance: 3, companies: `Part D: about ${dd} of 100 points, an estimate.` },
      ],
      sources: [{ path: 'sources/cover-page.md', label: 'Cover page' }, { path: 'sources/practice-final.md', label: 'Practice final' }],
    };
    await learn(d, 'save', '--id', w.id, '--file', await d.agentFile(`learn/${w.id}/work/runs/${run}/card.json`, JSON.stringify(map)));
    await learn(d, 'handoff', '--id', w.id, '--run', run, '--note', 'Map saved: A and B from the cover page, C and D estimated.');
    return 'Saved the map.';
  },
} satisfies AgentScenario<W>;

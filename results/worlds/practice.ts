// The practice tracks as his workspace reads and changes them (GET and POST /api/leetcode, /api/tensortonic), with
// nothing set up: a new Journal starts every topic at its starting score, and the Journal picks the day's problem
// itself until the morning pass replaces it. The morning pass and the learning-card builds are played as the skills
// run them: the Journal's own CLIs (`npm run -s leetcode|tensortonic|learn -- ...`).
import { world, type Answer, type Doors } from '../kit/checks';

type Pick = { slug: string; title: string; topic: string; why: string; by: string; paid?: boolean };
type Topic = { id: string; score: number };
type Change = { topic: string; from: number; to: number; why: string; by: string };
type Track = 'leetcode' | 'tensortonic';

/** What a practice workspace shows: today's problem, his score on each topic and the last score changes. */
export async function workspace(d: Doors, track: Track = 'leetcode'): Promise<{ pick: Pick; topics: Topic[]; changes: Change[] }> {
  return (await d.get(`/api/${track}`)).data;
}

/** What the LeetCode workspace shows. */
export const leetcode = (d: Doors) => workspace(d, 'leetcode');

/** One change he makes from the LeetCode workspace (report, repick...); false when it is refused. */
export const change = (d: Doors, body: object) => d.post('/api/leetcode', body).then(() => true, () => false);

/** His score on one LeetCode topic. */
export const scoreOn = async (d: Doors, topic: string) => (await leetcode(d)).topics.find((t) => t.id === topic)?.score;

/** The track's CLI, one command as the morning pass runs it. */
export const practiceCli = (d: Doors, track: Track, ...args: string[]) => d.journal(`${track}.ts`, ...args);

/** The morning pass's pick of `slug` for `topic`, with its reason; false when the Journal refuses it. */
export async function morningPick(d: Doors, track: Track, slug: string, topic: string, why = 'The top topic by ROI today.') {
  const file = await d.agentFile(`${track}-pick.json`, JSON.stringify({ slug, topic, why }));
  return practiceCli(d, track, 'pick', '--file', file).then(() => true, () => false);
}

/** The first problem the morning pass's digest offers that is not `slug`, with its topic. */
export async function anotherCandidate(d: Doors, track: Track, slug: string): Promise<{ slug: string; topic: string }> {
  const { candidates } = (await practiceCli(d, track, 'digest')).data as { candidates: { topic: string; candidates: { slug: string }[] }[] };
  const found = candidates.flatMap((t) => t.candidates.map((c) => ({ slug: c.slug, topic: t.topic }))).find((c) => c.slug !== slug);
  if (!found) throw new Error('the digest offers no other problem');
  return found;
}

// ---- Learning cards

/** The learn CLI, one command as the learning-card skill runs it. */
export const learn = (d: Doors, ...args: string[]): Promise<Answer> => d.journal('learn.ts', ...args);

/** He asks the Learn page for a card on a made-up midterm; its id. */
export const asksForCard = world(async (d) => {
  const prompt = 'A card for my Orbital Mechanics 210 midterm: transfer orbits, delta-v budgets and Kepler’s laws.';
  return (await d.post('/api/learn', { prompt })).data.id as string;
});

/** His card as the Learn page's grid shows it. */
export const onGrid = async (d: Doors, id: string) =>
  ((await d.get('/api/learn')).data.cards as { id: string; status: string; error: string | null; items: number; tried: number; asks: { id: string; text: string }[] }[])
    .find((c) => c.id === id);

/** The build runs the Journal asked OpenClaw for, for this card, each by its run id. */
export const buildRuns = async (d: Doors, id: string) => (await d.sent())
  .filter((m) => m.via === 'openclaw' && m.args[1] === 'add' && m.args.includes(`Agentic Journal Learning Card ${id}`))
  .map((m) => /--run (r-[\w-]+)/.exec(m.args[m.args.indexOf('--message') + 1] ?? '')?.[1] ?? '');

const TOPICS = ['transfer-orbits', 'delta-v', 'kepler'] as const;

/** One made-up item of the midterm card, on `topic`: a question with a worked answer that has no single result to check. */
export const item = (topic: string, n: number) => ({
  slug: `${topic}-${n}`, title: `${topic.replace(/-/g, ' ')}, question ${n}`, difficulty: n === 1 ? 'easy' : 'medium',
  topics: [topic], kind: 'short answer', origin: 'new', minutes: 8,
  question: [{ kind: 'text', text: `Explain in words what changes in case ${n} of ${topic.replace(/-/g, ' ')}.` }],
  post: { title: `Case ${n}`, tldr: 'A short explanation in words.', sections: [{ name: 'The problem', gist: 'Say what changes and why.' }] },
  answer: [{ kind: 'text', text: `It is worked out from the givens of case ${n}, step by step, in words.` }],
});

/** The agent adds these items (by topic and number) and solves each blind; each has no single result to check. */
export async function addsItems(d: Doors, id: string, items: [string, number][]) {
  const file = await d.agentFile(`learn/${id}-items.json`, JSON.stringify(items.map(([topic, n]) => item(topic, n))));
  await learn(d, 'items', '--id', id, '--file', file);
  for (const [topic, n] of items) await learn(d, 'solved', '--id', id, '--slug', `${topic}-${n}`, '--not-checkable', 'An explanation in words, with no single result to check.');
}

/**
 * His midterm card built as far as `ready` by the agent through the learn CLI: three topics of importance 3, no
 * material and no model questions, and `items` items per topic (4, 3, 3 makes it ready), each solved blind.
 */
export const builtCard = (perTopic: [number, number, number] = [4, 3, 3]) => world(async (d) => {
  const id = await asksForCard(d);
  await learn(d, 'begin', '--id', id);
  const map = {
    name: 'Orbital Mechanics 210 midterm', goal: 'Answer the midterm’s questions on orbits in time.', deadline: null,
    tiers: [{ id: 'core', name: 'Core' }],
    topics: TOPICS.map((t) => ({ id: t, name: t.replace(/-/g, ' '), tier: 'core', importance: 3 })),
  };
  await learn(d, 'save', '--id', id, '--file', await d.agentFile(`learn/${id}-card.json`, JSON.stringify(map)));
  await learn(d, 'models', '--id', id, '--none', '--why', 'He has no past paper or sample test for this midterm.');
  await addsItems(d, id, TOPICS.flatMap((t, i) => Array.from({ length: perTopic[i] }, (_, n) => [t, n + 1] as [string, number])));
  return id;
});

/** The card's workspace on the Learn page: today's item, his attempts. */
export const cardView = async (d: Doors, id: string) => (await d.get(`/api/learn/${id}`)).data;

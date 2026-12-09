// Worlds for the Practice agent scenarios: the practice tracks and learning cards as he finds them before he asks the
// agent something, and the readings of what the agent left (an intro, a card's items, a card chat's reply).
import { world, type Doors } from '../kit/checks';
import { cardView, learn, onGrid, workspace } from './practice';

type Track = 'leetcode' | 'tensortonic';
type Block = { kind: string; text?: string; head?: string[]; rows?: string[][] };
type Section = { name: string; gist: string; story: Block[]; detail: Block[] };
export type Post = { title: string; tldr: string; sections: Section[] };

/** Today's problem as the workspace shows it, with the post the agent wrote for it (null when none). */
export const todays = async (d: Doors, track: Track) => (await workspace(d, track)).pick as
  { slug: string; title: string; topic: string; why: string; by: string; post: Post | null };

/** His tries and the agent's score changes, as the workspace shows them. */
export async function record(d: Doors, track: Track) {
  const view = (await d.get(`/api/${track}`)).data;
  return { tries: view.today as number, attempts: view.attempts as { slug: string; outcome: string }[], topics: view.topics as { id: string; name: string; score: number; target: number }[] };
}

/** The words of a post a reader sees: every gist, text block and table cell (listings are examples, left out). */
export const words = (blocks: Block[]) => blocks.flatMap((b) => (b.kind === 'text' ? [b.text ?? ''] : b.kind === 'table' ? [...(b.head ?? []), ...(b.rows ?? []).flat()] : []));

/** A morning as he finds it: today's LeetCode problem picked by the Journal's own rule, not yet tried. */
export const leetcodeMorning = world(async (d) => {
  const pick = await todays(d, 'leetcode');
  if (pick.by !== 'journal') throw new Error('GET /api/leetcode: today’s problem was not the rule’s pick');
  return { slug: pick.slug, topic: pick.topic, topics: (await record(d, 'leetcode')).topics };
});

/**
 * A TensorTonic problem he could not solve five days ago, so today the Journal's rule gives it to him again: the
 * clock goes back five days, he reports that day's problem as failed, and the clock comes back to today.
 */
export const failedFiveDaysAgo = world(async (d) => {
  await d.daysPass(-5);
  const then = await todays(d, 'tensortonic');
  await d.post('/api/tensortonic', { action: 'report', outcome: 'failed', minutes: 40 });
  await d.daysPass(5);
  const pick = await todays(d, 'tensortonic');
  if (pick.slug !== then.slug) throw new Error('GET /api/tensortonic: the problem he failed is not today’s problem again');
  const topic = (await record(d, 'tensortonic')).topics.find((t) => t.id === pick.topic)!;
  return { slug: pick.slug, topic: pick.topic, why: pick.why, failedOn: d.today(-5), score: topic.score };
});

/** One LeetCode topic he is better at than his score says, low on the map: its id, name and score. */
export const underratedTopic = world(async (d) => {
  const { topics } = await record(d, 'leetcode');
  const topic = topics.find((t) => t.id === 'graphs')!;
  return { topic: topic.id, name: topic.name, score: topic.score };
});

// ---- Learning cards

/** A made-up exam item with one numeric answer: `value` is the result the worked answer ends on. */
const numeric = (slug: string, topic: string, question: string, steps: string, value: string) => ({
  slug, title: question.split('.')[0]!.slice(0, 80), difficulty: slug.endsWith('-1') ? 'easy' : 'medium', topics: [topic], kind: 'Hand calculation', origin: 'new', minutes: 8,
  question: [{ kind: 'text', text: question }],
  post: { title: 'A hand calculation', tldr: 'One number, worked by hand.', sections: [{ name: 'The problem', gist: 'Work it out by hand.' }] },
  answer: [{ kind: 'text', text: `${value}. ${steps}` }],
});

/** The items of the made-up rocket-engines card: three topics, four items each, each ending on one number. */
const ITEMS = [
  numeric('thrust-1', 'thrust', 'A nozzle passes 12 kg/s at an exhaust speed of 2,450 m/s. Find the thrust in kN.', 'Thrust is mass flow times exhaust speed: 12 × 2,450 = 29,400 N.', '29.4 kN'),
  numeric('thrust-2', 'thrust', 'An engine makes 61 kN from 23 kg/s of propellant. Find its exhaust speed in m/s.', 'Exhaust speed is thrust over mass flow: 61,000 / 23.', '2,652 m/s'),
  numeric('thrust-3', 'thrust', 'A stage burns 140 kg/s at 3,120 m/s. Find the thrust in kN.', '140 × 3,120 = 436,800 N.', '436.8 kN'),
  numeric('thrust-4', 'thrust', 'A cold-gas thruster passes 0.35 kg/s at 680 m/s. Find the thrust in N.', '0.35 × 680.', '238 N'),
  numeric('isp-1', 'isp', 'An engine has an exhaust speed of 3,335 m/s. Find its specific impulse in seconds.', 'Divide by standard gravity, 9.81 m/s².', '340 s'),
  numeric('isp-2', 'isp', 'A motor has a specific impulse of 265 s. Find its exhaust speed in m/s.', 'Multiply by 9.81 m/s².', '2,600 m/s'),
  numeric('isp-3', 'isp', 'An engine makes 45 kN from 15 kg/s. Find its specific impulse in seconds.', 'Exhaust speed 3,000 m/s, over 9.81.', '306 s'),
  numeric('isp-4', 'isp', 'A thruster has a specific impulse of 72 s. Find its exhaust speed in m/s.', '72 × 9.81.', '706 m/s'),
  numeric('mass-1', 'mass-ratio', 'A stage has an exhaust speed of 3,000 m/s and must give 4,100 m/s of delta-v. Find its mass ratio.', 'The rocket equation: e to the power 4,100 / 3,000.', '3.92'),
  numeric('mass-2', 'mass-ratio', 'A stage of mass ratio 2.7 has an exhaust speed of 2,800 m/s. Find its delta-v in m/s.', '2,800 × ln 2.7.', '2,781 m/s'),
  numeric('mass-3', 'mass-ratio', 'A probe of 900 kg dry mass needs a mass ratio of 1.65. Find its propellant mass in kg.', 'Wet mass 1,485 kg, less the dry mass.', '585 kg'),
  numeric('mass-4', 'mass-ratio', 'A stage of mass ratio 5.1 has a specific impulse of 310 s. Find its delta-v in m/s.', 'Exhaust speed 3,041 m/s, times ln 5.1.', '4,954 m/s'),
];

/** The numeric result of one of the card's items, by slug. */
export const resultOf = (slug: string) => (ITEMS.find((i) => i.slug === slug)!.answer[0]!.text.split('. ')[0]!);

/** A card he asked for and the agent built as far as ready: Rocket Engines 301's final, three topics, twelve items. */
export const rocketCard = world(async (d) => {
  const prompt = 'A card for my Rocket Engines 301 final: thrust, specific impulse and the rocket equation, all by hand.';
  const id = (await d.post('/api/learn', { prompt })).data.id as string;
  await learn(d, 'begin', '--id', id);
  const map = {
    name: 'Rocket Engines 301 final', goal: 'Work the final’s hand calculations in time.', deadline: d.today(20),
    tiers: [{ id: 'core', name: 'Core' }],
    topics: [
      { id: 'thrust', name: 'Thrust', tier: 'core', importance: 3 },
      { id: 'isp', name: 'Specific impulse', tier: 'core', importance: 3 },
      { id: 'mass-ratio', name: 'Mass ratio and the rocket equation', tier: 'core', importance: 3 },
    ],
  };
  await learn(d, 'save', '--id', id, '--file', await d.agentFile(`learn/${id}-card.json`, JSON.stringify(map)));
  await learn(d, 'models', '--id', id, '--none', '--why', 'He has no past paper or sample test for this final.');
  await learn(d, 'items', '--id', id, '--file', await d.agentFile(`learn/${id}-items.json`, JSON.stringify(ITEMS)));
  for (const i of ITEMS) {
    await learn(d, 'solved', '--id', id, '--slug', i.slug, '--answer', resultOf(i.slug));
    await learn(d, 'solved', '--id', id, '--slug', i.slug, '--agree');
  }
  await learn(d, 'ready', '--id', id);
  const card = await onGrid(d, id);
  if (card?.status !== 'ready') throw new Error(`learn: the card is ${card?.status}, not ready`);
  return { id, items: await cardItems(d, id) };
});

/** The card's items as the learn CLI shows them: slug, title and topics. */
export const cardItems = async (d: Doors, id: string): Promise<{ slug: string; title: string; topics: string[] }[]> =>
  ((await learn(d, 'show', '--id', id)).data.items as { slug: string; title: string; topics: string[] }[]).map(({ slug, title, topics }) => ({ slug, title, topics }));

export interface ChatThread { id: string; pending: boolean; messages: { role: string; text: string }[] }

/** He writes in a workspace's chat (a card's, an experiment's, a job's; `about` is the tab he wrote from); once OpenClaw's turn is over, the chat as the page shows it. */
export async function chatsIn(d: Doors, taskId: string, text: string, about?: object): Promise<ChatThread> {
  const { id } = (await d.post('/api/tasks/brief-chat', { action: 'send', taskId, text, ...(about ? { about } : {}) })).data;
  for (;;) {
    const thread = (await d.get(`/api/tasks/brief-chat?id=${taskId}&list=1&thread=${id}`)).data.thread as ChatThread;
    if (!thread.pending) return thread;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

/** The last thing OpenClaw said in a workspace's latest chat. */
export async function lastReply(d: Doors, taskId: string): Promise<string> {
  const thread = (await d.get(`/api/tasks/brief-chat?id=${taskId}`)).data as ChatThread | null;
  return [...(thread?.messages ?? [])].reverse().find((m) => m.role !== 'user')?.text ?? '';
}

export { cardView, onGrid };

/**
 * He asks the Learn page for a card and says everything it needs: the course, the exam's date and form, the topics,
 * and that he has no material. The Journal launches the card's first build run.
 */
export const fullRequest = world(async (d) => {
  const prompt = `Rocket Engines 301 final on ${d.today(20)}: a closed-book written exam of hand calculations on thrust, specific impulse and the rocket equation. I have no notes or files for it.`;
  const id = (await d.post('/api/learn', { prompt })).data.id as string;
  if (id !== 'rocket-engines-301-final') throw new Error(`POST /api/learn: the card is ${id}`);
  return { id };
});

/** The questions a card has asked him, as the Learn page shows them. */
export const asksOf = async (d: Doors, id: string) => (await cardView(d, id)).card.asks as { id: string; text: string; why: string }[];

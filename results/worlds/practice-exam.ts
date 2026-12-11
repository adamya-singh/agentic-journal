// A learning card built from his material, as the learning-card skill builds one through the learn CLI: his made-up
// Rocket Engines 301 practice final (60 minutes, 100 points; the final is said to be variations of it), read,
// mapped, triaged and its three questions recorded as the questions the test is drawn from, with their points and the
// test's pace. What is left is the items: each question carried, and its variations.
import { world, type Doors } from '../kit/checks';
import { learn, onGrid } from './practice';

export const PRACTICE_EXAM = [
  '# Rocket Engines 301: practice final (60 minutes, 100 points)',
  '',
  'The final will be variations of these questions.',
  '',
  'Q1 (40 points). A nozzle passes 12 kg/s at an exhaust speed of 2,450 m/s. Find the thrust in kN, then the exhaust speed needed for 35 kN at the same flow.',
  'Q2 (35 points). An engine makes 45 kN from 15 kg/s. Find its specific impulse in seconds.',
  'Q3 (5 points). Which change raises a stage\'s delta-v? Pick one: a lower mass ratio; a higher exhaust speed; a heavier dry mass; a shorter burn.',
].join('\n');

/** The three practice-final questions, as the ledger numbers them, with their points and the topic each trains. */
export const MODELS = [
  { q: 'q1', points: 40, topic: 'thrust', kind: 'Hand calculation' },
  { q: 'q2', points: 35, topic: 'isp', kind: 'Hand calculation' },
  { q: 'q3', points: 5, topic: 'mass-ratio', kind: 'Multiple choice' },
] as const;
export const PACE = { minutes: 60, points: 100 };
/** An item's fair share of the final's time, in minutes, for a question worth `points`. */
export const shareOf = (points: number) => (points * PACE.minutes) / PACE.points;

type Model = (typeof MODELS)[number];
const text = (t: string) => ({ kind: 'text', text: t });
const post = (title: string) => ({
  title, tldr: 'One calculation, worked by hand.',
  sections: [{ name: 'Why this one', gist: 'It is on the practice final.', story: [], detail: [] }],
});

type Block = { kind: string; text: string };
/** An item as the build writes it. */
export type ExamItem = { slug: string; carries?: string; varies?: string; question: Block[]; answer: Block[]; [field: string]: unknown };

/** An item on one practice-final question: the one that carries it (n = 0), or its n-th variation; `over` changes it. */
export function examItem(m: Model, n: number, over: Record<string, unknown> = {}): ExamItem {
  const multiple = m.kind === 'Multiple choice';
  const question = multiple
    ? [text(`Which change raises a stage's delta-v (case ${n})? Pick one.`), text('- (a) a lower mass ratio\n- (b) a higher exhaust speed\n- (c) a heavier dry mass\n- (d) a shorter burn')]
    : [text(`A stage in case ${n} of ${m.topic.replace('-', ' ')} has the givens of the practice final, with ${10 + n} kg/s of propellant. Work it out by hand.`)];
  const answer = multiple
    ? [text('(b) A higher exhaust speed. Delta-v is exhaust speed times the log of the mass ratio, so only a higher exhaust speed raises it of these.')]
    : [text(`${(10 + n) * 2450} N. Thrust is mass flow times exhaust speed: ${10 + n} × 2,450.`)];
  return {
    slug: n === 0 ? `${m.q}-practice` : `${m.q}-variation-${n}`, title: `${m.kind} on ${m.topic.replace('-', ' ')}, case ${n}`,
    difficulty: n === 1 ? 'easy' : 'medium', topics: [m.topic], kind: m.kind, minutes: Math.round(shareOf(m.points)),
    question, post: post(`Case ${n}`), answer,
    sources: [{ label: `Practice final ${m.q.toUpperCase()}${n ? ', varied' : ''}`, path: 'sources/practice-final.md' }],
    ...(n === 0 ? { origin: 'source', carries: m.q } : { origin: 'variation', varies: m.q }),
    ...over,
  };
}

/** A new item on the topic of `m` that carries no practice-final question. */
export const newItem = (m: Model, n: number) => {
  const item: ExamItem = examItem(m, n, { slug: `${m.topic}-new-${n}`, origin: 'new', minutes: 6 });
  delete item.carries;
  delete item.varies;
  return item;
};

/** The variations the build owes each practice-final question: 3 for one worth 8 points or more, else 1. */
export const owed = (m: Model) => (m.points >= 8 ? 3 : 1);

/** The build saves these items and solves each blind, agreeing with its answer. */
export async function writes(d: Doors, id: string, items: ExamItem[]) {
  await learn(d, 'items', '--id', id, '--file', await d.agentFile(`learn/${id}-items-${items.length}-${Date.now()}.json`, JSON.stringify(items)));
  for (const item of items) {
    const first = item.answer[0]!.text.split('. ')[0]!;
    // An item whose question and answer did not change keeps its solve (a change of minutes alone, say).
    const solved = await learn(d, 'solved', '--id', id, '--slug', String(item.slug), '--answer', first).then(() => false, (e: Error) => {
      if (/already solved/.test(e.message)) return true;
      throw e;
    });
    if (!solved) await learn(d, 'solved', '--id', id, '--slug', String(item.slug), '--agree');
  }
}

/**
 * His Rocket Engines 301 card from a practice final, built up to its items: the build has read the practice final,
 * saved the map, confirmed its three questions and recorded them as the questions the final is drawn from (40, 35
 * and 5 points; 60 minutes for 100 points). Nothing carries them yet.
 */
export const examCard = world(async (d) => {
  const prompt = 'A card for my Rocket Engines 301 final: my practice final is in the folder.';
  const id = (await d.post('/api/learn', { prompt })).data.id as string;
  await learn(d, 'begin', '--id', id);
  await d.agentFile(`learn/${id}/sources/practice-final.md`, PRACTICE_EXAM);
  await learn(d, 'read', '--id', id, '--file', await d.agentFile(`learn/${id}-read.json`, JSON.stringify([{
    path: 'sources/practice-final.md', read: 'whole', gives: 'The practice final: three questions with their points; the final is variations of them.',
    questions: MODELS.map((m, i) => ({ where: `Q${i + 1}`, what: `Practice final Q${i + 1}, ${m.kind.toLowerCase()} on ${m.topic.replace('-', ' ')}.` })),
  }])));
  const map = {
    name: 'Rocket Engines 301 final', goal: 'Work the final’s questions in its 60 minutes.', deadline: d.today(20),
    basis: 'Points from the practice final: Q1 40, Q2 35, Q3 5 of 100.',
    tiers: [{ id: 'core', name: 'Core' }],
    topics: [
      { id: 'thrust', name: 'Thrust by hand', tier: 'core', importance: 3, companies: 'Practice final Q1: 40 of 100 points.' },
      { id: 'isp', name: 'Specific impulse by hand', tier: 'core', importance: 3, companies: 'Practice final Q2: 35 of 100 points.' },
      { id: 'mass-ratio', name: 'What raises delta-v', tier: 'core', importance: 3, companies: 'Practice final Q3: 5 of 100 points.' },
    ],
    sources: [{ path: 'sources/practice-final.md', label: 'The practice final' }],
  };
  await learn(d, 'save', '--id', id, '--file', await d.agentFile(`learn/${id}-card.json`, JSON.stringify(map)));
  await learn(d, 'triage', '--id', id, '--file', await d.agentFile(`learn/${id}-triage.json`, JSON.stringify(MODELS.map((m) => ({ id: m.q, verdict: 'posed' })))));
  await learn(d, 'models', '--id', id, '--q', MODELS.map((m) => m.q).join(','), '--points', MODELS.map((m) => `${m.q}=${m.points}`).join(','),
    '--pace', `${PACE.minutes}/${PACE.points}`, '--why', 'The practice final says the final is variations of it; its points are printed on each question.');
  return { id };
});

/** Whether his card reads ready on the Learn page. */
export const isReady = async (d: Doors, id: string) => (await onGrid(d, id))?.status === 'ready';

// What OpenClaw does to a card while it builds it (and later, when it grows it): begin, note what it is doing, save
// the definition, add items, check, and say it is ready or that it failed. Each is one short read-check-write.
import fs from 'node:fs';
import path from 'node:path';
import { readStore } from '../practice/store.ts';
import { questionsInMaterial, recordReading, sourceFiles, unreadFiles } from './reading.ts';
import { HANDOFFS_MAX } from './requests.ts';
import { LIMITS, parseDefinition, parseItems } from './schema.ts';
import { spoilersOf } from './spoilers.ts';
import { cardFile, cardFolder, cardOrRefuse, changeCard, fileInCard as fileIn, isStale, LearnError } from './store.ts';
import { cardTrack, cardTrackId } from './track.ts';
import type { LearnCard, LearnItem } from './types.ts';

const KEEP_NOTES = 40;
const NOTE_MAX = 200;

const notOpen = (card: LearnCard, what: string) =>
  new LearnError(`"${card.id}" is ${card.status}: run \`learn begin --id ${card.id}\` first, then ${what}.`, 409);

/**
 * The build starts (or picks up where a cut-off run stopped): the card is marked building and the run is told
 * everything it needs. A ready card stays ready (a run that grows it reads the same), so begin is always safe.
 */
export function begin(id: string, now = new Date()) {
  const before = cardOrRefuse(id);
  const folder = cardFolder(id);
  for (const sub of ['sources', 'work']) fs.mkdirSync(path.join(folder, sub), { recursive: true });
  const resumed = before.status === 'building' || before.items.length > 0 || before.topics.length > 0;
  const card = before.status === 'ready' ? before : changeCard(id, (c) => {
    c.status = 'building';
    c.error = null;
    c.progress = [...c.progress, { at: now.toISOString(), note: resumed ? 'Picked the build up again.' : 'Started the build.' }].slice(-KEEP_NOTES);
  }, now);
  const handoffs = card.handoffs ?? 0;
  const handedOn = [...card.progress].reverse().find((p) => p.note.startsWith('Handed on ('));
  return {
    id, workspaceId: cardTrackId(id), status: card.status, wasStale: isStale(before, now),
    request: card.request,
    handoffs, handoffsLeft: Math.max(0, HANDOFFS_MAX - handoffs),
    // What the run that handed this one on said is left, when one did.
    lastHandoff: handedOn ? { at: handedOn.at, note: handedOn.note } : null,
    // Cheap: the files are listed, none is opened. `learn inventory` has pages and pictures.
    inventory: { files: sourceFiles(id).length, unread: unreadFiles(id) },
    saved: { definition: card.topics.length > 0, items: card.items.length, sources: card.sources.length },
    card,
    paths: {
      cardFile: cardFile(id), folder: folder + path.sep, sources: path.join(folder, 'sources') + path.sep, work: path.join(folder, 'work') + path.sep,
    },
    limits: LIMITS,
  };
}

/** What OpenClaw is doing now, in a line; the page shows the last few. Allowed until the card is archived. */
export function note(id: string, text: string, now = new Date()) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new LearnError('Say what you are doing in a line: --text "<what I am doing now>".');
  const card = changeCard(id, (c) => {
    c.progress = [...c.progress, { at: now.toISOString(), note: clean.slice(0, NOTE_MAX) }].slice(-KEEP_NOTES);
  }, now);
  return { id, progress: card.progress.slice(-5) };
}

const refusal = (head: string, problems: string[]) => new LearnError(`${head} Nothing was saved. Fix these:\n- ${problems.join('\n- ')}`);

/**
 * The definition (name, goal, deadline, basis, tiers, topics, sources) replaces the one saved. Items already saved
 * stay, unless one of their topics is no longer there: then it is refused, naming them. On a ready card (OpenClaw
 * correcting a weight, a need or a topic's words after he argues with the map) the card must still be ready after
 * it, and no topic his record already speaks of may go.
 */
export function saveDefinition(id: string, input: unknown, now = new Date()) {
  const card = cardOrRefuse(id);
  if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'save');
  const parsed = parseDefinition(input, (rel) => fileIn(id, rel));
  if ('problems' in parsed) throw refusal('The definition was refused.', parsed.problems);
  const d = parsed.definition;
  const ids = new Set(d.topics.map((t) => t.id));
  const orphans = card.items.filter((item) => item.topics.some((t) => !ids.has(t)));
  if (orphans.length > 0) {
    throw refusal('The definition was refused: it leaves out topics that saved items train.',
      orphans.map((item) => `Item "${item.slug}" trains ${item.topics.filter((t) => !ids.has(t)).map((t) => `"${t}"`).join(', ')}: keep the topic, or drop the item first (learn drop --id ${id} --slug ${item.slug}).`));
  }
  if (card.status === 'ready') {
    // His record names topics by id: one he has practised or been scored on keeps its id.
    const track = cardTrack(card, now);
    const store = readStore(track);
    const kept = card.topics.filter((t) => !ids.has(t.id)).flatMap((t) => {
      const why = [
        store.attempts.some((a) => a.topics.includes(t.id)) ? 'he has tried items on it' : '',
        store.changes.some((c) => c.topic === t.id) ? 'his score on it has changed' : '',
        (store.skills[t.id]?.score ?? track.startScore) !== track.startScore ? `his score on it is ${store.skills[t.id]!.score}, not the starting ${track.startScore}` : '',
      ].filter(Boolean);
      return why.length > 0 ? [`Topic "${t.id}" stays: ${why.join(', and ')}. Keep its id (its name, weight and needs may change).`] : [];
    });
    if (kept.length > 0) throw refusal('The definition was refused: the card is ready and his record speaks of topics it removes.', kept);
    const after = structureProblems({ ...card, topics: d.topics as LearnCard['topics'] }, LIMITS.readyPerTopic);
    if (after.length > 0) throw refusal('The definition was refused: the card is ready and would not be after it. Add items first (learn items), then save.', after);
  }
  const saved = changeCard(id, (c) => {
    Object.assign(c, { name: d.name, goal: d.goal, deadline: d.deadline, basis: d.basis, tiers: d.tiers, topics: d.topics, sources: d.sources });
    c.items = inTopicOrder(c.items, c);
  }, now);
  return { id, saved: { topics: saved.topics.length, tiers: saved.tiers.length, sources: saved.sources.length, items: saved.items.length } };
}

/** Items grouped by main topic in the map's order; within a topic, in the order they were given. */
function inTopicOrder(items: LearnItem[], card: Pick<LearnCard, 'topics'>): LearnItem[] {
  const at = new Map(card.topics.map((t, i) => [t.id, i]));
  return [...items].sort((a, b) => (at.get(a.topics[0]!) ?? 999) - (at.get(b.topics[0]!) ?? 999));
}

/** Items added, or replaced by slug. All or nothing: every problem of every item is named. */
export function saveItems(id: string, input: unknown, now = new Date()) {
  const card = cardOrRefuse(id);
  if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'add items');
  if (card.topics.length === 0) throw new LearnError(`Save the definition first (learn save --id ${id} --file card.json): items name its topics.`, 409);
  const parsed = parseItems(input, card, (rel) => fileIn(id, rel));
  if ('problems' in parsed) throw refusal('The items were refused.', parsed.problems);
  const given = new Map(parsed.items.map((item) => [item.slug, item]));
  const replaced = card.items.filter((item) => given.has(item.slug)).map((item) => item.slug);
  const saved = changeCard(id, (c) => {
    const kept = c.items.map((item) => given.get(item.slug) ?? item);
    const added = parsed.items.filter((item) => !c.items.some((old) => old.slug === item.slug));
    c.items = inTopicOrder([...kept, ...added], c);
  }, now);
  // Saved all the same; `ready` is refused while any stands.
  const warnings = parsed.items.flatMap(spoilersOf);
  return { id, added: parsed.items.length - replaced.length, replaced, items: saved.items.length, warnings };
}

/** Takes an item off the card. Refused once he has tried it: his record keeps naming it. */
export function dropItem(id: string, slug: string, now = new Date()) {
  const card = cardOrRefuse(id);
  if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'drop items');
  const item = card.items.find((i) => i.slug === slug);
  if (!item) throw new LearnError(`There is no item "${slug}" on "${id}".`, 404);
  const tried = readStore(cardTrack(card, now)).attempts.find((a) => a.slug === slug);
  if (tried) throw new LearnError(`He has tried "${item.title}" (on ${tried.date}), so it stays. Replace it with a better version under the same slug instead.`, 409);
  const saved = changeCard(id, (c) => { c.items = c.items.filter((i) => i.slug !== slug); }, now);
  return { id, dropped: slug, items: saved.items.length };
}

/** Items a topic needs with it as their main topic: where the points are, the practice is. */
export const needOf = (importance: number) => Math.max(LIMITS.thinTopic, importance);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The card's shape: the definition saved, every topic trained by at least `perTopic` items (any of their topics),
 * and enough items. Saving the map of a ready card is held to this, as it was before the stricter gates below.
 */
function structureProblems(card: LearnCard, perTopic: number): string[] {
  const problems: string[] = [];
  if (card.topics.length === 0) return [`The definition is not saved (learn save --id ${card.id} --file card.json).`];
  for (const t of card.topics) {
    const n = card.items.filter((i) => i.topics.includes(t.id)).length;
    if (n < perTopic) problems.push(`Topic "${t.id}" has ${plural(n, 'item')}; every topic needs at least ${perTopic}.`);
  }
  if (card.items.length < LIMITS.readyItems) problems.push(`The card has ${plural(card.items.length, 'item')}; it needs at least ${LIMITS.readyItems}.`);
  return problems;
}

/** Topics with fewer items (as their main topic) than their importance calls for. */
function thinTopics(card: LearnCard) {
  return card.topics
    .map((t) => ({ id: t.id, have: card.items.filter((i) => i.topics[0] === t.id).length, need: needOf(t.importance) }))
    .filter((t) => t.have < t.need);
}

/** Everything that stops `ready`, each a sentence that says what to do. */
function readyProblems(card: LearnCard): string[] {
  const problems = structureProblems(card, 0);
  if (card.topics.length === 0) return problems;
  for (const t of thinTopics(card)) {
    problems.push(`Topic "${t.id}" is the main topic of ${plural(t.have, 'item')}; its importance calls for ${t.need} (max(3, importance)). Write ${t.need - t.have} more.`);
  }
  const unread = unreadFiles(card.id);
  if (unread.length > 0) problems.push(`${plural(unread.length, 'file')} under sources/ ${unread.length === 1 ? 'has' : 'have'} no reading entry: ${unread.join(', ')}. Open each one (every page; look at pages that are pictures) and record it with \`learn read\`.`);
  for (const sp of card.items.flatMap(spoilersOf)) {
    problems.push(`Item "${sp.slug}" gives its answer away: ${sp.found} is in its ${sp.where}. Move it to the answer or a detail block.`);
  }
  const inMaterial = questionsInMaterial(card.id);
  const fromSource = card.items.filter((i) => i.origin === 'source').length;
  if (fromSource < inMaterial) problems.push(`His material holds ${plural(inMaterial, 'question')} (by the reading entries) and the card takes ${fromSource} of them as items (origin "source"). Write the other ${inMaterial - fromSource}.`);
  return problems;
}

const countBy = (values: string[]) => {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
};

/** A report to read before `ready`: where the card is thin, how its items spread, and what would refuse it. */
export function check(id: string) {
  const card = cardOrRefuse(id);
  const topics = [...card.topics]
    .sort((a, b) => b.importance - a.importance)
    .map((t) => ({
      id: t.id, name: t.name, importance: t.importance, where: t.companies,
      main: card.items.filter((i) => i.topics[0] === t.id).length,
      need: needOf(t.importance),
      items: card.items.filter((i) => i.topics.includes(t.id)).length,
    }));
  const blocking = readyProblems(card);
  return {
    id, status: card.status, items: card.items.length,
    canBeReady: blocking.length === 0,
    blocking,
    unread: unreadFiles(id),
    questionsInMaterial: questionsInMaterial(id),
    sourceItems: card.items.filter((i) => i.origin === 'source').length,
    spoilers: card.items.flatMap(spoilersOf),
    noItems: topics.filter((t) => t.items === 0).map((t) => t.id),
    thin: thinTopics(card),
    byKind: countBy(card.items.map((i) => i.kind)),
    byDifficulty: countBy(card.items.map((i) => i.difficulty)),
    byOrigin: countBy(card.items.map((i) => i.origin)),
    topics,
    missingSources: card.sources.filter((s) => !fileIn(id, s.path)).map((s) => s.path),
  };
}

/** What OpenClaw read of his material: entries added or replaced by path (reading.ts). While building, or to grow a ready card. */
export function recordRead(id: string, input: unknown, now = new Date()) {
  const card = cardOrRefuse(id);
  if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'record what you read');
  return recordReading(id, input, now);
}

/**
 * The card can be practised. Refused, with every reason, until the definition is saved, every file is accounted for,
 * every topic has the items its importance calls for, no item gives its answer away, and the questions of his
 * material are on the card. A card already ready stays ready.
 */
export function markReady(id: string, now = new Date()) {
  const card = cardOrRefuse(id);
  if (card.status === 'ready') return { id, status: card.status, items: card.items.length };
  if (card.status !== 'building') throw notOpen(card, 'mark it ready');
  const problems = readyProblems(card);
  if (problems.length > 0) throw refusal('The card is not ready yet.', problems);
  const saved = changeCard(id, (c) => {
    c.status = 'ready';
    c.error = null;
    c.progress = [...c.progress, { at: now.toISOString(), note: `Ready: ${c.items.length} items on ${c.topics.length} topics.` }].slice(-KEEP_NOTES);
  }, now);
  return { id, status: saved.status, items: saved.items.length };
}

/** The build stopped and cannot go on: why, in a sentence he reads on the card. */
export function failBuild(id: string, why: string, now = new Date()) {
  const card = cardOrRefuse(id);
  if (card.status === 'ready') throw new LearnError(`"${id}" is ready; a ready card does not fail. Say what went wrong with a note instead.`, 409);
  const clean = String(why ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new LearnError('Say why in one sentence: --why "<what stopped the build>".');
  const saved = changeCard(id, (c) => { c.status = 'failed'; c.error = clean.slice(0, 300); }, now);
  return { id, status: saved.status, error: saved.error };
}

const triesOf = (card: LearnCard, now: Date) => {
  const attempts = readStore(cardTrack(card, now)).attempts;
  return (slug: string) => attempts.filter((a) => a.slug === slug).length;
};

/**
 * The card as stored, for OpenClaw to read back what it wrote: the definition, its status and an index of the items
 * with how many tries he has made on each. Item bodies are left out (showItem has them).
 */
export function showCard(id: string, now = new Date()) {
  const card = cardOrRefuse(id);
  const tries = triesOf(card, now);
  const { name, goal, deadline, basis, tiers, topics, sources, status, error } = card;
  return {
    id, status, error,
    definition: { name, goal, deadline, basis, tiers, topics, sources },
    items: card.items.map((i) => ({ slug: i.slug, title: i.title, topics: i.topics, difficulty: i.difficulty, kind: i.kind, origin: i.origin, minutes: i.minutes, attempts: tries(i.slug) })),
  };
}

/** One item whole (question, post, answer, sources), and how many tries he has made on it. */
export function showItem(id: string, slug: string, now = new Date()) {
  const card = cardOrRefuse(id);
  const item = card.items.find((i) => i.slug === slug);
  if (!item) throw new LearnError(`There is no item "${slug}" on "${id}". Its items are: ${card.items.map((i) => i.slug).join(', ') || 'none yet'}.`, 404);
  return { id, item, attempts: triesOf(card, now)(slug) };
}

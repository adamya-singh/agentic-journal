// What a card needs before it is ready, as sentences that say what to do. Shared by `ready`, `check` and the step
// a build run is handed (steps.ts), so all three always agree.
import { ledgerQuestions, readLedgerFile, unreadFiles } from './reading.ts';
import { formOf, formProblems, formSentence } from './form.ts';
import { modelProblems, paceMisses, paceSentence, variesProblem } from './models.ts';
import { LIMITS } from './schema.ts';
import { disagreeProblem, solveProblems, unsolvedProblem } from './solve.ts';
import { spoilersOf, type Spoiler } from './spoilers.ts';
import type { LearnCard, LearnItem } from './types.ts';

/** Items a topic needs with it as their main topic: where the points are, the practice is. */
export const needOf = (importance: number) => Math.max(LIMITS.thinTopic, importance);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The card's shape: the definition saved, every topic trained by at least `perTopic` items (any of their topics),
 * and enough items. Saving the map of a ready card is held to this, as it was before the stricter gates below.
 */
export function structureProblems(card: LearnCard, perTopic: number): string[] {
  const problems: string[] = [];
  if (card.topics.length === 0) return [`The definition is not saved (learn save --id ${card.id} --file card.json).`];
  for (const t of card.topics) {
    const n = card.items.filter((i) => i.topics.includes(t.id)).length;
    if (n < perTopic) problems.push(`Topic "${t.id}" has ${plural(n, 'item')}; every topic needs at least ${perTopic}.`);
  }
  if (card.items.length < LIMITS.readyItems) problems.push(`The card has ${plural(card.items.length, 'item')}; it needs at least ${LIMITS.readyItems}.`);
  return problems;
}

/** Topics with fewer items (as their main topic) than their importance calls for, in the map's order. */
export function thinTopics(card: LearnCard) {
  return card.topics
    .map((t) => ({ id: t.id, have: card.items.filter((i) => i.topics[0] === t.id).length, need: needOf(t.importance) }))
    .filter((t) => t.have < t.need);
}

/**
 * The ledger's questions no item carries and none waived, in ledger order; those of them triage has not judged yet
 * (not confirmed: a carried or waived question counts as judged); the confirmed ones; and the waived ones.
 */
export function questionsLeft(card: LearnCard) {
  const ledger = readLedgerFile(card.id);
  const all = ledgerQuestions(card.id);
  const carried = new Set(card.items.flatMap((i) => (i.carries ? [i.carries] : [])));
  const waived = new Map(ledger.waived.map((w) => [w.id, w]));
  const uncarried = all.filter((q) => !carried.has(q.id) && !waived.has(q.id));
  return {
    all,
    carried,
    uncarried,
    untriaged: uncarried.filter((q) => !q.confirmed),
    confirmed: all.filter((q) => q.confirmed && !waived.has(q.id)),
    waived: all.filter((q) => waived.has(q.id)).map((q) => ({ ...q, why: waived.get(q.id)!.why })),
    /** Items that carry an id the ledger no longer has (its file was recorded again without it). */
    lost: card.items.filter((i) => i.carries && !all.some((q) => q.id === i.carries)),
  };
}

/** Everything that stops `ready`, each a sentence that says what to do. */
export function readyProblems(card: LearnCard): string[] {
  const problems = structureProblems(card, 0);
  if (card.topics.length === 0) return problems;
  for (const t of thinTopics(card)) {
    problems.push(`Topic "${t.id}" is the main topic of ${plural(t.have, 'item')}; its importance calls for ${t.need} (max(3, importance)). Write ${t.need - t.have} more.`);
  }
  const unread = unreadFiles(card.id);
  if (unread.length > 0) problems.push(`${plural(unread.length, 'file')} under sources/ ${unread.length === 1 ? 'has' : 'have'} no reading entry: ${unread.join(', ')}. Read ${unread.length === 1 ? 'it' : 'them'} in the read step and record ${unread.length === 1 ? 'it' : 'them'} with \`learn read\`.`);
  for (const sp of card.items.flatMap(spoilersOf)) problems.push(spoilerSentence(sp));
  // Unfilled template slots, and lettered parts on a light exam question (form.ts).
  problems.push(...formProblems(card));
  const { uncarried, lost } = questionsLeft(card);
  if (uncarried.length > 0) {
    const ids = uncarried.map((q) => q.id);
    problems.push(`${plural(uncarried.length, 'question')} of his material ${uncarried.length === 1 ? 'is' : 'are'} on no item: ${ids.slice(0, 20).join(', ')}${ids.length > 20 ? ', …' : ''}. Write an item that carries each (origin source, or variation), or waive one that should not be an item (\`learn waive\`).`);
  }
  for (const item of lost) problems.push(lostSentence(item));
  // The model questions recorded, each with its variations, and their items at the test's pace (models.ts).
  problems.push(...modelProblems(card));
  // Every item solved again blind, and no disagreement left (solve.ts).
  problems.push(...solveProblems(card));
  return problems;
}

const spoilerSentence = (sp: Spoiler) => `Item "${sp.slug}" gives its answer away: ${sp.found} is in its ${sp.where}. Move it to the answer or a detail block.`;
const lostSentence = (item: LearnItem) => `Item "${item.slug}" carries ${item.carries}, which the reading ledger no longer has. Carry the question's new id, or drop "carries" and make it origin "new".`;

// ---- The fix step's work, item by item (steps.ts hands it out in batches, several runs at once).

/** The key of the fix step's one unit that is not an item: what the card as a whole still lacks. Never a slug (slugs are lowercase words). */
export const CARD_UNIT = '@card';
export type FixKind = 'spoiler' | 'form' | 'lost' | 'varies' | 'pace' | 'disagree';
/** One item's problems that block `ready`, each a sentence of readyProblems. */
export interface ItemFix { slug: string; problems: { kind: FixKind; text: string }[] }
export interface FixWork {
  items: ItemFix[];       // in the card's order
  card: string[];         // every other sentence of readyProblems but the solve step's own (items not solved blind yet)
}

/**
 * What the fix step has to do: each item's problems (a spoiler, a form problem, a carried question the ledger lost, a
 * variation of no model question, minutes off the test's pace, a blind solve that disagrees), and the rest of
 * readyProblems, which belongs to no one item. Built from the same sentences as readyProblems, so the two agree.
 */
export function fixWork(card: LearnCard): FixWork {
  const byItem = new Map<string, ItemFix>();
  const add = (slug: string, kind: FixKind, text: string) => {
    let fix = byItem.get(slug);
    if (!fix) byItem.set(slug, fix = { slug, problems: [] });
    fix.problems.push({ kind, text });
  };
  if (card.topics.length > 0) {
    const ledgerIds = new Set(ledgerQuestions(card.id).map((q) => q.id));
    for (const item of card.items) {
      for (const sp of spoilersOf(item)) add(item.slug, 'spoiler', spoilerSentence(sp));
      for (const p of formOf(card, item)) add(item.slug, 'form', formSentence(p, item.kind));
      if (item.carries && !ledgerIds.has(item.carries)) add(item.slug, 'lost', lostSentence(item));
      const varies = variesProblem(card, item);
      if (varies) add(item.slug, 'varies', varies);
    }
    if (card.pace) for (const m of paceMisses(card)) add(m.slug, 'pace', paceSentence(m, card.pace));
    for (const item of card.items) {
      const d = disagreeProblem(card.id, item);
      if (d) add(item.slug, 'disagree', d);
    }
  }
  const items = card.items.flatMap((i) => (byItem.has(i.slug) ? [byItem.get(i.slug)!] : []));
  const mine = new Set(items.flatMap((i) => i.problems.map((p) => p.text)));
  const unsolved = unsolvedProblem(card);
  return { items, card: readyProblems(card).filter((p) => !mine.has(p) && p !== unsolved) };
}

/** Fix work that comes before the blind solves: anything but a disagreement (those come from the solves). */
export const fixFirst = (work: FixWork) => work.card.length > 0 || work.items.some((i) => i.problems.some((p) => p.kind !== 'disagree'));

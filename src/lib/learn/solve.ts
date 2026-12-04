// Every item solved again, blind. The first real build published a variation whose answer was wrong (a linear output
// read as a step: "≈0 and ≈1" for outputs of about -10 and +10), and earlier builds had answer errors too; the run that
// writes an item checks its own work, and nothing else did.
//
// So after the variations a solve step hands each run a batch of up to SOLVE_BATCH items as questions only (no answer,
// no post): the run solves each in its run folder and records its own final answer (`learn solved --answer`) before it
// is shown the item's; then it says whether they agree (`--agree`, or `--disagree "<where the item goes wrong>"`). An
// item with no result to check (an essay) is `--not-checkable` with why. A disagreement blocks `ready` and goes to the
// fix step with both answers: the fix corrects the item (it is then solved again) or says why the item is right
// (`--item-right`). A solve holds for the question and answer it was made on (`sig`): an edited item is solved again.
//
// Items with a form problem (form.ts) are rewritten in the fix step first and solved after, so nothing is solved twice.
//
// A disagreement can go round: the fix rewrites the item, the new solve disagrees again. Each disagreement recorded on
// an item is counted (`item.disagreements`, kept across rewrites); from the DISAGREE_ROUNDS-th on, the item is not
// rewritten again (`items` refuses a new question or answer for it): the fix says why it stands (`--item-right`) or
// drops it. So the fix and solve steps cannot hand one item back and forth for ever.
// Pure rules here; the command is in build.ts.
import crypto from 'node:crypto';
import { formOf } from './form.ts';
import type { PostBlock } from '../experiments/types.ts';
import type { ItemSolve, LearnCard, LearnItem } from './types.ts';

/** Items one solve run takes. */
export const SOLVE_BATCH = 8;
export const SOLVE_LIMITS = { answer: 1000, disagree: 1000, notCheckable: 300, itemRight: 600, shown: 4000 } as const;
/** Disagreements on one item after which it is not rewritten again: it stands (`--item-right`) or is dropped. */
export const DISAGREE_ROUNDS = 2;

/** How many blind solves have disagreed with the item, over its rewrites (a card from before the count: its current disagreement, if any). */
export const disagreeRounds = (item: LearnItem): number =>
  Math.max(item.disagreements ?? 0, item.solved?.verdict === 'disagree' ? 1 : 0);
/** The item's current solve disagrees, and it has disagreed DISAGREE_ROUNDS times: only `--item-right` or `drop` closes it. */
export const lastRound = (item: LearnItem): boolean =>
  currentSolve(item)?.verdict === 'disagree' && disagreeRounds(item) >= DISAGREE_ROUNDS;

/** What a solve holds for: the item's question and answer. */
export const itemSig = (item: Pick<LearnItem, 'question' | 'answer'>) =>
  crypto.createHash('sha256').update(JSON.stringify([item.question, item.answer])).digest('hex').slice(0, 16);

/** The item's solve when it was made on its question and answer as they are now; else undefined. */
export const currentSolve = (item: LearnItem): ItemSolve | undefined =>
  item.solved && item.solved.sig === itemSig(item) ? item.solved : undefined;

/** unsolved: no solve on what it is now. pending: an answer recorded, no verdict. disagree: blocks ready. closed: agree, not checkable, or the item stands. */
export type SolveState = 'unsolved' | 'pending' | 'disagree' | 'closed';
export function solveState(item: LearnItem): SolveState {
  const s = currentSolve(item);
  if (!s) return 'unsolved';
  if (!s.verdict) return 'pending';
  return s.verdict === 'disagree' ? 'disagree' : 'closed';
}

/** The items still to solve (unsolved or pending, no form problem), in the card's order. */
export const toSolve = (card: LearnCard): LearnItem[] =>
  card.items.filter((i) => { const s = solveState(i); return (s === 'unsolved' || s === 'pending') && formOf(card, i).length === 0; });

/** One solve run's items: the first SOLVE_BATCH of those `allow` lets in. */
export const solveBatchOf = (items: LearnItem[]) => items.slice(0, SOLVE_BATCH);

/** An item as a solve run sees it: the question, never the answer or the post. */
export interface SolveTask { slug: string; title: string; kind: string; minutes: number | null; question: PostBlock[] }
export const solveTask = (i: LearnItem): SolveTask => ({ slug: i.slug, title: i.title, kind: i.kind, minutes: i.minutes, question: i.question });

/** A block as one line of plain text: what `learn solved --answer` shows of the item's answer. */
export function blockLine(b: PostBlock): string {
  if (b.kind === 'text' || b.kind === 'listing') return b.text;
  if (b.kind === 'table') return [b.head.join(' | '), ...b.rows.map((r) => r.join(' | '))].join('\n');
  return '';
}

/**
 * The item's whole worked answer as plain text, its blocks one after another, cut at SOLVE_LIMITS.shown characters:
 * what `learn solved --answer` shows to compare. A solve agrees only when the whole answer is right, not its first line:
 * the first published variations agreed on the chosen option while the working under it stated wrong numbers.
 */
export function answerText(item: Pick<LearnItem, 'answer'>, max: number = SOLVE_LIMITS.shown): string {
  const all = item.answer.map(blockLine).filter((t) => t.trim() !== '').join('\n\n');
  return all.length > max ? `${all.slice(0, max - 60).trimEnd()}\n… (cut here; the whole answer is in "answer")` : all;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The items not solved blind yet, as a sentence (the solve step's work, never the fix step's); null when none. */
export function unsolvedProblem(card: LearnCard): string | null {
  const left = toSolve(card);
  if (left.length === 0) return null;
  const slugs = left.map((i) => i.slug);
  return `${plural(left.length, 'item')} ${left.length === 1 ? 'is' : 'are'} not solved blind yet: ${slugs.slice(0, 20).join(', ')}${slugs.length > 20 ? ', …' : ''}. The solve step solves each from its question alone and records it (\`learn solved\`).`;
}

/** The item's disagreement as a sentence that says what to do; null when its current solve does not disagree. */
export function disagreeProblem(cardId: string, item: LearnItem): string | null {
  const s = currentSolve(item);
  if (s?.verdict !== 'disagree') return null;
  const head = `Item "${item.slug}": a blind solve disagrees with its answer. The solver's answer: "${cut(s.answer ?? '', 300)}"; where it says the item goes wrong: "${cut(s.why ?? '', 400)}".`;
  if (lastRound(item)) {
    return `${head} Blind solves have disagreed with it ${disagreeRounds(item)} times, so it is not rewritten again: work it out once more from the question's givens; when the item is right, \`learn solved --id ${cardId} --slug ${item.slug} --item-right "<why the item's answer stands>"\`, else drop it (\`learn drop --id ${cardId} --slug ${item.slug}\`).`;
  }
  return `${head} Work it out again from the question's givens: correct the item (its question or answer; it is then solved again), or, when the item is right, \`learn solved --id ${cardId} --slug ${item.slug} --item-right "<why the item's answer stands>"\`.`;
}

/** What the solves still stop `ready` for: items not solved blind, and each disagreement. */
export function solveProblems(card: LearnCard): string[] {
  const unsolved = unsolvedProblem(card);
  return [...(unsolved ? [unsolved] : []), ...card.items.flatMap((item) => { const p = disagreeProblem(card.id, item); return p ? [p] : []; })];
}

/** The solves of the card, counted for `check`. */
export function solveSummary(card: LearnCard) {
  const by = { unsolved: 0, pending: 0, disagree: 0, agree: 0, notCheckable: 0, itemRight: 0 };
  for (const item of card.items) {
    const s = currentSolve(item);
    if (!s) by.unsolved++;
    else if (!s.verdict) by.pending++;
    else if (s.verdict === 'disagree') by.disagree++;
    else if (s.verdict === 'agree') by.agree++;
    else if (s.verdict === 'not-checkable') by.notCheckable++;
    else by.itemRight++;
  }
  return {
    ...by,
    toSolve: toSolve(card).length,
    disagreements: card.items.filter((i) => currentSolve(i)?.verdict === 'disagree').map((i) => ({ slug: i.slug, answer: i.solved!.answer ?? '', why: i.solved!.why ?? '' })),
  };
}

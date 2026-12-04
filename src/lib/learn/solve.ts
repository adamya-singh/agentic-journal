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
// Pure rules here; the command is in build.ts.
import crypto from 'node:crypto';
import { formOf } from './form.ts';
import type { PostBlock } from '../experiments/types.ts';
import type { ItemSolve, LearnCard, LearnItem } from './types.ts';

/** Items one solve run takes. */
export const SOLVE_BATCH = 8;
export const SOLVE_LIMITS = { answer: 1000, disagree: 1000, notCheckable: 300, itemRight: 600 } as const;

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

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** What the solves still stop `ready` for: items not solved blind, and each disagreement. */
export function solveProblems(card: LearnCard): string[] {
  const problems: string[] = [];
  const left = toSolve(card);
  if (left.length > 0) {
    const slugs = left.map((i) => i.slug);
    problems.push(`${plural(left.length, 'item')} ${left.length === 1 ? 'is' : 'are'} not solved blind yet: ${slugs.slice(0, 20).join(', ')}${slugs.length > 20 ? ', …' : ''}. The solve step solves each from its question alone and records it (\`learn solved\`).`);
  }
  for (const item of card.items) {
    const s = currentSolve(item);
    if (s?.verdict !== 'disagree') continue;
    problems.push(`Item "${item.slug}": a blind solve disagrees with its answer. The solver's answer: "${cut(s.answer ?? '', 300)}"; where it says the item goes wrong: "${cut(s.why ?? '', 400)}". Work it out again from the question's givens: correct the item (its question or answer; it is then solved again), or, when the item is right, \`learn solved --id ${card.id} --slug ${item.slug} --item-right "<why the item's answer stands>"\`.`);
  }
  return problems;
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

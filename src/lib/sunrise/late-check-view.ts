// OpenClaw's check on an overdue task, as the sky shows it: the verdict in plain words, what Accept is called, which
// check is a task's, and how many wait on him. Pure, so the hero, LateCheck.tsx and the tests share it.
// Nothing here changes a task: only his press on Accept (POST /api/tasks/late-check accept) does.
import { formatWhen } from '@/lib/done-at';
import type { LateNext, LateProposal } from '@/lib/late-check';
import type { FormAsk } from './form-spec';

/** The parts of a check record this view reads (LateCheckRecord in src/app/api/tasks/late-check/store.ts). */
export interface LateCheckRef {
  taskId: string;
  status: 'thinking' | 'proposed' | 'failed' | 'accepted' | 'declined';
  createdAt: string;
  proposal?: LateProposal;
  /** Set on a "looks done" card: evidence from a chat, answered with Done or Not yet. */
  card?: object;
}

/** "Fri Dec 4" from "2026-12-04", read as a local day. */
export function lateDayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return formatWhen(new Date(y, m - 1, d)).replace(/, .*$/, '');
}

/** "11:00 AM" from "11:00". */
function clock(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** What follows a finished task, in a few words: "“Attend the call”, Mon Dec 14, 11:00 AM" or "waiting on Dana Whitfield". */
export function lateNextWords(next: LateNext): string {
  if (next.kind === 'wait') return `waiting on ${next.on}`;
  if (next.kind === 'nothing') return 'nothing follows';
  return `“${next.text}”, ${lateDayLabel(next.dueDate)}${next.dueTimeStart ? `, ${clock(next.dueTimeStart)}` : ''}`;
}

/** The verdict as one plain sentence, and what his yes sets after it. */
export function lateVerdictLine(p: Pick<LateProposal, 'verdict' | 'completedAt' | 'dueDate' | 'next' | 'stillOpen'>): string {
  switch (p.verdict) {
    case 'done': {
      const at = p.completedAt ? new Date(p.completedAt) : null;
      const when = at && !Number.isNaN(at.getTime()) ? ` ${formatWhen(at)}` : '';
      const ends = (text: string) => (/[.…!?]$/.test(text) ? text : `${text}.`);
      if (p.stillOpen && p.next?.kind === 'wait') return ends(`Your part looks done${when}. It stays open, ${lateNextWords(p.next)}`);
      return `Looks done${when}.${p.next ? ` ${ends(p.next.kind === 'nothing' ? 'Nothing follows' : `Next: ${lateNextWords(p.next)}`)}` : ''}`;
    }
    case 'let-go':
      return 'No longer worth doing.';
    case 'new-date':
      return p.dueDate ? `Still worth doing; aim for ${lateDayLabel(p.dueDate)}.` : 'Still worth doing.';
    default:
      return 'Still matters; nothing found that changes it.';
  }
}

/** A "looks done" card in one line: when, what follows, and what shows it. */
export function cardAskText(p: Pick<LateProposal, 'verdict' | 'completedAt' | 'next' | 'evidence'>): string {
  return `${lateVerdictLine(p)} ${p.evidence.join(' · ')}`.trim();
}

/** What Accept says it will do. */
export function lateAcceptLabel(p: Pick<LateProposal, 'verdict' | 'dueDate' | 'next' | 'stillOpen'>): string {
  switch (p.verdict) {
    case 'done':
      if (p.stillOpen) return 'Set it waiting';
      return p.next?.kind === 'step' ? 'Mark done, add next' : p.next?.kind === 'wait' ? 'Mark done and wait' : 'Mark done';
    case 'let-go': return 'Let go';
    case 'new-date': return p.dueDate ? `Move to ${lateDayLabel(p.dueDate)}` : 'Move it';
    default: return 'Keep it';
  }
}

/**
 * The check a task shows: its newest record, unless that one was declined (then none). An accepted one shows its
 * receipt for the minute the API still returns it.
 */
export function lateCheckFor<T extends LateCheckRef>(records: readonly T[], taskId: string): T | null {
  let found: T | null = null;
  for (const r of records) if (r.taskId === taskId && (found === null || r.createdAt >= found.createdAt)) found = r;
  return found === null || found.status === 'declined' ? null : found;
}

/** The tasks among `taskIds` with a proposal waiting on him. */
export function lateCheckedIds(records: readonly LateCheckRef[], taskIds: readonly string[]): Set<string> {
  const ids = new Set<string>();
  for (const id of taskIds) if (lateCheckFor(records, id)?.status === 'proposed') ids.add(id);
  return ids;
}

/** The "looks done" cards waiting on him, oldest first. */
export const lateCards = <T extends LateCheckRef>(records: readonly T[]): T[] => records.filter((r) => r.card !== undefined && r.status === 'proposed');

/** Those cards by task, as its form in the sky asks them. */
export function cardAsks(records: readonly (LateCheckRef & { id: string })[]): Record<string, FormAsk> {
  return Object.fromEntries(lateCards(records).flatMap((r) => (r.proposal
    ? [[r.taskId, { workId: r.taskId, itemId: r.id, text: cardAskText(r.proposal), card: true as const, ...(r.proposal.next?.kind === 'step' ? { next: r.proposal.next.text } : {}) }]] : [])));
}

/** Tasks with a proposal waiting first, each group in its own order. */
export function proposedFirst<T extends { id: string }>(items: readonly T[], checked: ReadonlySet<string>): T[] {
  return [...items.filter((t) => checked.has(t.id)), ...items.filter((t) => !checked.has(t.id))];
}

/** Whether any check is still being answered (the page polls only then). */
export const lateAnyThinking = (records: readonly LateCheckRef[]) => records.some((r) => r.status === 'thinking');

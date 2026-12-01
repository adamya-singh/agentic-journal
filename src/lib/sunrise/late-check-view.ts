// OpenClaw's check on an overdue task, as the sky shows it: the verdict in plain words, what Accept is called, which
// check is a task's, and how many wait on him. Pure, so the hero, LateCheck.tsx and the tests share it.
// Nothing here changes a task: only his press on Accept (POST /api/tasks/late-check accept) does.
import { formatWhen } from '@/lib/done-at';
import type { LateProposal } from '@/lib/late-check';

/** The parts of a check record this view reads (LateCheckRecord in src/app/api/tasks/late-check/store.ts). */
export interface LateCheckRef {
  taskId: string;
  status: 'thinking' | 'proposed' | 'failed' | 'accepted' | 'declined';
  createdAt: string;
  proposal?: LateProposal;
}

/** "Fri Dec 4" from "2026-12-04", read as a local day. */
export function lateDayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return formatWhen(new Date(y, m - 1, d)).replace(/, .*$/, '');
}

/** The verdict as one plain sentence. */
export function lateVerdictLine(p: Pick<LateProposal, 'verdict' | 'completedAt' | 'dueDate'>): string {
  switch (p.verdict) {
    case 'done': {
      const at = p.completedAt ? new Date(p.completedAt) : null;
      return at && !Number.isNaN(at.getTime()) ? `Looks done ${formatWhen(at)}.` : 'Looks done.';
    }
    case 'let-go':
      return 'No longer worth doing.';
    case 'new-date':
      return p.dueDate ? `Still worth doing; aim for ${lateDayLabel(p.dueDate)}.` : 'Still worth doing.';
    default:
      return 'Still matters; nothing found that changes it.';
  }
}

/** What Accept says it will do. */
export function lateAcceptLabel(p: Pick<LateProposal, 'verdict' | 'dueDate'>): string {
  switch (p.verdict) {
    case 'done': return 'Mark done';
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

/** Tasks with a proposal waiting first, each group in its own order. */
export function proposedFirst<T extends { id: string }>(items: readonly T[], checked: ReadonlySet<string>): T[] {
  return [...items.filter((t) => checked.has(t.id)), ...items.filter((t) => !checked.has(t.id))];
}

/** Whether any check is still being answered (the page polls only then). */
export const lateAnyThinking = (records: readonly LateCheckRef[]) => records.some((r) => r.status === 'thinking');

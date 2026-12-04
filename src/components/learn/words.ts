// The words a learning card is read in: its deadline as he would say it, how ready he is, where an item comes
// from and how long it should take. Pure, so the tests read them too (scripts/learn-words.test.ts).
import type { ItemOrigin, ItemSource, LearnAskView } from '../../lib/learn/types.ts';

const utc = (day: string) => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1); };
/** "Tue Dec 15". */
export function dateWords(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const at = new Date(utc(day));
  const weekday = at.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const month = at.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  return `${weekday} ${month} ${at.getUTCDate()}`;
}

export type DeadlineTone = 'far' | 'near' | 'today' | 'past';
/**
 * The deadline as a chip: "11 days left · Tue Dec 15", "tomorrow · Tue Dec 15", "today", "yesterday", "3 days ago".
 * `near` is three days or fewer. Null with no deadline.
 */
export function deadlineWords(deadline: string | null, daysLeft: number | null): { text: string; tone: DeadlineTone } | null {
  if (!deadline || daysLeft === null || !Number.isFinite(daysLeft)) return null;
  const when = dateWords(deadline);
  const on = when ? ` · ${when}` : '';
  if (daysLeft === 0) return { text: 'today', tone: 'today' };
  if (daysLeft === -1) return { text: 'yesterday', tone: 'past' };
  if (daysLeft < 0) return { text: `${-daysLeft} days ago`, tone: 'past' };
  if (daysLeft === 1) return { text: `tomorrow${on}`, tone: 'near' };
  return { text: `${daysLeft} days left${on}`, tone: daysLeft <= 3 ? 'near' : 'far' };
}

/** Readiness (0-100) in a word or two beside its number. */
export function readinessWords(readiness: number | null): string {
  if (readiness === null || !Number.isFinite(readiness)) return 'not measured yet';
  if (readiness >= 90) return 'ready';
  if (readiness >= 70) return 'nearly there';
  if (readiness >= 40) return 'getting there';
  if (readiness > 0) return 'early days';
  return 'not started';
}
/** Readiness as a whole number from 0 to 100. */
export const readinessPercent = (readiness: number | null): number => (readiness === null || !Number.isFinite(readiness) ? 0 : Math.round(Math.max(0, Math.min(100, readiness))));

/** Where an item comes from, in plain words; '' for one written for the card (nothing worth saying). */
export function originWords(origin: ItemOrigin): string {
  return origin === 'source' ? 'from your material' : origin === 'variation' ? 'a variation of your material' : '';
}
/** "about 4 min"; '' when time does not matter. */
export const minutesWords = (minutes: number | null | undefined): string => (minutes && minutes > 0 ? `about ${Math.round(minutes)} min` : '');
/** "Practice exam, PC2(a) · Lecture 3, slide 29". */
export function sourcesWords(sources: ItemSource[]): string {
  return sources.map((one) => (one.page !== undefined && !one.label.includes(String(one.page)) ? `${one.label}, p. ${one.page}` : one.label)).filter(Boolean).join(' · ');
}

/** "3 tried today · 41 left". */
export function countWords(today: number, left: number): string {
  return `${today} tried today · ${left} left`;
}

/** A question OpenClaw asked: its label, and what the build assumes meanwhile when it does not wait. */
export function askWords(ask: Pick<LearnAskView, 'blocking' | 'assume'>): { head: string; assume: string } {
  return ask.blocking
    ? { head: 'OpenClaw needs your answer to go on', assume: '' }
    : { head: 'A question for you', assume: ask.assume ? `Until you answer, it assumes: ${ask.assume}` : '' };
}

/** "N of M solved · K today", the card's progress line on the grid. */
export function solvedWords(alone: number, items: number, today: number): string {
  return `${alone} of ${items} solved${today > 0 ? ` · ${today} today` : ''}`;
}

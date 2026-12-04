// A learning card as a practice track: the card's map and items in the shapes the shared engine (lib/practice)
// takes, so ranking, picking, reporting and scores work exactly as on LeetCode. Made fresh from the card on each
// read, so an item OpenClaw adds or rewrites counts at once.
import { daysBetween, localDay } from '../practice/roi.ts';
import type { Track } from '../practice/track.ts';
import type { Problem } from '../practice/types.ts';
import { recordPath } from './store.ts';
import type { LearnCard, LearnItem } from './types.ts';

const PREFIX = 'learn-';
/** The id a card goes by as a track and as a workspace. */
export const cardTrackId = (id: string) => `${PREFIX}${id}`;
/** The card a track or workspace id names, or null when it is not a card's. */
export const cardIdOf = (trackId: string) => (trackId.startsWith(PREFIX) && trackId.length > PREFIX.length ? trackId.slice(PREFIX.length) : null);

/** Whole days to a card's deadline (0 on the day, negative after), or null with none. */
export const daysLeft = (card: Pick<LearnCard, 'deadline'>, now = new Date()) => (card.deadline ? daysBetween(localDay(now), card.deadline) : null);

/** Within this many days of the deadline, what he got wrong comes back sooner. */
export const NEAR_DAYS = 21;

/** Every item as a problem of the pool: its place among the items of the same main topic is its study order. */
export function itemsAsProblems(items: readonly LearnItem[]): Problem[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const main = item.topics[0] ?? '';
    const order = seen.get(main) ?? 0;
    seen.set(main, order + 1);
    return {
      slug: item.slug, number: null, title: item.title, difficulty: item.difficulty, topics: [...item.topics], lists: [], order, paid: false,
      kind: item.kind, ...(item.minutes ? { minutes: item.minutes } : {}),
    };
  });
}

export function cardTrack(card: LearnCard, now = new Date()): Track {
  const left = daysLeft(card, now);
  const near = left !== null && left <= NEAR_DAYS;
  return {
    id: cardTrackId(card.id),
    name: card.name,
    file: recordPath(card.id),
    startScore: 3,
    topics: card.topics,
    tiers: card.tiers,
    pool: itemsAsProblems(card.items),
    lists: [],
    problemUrl: '',
    numbered: false,
    // An item's own minutes (an exam's time budget) take the place of these.
    fastMinutes: { easy: 5, medium: 10, hard: 20 },
    // An exam close by brings back what he got wrong the next day; otherwise after a few.
    againAfter: near ? { failed: 1, hint: 2 } : { failed: 3, hint: 5 },
    quickMinutes: [2, 5, 10, 20],
    paidName: '',
    account: null,
  };
}

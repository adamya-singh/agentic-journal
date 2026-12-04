// A track: one site's daily practice (its map, its pool, its file). The engine (roi, score, store, cli) takes one
// as its first argument, so the two tracks share every rule and keep separate records.
import { problemUrlFor, type AccountSubmission, type Attempt, type Difficulty, type PracticeStore, type Problem, type Tier, type Topic, type TrackId, type TrackInfo } from './types.ts';

/** What a track's account sync is given: the record to read the username from, and where to write what it found. */
export interface AccountRecord {
  readStore(): PracticeStore;
  recordAccount(submissions: AccountSubmission[] | null, error: string | null, now?: Date, shows?: 'all' | 'accepted'): Attempt[];
}

/** A site whose public profile the Journal can read. */
export interface TrackAccount {
  /** The username in what he typed (a name or a profile address); '' forgets it. Throws PracticeError when it is not one. */
  parseUsername(input: string): string;
  /** Reads his public profile and records what it shows, or why it could not be read. Never throws. */
  sync(record: AccountRecord, now: Date): Promise<void>;
}

export interface Track {
  id: TrackId;
  name: string;                                    // 'LeetCode'
  file: string;                                    // under the backend data dir: 'leetcode/leetcode.json'
  startScore: number;
  topics: readonly Topic[];
  tiers: readonly Tier[];
  pool: readonly Problem[];
  lists: readonly { id: string; name: string }[];
  problemUrl: string;                              // the one source of a problem's address: 'https://leetcode.com/problems/{slug}/'
  numbered: boolean;                               // the site numbers its problems, so one brought from outside the pool needs its number
  fastMinutes: Record<Difficulty, number>;         // minutes that count as fast for each difficulty; over twice that is slow (a problem's own `minutes` wins)
  againAfter: { failed: number; hint: number };    // days before a problem he failed, or needed a hint on, comes back
  quickMinutes: readonly number[];
  paidName: string;                                // 'LeetCode Premium'; '' when the track has no paid problems
  account: TrackAccount | null;                    // null: the site has no public profile the Journal can read
}

export const trackInfo = (track: Track): TrackInfo => ({
  id: track.id,
  name: track.name,
  tiers: track.tiers.map((t) => ({ ...t })),
  lists: track.lists.map((l) => ({ ...l })),
  paidName: track.paidName,
  account: track.account !== null,
  quickMinutes: [...track.quickMinutes],
  problemUrl: track.problemUrl,
  // Every track lets him take another problem once he has reported the current one.
  more: true,
});

/** A problem's address on the track's site. */
export const problemUrl = (track: Track, slug: string): string => problemUrlFor(track.problemUrl, slug);

const byId = new WeakMap<Track, Map<string, Topic>>();
/** One of the track's topics by id. */
export function topicIn(track: Track, id: string): Topic | undefined {
  let map = byId.get(track);
  if (!map) byId.set(track, map = new Map(track.topics.map((t) => [t.id, t])));
  return map.get(id);
}

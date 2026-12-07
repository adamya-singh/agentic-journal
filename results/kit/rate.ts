// A quality result is graded by what he does with what the app made: kept it or changed it, accepted it or declined
// it, voted it up or down, or marked it Good or Bad in the To review box. Its live check reads the share he kept.
import type { LiveReading } from './types';
import { day, oldest } from './words';

/** One thing he kept (good) or changed or rejected, at the time he did it. */
export interface Reaction { good: boolean; at: string }

export interface RateRule {
  /** How many of the newest reactions are read. */
  last: number;
  /** The share of good reactions at or above which the result is arriving. */
  floor: number;
  /** Fewer reactions than this: nothing to judge yet. */
  min: number;
  /** "You kept 43 of the last 50 drafted answers as written". */
  words(good: number, of: number): string;
}

/**
 * The newest `last` reactions. Fewer than `min`: null (nothing to judge yet). Otherwise arriving when good/of >= floor,
 * else not-arriving; detail `${words(good, of)}, since ${day(oldest used)}.`
 */
export function rateReading(reactions: Reaction[], rule: RateRule): LiveReading | null {
  const used = [...reactions].sort((a, b) => b.at.localeCompare(a.at)).slice(0, rule.last);
  if (used.length < rule.min) return null;
  const good = used.filter((reaction) => reaction.good).length;
  return {
    state: good / used.length >= rule.floor ? 'arriving' : 'not-arriving',
    detail: `${rule.words(good, used.length)}, since ${day(oldest(used.map((reaction) => reaction.at)))}.`,
  };
}

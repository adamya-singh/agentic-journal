// How one try at a problem moves his scores. Pure; the track gives its topics, starting score and what counts as fast.
//
// A difficulty stands for a level (easy 3, medium 6, hard 9). How far the problem sits above or below his score on
// its main topic sets the size of the step:
// - solved alone: up, from +0.25 (well below his level) to +1.2 (well above), a little more when fast, a little less
//   when slow, and x0.8 after four or more wrong submissions;
// - needed a hint: +0.15 when the problem was above his level (getting there with a nudge is progress), else -0.3;
// - could not solve it: down, from -0.2 (well above his level) to -1 (well below).
// An attempt only his account shows (he never reported it) counts at 0.7. The main topic takes the whole step, the
// problem's other topics half. Scores stay within 1-10, to one decimal.
import { topicIn, type Track } from './track.ts';
import type { Attempt, Difficulty, Problem, ScoreChange, SkillState } from './types.ts';

export const LEVEL: Record<Difficulty, number> = { easy: 3, medium: 6, hard: 9 };
const UNREPORTED = 0.7;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const one = (n: number) => Math.round(n * 10) / 10;
const blank = (track: Track): SkillState => ({ score: track.startScore, tried: 0, alone: 0, last: null });

/** The minutes that count as fast on a problem: its own (an exam item's budget) when it has them, else the track's for its difficulty. */
const poolBySlug = new WeakMap<Track, Map<string, Problem>>();
export function fastFor(track: Track, slug: string, difficulty: Difficulty): number {
  let map = poolBySlug.get(track);
  if (!map) poolBySlug.set(track, map = new Map(track.pool.map((p) => [p.slug, p])));
  return map.get(slug)?.minutes ?? track.fastMinutes[difficulty];
}

/** The step on the main topic, before rounding. `fast` overrides the track's fast minutes for the difficulty. */
export function stepFor(track: Track, attempt: Pick<Attempt, 'difficulty' | 'outcome' | 'minutes' | 'reported' | 'wrong'>, score: number, fast?: number): number {
  const above = LEVEL[attempt.difficulty] - score;          // > 0: the problem was above his level
  let step: number;
  if (attempt.outcome === 'alone') {
    step = clamp(0.6 + 0.12 * above, 0.25, 1.2);
    fast ??= track.fastMinutes[attempt.difficulty];
    if (attempt.minutes !== null && attempt.minutes > 0) {
      if (attempt.minutes <= fast) step *= 1.15;
      else if (attempt.minutes > 2 * fast) step *= 0.85;
    }
    if ((attempt.wrong ?? 0) >= 4) step *= 0.8;
  } else if (attempt.outcome === 'hint') {
    step = above > 0 ? 0.15 : -0.3;
  } else {
    step = -clamp(0.5 - 0.1 * above, 0.2, 1);
  }
  return attempt.reported ? step : step * UNREPORTED;
}

/** "Solved Two Sum (easy) alone in 12 min". Names the problem by its title only, so a problem with no number reads the same. */
export function attemptWords(track: Track, attempt: Attempt): string {
  const name = `${attempt.title} (${attempt.difficulty})`;
  const time = attempt.minutes ? ` in ${attempt.minutes} min` : '';
  const said = attempt.outcome === 'alone' ? `Solved ${name} alone${time}` : attempt.outcome === 'hint' ? `Needed a hint on ${name}${time}` : `Could not solve ${name}${time}`;
  const wrong = attempt.wrong ? `, after ${attempt.wrong} wrong submission${attempt.wrong === 1 ? '' : 's'}` : '';
  return attempt.reported ? `${said}${wrong}` : `${said}${wrong} (your ${track.name} account shows it accepted; not reported)`;
}

/**
 * One attempt applied to the scores: a new skills record (the given one is not changed) and the changes it made.
 * Every topic of the problem counts it as tried (and solved alone, when it was) and practised on its day.
 */
export function applyAttempt(track: Track, skills: Record<string, SkillState>, attempt: Attempt, now: Date): { skills: Record<string, SkillState>; changes: ScoreChange[] } {
  const next: Record<string, SkillState> = { ...skills };
  const changes: ScoreChange[] = [];
  const topics = [...new Set(attempt.topics)].filter((id) => topicIn(track, id));
  const main = topics[0];
  if (!main) return { skills: next, changes };
  const step = stepFor(track, attempt, (next[main] ?? blank(track)).score, fastFor(track, attempt.slug, attempt.difficulty));
  const why = attemptWords(track, attempt);
  topics.forEach((id, index) => {
    const before = next[id] ?? blank(track);
    const to = one(clamp(before.score + (index === 0 ? step : step / 2), 1, 10));
    next[id] = {
      score: to,
      tried: before.tried + 1,
      alone: before.alone + (attempt.outcome === 'alone' ? 1 : 0),
      last: before.last && before.last > attempt.date ? before.last : attempt.date,
    };
    if (to !== before.score) {
      changes.push({ at: now.toISOString(), topic: id, from: before.score, to, why: index === 0 ? why : `${why}; it also trains this`, by: attempt.reported ? 'report' : 'account', slug: attempt.slug });
    }
  });
  return { skills: next, changes };
}

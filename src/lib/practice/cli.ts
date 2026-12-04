// `npm run -s leetcode -- <command>`, `npm run -s tensortonic -- <command>`: how OpenClaw's morning pass (skills
// agentic-journal-leetcode-daily, agentic-journal-tensortonic-daily) reads a track's map and writes the day's pick.
// Output is JSON on stdout like the other Journal CLIs.
import fs from 'node:fs';
import { PracticeError } from './error.ts';
import { candidatesFor, localDay, rankTopics } from './roi.ts';
import { attemptAt, pickOf, picksOf, problemsOf, readStore, setPick, setScore, syncAccount, triesOn, untriedRun, viewOf } from './store.ts';
import { problemUrl, topicIn, type Track } from './track.ts';

/** The commands a track's CLI takes; `sync` only where the Journal can read his profile. */
export const usageOf = (track: Track) =>
  `${track.id}.ts digest | ${track.account ? 'sync | ' : ''}pick --file pick.json | score --topic <id> --to <1-10> --why "<text>" | view`;

/**
 * Everything the morning pass needs to choose, in one read. Does not sync his account (run `sync` first). Candidates
 * leave out problems he cannot open (paid, while `paidToo` is false).
 */
export function digest(track: Track, now = new Date()) {
  const store = readStore(track);
  const today = localDay(now);
  const yesterday = localDay(new Date(now.getTime() - 86_400_000));
  const problems = problemsOf(track, store);
  const ranked = rankTopics(track, store.skills, now);
  const topics = ranked.map((roi) => {
    const topic = topicIn(track, roi.topic)!;
    return { ...roi, name: topic.name, tier: topic.tier, importance: topic.importance, companies: topic.companies, ...store.skills[roi.topic]! };
  });
  const candidates: { topic: string; name: string; candidates: unknown[] }[] = [];
  for (const roi of ranked) {
    if (candidates.length >= 3) break;
    const found = candidatesFor(track, roi.topic, store.skills, store.attempts, problems, now, store.paidToo);
    if (found.length === 0) continue;
    candidates.push({
      topic: roi.topic, name: topicIn(track, roi.topic)!.name,
      candidates: found.slice(0, 6).map((c) => ({ ...c.problem, url: problemUrl(track, c.problem.slug), why: c.why, again: c.again })),
    });
  }
  // A day may hold several picks (he takes another once he has tried one); yesterday is read by its latest.
  const before = pickOf(store, yesterday);
  const yesterdayAttempt = before ? attemptAt(store, before) ?? store.attempts.find((a) => a.slug === before.slug && a.date >= before.date) ?? null : null;
  const run = untriedRun(store, today);
  return {
    date: today,
    pick: pickOf(store, today),
    // Tries today, and how many problems today has had (more than one once he took another after reporting).
    today: { tries: triesOn(store, today), picks: picksOf(store, today).length },
    paidToo: store.paidToo,
    topics,
    candidates,
    attempts: store.attempts.slice(-14).reverse(),
    // Yesterday's pick whole, its post too, to reuse when the same problem is picked again; and how many days with a
    // pick in a row, up to yesterday, left this problem untried (at STALE_DAYS the rule moves on, and so does the skill).
    yesterday: before ? {
      pick: before, done: Boolean(yesterdayAttempt), attempt: yesterdayAttempt, untriedDays: run?.slug === before.slug ? run.days : 0,
      picks: picksOf(store, yesterday).length, tries: triesOn(store, yesterday),
    } : null,
    // Null on a track whose site has no public profile the Journal can read.
    account: track.account
      ? { username: store.username, syncedAt: store.account.syncedAt, error: store.account.error, submissions: store.account.submissions.slice(0, 20) }
      : null,
  };
}

const flag = (args: string[], name: string) => {
  const at = args.indexOf(`--${name}`);
  const value = at >= 0 ? args[at + 1] : undefined;
  return value !== undefined && !value.startsWith('--') ? value : undefined;
};

export async function practiceCommand(track: Track, command: string | undefined, args: string[]): Promise<unknown> {
  switch (command) {
    case 'digest': return digest(track);
    case 'view': return viewOf(track);
    case 'sync': {
      await syncAccount(track);
      const store = readStore(track);
      return { username: store.username, syncedAt: store.account.syncedAt, error: store.account.error, submissions: store.account.submissions.slice(0, 20) };
    }
    case 'pick': {
      const file = flag(args, 'file');
      if (!file) throw new PracticeError('Usage: pick --file pick.json  ({slug, topic, why, post, problem?})');
      let input: unknown;
      try {
        input = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (e) {
        throw new PracticeError(`Could not read ${file} as JSON: ${e instanceof Error ? e.message : String(e)}`);
      }
      return setPick(track, input);
    }
    case 'score': {
      const topic = flag(args, 'topic'), to = flag(args, 'to'), why = flag(args, 'why');
      if (!topic || to === undefined || !why) throw new PracticeError('Usage: score --topic <id> --to <1-10> --why "<the evidence>"');
      return { topic, ...setScore(track, topic, Number(to), why, 'openclaw') };
    }
  }
  throw new PracticeError(`Usage: ${usageOf(track)}`);
}

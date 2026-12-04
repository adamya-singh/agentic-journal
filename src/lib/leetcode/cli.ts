// `npm run -s leetcode -- <command>`: how OpenClaw's morning pass (skill: agentic-journal-leetcode-daily) reads the
// map and writes the day's pick. Output is JSON on stdout like the other Journal CLIs.
import fs from 'node:fs';
import { syncAccount } from './account.ts';
import { candidatesFor, localDay, rankTopics } from './roi.ts';
import { LeetCodeError, problemsOf, readStore, setPick, setScore, untriedRun, viewOf } from './store.ts';
import { topicOf } from './topics.ts';

export const LEETCODE_USAGE =
  'leetcode.ts digest | sync | pick --file pick.json | score --topic <id> --to <1-10> --why "<text>" | view';

/** Everything the morning pass needs to choose, in one read. Does not sync his account (run `sync` first). */
export function digest(now = new Date()) {
  const store = readStore();
  const today = localDay(now);
  const yesterday = localDay(new Date(now.getTime() - 86_400_000));
  const problems = problemsOf(store);
  const ranked = rankTopics(store.skills, now);
  const topics = ranked.map((roi) => {
    const topic = topicOf(roi.topic)!;
    return { ...roi, name: topic.name, tier: topic.tier, importance: topic.importance, companies: topic.companies, ...store.skills[roi.topic]! };
  });
  const candidates: { topic: string; name: string; candidates: unknown[] }[] = [];
  for (const roi of ranked) {
    if (candidates.length >= 3) break;
    const found = candidatesFor(roi.topic, store.skills, store.attempts, problems, now);
    if (found.length === 0) continue;
    candidates.push({
      topic: roi.topic, name: topicOf(roi.topic)!.name,
      candidates: found.slice(0, 6).map((c) => ({ ...c.problem, url: `https://leetcode.com/problems/${c.problem.slug}/`, why: c.why, again: c.again })),
    });
  }
  const before = store.days.find((d) => d.date === yesterday) ?? null;
  const yesterdayAttempt = before ? store.attempts.find((a) => a.slug === before.slug && a.date >= before.date) ?? null : null;
  const run = untriedRun(store, today);
  return {
    date: today,
    pick: store.days.find((d) => d.date === today) ?? null,
    topics,
    candidates,
    attempts: store.attempts.slice(-14).reverse(),
    // Yesterday's pick whole, its post too, to reuse when the same problem is picked again; and how many days with a
    // pick in a row, up to yesterday, left this problem untried (at STALE_DAYS the rule moves on, and so does the skill).
    yesterday: before ? { pick: before, done: Boolean(yesterdayAttempt), attempt: yesterdayAttempt, untriedDays: run?.slug === before.slug ? run.days : 0 } : null,
    account: { username: store.username, syncedAt: store.account.syncedAt, error: store.account.error, submissions: store.account.submissions.slice(0, 20) },
  };
}

const flag = (args: string[], name: string) => {
  const at = args.indexOf(`--${name}`);
  const value = at >= 0 ? args[at + 1] : undefined;
  return value !== undefined && !value.startsWith('--') ? value : undefined;
};

export async function leetcodeCommand(command: string | undefined, args: string[]): Promise<unknown> {
  switch (command) {
    case 'digest': return digest();
    case 'view': return viewOf();
    case 'sync': {
      await syncAccount();
      const store = readStore();
      return { username: store.username, syncedAt: store.account.syncedAt, error: store.account.error, submissions: store.account.submissions.slice(0, 20) };
    }
    case 'pick': {
      const file = flag(args, 'file');
      if (!file) throw new LeetCodeError('Usage: pick --file pick.json  ({slug, topic, why, post, problem?})');
      let input: unknown;
      try {
        input = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (e) {
        throw new LeetCodeError(`Could not read ${file} as JSON: ${e instanceof Error ? e.message : String(e)}`);
      }
      return setPick(input);
    }
    case 'score': {
      const topic = flag(args, 'topic'), to = flag(args, 'to'), why = flag(args, 'why');
      if (!topic || to === undefined || !why) throw new LeetCodeError('Usage: score --topic <id> --to <1-10> --why "<the evidence>"');
      return { topic, ...setScore(topic, Number(to), why, 'openclaw') };
    }
  }
  throw new LeetCodeError(`Usage: ${LEETCODE_USAGE}`);
}

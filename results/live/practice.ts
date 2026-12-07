import { blockingAsks, lastHeard } from '@/lib/learn/store';
import type { LearnCard } from '@/lib/learn/types';
import { picksOf, STALE_DAYS, untriedRun } from '@/lib/practice/store';
import type { PracticeStore } from '@/lib/practice/types';
import { jobOff } from '../kit/jobs';
import { labelCheck } from '../kit/labels';
import type { LiveCheck, LiveContext, LiveReading } from '../kit/types';
import { after, DAY_MS, day, HOUR_MS, localDate, names, noon, plural } from '../kit/words';

/** A morning job's pick counts as late an hour after the job starts. */
const GRACE_MS = HOUR_MS;
/** The profile is read by each morning's LeetCode Daily run (and by the page); a day and two hours allows for a late one. */
const PROFILE_WITHIN_MS = 26 * HOUR_MS;
/**
 * The watchdog starts a fresh run of a build quiet for 20 minutes and fails it after 3 relaunches with no progress
 * (src/lib/learn/watchdog.ts), so a build quiet for 2 hours is stuck.
 */
const CARD_QUIET_MS = 2 * HOUR_MS;

/** leetcode/leetcode.json and tensortonic/tensortonic.json (src/lib/practice/store.ts): picks, attempts, the profile. */
const TRACKS = [
  { name: 'LeetCode', file: 'leetcode/leetcode.json', job: 'Agentic Journal LeetCode Daily', at: [5, 30] },
  { name: 'TensorTonic', file: 'tensortonic/tensortonic.json', job: 'Agentic Journal TensorTonic Daily', at: [5, 40] },
] as const;
type Track = (typeof TRACKS)[number];

/**
 * The morning pick of the last day whose job was due: one OpenClaw made, with its intro. The practice day runs
 * midnight to midnight on this machine's clock.
 */
function pickCheck(track: Track, ctx: LiveContext): LiveReading {
  const store = ctx.json<PracticeStore>(track.file);
  const due = new Date(ctx.now);
  due.setHours(track.at[0], track.at[1], 0, 0);
  const late = ctx.now.getTime() >= due.getTime() + GRACE_MS;
  const date = localDate(ctx.now, late ? 0 : -1);
  const pick = store && picksOf(store, date).find((p) => p.by === 'openclaw' && p.post);
  const lastArrivedAt = store?.days.filter((p) => p.by === 'openclaw' && p.post).pop()?.pickedAt;
  if (pick) return { state: 'arriving', detail: `${late ? 'Today' : day(pick.pickedAt)}: ${pick.title}, with its intro.`, lastArrivedAt };
  const job = ctx.cron(track.job);
  if (!job?.enabled) return { ...jobOff(job, `The ${track.name} Daily job`), lastArrivedAt };
  const since = after(due.toISOString(), GRACE_MS - (late ? 0 : DAY_MS));
  return { state: 'not-arriving', detail: `No ${track.name} pick with an intro for ${day(noon(date))}. ${job.lastError ?? ''}`, since, lastArrivedAt };
}

/** learn/<id>/card.json (src/lib/learn/store.ts): each learning card that is not archived. */
function cards(ctx: LiveContext): LearnCard[] {
  return ctx.list('learn')
    .flatMap(({ name }) => ctx.json<LearnCard>(`learn/${name}/card.json`) ?? [])
    .filter((card) => !card.archived);
}

export const checks: LiveCheck[] = [
  {
    result: 'practice.leetcode-pick',
    check(ctx) {
      return pickCheck(TRACKS[0], ctx);
    },
  },
  {
    result: 'practice.tensortonic-pick',
    check(ctx) {
      return pickCheck(TRACKS[1], ctx);
    },
  },
  {
    // A problem left untried on STALE_DAYS days running sits the next day out (src/lib/practice/store.ts).
    result: 'practice.untried-rotates',
    check(ctx) {
      const runs = TRACKS.flatMap((track) => {
        const store = ctx.json<PracticeStore>(track.file);
        // Every day so far, today included.
        const run = store && untriedRun(store, localDate(ctx.now, 1));
        return run ? [{ track: track.name, ...run }] : [];
      }).sort((a, b) => b.days - a.days);
      const worst = runs[0];
      if (worst && worst.days > STALE_DAYS) {
        return { state: 'not-arriving', detail: `${worst.track} has picked ${worst.title} ${worst.days} days running, untried.` };
      }
      const longest = worst ? ` ${worst.title} (${worst.track}) is at ${worst.days}.` : '';
      return { state: 'arriving', detail: `No problem stayed untried past ${STALE_DAYS} days.${longest}` };
    },
  },
  {
    result: 'practice.account-sync',
    check(ctx) {
      const store = ctx.json<PracticeStore>('leetcode/leetcode.json');
      if (!store?.username) return { state: 'waiting-on-you', detail: 'Give your LeetCode username on the LeetCode page.' };
      const { syncedAt, error, submissions } = store.account;
      if (error) return { state: 'not-arriving', detail: `Profile read failed${syncedAt ? ` ${day(syncedAt)}` : ''}: ${error}` };
      if (!syncedAt || ctx.now.getTime() - Date.parse(syncedAt) > PROFILE_WITHIN_MS) {
        return { state: 'not-arriving', detail: syncedAt ? `Profile not read since ${day(syncedAt)}.` : 'Profile never read.' };
      }
      // One accepted submission becomes at most one attempt he did not report, on its day.
      const fromAccount = store.attempts.filter((a) => !a.reported);
      const twice = fromAccount.filter((a, i) => fromAccount.findIndex((b) => b.slug === a.slug && b.date === a.date) !== i);
      if (twice.length) return { state: 'not-arriving', detail: `${names(twice.map((a) => `${a.title} (${day(noon(a.date))})`))} counted twice.` };
      return { state: 'arriving', detail: `Profile read ${day(syncedAt)}; ${plural(submissions.length, 'submission')}, none counted twice.`, lastArrivedAt: syncedAt };
    },
  },
  {
    result: 'practice.card-ready',
    check(ctx) {
      const all = cards(ctx);
      const failed = all.filter((card) => card.status === 'failed');
      if (failed.length) {
        const { name, updatedAt, error } = failed[0];
        return { state: 'not-arriving', detail: `${name} failed ${day(updatedAt)}: ${error ?? 'no reason given.'}`, since: updatedAt };
      }
      const building = all.filter((card) => card.status === 'requested' || card.status === 'building');
      // A reopened card waits for him to press Continue; a blocking question waits for his answer.
      const waiting = building.filter((card) => card.reopened || blockingAsks(card).length);
      if (waiting.length) return { state: 'waiting-on-you', detail: `${names(waiting.map((card) => card.name))} waits for your answer or Continue.` };
      const quiet = building.filter((card) => ctx.now.getTime() - Date.parse(lastHeard(card)) > CARD_QUIET_MS);
      if (quiet.length) {
        const heard = lastHeard(quiet[0]);
        return { state: 'not-arriving', detail: `${quiet[0].name} has had no progress since ${day(heard)}.`, since: after(heard, CARD_QUIET_MS) };
      }
      if (building.length) return { state: 'arriving', detail: `${names(building.map((card) => card.name))} building, last heard within 2 hours.` };
      const ready = all.filter((card) => card.status === 'ready');
      return { state: 'arriving', detail: ready.length === 1 ? `${ready[0].name} is ready.` : ready.length ? `All ${plural(ready.length, 'card')} are ready.` : 'No card has been asked for.' };
    },
  },
  labelCheck('practice.no-spoiler', 0.9),
  labelCheck('practice.card-correct', 0.9),
];

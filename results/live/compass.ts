// The compass repo is read only through the Journal's own reader, and only with its file reads: nothing here runs git.
import { compassDir, listPeriods, readDrafts, readPeriod, readShortTermCompass } from '@/lib/compass/read';
import { todayInNewYork } from '@/lib/compass/dates';
import { jobOff } from '../kit/jobs';
import type { LiveCheck } from '../kit/types';
import { after, DAY_MS, day, noon } from '../kit/words';

/** The pulse runs Sundays at 18:00; a week and a day allows one slow run. */
const PULSE_WITHIN_MS = 8 * DAY_MS;

export const checks: LiveCheck[] = [
  {
    // Each pulse adds a "## <date> — pulse" entry to its period's log.md.
    result: 'compass.pulse',
    check(ctx) {
      const job = ctx.cron('Compass Pulse');
      if (!job?.enabled) return jobOff(job, 'The Sunday compass pulse');
      const dir = compassDir();
      const today = todayInNewYork(ctx.now);
      const last = listPeriods(dir, today)
        .flatMap((period) => readPeriod(period.id, dir, today)?.log?.entries ?? [])
        .filter((entry) => entry.kind === 'pulse')
        .map((entry) => entry.date)
        .sort()
        .pop();
      if (last && Date.parse(today) - Date.parse(last) <= PULSE_WITHIN_MS) {
        return { state: 'arriving', detail: `The last pulse was logged ${day(noon(last))}.` };
      }
      return {
        state: 'not-arriving',
        detail: last ? `No compass pulse logged since ${day(noon(last))}.` : 'No compass pulse has ever been logged.',
        since: last && after(noon(last), PULSE_WITHIN_MS),
      };
    },
  },
  {
    // A draft of the next period waits in short-term/drafts/ until he approves it (approved: in its front matter).
    // The reader fills a draft's start and end from its file name when the front matter has none.
    result: 'compass.draft',
    check(ctx) {
      const dir = compassDir();
      const today = todayInNewYork(ctx.now);
      const draft = readDrafts(dir, today)[0];
      if (draft && !draft.approved) {
        const since = draft.updated ? noon(draft.updated) : undefined;
        return {
          state: 'waiting-on-you',
          detail: `The draft for ${day(noon(draft.start!))} – ${day(noon(draft.end!))} waits for approve, changes or later${since ? ` since ${day(since)}` : ''}.`,
          since,
        };
      }
      if (draft) return { state: 'arriving', detail: `The next period is approved and opens ${day(noon(draft.start!))}.` };
      const reviewBy = readShortTermCompass(dir, today).period?.reviewBy;
      if (reviewBy && reviewBy <= today) {
        return { state: 'not-arriving', detail: `Review was due ${day(noon(reviewBy))} and no next-period draft exists.`, since: noon(reviewBy) };
      }
      return { state: 'arriving', detail: reviewBy ? `No draft is due before the review on ${day(noon(reviewBy))}.` : 'No draft is due yet.' };
    },
  },
];

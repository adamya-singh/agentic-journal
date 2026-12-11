import type { LiveCheck } from '../kit/types';
import { clock, day, HOUR_MS } from '../kit/words';

/** A job that sends him the Agentic Journal check-in (the two hourly ones were named "Hourly Check-in (ET Fixed Part 1/2)"). */
const CHECK_IN = /check-?in/i;

export const checks: LiveCheck[] = [
  {
    // The hourly part: a switched-on job sends the check-in at least every hour and its latest run worked. What the
    // check-in asks and logs is the agent scenario's (results/agent/check-in.ts).
    result: 'ask.check-in',
    check(ctx) {
      const jobs = ctx.crons().filter((job) => CHECK_IN.test(job.name));
      const on = jobs.filter((job) => job.enabled);
      if (!on.length) {
        return { state: 'switched-off', detail: jobs.length ? 'The hourly check-in jobs are switched off.' : 'No job sends the hourly check-in.' };
      }
      // Every hour, or every hour of his day (10 AM to 3 AM: "daily at 10:00–23:00, 14 times", with a night gap).
      const hourly = on.filter((job) => (job.periodMs !== undefined && job.periodMs <= HOUR_MS) || Number(/(\d+) times/.exec(job.schedule)?.[1] ?? 0) >= 4);
      if (!hourly.length) return { state: 'not-arriving', detail: `The check-in runs ${on[0].schedule}, not every hour.` };
      const last = hourly.map((job) => job.lastOkAt).filter(Boolean).sort().pop();
      // His day's hours end at 3 AM and start at 10 AM: a gap of up to eight hours is the night.
      if (!last || ctx.now.getTime() - Date.parse(last) > 8 * HOUR_MS) {
        return { state: 'not-arriving', detail: last ? `No check-in has worked since ${day(last)}, ${clock(last)}.` : 'No check-in has worked yet.', lastArrivedAt: last };
      }
      return { state: 'arriving', detail: `The last check-in went out at ${clock(last)}.`, lastArrivedAt: last };
    },
  },
];

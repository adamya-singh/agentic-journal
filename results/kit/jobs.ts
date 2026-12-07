// What the checks ask of an OpenClaw scheduled job: is it there and on, and did it run ok in time.
import type { CronJob, LiveReading } from './types';
import { day } from './words';

/**
 * The reading for a job that is missing from the gateway's list or switched off, for use after `if (!job?.enabled)`.
 * `what` names what the job does, as a sentence starts: "The Canvas sync". A job is switched off after its last run,
 * the nearest date the data has.
 */
export function jobOff(job: CronJob | null, what: string): LiveReading {
  if (!job) return { state: 'switched-off', detail: `${what} does not exist in OpenClaw.` };
  const since = job.lastRunAt;
  return { state: 'switched-off', detail: since ? `${what} has been off since ${day(since)}.` : `${what} is switched off.`, since };
}

/** Whether the job's last ok run was within `withinMs` of now. */
export function ranOkWithin(job: CronJob, withinMs: number, now: Date): boolean {
  return !!job.lastOkAt && now.getTime() - Date.parse(job.lastOkAt) < withinMs;
}

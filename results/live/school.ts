import { jobOff, ranOkWithin } from '../kit/jobs';
import type { LiveCheck } from '../kit/types';
import { after, DAY_MS, day, HOUR_MS, latest, localDate, noon, oldest, plural } from '../kit/words';

/** How far back the transcript check looks: about two weeks of classes. */
const TRANSCRIPT_WINDOW_DAYS = 14;
/** Words a Canvas run uses when the Rutgers sign-in (NetID, Duo) stopped it. */
const SIGN_IN = /duo|netid|sign.?in|log.?in|authenticat/i;

/**
 * omi-transcripts/<date>.status.json (scripts/omi-transcribe-day.mjs): each segment of a day's recording. A failed
 * segment has used its retries (it is retried with backoff while retryAfter is set and its count is under five).
 */
interface TranscriptStatus {
  segments: Record<string, { status: string; queuedAt?: string; startedAt?: string; failedAt?: string; completedAt?: string }>;
}

export const checks: LiveCheck[] = [
  {
    // Runs at 8:00, 12:00 and 18:00. A run stopped by the Canvas sign-in or a Duo prompt may end in error, or end "ok"
    // with a summary under a "Needs attention / Blocked" heading that says so (Dec 2).
    result: 'school.sync-running',
    check(ctx) {
      const job = ctx.cron('canvas-journal-sync:main');
      if (!job?.enabled) return jobOff(job, 'The Canvas sync');
      const summary = job.lastSummary ?? '';
      if (/\bblocked\b/i.test(summary) && SIGN_IN.test(summary)) {
        return { state: 'waiting-on-you', detail: `The ${day(job.lastRunAt!)} Canvas sync stopped at the sign-in. Sign in to Canvas (Duo) in OpenClaw's browser.` };
      }
      const last = job.lastOkAt;
      if (ranOkWithin(job, DAY_MS, ctx.now)) return { state: 'arriving', detail: `Canvas synced ${day(last!)}.`, lastArrivedAt: last };
      const since = last && after(last, DAY_MS);
      const none = last ? `No Canvas sync since ${day(last)}.` : 'Canvas has never synced.';
      if (SIGN_IN.test(job.lastError ?? '')) {
        return { state: 'waiting-on-you', detail: `${none} Sign in to Canvas (Duo) in OpenClaw's browser.`, since, lastArrivedAt: last };
      }
      return { state: 'not-arriving', detail: `${none} ${job.lastError ?? ''}`, since, lastArrivedAt: last };
    },
  },
  {
    // Hourly at :25 from 10:00 to 23:00, so the longest wait is the night.
    result: 'school.lecture-running',
    check(ctx) {
      const job = ctx.cron('Omi Transcript Journal Ingestion');
      if (!job?.enabled) return jobOff(job, 'Lecture logging');
      const last = job.lastOkAt;
      if (ranOkWithin(job, job.periodMs! + HOUR_MS, ctx.now)) return { state: 'arriving', detail: `Lecture logging ran ${day(last!)}.`, lastArrivedAt: last };
      const none = last ? `No good lecture logging run since ${day(last)}.` : 'No good lecture logging run on record.';
      return { state: 'not-arriving', detail: `${none} ${job.lastError ?? ''}`, lastArrivedAt: last };
    },
  },
  {
    // Each recorded day (an omi-audio/<date> folder) gets a status file within minutes; its segments go pending →
    // running → completed or failed. With no recording in the window nothing is owed.
    result: 'school.transcript',
    check(ctx) {
      const from = localDate(ctx.now, -TRANSCRIPT_WINDOW_DAYS);
      const recorded = ctx.list('omi-audio').map(({ name }) => name).filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name)).sort();
      const recent = recorded.filter((date) => date >= from);
      if (!recent.length) {
        const last = recorded.pop();
        return { state: 'arriving', detail: last ? `No recording since ${day(noon(last))}; nothing waits to be transcribed.` : 'Nothing has been recorded yet.' };
      }
      const yesterday = localDate(ctx.now, -1);
      const failed: string[] = [];
      const stuck: string[] = [];
      const done: string[] = [];
      for (const date of recent) {
        const status = ctx.json<TranscriptStatus>(`omi-transcripts/${date}.status.json`);
        // A day with no status file was never picked up.
        if (!status && date < yesterday) stuck.push(noon(date));
        for (const segment of Object.values(status?.segments ?? {})) {
          const waiting = segment.startedAt ?? segment.queuedAt ?? noon(date);
          if (segment.status === 'failed') failed.push(segment.failedAt ?? waiting);
          else if (segment.status === 'completed') done.push(segment.completedAt ?? waiting);
          else if (ctx.now.getTime() - Date.parse(waiting) > DAY_MS) stuck.push(waiting);
        }
      }
      const lastDone = latest(done);
      if (failed.length || stuck.length) {
        const since = oldest([...failed, ...stuck]);
        const parts = [failed.length ? `${plural(failed.length, 'clip')} failed` : '', stuck.length ? `${plural(stuck.length, 'part')} waiting over a day` : ''];
        return { state: 'not-arriving', detail: `${parts.filter(Boolean).join(' and ')} in Omi transcription since ${day(since)}.`, since, lastArrivedAt: lastDone };
      }
      return { state: 'arriving', detail: `Every clip recorded since ${day(noon(recent[0]))} is transcribed.`, lastArrivedAt: lastDone };
    },
  },
];

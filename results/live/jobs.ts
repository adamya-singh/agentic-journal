import { currentAssessment } from '@/app/api/jobs/assessment-task-utils';
import { PREVIEW_RETRY_MS } from '@/app/api/jobs/assessment-preview-utils';
import { isApplicationClaimable, isClaimableByWorker } from '@/app/api/jobs/application-store-utils';
import { SUBMISSION_CONFIRM_PROMPT } from '@/lib/job-application-cancellation';
import type { JobApplicationRecord, JobApplicationsStoreData, JobListingsData } from '@/lib/types';
import { jobOff, ranOkWithin } from '../kit/jobs';
import { labelCheck } from '../kit/labels';
import { rateReading } from '../kit/rate';
import type { LiveCheck, LiveContext } from '../kit/types';
import { after, clock, DAY_MS, day, HOUR_MS, latest, names, num, oldest, plural } from '../kit/words';
import { openTasks } from './tasks';

/** How long drafted answers or unclear emails may wait for him before they read as waiting on him. */
const REVIEW_WAIT_MS = 3 * DAY_MS;
/** The Journal reconciles an expired worker lease every 5 minutes (src/instrumentation.ts). */
const RECONCILE_MS = 15 * 60_000;
/** The email job reads the inbox every 30 minutes; two hours allows a few missed runs. */
const EMAIL_WITHIN_MS = 2 * HOUR_MS;
/** The sweep runs daily at 13:00; 26 hours leaves room for a slow run. */
const SWEEP_WITHIN_MS = 26 * HOUR_MS;

/** jobs/applications.json (src/app/api/jobs/application-store-utils.ts) is about 17 MB: read it once per run. */
const stores = new WeakMap<LiveContext, JobApplicationsStoreData>();
function store(ctx: LiveContext): JobApplicationsStoreData {
  if (!stores.has(ctx)) stores.set(ctx, ctx.json<JobApplicationsStoreData>('jobs/applications.json')!);
  return stores.get(ctx)!;
}
/** jobs/listings.json (src/app/api/jobs/job-store-utils.ts): the postings. */
const listings = (ctx: LiveContext) => ctx.json<JobListingsData>('jobs/listings.json')?.listings ?? [];

/** The most recent `hour`:00 local run that has had `graceMs` to finish. */
function lastDue(now: Date, hour: number, graceMs: number): Date {
  const due = new Date(now);
  due.setHours(hour, 0, 0, 0);
  if (now.getTime() < due.getTime() + graceMs) due.setDate(due.getDate() - 1);
  return due;
}

export const checks: LiveCheck[] = [
  {
    // The worker's cron wakes every minute; a run ends submitted, or handed back with questions or a review hold.
    result: 'jobs.applying',
    check(ctx) {
      const data = store(ctx);
      const job = ctx.cron('agentic-journal.job-applications.v2');
      if (!job?.enabled) return jobOff(job, 'The application worker');
      if (!data.workerEnabled || data.enabledApplicationCategories.length === 0) {
        return { state: 'switched-off', detail: 'The application worker is switched off.' };
      }
      const moves = Object.values(data.applications).flatMap((application) =>
        application.statusHistory.filter((entry) => entry.status === 'submitted' || entry.status === 'awaiting-user-input'),
      );
      const last = latest(moves.map((entry) => entry.changedAt));
      const recent = moves.filter((entry) => ctx.now.getTime() - Date.parse(entry.changedAt) < DAY_MS);
      if (recent.length) {
        const submitted = recent.filter((entry) => entry.status === 'submitted').length;
        return {
          state: 'arriving',
          detail: `${num(submitted)} submitted and ${num(recent.length - submitted)} handed back for answers or review in the last day.`,
          lastArrivedAt: last,
        };
      }
      const ycPaused = ctx.json<{ ycPaused?: unknown }>('jobs/review-holds.json')?.ycPaused === true;
      const ready = listings(ctx).filter((listing) => {
        if (listing.status !== 'saved' && listing.status !== 'starred') return false;
        if (!listing.applicationCategories.some((category) => data.enabledApplicationCategories.includes(category))) return false;
        const application = data.applications[listing.id] ?? ({ listingId: listing.id, status: 'unstarted', questions: [], statusHistory: [] } as unknown as JobApplicationRecord);
        return isClaimableByWorker(application, listing, ctx.now, data.candidateFacts, ycPaused);
      }).length;
      if (!ready) return { state: 'arriving', detail: 'Nothing is queued that the worker may apply to.', lastArrivedAt: last };
      return {
        state: 'not-arriving',
        detail: `${plural(ready, 'posting')} ready to apply to, but nothing moved since ${last ? day(last) : 'ever'}.`,
        since: last && after(last, DAY_MS),
        lastArrivedAt: last,
      };
    },
  },
  {
    result: 'jobs.no-lost-run',
    check(ctx) {
      const data = store(ctx);
      const now = ctx.now.getTime();
      const open = Object.values(data.applications).filter((application) => application.status !== 'submitted' && application.status !== 'closed');
      // In progress with no live run, no retry coming and nothing the worker may claim: no one will move it.
      const lost = open.filter((application) => {
        if (application.status !== 'in-progress') return false;
        if (application.lease) return Date.parse(application.lease.expiresAt) < now - RECONCILE_MS;
        const retrying = application.nextRetryAt && Date.parse(application.nextRetryAt) > now;
        return !retrying && !isApplicationClaimable(application, ctx.now, data.candidateFacts);
      });
      // A run that died after Submit asks him whether it went in.
      const asks = open.flatMap((application) =>
        application.questions.filter((question) => question.prompt === SUBMISSION_CONFIRM_PROMPT && question.resolution === 'pending'),
      ).map((question) => question.discoveredAt);
      if (lost.length) {
        const since = oldest(lost.map((application) => application.updatedAt));
        const also = asks.length ? ` ${num(asks.length)} more wait for you.` : '';
        return { state: 'not-arriving', detail: `${plural(lost.length, 'application')} stuck after a run with no outcome, the oldest since ${day(since)}.${also}`, since };
      }
      if (asks.length) {
        const since = oldest(asks);
        return { state: 'waiting-on-you', detail: `${plural(asks.length, 'application waits', 'applications wait')} for you to confirm a submit, the oldest since ${day(since)}.`, since };
      }
      return { state: 'arriving', detail: 'Every worker run ended with an outcome.' };
    },
  },
  {
    result: 'jobs.review-hold',
    check(ctx) {
      const data = store(ctx);
      const pending = data.reviewItems.filter((item) => item.status === 'pending').map((item) => item.createdAt).sort();
      if (!pending.length) return { state: 'arriving', detail: 'No drafted answers wait for your review.' };
      const held = Object.values(data.applications).filter((application) => application.status === 'awaiting-user-input' && application.reviewHoldSince).length;
      const lastReview = latest(data.reviewItems.flatMap((item) => (item.resolvedAt ? [item.resolvedAt] : [])));
      const detail = `${plural(pending.length, 'answer waits', 'answers wait')} for review (${plural(held, 'application')} held), oldest ${day(pending[0])}` +
        (lastReview ? `, last review ${day(lastReview)}.` : '.');
      if (ctx.now.getTime() - Date.parse(pending[0]) > REVIEW_WAIT_MS) return { state: 'waiting-on-you', detail, since: after(pending[0], REVIEW_WAIT_MS) };
      return { state: 'arriving', detail };
    },
  },
  {
    // Confirmed is kept as written; corrected, sent back for a redo or left blank is not. Dismissed is no judgement.
    result: 'jobs.answers-kept',
    check(ctx) {
      const judged = store(ctx).reviewItems.flatMap((item) =>
        ['confirmed', 'corrected', 'redo-requested', 'left-blank'].includes(item.status) && item.resolvedAt
          ? [{ good: item.status === 'confirmed', at: item.resolvedAt }]
          : [],
      );
      return rateReading(judged, {
        last: 50,
        floor: 0.8,
        min: 10,
        words: (good, of) => `You kept ${num(good)} of the last ${num(of)} drafted answers as written`,
      });
    },
  },
  {
    // The email job reports each read to the Journal, which stamps lastPolledAt (src/app/api/jobs/applications/email-updates).
    result: 'jobs.email-read',
    check(ctx) {
      const state = store(ctx).emailUpdates;
      const job = ctx.cron('agentic-journal.job-email-updates.v1');
      if (!job?.enabled) return jobOff(job, 'The inbox-reading job');
      if (!state.enabled) return { state: 'switched-off', detail: 'Reading the inbox for employer replies is switched off.' };
      const last = state.lastPolledAt;
      if (last && ctx.now.getTime() - Date.parse(last) < EMAIL_WITHIN_MS) {
        return { state: 'arriving', detail: `Inbox read ${day(last)} at ${clock(last)}.`, lastArrivedAt: last };
      }
      const since = last && after(last, EMAIL_WITHIN_MS);
      const none = last ? `No inbox read since ${day(last)} at ${clock(last)}.` : 'The inbox has never been read.';
      if (/sign.?in|log.?in|invalid_grant|re-?auth/i.test(state.lastError?.message ?? '')) {
        return { state: 'waiting-on-you', detail: `${none} Sign in to Gmail again for OpenClaw.`, since, lastArrivedAt: last };
      }
      return { state: 'not-arriving', detail: `${none} ${state.lastError?.message ?? ''}`, since, lastArrivedAt: last };
    },
  },
  {
    result: 'jobs.email-unclear',
    check(ctx) {
      const queued = store(ctx).emailUpdates.pending.map((candidate) => candidate.createdAt).sort();
      if (!queued.length) return { state: 'arriving', detail: 'No unclear employer email waits for you.' };
      const detail = `${plural(queued.length, 'unclear employer email waits', 'unclear employer emails wait')} for you, the oldest since ${day(queued[0])}.`;
      if (ctx.now.getTime() - Date.parse(queued[0]) > REVIEW_WAIT_MS) return { state: 'waiting-on-you', detail, since: after(queued[0], REVIEW_WAIT_MS) };
      return { state: 'arriving', detail, lastArrivedAt: queued[queued.length - 1] };
    },
  },
  {
    result: 'jobs.sweep',
    check(ctx) {
      const job = ctx.cron('Daily Job Postings Sweep');
      if (!job?.enabled) return jobOff(job, 'The daily job postings sweep');
      const last = job.lastOkAt;
      if (ranOkWithin(job, SWEEP_WITHIN_MS, ctx.now)) return { state: 'arriving', detail: `Swept ${day(last!)}.`, lastArrivedAt: last };
      const none = last ? `No good sweep since ${day(last)}.` : 'No good sweep on record.';
      return { state: 'not-arriving', detail: `${none} ${job.lastError ?? ''}`, since: last && after(last, SWEEP_WITHIN_MS), lastArrivedAt: last };
    },
  },
  {
    // Daily at 9:00. The endpoint writes a new report, writes the error file, or keeps the report when nothing changed
    // (src/app/api/jobs/overview/analysis/service.ts).
    result: 'jobs.overview-analysis',
    check(ctx) {
      const job = ctx.cron('agentic-journal.job-overview.v1');
      if (!job?.enabled) return jobOff(job, 'The 9:00 Overview analysis');
      const report = ctx.json<{ generatedAt: string }>('jobs/overview-analysis.json');
      const error = ctx.json<{ message: string; at: string } | null>('jobs/overview-analysis-error.json');
      const due = lastDue(ctx.now, 9, HOUR_MS);
      const written = report?.generatedAt;
      if (written && Date.parse(written) >= due.getTime()) {
        return { state: 'arriving', detail: `Analysis written ${day(written)} at ${clock(written)}.`, lastArrivedAt: written };
      }
      if (error && Date.parse(error.at) >= due.getTime()) {
        const kept = written ? ` The one from ${day(written)} is kept.` : '';
        return { state: 'not-arriving', detail: `The ${day(due.toISOString())} analysis failed.${kept}`, since: error.at, lastArrivedAt: written };
      }
      if (written && job.lastOkAt && Date.parse(job.lastOkAt) >= due.getTime()) {
        return { state: 'arriving', detail: `Nothing changed since the analysis of ${day(written)}; it still stands.`, lastArrivedAt: written };
      }
      return { state: 'not-arriving', detail: `No analysis since ${written ? day(written) : 'ever'}. ${job.lastError ?? ''}`, since: after(due.toISOString(), HOUR_MS), lastArrivedAt: written };
    },
  },
  {
    // The Journal makes the OA task in the same write that records the assessment email; only a caught error skips it.
    result: 'jobs.oa-task',
    check(ctx) {
      const invited = Object.values(store(ctx).applications).filter((application) =>
        (application.employerUpdates ?? []).some((update) => update.source === 'email' && update.stage === 'assessment'),
      );
      const missing = invited.filter((application) => !application.assessmentTask);
      const last = latest(invited.flatMap((application) => (application.assessmentTask ? [application.assessmentTask.createdAt] : [])));
      if (missing.length) {
        const byId = new Map(listings(ctx).map((listing) => [listing.id, listing.company]));
        return { state: 'not-arriving', detail: `No OA task for the ${names(missing.map((application) => byId.get(application.listingId) ?? 'unknown'))} OA email.`, lastArrivedAt: last };
      }
      return { state: 'arriving', detail: `All ${plural(invited.length, 'OA email')} gave an OA task, the latest ${last ? day(last) : 'never'}.`, lastArrivedAt: last };
    },
  },
  {
    // Each open OA task with a link is previewed within minutes; a request that died is asked again after 2 hours,
    // three tries in all (src/app/api/jobs/assessment-preview-utils.ts).
    result: 'jobs.oa-preview',
    check(ctx) {
      const open = new Set(openTasks(ctx).map(({ task }) => task.id));
      const oas = Object.values(store(ctx).applications).flatMap((application) => {
        const url = application.assessmentTask && open.has(application.assessmentTask.taskId) ? currentAssessment(application).url : undefined;
        return url ? [{ application, url, preview: application.assessmentTask!.preview }] : [];
      });
      const late = oas.filter(({ application, url, preview }) => {
        const same = preview?.url === url;
        if (same && (preview.status === 'saved' || preview.status === 'blocked')) return false;
        const asked = same && preview.requestedAt ? preview.requestedAt : application.assessmentTask!.createdAt;
        return ctx.now.getTime() - Date.parse(asked) > PREVIEW_RETRY_MS;
      });
      const last = latest(oas.flatMap(({ url, preview }) => (preview?.url === url && preview.at ? [preview.at] : [])));
      if (late.length) {
        const byId = new Map(listings(ctx).map((listing) => [listing.id, listing.company]));
        return { state: 'not-arriving', detail: `No preview of the ${names(late.map(({ application }) => byId.get(application.listingId) ?? 'unknown'))} OA.`, lastArrivedAt: last };
      }
      if (!oas.length) return { state: 'arriving', detail: 'No open OA task has a link to preview.', lastArrivedAt: last };
      return { state: 'arriving', detail: `${plural(oas.length, 'open OA')} with a link ${oas.length === 1 ? 'has its' : 'have their'} preview, the latest ${last ? day(last) : 'pending'}.`, lastArrivedAt: last };
    },
  },
  {
    // A submitted application, or an employer email that moves it, queues a Simplify tracker move for the worker.
    result: 'jobs.tracker',
    check(ctx) {
      const syncs = Object.values(store(ctx).applications).flatMap((application) => (application.simplifySync ? [application.simplifySync] : []));
      const stuck = syncs.filter((sync) =>
        sync.status !== 'synced' && ((sync.status === 'failed' && !sync.nextRetryAt) || ctx.now.getTime() - Date.parse(sync.updatedAt) > DAY_MS),
      );
      const synced = syncs.filter((sync) => sync.status === 'synced').map((sync) => sync.updatedAt);
      const last = latest(synced);
      if (!stuck.length) {
        return { state: 'arriving', detail: `${plural(synced.length, 'application')} on the Simplify tracker, none waiting a day.`, lastArrivedAt: last };
      }
      const since = oldest(stuck.map((sync) => sync.updatedAt));
      const detail = `${plural(stuck.length, 'tracker move')} stuck, the oldest since ${day(since)}.`;
      if (stuck.some((sync) => /sign.?in|log.?in/i.test(sync.error ?? ''))) {
        return { state: 'waiting-on-you', detail: `${detail} Sign in to Simplify in OpenClaw's browser.`, since, lastArrivedAt: last };
      }
      return { state: 'not-arriving', detail: `${detail} ${stuck.find((sync) => sync.error)?.error ?? ''}`, since, lastArrivedAt: last };
    },
  },
  labelCheck('jobs.wide-net', 0.7),
];

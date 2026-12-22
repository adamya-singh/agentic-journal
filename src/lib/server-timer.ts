// The Journal's five-minute pass: src/instrumentation.ts runs it on an interval, and the results suite's test server
// runs it on demand (POST /__test/five-minutes-pass). Every part runs; the pass ends when all of them have settled.
import { recordAssessmentCompletions } from '@/app/api/jobs/assessment-completion-utils';
import { wakeAssessmentPreviewsIfDue } from '@/app/api/jobs/assessment-preview-utils';
import { settleFinishedSteps } from '@/app/api/jobs/thread/finished';
import { askPassedMeetings } from '@/app/api/jobs/thread/took-place';
import { reconcileAndWakeJobApplicationWorker } from '@/app/api/jobs/application-worker-utils';
import { settleVerifications } from '@/app/api/jobs/verification-settle';
import { notifyMessagesReadyToSend } from '@/app/api/jobs/applications/message-notify';
import { notifyApplicationsReadyForReview } from '@/app/api/jobs/applications/review-notify';
import { sendUrgentNotices } from '@/app/api/jobs/applications/urgent-email-notify';
import { runWideNetImportIfDue } from '@/app/api/jobs/wide-net/store';
import { runFarRankIfDue } from '@/app/api/tasks/far/rank';
import { runLateChecksIfDue } from '@/app/api/tasks/late-check/run';
import { reconcileTaskWork } from '@/app/api/tasks/work/actions';
import { wakeTaskWorker } from '@/app/api/tasks/work/cron';
import { notifyNeedsYou } from '@/app/api/tasks/work/notify';
import { runTaskSortIfDue } from '@/app/api/tasks/work/sort';
import { notifySliceRequest } from '@/lib/far-side/writer';

/** An OA task completed anywhere (the page, the CLI, OpenClaw) is recorded on its application. */
export function recordAssessments(): void {
  try {
    recordAssessmentCompletions();
  } catch (error) {
    console.error('OA completion sync failed:', error);
  }
}

/**
 * Steps of jobs finished anywhere, the CLI's own writes included: their records are made, and a job left with nothing
 * after its finished step is given once to the task worker, which is woken later in the pass. Then the meetings whose
 * time passed with their step still open: he is asked once whether each took place.
 */
function settleSteps(): void {
  try {
    settleFinishedSteps();
  } catch (error) {
    console.error('Finished job steps could not be settled:', error);
  }
  try {
    askPassedMeetings();
  } catch (error) {
    console.error('Whether a meeting took place could not be asked:', error);
  }
}

/** OA links that still have no preview (OpenClaw opens them without starting): retried here. */
export const wakePreviews = () =>
  wakeAssessmentPreviewsIfDue().catch((error) => console.error('OA preview wake failed:', error));

/** The wide net: every few hours, top the queue of unjudged SWE/MLE postings up from the public feed. */
export const topUpWideNet = () =>
  runWideNetImportIfDue().catch((error) => console.error('Wide net check failed:', error));

/**
 * The task worker's runs that died get recovered and closed tasks forgotten; then OpenClaw is woken when a task is
 * claimable (its cron otherwise only ticks every six hours). While the sweep is on, tasks nobody handed over are sorted
 * 30 to an OpenClaw turn (no tools) before the sweep may claim one; and once a day, from 09:00, one Telegram message
 * says what is waiting on Adamya. The far side of Sunrise: OpenClaw ranks the tasks with no deadline (one turn at a
 * time, paced), its request to repurpose a slice goes to Telegram once, and overdue tasks get OpenClaw's check after a
 * few days.
 */
async function reconcileTasks(): Promise<void> {
  try {
    reconcileTaskWork();
  } catch (error) {
    console.error('Task work reconcile failed:', error);
  }
  await Promise.allSettled([
    wakeTaskWorker(),
    runTaskSortIfDue().then((result) => (result.decision === 'sorted' ? wakeTaskWorker() : undefined)),
    notifyNeedsYou(),
    runFarRankIfDue().catch((error) => console.error('Far rank failed:', error)),
    notifySliceRequest().catch((error) => console.error('Far slice request notify failed:', error)),
    runLateChecksIfDue().catch((error) => console.error('Late checks failed:', error)),
  ]);
}

/**
 * Email verifications after a submit: runs that died and ones past their day are settled (a task and a message once
 * OpenClaw has given up). Then the urgent job messages that have not gone yet: a failed send, or one held overnight.
 */
async function settleUrgentJobMail(): Promise<void> {
  try {
    await settleVerifications();
  } catch (error) {
    console.error('Email verification check failed:', error);
  }
  await sendUrgentNotices();
}

export async function fiveMinutesPass(): Promise<void> {
  recordAssessments();
  settleSteps();
  // Before the worker is woken, so a verification due another try is claimable when it is.
  await settleUrgentJobMail();
  await Promise.allSettled([
    reconcileAndWakeJobApplicationWorker().catch((error) => {
      console.error('Scheduled job application reconcile failed:', error);
    }),
    topUpWideNet(),
    // Once a day, from 09:00: which applications are drafted and when each sends itself.
    notifyApplicationsReadyForReview(),
    // A message to a founder or hiring manager goes to Telegram as soon as it is drafted, a day before it sends.
    notifyMessagesReadyToSend(),
    wakePreviews(),
    reconcileTasks(),
  ]);
}

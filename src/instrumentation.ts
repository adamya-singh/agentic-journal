/**
 * Server-start hook (Next.js instrumentation): the closed-tab partner for the
 * job-application dead-run self-heal. The list route recovers stranded runs
 * while someone is looking at /jobs; this interval covers the rest of the
 * time. A tick is a single JSON file read unless a stale lease exists.
 */
const RECONCILE_INTERVAL_MS = 5 * 60 * 1000;

const REGISTERED_FLAG = Symbol.for('agentic-journal.jobs-reconcile-interval');

export async function register(): Promise<void> {
  // Next also compiles this hook for the edge runtime, and webpack follows every import after an early return; only a
  // positive `=== 'nodejs'` block is dropped from the edge build, so all the work sits inside one.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const globalState = globalThis as { [REGISTERED_FLAG]?: boolean };
    if (globalState[REGISTERED_FLAG]) {
      return;
    }
    globalState[REGISTERED_FLAG] = true;
    if (process.env.JOB_OVERVIEW_SCHEDULER_DISABLED !== '1') {
      const { ensureOverviewCron } = await import('./app/api/jobs/overview/scheduler');
      ensureOverviewCron().catch(error => console.error('Job overview scheduler:',error));
    }

    // The GPU's history for the Experiments page: a reading of the training machine every half minute.
    const { startGpuSampler } = await import('./lib/experiments/queue-read');
    startGpuSampler();

    // OpenClaw's morning pass that keeps the Media feed stocked.
    const { ensureFeedCuratorCron } = await import('./lib/media/feed-cron');
    ensureFeedCuratorCron().catch((error) => console.error('Feed curator cron:', error));
    // OpenClaw's early-morning pass that picks the day's LeetCode problem and writes its introduction.
    const { ensureLeetCodeCron } = await import('./lib/leetcode/cron');
    ensureLeetCodeCron().catch((error) => console.error('LeetCode cron:', error));
    // The same for the day's TensorTonic problem, ten minutes later.
    const { ensureTensorTonicCron } = await import('./lib/tensortonic/cron');
    ensureTensorTonicCron().catch((error) => console.error('TensorTonic cron:', error));

    // OpenClaw's twice-daily pass that writes the action cards on Horizon Dawn's far side.
    const { ensureActionCardsCron } = await import('./lib/action-cards/cron');
    ensureActionCardsCron().catch((error) => console.error('Action cards cron:', error));

    const {
      ensureJobApplicationWorkerCron, reconcileAndWakeJobApplicationWorker, syncJobEmailUpdatesCron,
      resumeJobApplicationWorkerAfterReboot,
    } = await import('./app/api/jobs/application-worker-utils');
    ensureJobApplicationWorkerCron().then((result) => {
      if (!result.success) console.error('Job application cron reconcile failed:', result.error);
    }).catch((error) => console.error('Job application cron reconcile failed:', error));
    reconcileAndWakeJobApplicationWorker().catch((error) => {
      console.error('Startup job application reconcile failed:', error);
    });
    // After the daily reboot a paused worker is started again (a pause is not meant to outlive the day).
    setTimeout(() => {
      resumeJobApplicationWorkerAfterReboot().catch((error) => console.error('Job worker resume after reboot failed:', error));
    }, 60_000).unref();
    syncJobEmailUpdatesCron().then((result) => {
      if (!result.success) console.error('Job email updates cron reconcile failed:', result.error);
    }).catch((error) => console.error('Job email updates cron reconcile failed:', error));
    // OA links that still have no preview (OpenClaw opens them without starting): retried here.
    const { wakeAssessmentPreviewsIfDue } = await import('./app/api/jobs/assessment-preview-utils');
    const wakePreviews = () => {
      wakeAssessmentPreviewsIfDue().catch((error) => console.error('OA preview wake failed:', error));
    };
    setTimeout(wakePreviews, 90_000).unref();
    // The task worker's runs that died get recovered and closed tasks forgotten; then OpenClaw is woken when a task is
    // claimable (its cron otherwise only ticks every six hours). TASK_WORKER_DISABLED=1 turns both declaring and waking off.
    const { reconcileTaskWork } = await import('./app/api/tasks/work/actions');
    const { ensureTaskWorkerCron, wakeTaskWorker } = await import('./app/api/tasks/work/cron');
    // While the sweep is on, tasks nobody handed over are sorted 30 to an OpenClaw turn (no tools) before the sweep may
    // claim one; and once a day, from 09:00, one Telegram message says what is waiting on Adamya. Neither throws.
    const { runTaskSortIfDue } = await import('./app/api/tasks/work/sort');
    const { notifyNeedsYou } = await import('./app/api/tasks/work/notify');
    // The far side of Sunrise: OpenClaw ranks the tasks with no deadline (one turn at a time, paced), its request to
    // repurpose a slice goes to Telegram once, and overdue tasks get OpenClaw's check after a few days. None throws.
    const { runFarRankIfDue } = await import('./app/api/tasks/far/rank');
    const { notifySliceRequest } = await import('./lib/far-side/writer');
    const { runLateChecksIfDue } = await import('./app/api/tasks/late-check/run');
    ensureTaskWorkerCron().catch((error) => console.error('Task worker cron:', error));
    const reconcileTasks = () => {
      try {
        reconcileTaskWork();
      } catch (error) {
        console.error('Task work reconcile failed:', error);
      }
      void wakeTaskWorker();
      void runTaskSortIfDue().then((result) => { if (result.decision === 'sorted') void wakeTaskWorker(); });
      void notifyNeedsYou();
      void runFarRankIfDue().catch((error) => console.error('Far rank failed:', error));
      void notifySliceRequest().catch((error) => console.error('Far slice request notify failed:', error));
      void runLateChecksIfDue().catch((error) => console.error('Late checks failed:', error));
    };
    // The wide net: every few hours, top the queue of unjudged SWE/MLE postings up from the public feed.
    const { runWideNetImportIfDue } = await import('./app/api/jobs/wide-net/store');
    const topUpWideNet = () => {
      runWideNetImportIfDue().catch((error) => console.error('Wide net check failed:', error));
    };
    setTimeout(topUpWideNet, 120_000).unref();
    // Once a day, from 09:00: which applications are drafted and when each sends itself.
    const { notifyApplicationsReadyForReview } = await import('./app/api/jobs/applications/review-notify');
    // A message to a founder or hiring manager goes to Telegram as soon as it is drafted, a day before it sends.
    const { notifyMessagesReadyToSend } = await import('./app/api/jobs/applications/message-notify');
    // An OA task completed anywhere (the page, the CLI, OpenClaw) is recorded on its application.
    const { recordAssessmentCompletions } = await import('./app/api/jobs/assessment-completion-utils');
    const recordAssessments = () => {
      try {
        recordAssessmentCompletions();
      } catch (error) {
        console.error('OA completion sync failed:', error);
      }
    };
    setTimeout(recordAssessments, 45_000).unref();
    const interval = setInterval(() => {
      recordAssessments();
      reconcileAndWakeJobApplicationWorker().catch((error) => {
        console.error('Scheduled job application reconcile failed:', error);
      });
      topUpWideNet();
      void notifyApplicationsReadyForReview();
      void notifyMessagesReadyToSend();
      wakePreviews();
      reconcileTasks();
    }, RECONCILE_INTERVAL_MS);
    interval.unref();

    // OpenClaw fills in Horizon briefs in the background; Horizon loads nudge it too, this covers idle hours.
    const { scheduleBriefFills } = await import('./app/api/tasks/brief-agent/worker');
    setTimeout(() => scheduleBriefFills(), 60_000).unref();
    setInterval(() => scheduleBriefFills(), 20 * 60_000).unref();

    // Uptime history is only as good as its samples, so check whether or not
    // anyone has the Status page open.
    // After it, every result in results/list.md that has a live check is read again (with the jobs list the uptime
    // check just read) and saved for the Status page; once a day a Telegram message names what is not arriving.
    const { checkUptime, SAMPLE_INTERVAL_MS } = await import('./lib/uptime/monitor');
    const { runResultsTick } = await import('../results/kit/tick');
    const runUptimeCheck = () => {
      checkUptime()
        .then((store) => runResultsTick(store.crons))
        .catch((error) => console.error('Uptime or results check failed:', error));
    };
    setTimeout(runUptimeCheck, 30_000).unref();
    setInterval(runUptimeCheck, SAMPLE_INTERVAL_MS).unref();
  }
}

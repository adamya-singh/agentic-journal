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

    // The history of the machine the Journal runs on, for the Status page: a reading every minute.
    const { startHardwareSampler } = await import('./lib/hardware/sampler');
    startHardwareSampler();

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
    // OpenClaw's early-morning pass that writes the stories under the phone clock.
    const { ensureClockStoriesCron } = await import('./lib/clock-stories/cron');
    ensureClockStoriesCron().catch((error) => console.error('Clock stories cron:', error));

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
    // The five-minute pass (src/lib/server-timer.ts); three of its parts also run once, soon after start.
    const { fiveMinutesPass, recordAssessments, topUpWideNet, wakePreviews } = await import('./lib/server-timer');
    setTimeout(wakePreviews, 90_000).unref();
    // TASK_WORKER_DISABLED=1 turns both declaring the task worker's cron and waking it off.
    const { ensureTaskWorkerCron } = await import('./app/api/tasks/work/cron');
    ensureTaskWorkerCron().catch((error) => console.error('Task worker cron:', error));
    setTimeout(topUpWideNet, 120_000).unref();
    setTimeout(recordAssessments, 45_000).unref();
    const interval = setInterval(() => void fiveMinutesPass(), RECONCILE_INTERVAL_MS);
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

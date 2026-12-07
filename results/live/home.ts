import type { CapturePriorityLedger } from '@/app/api/capture/capture-priority-store-utils';
import type { StoredAgentRecord } from '@/app/api/tasks/brief-agent/store';
import { jobOff } from '../kit/jobs';
import type { LiveCheck } from '../kit/types';
import { after, DAY_MS, day, latest, oldest, plural } from '../kit/words';
import { openTasks } from './tasks';

/** tasks/brief-agent.json (src/app/api/tasks/brief-agent/store.ts): each task's background brief fill. */
interface BriefAgentFile { records: Record<string, StoredAgentRecord> }

export const checks: LiveCheck[] = [
  {
    // A quick capture writes "requested" to capture-priority/<day>.json; the Capture Prioritization job (hourly,
    // 08:45-23:45) marks it prioritized or skipped. A capture whose task is done or gone no longer waits.
    result: 'home.capture-prioritised',
    check(ctx) {
      const requests = ctx.list('capture-priority').filter(({ name }) => name.endsWith('.json'))
        .flatMap(({ name }) => Object.entries(ctx.json<CapturePriorityLedger>(`capture-priority/${name}`)?.requests ?? {}));
      const open = new Set(openTasks(ctx).map(({ task }) => task.id));
      const waiting = requests.filter(([id, r]) => r.status === 'requested' && open.has(id) && ctx.now.getTime() - Date.parse(r.requestedAt) > DAY_MS)
        .map(([, r]) => r.requestedAt);
      const last = latest(requests.filter(([, r]) => r.status !== 'requested').map(([, r]) => r.updatedAt));
      const job = ctx.cron('Agentic Journal Capture Prioritization');
      const wait = waiting.length ? `${plural(waiting.length, 'capture waits', 'captures wait')} to be prioritised, the oldest since ${day(oldest(waiting))}` : 'Nothing waits to be prioritised';
      if (!job?.enabled) {
        const off = jobOff(job, 'the job');
        return { ...off, detail: `${wait}; ${off.detail}`, lastArrivedAt: last };
      }
      if (waiting.length) return { state: 'not-arriving', detail: `${wait}.`, since: after(oldest(waiting), DAY_MS), lastArrivedAt: last };
      return { state: 'arriving', detail: last ? `${wait}; the last was prioritised ${day(last)}.` : `${wait}.`, lastArrivedAt: last };
    },
  },
  {
    // OpenClaw fills a task's brief in the background (src/lib/brief-agent.ts): a failed fill is tried again within an
    // hour, or a day after three failures in a row, so one failed or queued for over a day has been left.
    result: 'home.brief',
    check(ctx) {
      const records = Object.values(ctx.json<BriefAgentFile>('tasks/brief-agent.json')?.records ?? {});
      const age = (iso: string | null) => ctx.now.getTime() - Date.parse(iso ?? '');
      const failed = records.filter((r) => r.status === 'failed' && age(r.finishedAt ?? r.queuedAt) > DAY_MS);
      const stuck = records.filter((r) => (r.status === 'queued' || r.status === 'running') && age(r.queuedAt) > DAY_MS);
      const done = records.filter((r) => r.status === 'done');
      const last = latest(done.map((r) => r.finishedAt ?? ''));
      if (failed.length) {
        const r = failed.sort((a, b) => (a.finishedAt ?? '').localeCompare(b.finishedAt ?? ''))[0];
        return { state: 'not-arriving', detail: `${plural(failed.length, 'brief fill')} failed and left since ${day(r.finishedAt ?? r.queuedAt)}: ${r.error ?? 'no reason given.'}`, lastArrivedAt: last };
      }
      if (stuck.length) {
        const since = oldest(stuck.map((r) => r.queuedAt));
        return { state: 'not-arriving', detail: `${plural(stuck.length, 'brief fill')} queued since ${day(since)} and not run.`, since, lastArrivedAt: last };
      }
      return { state: 'arriving', detail: last ? `${plural(done.length, 'brief')} filled, none failed or stuck; the latest ${day(last)}.` : 'No brief has been filled yet.', lastArrivedAt: last };
    },
  },
];

import * as fs from 'fs';
import { DatabaseSync } from 'node:sqlite';
import * as os from 'os';
import * as path from 'path';
import { deployStateDir } from '@/lib/deploy-hold';
import type { LastRun, Queued } from '@/lib/deploy-queue';
import type { ComponentStatus } from '@/lib/uptime/history';
import { BACKUP_READING, type BackupReading } from '../kit/backup';
import type { CronJob, LiveCheck } from '../kit/types';
import { after, clip, clock, DAY_MS, day, HOUR_MS, latest, names, plural } from '../kit/words';

/** As many failed runs in a row as the Status page calls a major outage (src/lib/uptime/monitor.ts). */
const FAILS_IN_A_ROW = 3;
/** Jobs switched off for good: the two hourly check-ins were replaced by the heartbeat. */
const RETIRED = ['Hourly Check-in (ET Fixed Part 1)', 'Hourly Check-in (ET Fixed Part 2)'];
/** The parts the sentence names, by the monitor's component id. */
const PARTS: [string, string][] = [['web', 'the Journal'], ['gateway', 'the gateway'], ['browser', "OpenClaw's browser"], ['telegram', 'Telegram']];
/** A deploy should go out within this of being asked for; it waits while he is using the laptop. */
const QUEUED_TOO_LONG_MS = 4 * HOUR_MS;

/** uptime/history.json (src/lib/uptime/monitor.ts): each part's state at the last check, every 5 minutes. */
interface UptimeFile { lastSampleAt?: number; current: Record<string, { status: ComponentStatus; detail: string; checkedAt: number }> }

/** No ok run within twice its period (a day at least), or its latest runs all failed. */
function failing(job: CronJob, now: number): boolean {
  if (job.consecutiveErrors >= FAILS_IN_A_ROW) return true;
  const lastGood = job.lastOkAt ?? job.createdAt;
  if (!job.periodMs || !lastGood) return false;
  return now - Date.parse(lastGood) > Math.max(2 * job.periodMs, DAY_MS);
}

/** "The gateway and Telegram are", for a sentence's start. */
function theyAre(parts: { name: string }[]): string {
  const who = names(parts.map((p) => p.name));
  return `${who[0].toUpperCase()}${who.slice(1)} ${parts.length === 1 ? 'is' : 'are'}`;
}

/** A deploy-queue file. They live in the deploy state folder, outside the data folder, so ctx cannot read them. */
function deployFile<T>(name: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(deployStateDir(), name), 'utf8')) as T;
  } catch {
    return null;
  }
}

/** OpenClaw's state folder, as OpenClaw finds it (OPENCLAW_STATE_DIR moves it). */
const openclawState = () => process.env.OPENCLAW_STATE_DIR?.trim() || path.join(os.homedir(), '.openclaw');
/** A model as openclaw.json or a job names one: "provider/model", or { primary, fallbacks }. */
type ModelSetting = string | { primary?: string; fallbacks?: string[] } | undefined;
const chain = (m: ModelSetting): string[] => (typeof m === 'string' ? [m] : m ? [m.primary ?? '', ...(m.fallbacks ?? [])].filter(Boolean) : []);
/** A Claude model, by any provider's name for one. */
const CLAUDE = /claude|anthropic|opus|sonnet|haiku/i;

/**
 * The models each switched-on scheduled job can run on: its own model and fallbacks, or the agents' defaults (the
 * heartbeat's own model first); and the models OpenClaw's model policy lets any run use. Read-only, from openclaw.json
 * and OpenClaw's job table (state/openclaw.sqlite, table cron_jobs).
 */
function jobModels(): { jobs: { name: string; models: string[] }[]; allowed: string[] } {
  const config = JSON.parse(fs.readFileSync(path.join(openclawState(), 'openclaw.json'), 'utf8'));
  const defaults = config.agents?.defaults ?? {};
  const fallback = chain(defaults.model);
  const db = new DatabaseSync(path.join(openclawState(), 'state', 'openclaw.sqlite'), { readOnly: true });
  try {
    const rows = db.prepare('SELECT name, payload_kind, job_json FROM cron_jobs WHERE enabled = 1').all() as { name: string; payload_kind: string; job_json: string }[];
    const jobs = rows.map((row) => {
      const payload = (JSON.parse(row.job_json).payload ?? {}) as { model?: string; fallbacks?: string[] };
      const own = payload.model ? [payload.model, ...(payload.fallbacks ?? defaults.model?.fallbacks ?? [])] : [];
      const beat = row.payload_kind === 'heartbeat' ? chain(defaults.heartbeat?.model) : [];
      return { name: row.name, models: [...own, ...beat, ...(own.length ? [] : fallback)] };
    });
    return { jobs, allowed: (defaults.modelPolicy?.allow ?? ['*']) as string[] };
  } finally {
    db.close();
  }
}

export const checks: LiveCheck[] = [
  {
    result: 'system.jobs-on',
    check(ctx) {
      const jobs = ctx.crons().filter((job) => !RETIRED.includes(job.name));
      // The gateway can list one job twice (an enabled and a switched-off copy): it is off only with no enabled copy.
      const on = new Set(jobs.filter((job) => job.enabled).map((job) => job.name));
      const off = [...new Set(jobs.filter((job) => !on.has(job.name)).map((job) => job.name))];
      if (off.length) {
        // Each was switched off after its last run; the latest of those runs is as near as the data comes.
        const since = latest(jobs.filter((job) => off.includes(job.name) && job.lastRunAt).map((job) => job.lastRunAt!));
        return { state: 'switched-off', detail: `${names(off)} ${off.length === 1 ? 'is' : 'are'} off${since ? ` since ${day(since)}` : ''}.`, since };
      }
      const bad = [...new Set(jobs.filter((job) => job.enabled && failing(job, ctx.now.getTime())).map((job) => job.name))];
      if (bad.length) return { state: 'not-arriving', detail: `${names(bad)} ${bad.length === 1 ? 'is' : 'are'} failing.` };
      return { state: 'arriving', detail: `All ${plural(jobs.length, 'scheduled job')} are on and running.` };
    },
  },
  {
    // The uptime check runs just before the live checks in the same tick. Degraded (slow) still counts as up.
    result: 'system.up',
    check(ctx) {
      const uptime = ctx.json<UptimeFile>('uptime/history.json');
      if (!uptime?.lastSampleAt || ctx.now.getTime() - uptime.lastSampleAt > 15 * 60_000) {
        const at = uptime?.lastSampleAt ? new Date(uptime.lastSampleAt).toISOString() : '';
        return { state: 'unknown', detail: `The uptime check has not run${at ? ` since ${day(at)} at ${clock(at)}` : ''}.` };
      }
      const parts = PARTS.map(([id, name]) => ({ name, ...uptime.current[id] }));
      const down = parts.filter((p) => p.status === 'partial' || p.status === 'major');
      if (down.length) return { state: 'not-arriving', detail: `${theyAre(down)} down: ${down[0].detail}.` };
      const off = parts.filter((p) => p.status === 'paused');
      if (off.length) return { state: 'switched-off', detail: `${theyAre(off)} switched off.` };
      const unread = parts.filter((p) => !p.status || p.status === 'unknown');
      if (unread.length) return { state: 'unknown', detail: `Could not tell whether ${names(unread.map((p) => p.name))} ${unread.length === 1 ? 'is' : 'are'} up.` };
      return { state: 'arriving', detail: 'The Journal, the gateway, the browser and Telegram are up.', lastArrivedAt: new Date(uptime.lastSampleAt).toISOString() };
    },
  },
  {
    // scripts/deploy-queue.ts: the timer looks every 5 minutes and deploys once nothing is in use; a failed deploy puts
    // the previous build back (scripts/deploy-production.sh).
    result: 'system.deploy',
    check(ctx) {
      const queued = deployFile<Queued>('deploy-queued.json');
      const last = deployFile<LastRun>('deploy-last.json');
      const went = last?.exitCode === 0 ? last.finishedAt : undefined;
      if (queued && ctx.now.getTime() - Date.parse(queued.firstRequestedAt) > QUEUED_TOO_LONG_MS) {
        const looked = queued.checkedAt && ctx.now.getTime() - Date.parse(queued.checkedAt) < 30 * 60_000;
        const why = !looked ? 'the queue timer has stopped looking' : queued.waitingOn?.[0] ?? 'nothing named';
        return {
          state: 'not-arriving',
          detail: `A deploy queued ${day(queued.firstRequestedAt)} at ${clock(queued.firstRequestedAt)} has not run: ${why}.`,
          since: queued.firstRequestedAt,
          lastArrivedAt: went,
        };
      }
      if (last && last.exitCode !== 0) {
        return { state: 'not-arriving', detail: `The last deploy failed ${day(last.finishedAt)} with exit ${last.exitCode}; the old build serves.`, since: last.finishedAt };
      }
      if (!last) return { state: 'unknown', detail: 'No deploy has been run through the queue yet.' };
      const pending = queued ? ` Another is queued since ${clock(queued.firstRequestedAt)}.` : '';
      return { state: 'arriving', detail: `The last deploy went live ${day(last.finishedAt)}.${pending}`, lastArrivedAt: went };
    },
  },
  {
    // agentic-journal-session-index.timer refreshes every 15 minutes and rewrites session-index/collect/<host>.json for
    // each device it reached (src/lib/session-index/collect.ts).
    result: 'system.session-finder',
    check(ctx) {
      const hosts = ctx.list('session-index/collect').filter(({ name }) => name.endsWith('.json'))
        .map(({ name, modifiedAt }) => ({ host: name.slice(0, -5), at: modifiedAt }));
      const last = latest(hosts.map((h) => h.at));
      if (!last) return { state: 'not-arriving', detail: 'The session index has never been refreshed.' };
      const asleep = hosts.filter((h) => ctx.now.getTime() - Date.parse(h.at) > DAY_MS);
      const away = asleep.length ? ` ${names(asleep.map((h) => h.host))} not reached since ${day(asleep[0].at)}.` : '';
      if (ctx.now.getTime() - Date.parse(last) > HOUR_MS) {
        return { state: 'not-arriving', detail: `The session index has not been refreshed since ${day(last)} at ${clock(last)}.`, since: after(last, HOUR_MS), lastArrivedAt: last };
      }
      return { state: 'arriving', detail: `The session index was refreshed at ${clock(last)}.${away}`, lastArrivedAt: last };
    },
  },
  {
    // The PC pulls the data folder every hour (~/backups on WSL); the results tick reads its status line and whether its
    // copy holds a file changed in the last day (results/kit/backup.ts), at most once an hour.
    result: 'system.backup',
    check(ctx) {
      const r = ctx.json<BackupReading>(BACKUP_READING);
      if (!r) return { state: 'unknown', detail: 'The PC\'s backup has not been read yet.' };
      const now = ctx.now.getTime();
      const unreachable = r.error ? ' The PC cannot be reached.' : '';
      if (!r.lastOkAt) {
        return r.readAt ? { state: 'not-arriving', detail: `The PC's last backup did not finish: ${clip(r.status ?? '')}`.slice(0, 100) } : { state: 'unknown', detail: `Could not read the PC's backup: ${clip(r.error ?? 'no answer')}`.slice(0, 100) };
      }
      if (now - Date.parse(r.lastOkAt) > DAY_MS) {
        return { state: 'not-arriving', detail: `The last backup to the PC was ${day(r.lastOkAt)} at ${clock(r.lastOkAt)}.${unreachable}`, since: after(r.lastOkAt, DAY_MS), lastArrivedAt: r.lastOkAt };
      }
      const p = r.probe;
      if (p && r.readAt && (!p.copy || (p.copy.size !== p.size && p.copy.mtime < p.mtime))) {
        const changed = new Date(p.mtime * 1000).toISOString();
        return { state: 'not-arriving', detail: `The PC's copy lacks ${p.name} as changed ${day(changed)} at ${clock(changed)}.`, lastArrivedAt: r.lastOkAt };
      }
      return { state: 'arriving', detail: `The Journal's data was backed up to the PC ${day(r.lastOkAt)} at ${clock(r.lastOkAt)}.${unreachable}`, lastArrivedAt: r.lastOkAt };
    },
  },
  {
    // What a scheduled job runs on is set in OpenClaw's config and job table; this reads both, never the gateway.
    result: 'system.no-claude',
    check() {
      const { jobs, allowed } = jobModels();
      const onClaude = jobs.filter((job) => job.models.some((m) => CLAUDE.test(m)));
      if (onClaude.length) {
        const first = onClaude[0].models.find((m) => CLAUDE.test(m));
        return { state: 'not-arriving', detail: `${names([...new Set(onClaude.map((j) => j.name))])} can run on ${first}.` };
      }
      const open = allowed.filter((pattern) => pattern === '*' || CLAUDE.test(pattern));
      if (open.length) return { state: 'not-arriving', detail: `OpenClaw's model policy lets runs use ${names(open)}, Claude included.` };
      return { state: 'arriving', detail: `None of the ${plural(jobs.length, 'scheduled job')} can run on a Claude model.` };
    },
  },
];

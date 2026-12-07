/**
 * OpenClaw's recurring scheduled jobs as `openclaw cron list --all --json` returns them, cut down to what the
 * uptime monitor and the results checks read. The time of the last good run and the last run's summary are not in
 * that list: they come from the run log the monitor reads (see lastOkFromRuns and UptimeStore.cronLastSummary).
 */
import type { DayMap } from './history';

/** One job as the gateway lists it (only the fields read here). */
export interface RawCronJob {
  id?: string;
  name?: string;
  displayName?: string;
  description?: string;
  declarationKey?: string;
  enabled?: boolean;
  createdAtMs?: number;
  schedule?: { kind?: string; everyMs?: number; expr?: string; tz?: string };
  state?: {
    lastRunAtMs?: number;
    lastRunStatus?: string;
    consecutiveErrors?: number;
    consecutiveSkipped?: number;
    nextRunAtMs?: number;
    runningAtMs?: number;
    lastError?: string;
  };
}

export interface CronJob {
  id: string;
  /** The name the Status page shows (the gateway's display name when it has one). */
  name: string;
  declarationKey?: string;
  enabled: boolean;
  /** "every 30 min", "daily at 05:30", "Sundays at 18:00", "daily at 08:45–23:45, 16 times", or "cron <expr>". */
  schedule: string;
  /** The longest wait between two runs, when the schedule says. */
  periodMs?: number;
  /** ISO times. */
  createdAt?: string;
  lastRunAt?: string;
  lastOkAt?: string;
  /** The gateway's word for the latest run: "ok", "error" or "skipped". */
  lastStatus?: string;
  lastError?: string;
  /** What the latest run said it did, from the run log (the agent's own report, often markdown). */
  lastSummary?: string;
  consecutiveErrors: number;
  /** How many of the latest runs in a row were skipped. */
  consecutiveSkipped: number;
}

/** Recurring jobs only: a one-shot reminder ("at") is not a service. */
export function recurringJobs(jobs: RawCronJob[]): RawCronJob[] {
  return jobs.filter((job) => job.id && job.name && job.schedule?.kind !== 'at');
}

/**
 * A job's newest ok run as the monitor has seen it: exact once the monitor has read one in the run log
 * (UptimeStore.cronLastOk), else the end of the last day its run history counts one (runs read before it kept the time).
 */
export function lastOkFromRuns(exact: number | undefined, days: DayMap | undefined, now: number): number | undefined {
  if (exact) return exact;
  const lastDay = Object.keys(days ?? {}).filter((key) => (days![key].ok ?? 0) > 0).sort().pop();
  if (!lastDay) return undefined;
  const [y, m, d] = lastDay.split('-').map(Number);
  return Math.min(new Date(y, m - 1, d + 1).getTime() - 1, now);
}

const iso = (ms: number | undefined) => (ms ? new Date(ms).toISOString() : undefined);

/**
 * `lastOkMs` is the monitor's newest ok run from the run log, used when the latest run was not ok; `lastSummary` is
 * the latest run's summary from the same log.
 */
export function toCronJob(raw: RawCronJob, lastOkMs: number | undefined, lastSummary: string | undefined): CronJob {
  const state = raw.state ?? {};
  const { text, periodMs } = describeSchedule(raw.schedule ?? {});
  return {
    id: raw.id!,
    name: raw.displayName || raw.name!,
    declarationKey: raw.declarationKey,
    enabled: raw.enabled === true,
    schedule: text,
    periodMs,
    createdAt: iso(raw.createdAtMs),
    lastRunAt: iso(state.lastRunAtMs),
    lastOkAt: iso(state.lastRunStatus === 'ok' ? state.lastRunAtMs : lastOkMs),
    lastStatus: state.lastRunStatus,
    lastError: state.lastError,
    lastSummary: lastSummary || undefined,
    consecutiveErrors: state.consecutiveErrors ?? 0,
    consecutiveSkipped: state.consecutiveSkipped ?? 0,
  };
}

// --- schedules -------------------------------------------------------------------

const MINUTE = 60_000;
const WEEK_MINUTES = 7 * 24 * 60;
const DAY_NAMES = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

function every(ms: number): string {
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 60) return `every ${minutes} min`;
  if (minutes < 24 * 60) return `every ${minutes / 60} hr`;
  return `every ${minutes / (24 * 60)} days`;
}

/** "8", "8,12,18", "8-23" or "*" into numbers; null for anything else (steps, names). */
function field(text: string, max: number): number[] | null {
  if (text === '*') return Array.from({ length: max + 1 }, (_, i) => i);
  const out: number[] = [];
  for (const part of text.split(',')) {
    const range = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!range) return null;
    const from = Number(range[1]);
    const to = range[2] === undefined ? from : Number(range[2]);
    for (let n = from; n <= to; n += 1) out.push(n);
  }
  return out;
}

const clock = (hour: number, minute: number) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/**
 * Plain words and the longest gap between runs, for the cron forms the gateway uses here: a fixed minute, hours as a
 * number, list or range, any day of the month, and every day or listed weekdays. Anything else keeps its expression.
 */
export function describeSchedule(schedule: NonNullable<RawCronJob['schedule']>): { text: string; periodMs?: number } {
  if (schedule.kind === 'every' && schedule.everyMs) return { text: every(schedule.everyMs), periodMs: schedule.everyMs };
  const expr = schedule.expr ?? '';
  const [m, h, dom, mon, dow, ...rest] = expr.trim().split(/\s+/);
  const minutes = field(m ?? '', 59);
  const hours = field(h ?? '', 23);
  const days = field(dow ?? '', 6);
  if (rest.length || dom !== '*' || mon !== '*' || !minutes || minutes.length !== 1 || !hours || !days) {
    return { text: `cron ${expr}` };
  }
  const fires = days.flatMap((day) => hours.map((hour) => day * 24 * 60 + hour * 60 + minutes[0])).sort((a, b) => a - b);
  // The gap before each run; the first run's comes from the last run of the week before.
  const gaps = fires.map((at, i) => (i === 0 ? at + WEEK_MINUTES - fires[fires.length - 1] : at - fires[i - 1]));
  const periodMs = Math.max(...gaps) * MINUTE;
  const times = hours.length <= 3
    ? hours.map((hour) => clock(hour, minutes[0])).join(', ')
    : `${clock(hours[0], minutes[0])}–${clock(hours[hours.length - 1], minutes[0])}, ${hours.length} times`;
  const when = days.length === 7 ? 'daily' : days.map((day) => DAY_NAMES[day]).join(', ');
  return { text: `${when} at ${times}`, periodMs };
}

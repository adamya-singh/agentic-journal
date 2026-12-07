import { SEED_WRITEUPS } from '@/lib/experiments/seed-writeups';
import { needsReview, RESULT_STATUSES, type ExperimentStore } from '@/lib/experiments/types';
import { labelCheck } from '../kit/labels';
import type { LiveCheck } from '../kit/types';
import { after, clock, DAY_MS, day, names, num, oldest, plural } from '../kit/words';

/** Whoever analysed a run writes its write-up; a day after the result came in it is late. */
const WRITEUP_WITHIN_MS = DAY_MS;
/** The server reads the GPU every half minute (src/lib/experiments/queue-read.ts); the page calls a reading over 10 minutes old gone. */
const READING_WITHIN_MS = 10 * 60_000;

/** "Experiment 61", "Experiments 61 and 62". */
const numbered = (ids: string[]) => `Experiment${ids.length === 1 ? '' : 's'} ${names(ids)}`;

/** experiments/writeups.json (src/lib/experiments/writeups.ts): write-ups by experiment id; null where he removed a seeded one. */
interface WriteupsFile { writeups: Record<string, unknown> }

export const checks: LiveCheck[] = [
  {
    result: 'exp.writeup',
    check(ctx) {
      const experiments = ctx.json<ExperimentStore>('experiments/experiments.json')?.experiments ?? [];
      const kept = ctx.json<WriteupsFile>('experiments/writeups.json')?.writeups ?? {};
      const has = (id: string) => (id in kept ? kept[id] !== null : id in SEED_WRITEUPS);
      const finished = experiments.filter((e) => RESULT_STATUSES.includes(e.status));
      // Results from before resultAt was kept are judged at once.
      const late = finished.filter((e) => !has(e.id) && (!e.resultAt || ctx.now.getTime() - Date.parse(e.resultAt) > WRITEUP_WITHIN_MS));
      if (late.length) {
        const dated = late.flatMap((e) => (e.resultAt ? [e.resultAt] : []));
        const first = dated.length ? oldest(dated) : undefined;
        return {
          state: 'not-arriving',
          detail: `${numbered(late.map((e) => e.id))} finished with no write-up${first ? `, the oldest ${day(first)}` : ''}.`,
          since: first && after(first, WRITEUP_WITHIN_MS),
        };
      }
      const written = finished.filter((e) => has(e.id)).length;
      if (written === finished.length) return { state: 'arriving', detail: `All ${plural(written, 'finished experiment')} have a write-up.` };
      return { state: 'arriving', detail: `${num(written)} of ${plural(finished.length, 'finished experiment')} have a write-up; the rest came in under a day ago.` };
    },
  },
  {
    result: 'exp.new-result',
    check(ctx) {
      const experiments = ctx.json<ExperimentStore>('experiments/experiments.json')?.experiments ?? [];
      const unreviewed = experiments.filter(needsReview).sort((a, b) => a.resultAt!.localeCompare(b.resultAt!));
      if (!unreviewed.length) return { state: 'arriving', detail: 'No new result waits for your review.' };
      const since = unreviewed[0].resultAt!;
      return {
        state: 'waiting-on-you',
        detail: `${numbered(unreviewed.map((e) => e.id))} ${unreviewed.length === 1 ? 'has' : 'have'} read "New result" since ${day(since)}: press Mark reviewed.`,
        since,
      };
    },
  },
  {
    // Each reading of the GPU, one JSON line in experiments/gpu-history/<day>.jsonl (src/lib/experiments/gpu-history.ts),
    // names what was on it: an experiment's id, or "~name" for a job the Journal could not place.
    result: 'exp.gpu-queue',
    check(ctx) {
      const newest = ctx.list('experiments/gpu-history').map(({ name }) => name).filter((name) => name.endsWith('.jsonl')).sort().pop();
      const lines = newest ? ctx.text(`experiments/gpu-history/${newest}`)!.trim().split('\n') : [];
      const last = lines.length ? (JSON.parse(lines[lines.length - 1]) as [number, ...unknown[]]) : null;
      const at = last ? new Date(last[0] * 1000).toISOString() : undefined;
      if (!at || ctx.now.getTime() - Date.parse(at) > READING_WITHIN_MS) {
        return {
          state: 'not-arriving',
          detail: at ? `The GPU queue has not been read since ${day(at)} at ${clock(at)}.` : 'The GPU queue has never been read.',
          since: at && after(at, READING_WITHIN_MS),
          lastArrivedAt: at,
        };
      }
      const on = last![6] as string | null;
      if (on?.startsWith('~')) return { state: 'not-arriving', detail: `The job on the GPU (${on.slice(1)}) is not placed under an experiment.`, lastArrivedAt: at };
      return { state: 'arriving', detail: on ? `Queue read just now; experiment ${on} is on the GPU.` : 'Queue read just now; nothing is on the GPU.', lastArrivedAt: at };
    },
  },
  labelCheck('exp.writeup-voice', 0.8),
];

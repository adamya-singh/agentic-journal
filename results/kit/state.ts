// <dataDir>/results/state.json: the latest reading of every result. Written only by the server's tick.
import * as fs from 'fs';
import * as path from 'path';
import { writeJsonFileAtomic } from '@/lib/backend-data';
import type { LiveReading, SavedLive } from './types';

export interface ResultsState {
  version: 1;
  /** By result name. Later: app, agent. */
  results: Record<string, { live?: SavedLive }>;
  /** The local day (YYYY-MM-DD) the daily notice last went. */
  noticeDay?: string;
}

const statePath = (dataDir: string) => path.join(dataDir, 'results', 'state.json');

export function readState(dataDir: string): ResultsState {
  try {
    return JSON.parse(fs.readFileSync(statePath(dataDir), 'utf-8')) as ResultsState;
  } catch {
    return { version: 1, results: {} };
  }
}

export function saveState(dataDir: string, state: ResultsState): void {
  writeJsonFileAtomic(statePath(dataDir), state);
}

/**
 * The state after this round of readings. When a check does not say, `since` is the first saved round that saw the
 * current state and `lastArrivedAt` the last saved round that saw it arriving. `saving` is false for the CLI, whose
 * round is never saved and so is no one's first or last. A result with no reading this round (its check had nothing
 * to judge yet) keeps none, so it reads "not checked yet" rather than an old reading.
 */
export function withReadings(previous: ResultsState, readings: Record<string, LiveReading>, now: Date, saving: boolean): ResultsState {
  const at = now.toISOString();
  const seen = saving ? at : undefined;
  const results: ResultsState['results'] = {};
  for (const [id, reading] of Object.entries(readings)) {
    const before = previous.results[id]?.live;
    results[id] = {
      live: {
        ...reading,
        since: reading.since ?? (before?.state === reading.state ? before.since : seen),
        lastArrivedAt: reading.lastArrivedAt ?? (reading.state === 'arriving' ? seen : undefined) ?? before?.lastArrivedAt,
        checkedAt: at,
      },
    };
  }
  return { version: 1, results, noticeDay: previous.noticeDay };
}

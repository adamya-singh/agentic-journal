// npm run results:backfill-history [-- --data <dir>]
// Once, after the history (results/history.jsonl) first ships: copies into it what the data folder already holds, so
// the history does not start empty: the last App check of every result and the last seven Agent runs (runs.json), and
// each live result's current state (state.json), for results whose history has no live entry yet. Entries already in
// the history (the same result, kind and time) are not added again, so running it twice adds nothing. Only appends.
import * as path from 'path';
import { backendDataDir } from '@/lib/backend-data';
import { appendHistory, backfillEntries, HISTORY_PATH, readHistory } from './history';
import { readRuns } from './runs';
import { readState } from './state';
import { plural } from './words';

const args = process.argv.slice(2);
const dataAt = args.indexOf('--data');
const dataDir = dataAt >= 0 ? path.resolve(args[dataAt + 1]) : backendDataDir();
const entries = backfillEntries(readRuns(dataDir), readState(dataDir), readHistory(dataDir));
appendHistory(dataDir, entries);
const count = (kind: string) => entries.filter((entry) => entry.kind === kind).length;
console.log(entries.length
  ? `Added ${plural(entries.length, 'entry', 'entries')} to ${path.join(dataDir, HISTORY_PATH)}: ` +
    `${plural(count('app'), 'App check')}, ${plural(count('agent'), 'Agent run')}, ${plural(count('live'), 'live state')}.`
  : `Nothing to add: ${path.join(dataDir, HISTORY_PATH)} already has everything runs.json and state.json hold.`);

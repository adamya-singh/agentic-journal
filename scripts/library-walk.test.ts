import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readLibrary, scan } from '../src/lib/media/library.ts';

// The library worker scans the Unwind library folder; the media stack's own library (Sonarr,
// Radarr and Jellyfin's, under the stack's data root) is never picked up by it, even when it sits
// inside the folder being scanned.

const ENV = ['BACKEND_DATA_DIR', 'MEDIA_LIBRARY_DIR', 'MEDIA_STACK_CONFIG'] as const;
let dir: string;
let saved: Record<string, string | undefined>;
const configFile = () => path.join(dir, 'stack-config.json');
beforeEach(() => {
  saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-walk-test-'));
  process.env.BACKEND_DATA_DIR = path.join(dir, 'backend');
  process.env.MEDIA_STACK_CONFIG = configFile();
});
afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

const put = (file: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'video');
};
const stackDataRoot = (dataRoot: string) =>
  fs.writeFileSync(configFile(), JSON.stringify({ dataRoot }));
const rels = () => Object.values(readLibrary().files).map((f) => f.rel).sort();

test('the library scan never picks up files from the media stack\'s managed library', async () => {
  const lib = path.join(dir, 'lib');
  process.env.MEDIA_LIBRARY_DIR = lib;
  const dataRoot = path.join(lib, 'inbox', 'stack-data');
  stackDataRoot(dataRoot);
  put(path.join(lib, 'inbox', 'Own.Film.2020.mkv'));
  put(path.join(lib, 'films', 'Sorted Film (2019).mp4'));
  put(path.join(dataRoot, 'library', 'movies', 'Managed Film (2021)', 'Managed.Film.2021.mkv'));
  put(path.join(dataRoot, 'library', 'shows', 'Managed Show', 'Managed.Show.S01E01.mkv'));
  // The stack's download area is not the managed library; only `<dataRoot>/library` is skipped.
  put(path.join(dataRoot, 'torrents', 'Loose.Show.S01E02.mkv'));
  const res = await scan();
  assert.equal(res.added, 3);
  assert.deepEqual(rels(), [
    'films/Sorted Film (2019).mp4',
    'inbox/Own.Film.2020.mkv',
    'inbox/stack-data/torrents/Loose.Show.S01E02.mkv',
  ]);
});

test('a library folder that is the managed library itself scans as empty', async () => {
  const dataRoot = path.join(dir, 'stack-data');
  stackDataRoot(dataRoot);
  process.env.MEDIA_LIBRARY_DIR = path.join(dataRoot, 'library');
  put(path.join(dataRoot, 'library', 'inbox', 'Managed.Film.2021.mkv'));
  put(path.join(dataRoot, 'library', 'movies', 'Other Film (2022).mp4'));
  const res = await scan();
  assert.equal(res.added, 0);
  assert.deepEqual(rels(), []);
});

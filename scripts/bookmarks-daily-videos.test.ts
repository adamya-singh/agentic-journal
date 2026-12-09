// The bookmark worker's daily pass (src/lib/bookmarks/daily-videos.ts): which videos a day takes, newest bookmark first
// and within the caps, and that a video that cannot be had is not tried again.
import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initialState, readSources, writeJson } from '../src/lib/bookmarks/store.ts';
import { noteFailure, planDay, readDailyVideos, saveBookmarkVideosIfDue, type DailyVideosFile } from '../src/lib/bookmarks/daily-videos.ts';
import type { BookmarkSource } from '../src/lib/bookmarks/types.ts';

const post = (id: string, savedRank: number, media: BookmarkSource['media']): BookmarkSource => ({
  id, accountId: '42', text: `Post ${id}`, url: `https://x.com/a/status/${id}`, importedAt: '2026-10-01T00:00:00Z',
  author: { id: '7', name: 'A', username: 'a' }, media, links: [], savedRank,
});
const video = (link: boolean, minutes = 1) => ({
  type: 'video', ...(link ? { video: 'https://video.twimg.com/v.mp4', durationMs: minutes * 60_000 } : {}),
});
const sourcesOf = (...posts: BookmarkSource[]) => Object.fromEntries(posts.map((p) => [`42:${p.id}`, p]));
const CAPS = { lookups: 2, videos: 2, minutes: 3 };

test('a day takes the newest bookmarks first, within each cap, and skips what is done or given up', () => {
  const sources = sourcesOf(
    post('1', 1, [video(false)]),
    post('2', 2, [video(false), { type: 'photo' }]),
    post('3', 3, [video(true, 2)]),
    post('4', 4, [video(true, 2)]),
    post('5', 5, [video(true, 2)]),
    post('6', 6, [video(false)]),
    post('7', 7, [video(true, 2)]),
  );
  const saved = new Set(['3:0', '4:0', '5:0']);
  const failures: DailyVideosFile['failures'] = {
    '6:0': { step: 'link', reason: 'gone', tries: 1, final: true, at: '' },
    '5:0': { step: 'transcript', reason: 'busy', tries: 1, final: false, at: '' },
  };
  const day = planDay({ sources, accountId: '42', saved: (k) => saved.has(k), transcripts: { '4:0': { text: '', model: 'm', transcribedAt: '' } }, failures, caps: CAPS });
  assert.deepEqual(day.lookups, ['2', '1']);
  assert.deepEqual(day.downloads, ['7']);
  // 5 (a failure that may pass) then 3, until the three minutes are reached; 4 has its transcript.
  assert.deepEqual(day.transcribe.map((v) => v.key), ['5:0', '3:0']);
  const other = planDay({ sources: sourcesOf(post('9', 1, [video(true)])), accountId: '43', saved: () => false, transcripts: {}, failures: {}, caps: CAPS });
  assert.deepEqual(other, { lookups: [], downloads: [], transcribe: [] });
});

test('a failure that will not change is final at once; any other after three tries', () => {
  const file: DailyVideosFile = { failures: {} };
  const now = new Date();
  noteFailure(file, '1:0', 'file', 'HTTP 404', true, now);
  assert.equal(file.failures['1:0'].final, true);
  for (let i = 0; i < 3; i++) {
    assert.equal(file.failures['2:0']?.final ?? false, false);
    noteFailure(file, '2:0', 'transcript', 'Speech operation timed out.', false, now);
  }
  assert.deepEqual([file.failures['2:0'].tries, file.failures['2:0'].final], [3, true]);
});

let dir: string;
const old = { data: process.env.BACKEND_DATA_DIR, fetch: globalThis.fetch, credentials: process.env.GOOGLE_APPLICATION_CREDENTIALS };
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookmark-videos-'));
  process.env.BACKEND_DATA_DIR = dir;
  delete process.env.BOOKMARK_VIDEOS_DISABLED;
  // No Google credentials here: transcripts are left for a day that has them.
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  process.env.X_CLIENT_ID = 'test-client';
  process.env.X_CLIENT_SECRET = 'test-secret';
  writeJson('state.json', { ...initialState(), accountId: '42', username: 'reader', budgetConfirmed: true });
  writeJson('credentials.json', { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 999_000, accountId: '42', localKey: 'k' });
});
afterEach(() => {
  globalThis.fetch = old.fetch;
  if (old.data === undefined) delete process.env.BACKEND_DATA_DIR;
  else process.env.BACKEND_DATA_DIR = old.data;
  if (old.credentials !== undefined) process.env.GOOGLE_APPLICATION_CREDENTIALS = old.credentials;
  delete process.env.X_CLIENT_ID;
  delete process.env.X_CLIENT_SECRET;
  delete process.env.BOOKMARK_VIDEOS_DISABLED;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the daily pass saves what it can once a day, and does not ask again for a post X has no video for', async () => {
  // Post 1: X answers with no video (deleted). Post 2: its file is gone (404). Post 3: saved.
  writeJson('sources.json', sourcesOf(post('1', 1, [video(false)]), post('2', 2, [video(true)]), post('3', 3, [video(true)])));
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith('https://api.x.com/2/tweets')) return Response.json({ data: [] });
    if (url.includes('v.mp4') && calls.filter((c) => c.includes('v.mp4')).length === 1) return new Response('gone', { status: 404 });
    return new Response(new Uint8Array(1000));
  }) as typeof fetch;
  process.env.BOOKMARK_VIDEOS_DISABLED = '1';
  await saveBookmarkVideosIfDue();
  assert.equal(calls.length, 0);
  delete process.env.BOOKMARK_VIDEOS_DISABLED;

  await saveBookmarkVideosIfDue();
  const file = readDailyVideos();
  assert.equal(calls.filter((c) => c.startsWith('https://api.x.com')).length, 1);
  assert.equal(file.failures['1:0'].final, true);
  // Newest first: post 3's download is the one that got the 404.
  assert.deepEqual([file.failures['3:0'].final, file.failures['2:0']], [true, undefined]);
  assert.equal(file.lastRun?.saved, 1);
  assert.match(file.lastRun?.notes.join(' ') ?? '', /credentials/);
  assert.equal(readSources()['42:1'].media[0].video, undefined);

  // Not again the same day; the next day, neither the lookup nor the gone file is tried again.
  calls.length = 0;
  await saveBookmarkVideosIfDue();
  assert.equal(calls.length, 0);
  await saveBookmarkVideosIfDue(new Date(Date.now() + 25 * 60 * 60_000));
  assert.equal(calls.length, 0);
});

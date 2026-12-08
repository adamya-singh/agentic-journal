// The Media page's shared rules (src/components/media/hub/derive.ts), checked at the level of
// what he sees: which failures stay on the page, what counts as liked, how many titles wait
// for a place in the ranking, which scores still need to go to IMDb, which downloads need him.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  byRank,
  deriveHub,
  failedJobLabel,
  matchesFormat,
  matchesQuery,
  playHref,
  retryBlocked,
  retryRequest,
} from '../src/components/media/hub/derive.ts';
import type { Acquisition, AcquisitionView } from '../src/components/media/hub/types.ts';
import { emptyRanking } from '../src/lib/media/ranking.ts';
import type { MediaJob, MediaTitle, MediaView, Ranking } from '../src/lib/media/types.ts';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const at = (min: number) => new Date(NOW - min * 60_000).toISOString();

const film = (id: string, extra: Partial<MediaTitle> = {}): MediaTitle => ({
  id,
  title: `Title ${id}`,
  url: `https://www.imdb.com/title/${id}/`,
  type: 'Movie',
  collections: ['watched'],
  watched: true,
  ...extra,
});
const video = (id: string, extra: Partial<MediaTitle> = {}): MediaTitle => ({
  id,
  title: `Video ${id}`,
  url: `https://www.youtube.com/watch?v=${id.slice(3)}`,
  source: 'youtube',
  channel: 'Dwarkesh Patel',
  collections: [],
  watched: true,
  ...extra,
});
let jobSeq = 0;
const job = (extra: Partial<MediaJob> & Pick<MediaJob, 'action' | 'status'>): MediaJob => ({
  id: `job-${++jobSeq}`,
  createdAt: at(30),
  ...extra,
});
const ranking = (extra: Partial<Ranking> = {}): Ranking => ({ ...emptyRanking(), ...extra });
const view = (extra: Partial<MediaView> = {}): MediaView => ({
  version: 1,
  ranking: ranking(),
  library: [],
  picks: [],
  dismissed: [],
  recommendations: [],
  feedback: {},
  coverage: {},
  jobs: [],
  workerAt: at(0),
  ...extra,
});
const request = (id: string, extra: Partial<Acquisition> = {}): Acquisition => ({
  id,
  title: `Show ${id}`,
  kind: 'series',
  seasons: [1],
  wanted: true,
  revision: 1,
  status: 'downloading',
  items: [],
  attempts: 0,
  updatedAt: at(5),
  ...extra,
});
const downloads = (...rs: Acquisition[]): Pick<AcquisitionView, 'requests'> => ({
  requests: Object.fromEntries(rs.map((r) => [r.id, r])),
});

test('a failure stays on the page until a newer try of the same thing exists', () => {
  const library = [film('tt0000001'), film('tt0000002')];
  const fixed = job({ action: 'seen', titleId: 'tt0000001', status: 'failed', createdAt: at(50) });
  const retried = job({
    action: 'seen',
    titleId: 'tt0000001',
    status: 'succeeded',
    createdAt: at(40),
  });
  const stillBroken = job({
    action: 'watchlist',
    titleId: 'tt0000002',
    status: 'failed',
    createdAt: at(45),
  });
  // An older success does not hide a newer failure, and another action on the same title does not either.
  const olderOk = job({
    action: 'watchlist',
    titleId: 'tt0000002',
    status: 'succeeded',
    createdAt: at(60),
  });
  const otherAction = job({
    action: 'seen',
    titleId: 'tt0000002',
    status: 'succeeded',
    createdAt: at(10),
  });
  const hub = deriveHub(
    view({ library, jobs: [retried, fixed, stillBroken, olderOk, otherAction] }),
    undefined,
    NOW,
  );
  assert.deepEqual(
    hub.failedJobs.map((j) => j.id),
    [stillBroken.id],
  );
  assert.equal(failedJobLabel(stillBroken, hub.titleOf), 'Title tt0000002');
});

test('only the three newest failures show, oldest first, whatever order the store keeps', () => {
  const fails = [5, 1, 4, 2, 3].map((n) =>
    job({
      action: 'rating',
      titleId: `tt000000${n}`,
      rating: 8,
      status: 'failed',
      createdAt: at(100 - n),
    }),
  );
  const hub = deriveHub(view({ jobs: fails }), undefined, NOW);
  assert.deepEqual(
    hub.failedJobs.map((j) => j.titleId),
    ['tt0000003', 'tt0000004', 'tt0000005'],
  );
});

test('failures without a title read as the sync they were, and retry the right request', () => {
  const yt = job({ action: 'youtube-sync', status: 'failed' });
  const imdb = job({ action: 'sync', status: 'failed' });
  const rating = job({ action: 'rating', titleId: 'tt0000009', rating: 9, status: 'failed' });
  const none = () => undefined;
  assert.equal(failedJobLabel(yt, none), 'YouTube sync');
  assert.equal(failedJobLabel(imdb, none), 'IMDb refresh');
  assert.deepEqual(retryRequest(yt), { path: '/youtube/sync', body: {} });
  assert.deepEqual(retryRequest(imdb), { path: '/sync', body: {} });
  assert.deepEqual(retryRequest(rating), {
    path: '/action',
    body: { action: 'rating', id: 'tt0000009', rating: 9 },
  });
  const running = job({ action: 'rating', titleId: 'tt0000009', status: 'running' });
  assert.equal(retryBlocked(rating, [running]), true);
  assert.equal(retryBlocked(imdb, [running]), false);
});

test('liked means an IMDb rating of 7+, or a ranking score of 7+ for a YouTube video', () => {
  const loved = film('tt0000001', { yourRating: 7 });
  const fine = film('tt0000002', { yourRating: 6 });
  const unrated = film('tt0000003');
  const keptVideo = video('yt:AAAAAAAAAAA');
  const lowVideo = video('yt:BBBBBBBBBBB');
  // A YouTube video's own rating field never counts; only its place in the ranking does.
  const ratedVideo = video('yt:CCCCCCCCCCC', { yourRating: 10 });
  const hub = deriveHub(
    view({
      library: [loved, fine, unrated, keptVideo, lowVideo, ratedVideo],
      ranking: ranking({
        tiers: { S: [], A: [keptVideo.id], B: [], C: [lowVideo.id] },
      }),
    }),
    undefined,
    NOW,
  );
  assert.deepEqual(
    [loved, fine, unrated, keptVideo, lowVideo, ratedVideo].filter(hub.isLiked).map((t) => t.id),
    [loved.id, keptVideo.id],
  );
});

test('"waiting for a place" counts unsorted watched titles and sorted-but-unplaced ones', () => {
  const library = [
    film('tt0000001'), // placed
    film('tt0000002'), // sorted into A, not placed
    film('tt0000003'), // watched, never sorted
    film('tt0000004', { watched: false, yourRating: 8 }), // rated counts as seen
    film('tt0000005', { watched: false }), // watchlist only: not rankable
    film('tt0000006'), // skipped in the ranker
  ];
  const hub = deriveHub(
    view({
      library,
      ranking: ranking({
        tiers: { S: ['tt0000001'], A: [], B: [], C: [] },
        pending: { S: [], A: ['tt0000002'], B: [], C: [] },
        skipped: ['tt0000006'],
      }),
    }),
    undefined,
    NOW,
  );
  assert.equal(hub.rankLeft, 3);
  assert.equal(hub.pendingTier.get('tt0000002'), 'A');
  assert.deepEqual(
    hub.ranked.map((r) => [r.id, r.rank, r.score]),
    [['tt0000001', 1, 10]],
  );
});

test('scores out of sync with IMDb are offered unless already being saved', () => {
  const library = [
    film('tt0000001', { yourRating: 10 }), // S #1 = 10: in sync
    film('tt0000002', { yourRating: 6 }), // S #2 = 9: out of sync
    film('tt0000003'), // A #1 = 8, no IMDb rating: out of sync, but a save is running
    video('yt:AAAAAAAAAAA'), // never written to IMDb
  ];
  const hub = deriveHub(
    view({
      library,
      ranking: ranking({
        tiers: { S: ['tt0000001', 'tt0000002'], A: ['tt0000003', 'yt:AAAAAAAAAAA'], B: [], C: [] },
      }),
      jobs: [job({ action: 'rating', titleId: 'tt0000003', rating: 8, status: 'queued' })],
    }),
    undefined,
    NOW,
  );
  assert.deepEqual(hub.unsynced, [{ id: 'tt0000002', rating: 9 }]);
  assert.equal(hub.ratingJobs.length, 1);
});

test('YouTube imports are kept apart from IMDb requests, and a silent worker reads as waiting', () => {
  const jobs = [
    job({ action: 'youtube-sync', status: 'running' }),
    job({ action: 'sync', status: 'queued' }),
    job({ action: 'seen', titleId: 'tt0000001', status: 'succeeded' }),
  ];
  const fresh = deriveHub(view({ jobs, workerAt: at(1) }), undefined, NOW);
  assert.equal(fresh.youtubeSyncing, true);
  assert.equal(fresh.imdbSyncing, true);
  assert.deepEqual(
    fresh.pendingJobs.map((j) => j.action),
    ['sync'],
  );
  assert.equal(fresh.activeJobs.length, 2);
  assert.equal(fresh.imdbWaiting, false);
  assert.equal(deriveHub(view({ jobs, workerAt: at(3) }), undefined, NOW).imdbWaiting, true);
  assert.equal(deriveHub(view({ jobs, workerAt: undefined }), undefined, NOW).imdbWaiting, true);
  assert.equal(deriveHub(view({ workerAt: undefined }), undefined, NOW).imdbWaiting, false);
});

test('downloads that need him are the ones the manager flagged, and Play opens the first file', () => {
  const stuck = request('tt0000001', { status: 'attention', note: 'Import failed.' });
  const ready = request('tt0000002', {
    status: 'ready',
    items: [{ key: 's01e01', itemId: 'x', path: '/m/a.mkv' }],
  });
  const hub = deriveHub(view(), downloads(stuck, ready, request('tt0000003')), NOW);
  assert.deepEqual(
    hub.stuckDownloads.map((r) => r.id),
    ['tt0000001'],
  );
  assert.equal(hub.requestOf('tt0000002')?.status, 'ready');
  assert.equal(playHref(hub.requestOf('tt0000002')), '/media/unwind/watch?id=tt0000002&ep=s01e01');
  assert.equal(playHref(hub.requestOf('tt0000001')), undefined);
});

test('the field finds by title, year or genre, and the format select splits films, TV, anime and YouTube', () => {
  const show = film('tt0000001', {
    title: 'Burn Notice',
    type: 'TV Series',
    year: '2007',
    genres: ['Action'],
  });
  const anime = film('tt0000002', {
    title: 'Code Geass',
    type: 'TV Series',
    genres: ['Animation', 'Anime'],
  });
  const movie = film('tt0000003', { title: 'The Social Network', year: '2010' });
  const clip = video('yt:AAAAAAAAAAA', { title: 'Jensen Huang', type: 'Movie' });
  const all = [show, anime, movie, clip];
  assert.deepEqual(
    all.filter((t) => matchesQuery(t, ' burn ')).map((t) => t.id),
    [show.id],
  );
  assert.deepEqual(
    all.filter((t) => matchesQuery(t, '2010')).map((t) => t.id),
    [movie.id],
  );
  assert.deepEqual(
    all.filter((t) => matchesQuery(t, 'anime')).map((t) => t.id),
    [anime.id],
  );
  assert.equal(all.filter((t) => matchesQuery(t, '')).length, 4);
  assert.deepEqual(
    all.filter((t) => matchesFormat(t, 'movie')).map((t) => t.id),
    [movie.id],
  );
  assert.deepEqual(
    all.filter((t) => matchesFormat(t, 'tv')).map((t) => t.id),
    [show.id, anime.id],
  );
  assert.deepEqual(
    all.filter((t) => matchesFormat(t, 'anime')).map((t) => t.id),
    [anime.id],
  );
  assert.deepEqual(
    all.filter((t) => matchesFormat(t, 'youtube')).map((t) => t.id),
    [clip.id],
  );
  const hub = deriveHub(
    view({
      library: all,
      ranking: ranking({ tiers: { S: [movie.id], A: [show.id], B: [], C: [] } }),
    }),
    undefined,
    NOW,
  );
  assert.deepEqual(
    byRank(all, hub.rankOf).map((t) => t.id),
    [movie.id, show.id, anime.id, clip.id],
  );
});

test('before anything loads the page has nothing to say', () => {
  const hub = deriveHub(undefined, undefined, NOW);
  assert.equal(hub.failedJobs.length, 0);
  assert.equal(hub.rankLeft, 0);
  assert.equal(hub.imdbWaiting, false);
  assert.equal(hub.stuckDownloads.length, 0);
  assert.equal(hub.titleOf('tt0000001'), undefined);
});

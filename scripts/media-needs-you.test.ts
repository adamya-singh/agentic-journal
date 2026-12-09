// The Media page's foot line (src/components/media/hub/NeedsYouItems.ts), checked at the level
// of what he sees: from the IMDb store and the downloads, which amber lines show, in what order,
// with which action, and how many fold away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveHub } from '../src/components/media/hub/derive.ts';
import {
  foldNeedsYou,
  needsYouItems,
  type NeedsYouItem,
} from '../src/components/media/hub/NeedsYouItems.ts';
import type { Acquisition, AcquisitionView } from '../src/components/media/hub/types.ts';
import { emptyRanking } from '../src/lib/media/ranking.ts';
import type { MediaJob, MediaTitle, MediaView } from '../src/lib/media/types.ts';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const at = (min: number) => new Date(NOW - min * 60_000).toISOString();

const film = (id: string, title: string): MediaTitle => ({
  id,
  title,
  url: `https://www.imdb.com/title/${id}/`,
  type: 'Movie',
  collections: ['watched'],
  watched: true,
});
let jobSeq = 0;
const job = (extra: Partial<MediaJob> & Pick<MediaJob, 'action' | 'status'>): MediaJob => ({
  id: `job-${++jobSeq}`,
  createdAt: at(30),
  ...extra,
});
const view = (extra: Partial<MediaView> = {}): MediaView => ({
  version: 1,
  ranking: emptyRanking(),
  account: { id: 'ur1', name: 'Adamya' },
  library: [film('tt0468569', 'The Dark Knight'), film('tt0816692', 'Interstellar')],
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
type Downloads = Pick<AcquisitionView, 'requests' | 'enabled' | 'services'>;
const healthy = {
  network: { ok: true },
  sonarr: { ok: true },
  radarr: { ok: true },
  sources: { ok: true },
  jellyfin: { ok: true },
  worker: { ok: true },
  guard: { ok: true },
};
const downloads = (extra: Partial<Downloads> = {}, ...rs: Acquisition[]): Downloads => ({
  enabled: true,
  services: healthy,
  requests: Object.fromEntries(rs.map((r) => [r.id, r])),
  ...extra,
});

/** What the foot line shows for this store and these downloads. */
const footFor = (data: MediaView | undefined, dl?: Downloads) =>
  needsYouItems({ data, downloads: dl, derived: deriveHub(data, dl, NOW) });
const lines = (items: NeedsYouItem[]) =>
  items.map((i) => [i.text, i.action ?? (i.whole ? '(press)' : '(none)'), !!i.blocked]);

test('when all is fine, and before anything has loaded, the foot line says nothing', () => {
  assert.deepEqual(footFor(view(), downloads()), []);
  assert.deepEqual(footFor(undefined, undefined), []);
  // Work in progress with a live IMDb connection is fine too.
  const busy = view({ jobs: [job({ action: 'seen', titleId: 'tt0468569', status: 'queued' })] });
  assert.deepEqual(footFor(busy, downloads()), []);
});

test('everything that needs him shows in one fixed order', () => {
  const data = view({
    account: undefined,
    workerAt: at(10),
    warning: 'IMDb returned no recommendations. Rate titles you like, then refresh.',
    jobs: [
      job({ action: 'rating', titleId: 'tt0816692', rating: 9, status: 'queued', createdAt: at(3) }),
      job({
        action: 'seen',
        titleId: 'tt0468569',
        status: 'failed',
        error: 'IMDb did not confirm the change.',
        createdAt: at(20),
      }),
      job({ action: 'sync', status: 'failed', error: 'Sign in to IMDb.', createdAt: at(15) }),
    ],
  });
  const dl = downloads(
    { services: { ...healthy, sonarr: { ok: false, note: 'connect ECONNREFUSED' } } },
    request('tt1', { status: 'attention', note: 'No release found.' }),
    request('tt2', { status: 'attention' }),
    request('tt3'),
  );
  assert.deepEqual(lines(footFor(data, dl)), [
    ['2 downloads need you', '(press)', false],
    ['Sonarr is not answering', '(press)', false],
    ['IMDb is not connected', 'Connect IMDb', false],
    ['Waiting for the IMDb connection. Your changes are queued.', '(none)', false],
    ['The Dark Knight: IMDb did not confirm the change.', 'Retry', false],
    ['IMDb refresh: Sign in to IMDb.', 'Retry', false],
    ['IMDb returned no recommendations. Rate titles you like, then refresh.', 'Refresh IMDb', false],
  ]);
});

test('while the Library shows On disk, the downloads that need him are left out of the foot line', () => {
  const dl = downloads(
    { services: { ...healthy, radarr: { ok: false } } },
    request('tt1', { status: 'attention' }),
  );
  const onDisk = needsYouItems({
    data: view(),
    downloads: dl,
    derived: deriveHub(view(), dl, NOW),
    onDisk: true,
  });
  assert.deepEqual(lines(onDisk), [['Radarr is not answering', '(press)', false]]);
});

test('a failed job says its first sentence; the whole error is its hover title', () => {
  const error =
    'IMDb refused the sign-in. The session cookie expired at 03:12 and the worker could not renew it.';
  const [item] = footFor(
    view({ jobs: [job({ action: 'sync', status: 'failed', error })] }),
    downloads(),
  );
  assert.equal(item.text, 'IMDb refresh: IMDb refused the sign-in.');
  assert.equal(item.title, error);
  const [bare] = footFor(
    view({ jobs: [job({ action: 'sync', status: 'failed' })] }),
    downloads(),
  );
  assert.equal(bare.text, 'IMDb refresh: It did not finish.');
});

test('"waiting" needs queued IMDb changes and a silent connection; a YouTube import alone does not count', () => {
  const youtubeOnly = view({
    workerAt: at(10),
    jobs: [job({ action: 'youtube-sync', status: 'running' })],
  });
  assert.deepEqual(footFor(youtubeOnly, downloads()), []);
  const fresh = view({
    workerAt: at(1),
    jobs: [job({ action: 'watchlist', titleId: 'tt0816692', status: 'queued' })],
  });
  assert.deepEqual(footFor(fresh, downloads()), []);
  const silent = view({
    workerAt: undefined,
    jobs: [job({ action: 'watchlist', titleId: 'tt0816692', status: 'queued' })],
  });
  assert.deepEqual(
    footFor(silent, downloads()).map((i) => i.kind),
    ['waiting'],
  );
});

test('a failure keeps its old retry rule: blocked while the same request is queued, gone once a newer try exists', () => {
  const failed = job({
    action: 'watchlist',
    titleId: 'tt0816692',
    status: 'failed',
    error: 'Timed out.',
    createdAt: at(40),
  });
  const retrying = job({
    action: 'watchlist',
    titleId: 'tt0816692',
    status: 'queued',
    createdAt: at(1),
  });
  // A queued retry is newer, so the failure has already gone from the line.
  assert.deepEqual(footFor(view({ jobs: [failed, retrying] }), downloads()), []);
  // A request for the same thing that predates the failure still blocks Retry.
  const older = { ...retrying, id: 'job-older', createdAt: at(50) };
  const [item] = footFor(view({ jobs: [failed, older] }), downloads());
  assert.equal(item.text, 'Interstellar: Timed out.');
  assert.equal(item.action, 'Retry');
  assert.equal(item.blocked, true);
  assert.equal(item.job?.id, failed.id);
  // A YouTube import that failed is named as such.
  const yt = footFor(
    view({ jobs: [job({ action: 'youtube-sync', status: 'failed', error: 'Sign in to YouTube.' })] }),
    downloads(),
  );
  assert.deepEqual(lines(yt), [['YouTube sync: Sign in to YouTube.', 'Retry', false]]);
});

test('Connect IMDb waits while a connection is already queued', () => {
  const connecting = view({
    account: undefined,
    jobs: [job({ action: 'sync', status: 'running' })],
  });
  assert.deepEqual(lines(footFor(connecting, downloads())), [
    ['IMDb is not connected', 'Connect IMDb', true],
  ]);
});

test('one download that needs him reads in the singular', () => {
  const dl = downloads({}, request('tt1', { status: 'attention' }));
  assert.deepEqual(lines(footFor(view(), dl)), [['1 download needs you', '(press)', false]]);
});

test('download services: silent while the stack is not set up; the worker first; several in one line', () => {
  const allDown = Object.fromEntries(
    Object.keys(healthy).map((k) => [k, { ok: false, note: 'down' }]),
  );
  assert.deepEqual(
    footFor(view(), downloads({ enabled: false, services: { ...allDown, setup: { ok: false } } })),
    [],
  );
  assert.deepEqual(lines(footFor(view(), downloads({ services: allDown }))), [
    ['The download worker and 6 other services are not answering', '(press)', false],
  ]);
  assert.deepEqual(
    lines(
      footFor(
        view(),
        downloads({ services: { ...healthy, sources: { ok: false }, jellyfin: { ok: false } } }),
      ),
    ),
    [['Download sources and 1 other service are not answering', '(press)', false]],
  );
  assert.deepEqual(
    lines(footFor(view(), downloads({ services: { ...healthy, sources: { ok: false } } }))),
    [['Download sources are not answering', '(press)', false]],
  );
});

test('at most three show; the rest fold into "and N more" until he opens them', () => {
  const fails = [1, 2, 3].map((n) =>
    job({
      action: 'seen',
      titleId: `tt000000${n}`,
      status: 'failed',
      error: `Error ${n}.`,
      createdAt: at(40 - n),
    }),
  );
  const data = view({ account: undefined, warning: 'Partial IMDb coverage: watched.', jobs: fails });
  const dl = downloads(
    { services: { ...healthy, radarr: { ok: false } } },
    request('tt9', { status: 'attention' }),
  );
  const items = footFor(data, dl);
  assert.equal(items.length, 7);
  const folded = foldNeedsYou(items, false);
  assert.deepEqual(
    folded.shown.map((i) => i.kind),
    ['downloads', 'service', 'connect'],
  );
  assert.equal(folded.more, 4);
  const opened = foldNeedsYou(items, true);
  assert.equal(opened.shown.length, 7);
  assert.equal(opened.more, 0);
  // Exactly three never fold.
  assert.equal(foldNeedsYou(items.slice(0, 3), false).more, 0);
  assert.equal(foldNeedsYou(items.slice(0, 4), false).more, 1);
});

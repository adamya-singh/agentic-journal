// The Media page's Library tab (src/components/media/hub/LibraryView.ts), checked at the level of
// what he sees: which titles each view shows and in what order, how Watched groups by tier, which
// group each kept download lands in, the line under the header, and the service block.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attentionNote,
  libraryLine,
  onDiskGroups,
  requestSummary,
  seasonList,
  serviceTrouble,
  viewTitles,
  watchedGroups,
  watchedLine,
  type LibraryFilters,
  type RankContext,
} from '../src/components/media/hub/LibraryView.ts';
import { deriveHub } from '../src/components/media/hub/derive.ts';
import type { Acquisition, AcquisitionView } from '../src/components/media/hub/types.ts';
import { emptyRanking } from '../src/lib/media/ranking.ts';
import type { MediaTitle, MediaView, Ranking } from '../src/lib/media/types.ts';

const title = (id: string, extra: Partial<MediaTitle> = {}): MediaTitle => ({
  id,
  title: `Title ${id}`,
  url: `https://www.imdb.com/title/${id}/`,
  type: 'Movie',
  year: '2010',
  collections: [],
  ...extra,
});
const view = (library: MediaTitle[], ranking: Ranking = emptyRanking()): MediaView => ({
  version: 1,
  ranking,
  library,
  picks: [],
  dismissed: [],
  recommendations: [],
  feedback: {},
  coverage: {},
  jobs: [],
});
const ctxOf = (data: MediaView): RankContext => {
  const d = deriveHub(data, undefined);
  return { isLiked: d.isLiked, rankOf: d.rankOf, pendingTier: d.pendingTier };
};
const none: LibraryFilters = { query: '', format: 'all', marked: 'all' };
const ids = (ts: { id: string }[]) => ts.map((t) => t.id);

test('each view shows its titles, ranked ones first, then library order', () => {
  const ranking = emptyRanking();
  ranking.tiers.S = ['tt5'];
  ranking.tiers.A = ['tt2'];
  const library = [
    title('tt1', { watchlist: true }),
    title('tt2', { watched: true, watchlist: true }),
    title('tt3', { watching: true }),
    title('tt4', { watching: true, watched: true }),
    title('tt5', { watched: true }),
  ];
  const data = view(library, ranking);
  const ctx = ctxOf(data);
  assert.deepEqual(ids(viewTitles(library, 'watchlist', none, ctx)), ['tt2', 'tt1']);
  // Watching leaves out what he finished.
  assert.deepEqual(ids(viewTitles(library, 'watching', none, ctx)), ['tt3']);
  assert.deepEqual(ids(viewTitles(library, 'watched', none, ctx)), ['tt5', 'tt2', 'tt4']);
  assert.deepEqual(ids(viewTitles(library, 'all', none, ctx)), ['tt5', 'tt2', 'tt1', 'tt3', 'tt4']);
});

test('Watched also holds titles the ranking has, so the old ranking strip loses nothing', () => {
  const ranking = emptyRanking();
  ranking.tiers.B = ['tt1'];
  ranking.pending.C = ['tt2'];
  const library = [title('tt1', { yourRating: 6 }), title('tt2', { yourRating: 4 }), title('tt3')];
  const ctx = ctxOf(view(library, ranking));
  assert.deepEqual(ids(viewTitles(library, 'watched', none, ctx)), ['tt1', 'tt2']);
});

test('the field and both selects filter every view with the old rules', () => {
  const library = [
    title('tt1', { title: 'Dune', genres: ['Sci-Fi'], yourRating: 8, watched: true }),
    title('tt2', { title: 'Naruto', type: 'TV Series', genres: ['Anime'], favorite: true }),
    title('yt:abcdefghijk', {
      title: 'A talk',
      year: undefined,
      source: 'youtube',
      channel: 'Dwarkesh Patel',
    }),
  ];
  const ctx = ctxOf(view(library));
  const all = (f: Partial<LibraryFilters>) =>
    ids(viewTitles(library, 'all', { ...none, ...f }, ctx));
  assert.deepEqual(all({ query: 'sci-fi' }), ['tt1']);
  assert.deepEqual(all({ query: '2010' }), ['tt1', 'tt2']);
  assert.deepEqual(all({ format: 'movie' }), ['tt1']);
  assert.deepEqual(all({ format: 'tv' }), ['tt2']);
  assert.deepEqual(all({ format: 'anime' }), ['tt2']);
  assert.deepEqual(all({ format: 'youtube' }), ['yt:abcdefghijk']);
  assert.deepEqual(all({ marked: 'favorites' }), ['tt2']);
  assert.deepEqual(all({ marked: 'liked' }), ['tt1']);
});

test('Watched groups by tier, then waiting for a place, then skipped; empty groups left out', () => {
  const ranking = emptyRanking();
  ranking.tiers.S = ['tt1', 'tt2'];
  ranking.tiers.B = ['tt3'];
  ranking.pending.A = ['tt4'];
  ranking.skipped = ['tt6'];
  const library = ['tt1', 'tt2', 'tt3', 'tt4', 'tt5', 'tt6'].map((id) =>
    title(id, { watched: true }),
  );
  const ctx = ctxOf(view(library, ranking));
  const groups = watchedGroups(viewTitles(library, 'watched', none, ctx), ctx, ranking.skipped);
  assert.deepEqual(
    groups.map((g) => [g.label, ids(g.titles)]),
    [
      ['S · All-time', ['tt1', 'tt2']],
      ['B · Good', ['tt3']],
      ['Waiting for a place', ['tt4', 'tt5']],
      ['Skipped in the ranking', ['tt6']],
    ],
  );
  // A ranked item reads "#3 · S · 9/10"; one sorted but not placed names its tier.
  assert.equal(watchedLine(library[0], ctx), '#1 · S · 10/10');
  assert.equal(watchedLine(library[2], ctx), '#3 · B · 6/10');
  assert.equal(watchedLine(library[3], ctx), 'A · not placed yet');
});

const request = (id: string, extra: Partial<Acquisition> = {}): Acquisition => ({
  id,
  title: `Show ${id}`,
  kind: 'series',
  seasons: [1, 2],
  wanted: true,
  revision: 1,
  status: 'wanted',
  items: [],
  attempts: 0,
  updatedAt: '2026-12-07T12:00:00Z',
  ...extra,
});
const items = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ key: `e${i}`, itemId: `i${i}`, path: `/m/${i}` }));

test('On disk sorts every kept title into one group by its state', () => {
  const requests = Object.fromEntries(
    [
      request('tt1', { status: 'attention', note: 'Import failed.', items: items(3) }),
      request('tt2', { status: 'downloading', progress: 0.42, items: items(44) }),
      request('tt3', { status: 'ready', items: items(53) }),
      request('tt4', { status: 'ready', kind: 'film', seasons: [], items: items(1) }),
      request('tt5', { status: 'searching' }),
      // Not wanted and nothing on disk: the old box left it out too.
      request('tt6', { status: 'paused', wanted: false }),
      // Stopped keeping, files still there: still on disk.
      request('tt7', { status: 'ready', wanted: false, items: items(2) }),
    ].map((r) => [r.id, r]),
  );
  const library = [title('tt3', { type: 'TV Series' }), title('tt9', { download: true })];
  const byId = new Map(library.map((t) => [t.id, t]));
  const g = onDiskGroups(
    requests,
    library,
    (id) => byId.get(id),
    none,
    () => false,
  );
  assert.deepEqual(ids(g.attention), ['tt1']);
  // The row says its facts; the problem is said once, under the group's label.
  assert.equal(g.attention[0].sub, 'Seasons 1, 2 · 3 episodes on disk');
  assert.equal(attentionNote(g.attention), 'Import failed.');
  assert.deepEqual(
    g.states.map((s) => [s.label, ids(s.entries)]),
    [
      ['Wanted', ['tt9']],
      ['Searching', ['tt5']],
      ['Downloading', ['tt2']],
    ],
  );
  assert.equal(g.states[2].entries[0].sub, 'Seasons 1, 2 · 44 episodes on disk');
  assert.deepEqual(ids(g.ready), ['tt3', 'tt4', 'tt7']);
  assert.deepEqual(
    g.ready.map((e) => e.sub),
    ['53 episodes', 'Film', '2 episodes'],
  );
  // A request without a library title still gets a name and a type for the format select.
  assert.equal(g.ready[1].title.title, 'Show tt4');
  assert.deepEqual(g.wantedIds, ['tt1', 'tt2', 'tt3', 'tt4', 'tt5']);
  const films = onDiskGroups(
    requests,
    library,
    (id) => byId.get(id),
    { ...none, format: 'movie' },
    () => false,
  );
  assert.deepEqual(ids(films.ready), ['tt4']);
  assert.equal(films.states.length, 1); // tt9 is a Movie in the library
});

test('season lists read the way he would say them', () => {
  assert.equal(seasonList([4, 1, 2, 3]), '1–4');
  assert.equal(seasonList([1, 2]), '1, 2');
  assert.equal(seasonList([0, 1, 2, 3, 5]), 'Specials, 1–3, 5');
  assert.equal(requestSummary(request('tt1', { seasons: [] })), 'Choose seasons to begin');
  assert.equal(
    requestSummary(request('tt1', { seasons: [3], items: items(1) })),
    'Season 3 · 1 episode on disk',
  );
});

test('the line under the header counts titles, what is kept and the storage used', () => {
  const GiB = 1024 ** 3;
  const downloads = {
    requests: {
      tt1: request('tt1'),
      tt2: request('tt2', { wanted: false, items: items(1) }),
    },
    storage: {
      available: true,
      usedBytes: 580 * GiB,
      freeBytes: 420 * GiB,
      reservedBytes: 0,
      budgetBytes: 1000 * GiB,
      minimumFreeBytes: 0,
      paused: false,
    },
  } as Pick<AcquisitionView, 'requests' | 'storage'>;
  assert.equal(libraryLine(747, downloads), '747 titles · 1 kept on disk · 580 of 1,000 GiB used');
  assert.equal(libraryLine(1), '1 title');
  // The old page's liked count is back, between the titles and what is kept on disk.
  assert.equal(
    libraryLine(1747, downloads, 1212),
    '1,747 titles · 1,212 liked · 1 kept on disk · 580 of 1,000 GiB used',
  );
  assert.equal(libraryLine(3, undefined, 0), '3 titles · 0 liked');
});

test('service health says nothing when all is fine and names what is down', () => {
  assert.equal(serviceTrouble({ sonarr: { ok: true }, radarr: { ok: true } }), null);
  assert.deepEqual(serviceTrouble({ sonarr: { ok: false, note: 'fetch failed' } }), {
    label: 'Sonarr is not answering',
    say: 'Shows cannot be searched or imported until it is back. Films are not affected.',
  });
  assert.deepEqual(
    serviceTrouble({
      worker: { ok: false, note: 'The download worker has not reported recently.' },
    }),
    {
      label: 'The download worker is not ready',
      say: 'The download worker has not reported recently.',
    },
  );
  assert.equal(
    serviceTrouble({ sonarr: { ok: false }, radarr: { ok: false }, jellyfin: { ok: false } })
      ?.label,
    'Sonarr, Radarr and Jellyfin are not ready',
  );
});

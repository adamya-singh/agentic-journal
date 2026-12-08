// The Media page's title panel (src/components/media/hub/TitleRules.ts) and "How it is tuned"
// (TunedRules.ts), checked at the level of what he sees: for each kind of title, which actions
// the panel offers, what the primary action is and what it says, and which rows "How it is
// tuned" shows. The rules come from the old /media card, KeepOnDisk and the old Unwind page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { titleActions, type TitleFacts } from '../src/components/media/hub/TitleRules.ts';
import { fromWhatYouDo, leanings } from '../src/components/media/hub/TunedRules.ts';
import type { Acquisition } from '../src/components/media/hub/types.ts';
import type { ShowCard } from '../src/lib/media/unwind-view.ts';
import { emptyRanking } from '../src/lib/media/ranking.ts';
import type { MediaTitle, MediaView } from '../src/lib/media/types.ts';

const film = (id: string, extra: Partial<MediaTitle> = {}): MediaTitle => ({
  id,
  title: `Title ${id}`,
  url: `https://www.imdb.com/title/${id}/`,
  type: 'Movie',
  year: '2010',
  imdbRating: 8.8,
  collections: [],
  ...extra,
});
const show = (id: string, extra: Partial<ShowCard> = {}): ShowCard => ({
  id,
  kind: 'series',
  title: `Show ${id}`,
  state: 'watching',
  tags: [],
  score: 0.5,
  watched: 4,
  total: 39,
  wanted: false,
  ranked: false,
  next: { key: 'S3E1', label: 'S3 E1', resumeAt: 0, playable: false },
  ...extra,
});
const request = (id: string, extra: Partial<Acquisition> = {}): Acquisition => ({
  id,
  title: `Show ${id}`,
  kind: 'series',
  seasons: [1, 2, 3],
  wanted: true,
  revision: 1,
  status: 'ready',
  items: [],
  attempts: 0,
  updatedAt: '2026-12-07T00:00:00Z',
  ...extra,
});
const facts = (f: Partial<TitleFacts> & { id: string }): TitleFacts => ({
  where: 'library',
  saving: false,
  interested: false,
  ...f,
});
/** The action labels a panel shows, in the words on screen. */
function labels(f: TitleFacts) {
  const a = titleActions(f);
  return [
    a.play && a.play.label,
    a.keep && 'Keep on disk',
    a.findWay && 'Find a way to play it',
    a.markWatched && 'Mark watched',
    a.pause && 'Pause show',
    a.unpause && 'Pick it back up',
    a.notForMe && 'Not for me',
    a.interest && 'More like this',
    a.notInterested && 'Not interested',
    a.restore && 'Restore',
    a.remove && 'Remove',
    a.watched?.seen && 'I saw it',
    a.watchlist?.add && 'Watchlist',
    a.watching && 'Watching',
    a.favorite && 'Favorite',
    a.rank?.button,
    a.rank?.tiers && 'S A B C',
    a.onDisk && 'On disk',
    a.retry && 'Retry search',
    a.link?.label,
  ].filter(Boolean);
}

test('an IMDb pick offers Keep on disk first, then More like this, Not interested, I saw it and Watchlist', () => {
  const a = titleActions(
    facts({ id: 'tt1', title: film('tt1', { reason: 'Because you liked X' }), where: 'pick' }),
  );
  assert.equal(a.keep, true);
  assert.equal(a.play, undefined);
  assert.deepEqual(labels(facts({ id: 'tt1', title: film('tt1'), where: 'pick' })), [
    'Keep on disk',
    'More like this',
    'Not interested',
    'I saw it',
    'Watchlist',
    'Open on IMDb',
  ]);
  // Favorite and Watching are his library's own flags; picks never showed them.
  assert.equal(a.favorite, undefined);
  assert.equal(a.watching, undefined);
  assert.equal(a.facts, '2010 · Film · IMDb 8.8');
});

test('a watched, ranked library film shows its rank, offers Move, and no IMDb writes', () => {
  const t = film('tt2', { watched: true, yourRating: 9, favorite: true });
  const a = titleActions(
    facts({ id: 'tt2', title: t, rank: { id: 'tt2', tier: 'S', rank: 3, score: 9 } }),
  );
  assert.deepEqual(a.badges, ['#3 · S · 9/10', 'Watched']);
  assert.equal(a.rank?.button, 'Move');
  assert.equal(a.rank?.value, '#3 · S · 9/10');
  assert.equal(a.watched?.seen, false);
  assert.equal(a.watched?.value, 'Yes');
  assert.deepEqual(a.favorite, { on: true });
  // A watched title is not "watching".
  assert.equal(a.watching, undefined);
});

test('a watched film without a place says Rank; one sorted into a tier says it is not placed yet', () => {
  const t = film('tt3', { watched: true });
  assert.equal(titleActions(facts({ id: 'tt3', title: t })).rank?.button, 'Rank');
  const pending = titleActions(facts({ id: 'tt3', title: t, pendingTier: 'A' }));
  assert.equal(pending.rank?.value, 'A · not placed yet');
  assert.deepEqual(pending.badges, ['A · not placed yet', 'Watched']);
});

test('while an IMDb save is pending, the panel says so and holds back I saw it and Watchlist', () => {
  const a = titleActions(facts({ id: 'tt4', title: film('tt4'), saving: true }));
  assert.ok(a.badges.includes('Saving to IMDb…'));
  assert.equal(a.watched?.seen, false);
  assert.equal(a.watchlist?.add, false);
  // His own flags do not wait for IMDb.
  assert.ok(a.favorite);
});

test('a kept series with episodes on disk plays the next one, with the line under Play', () => {
  const a = titleActions(
    facts({
      id: 'tt5',
      title: film('tt5', { type: 'TV Series', download: true, watching: true }),
      show: show('tt5', { next: { key: 'S3E1', label: 'S3 E1', resumeAt: 0, playable: true } }),
      request: request('tt5', {
        items: Array.from({ length: 39 }, (_, i) => ({
          key: `S1E${i + 1}`,
          itemId: `${i}`,
          path: '',
        })),
      }),
    }),
  );
  assert.deepEqual(a.play, {
    href: '/media/unwind/watch?id=tt5&ep=S3E1',
    label: 'Play',
    line: 'Season 3 · Episode 1 · 39 episodes on disk',
  });
  assert.equal(a.keep, false);
  assert.equal(a.onDisk, true);
  assert.equal(a.seasons, true);
  assert.equal(a.retry, true);
  assert.equal(a.pause, true);
  assert.deepEqual(a.markWatched, { key: 'S3E1', label: 'S3 E1' });
  assert.deepEqual(a.watching, { on: true });
});

test('a resume point turns Play into Resume and says where', () => {
  const a = titleActions(
    facts({
      id: 'tt6',
      show: show('tt6', { next: { key: 'S1E2', label: 'S1 E2', resumeAt: 760, playable: true } }),
      where: 'none',
    }),
  );
  assert.equal(a.play?.label, 'Resume');
  assert.equal(a.play?.line, 'Season 1 · Episode 2 · Resume at 12:40');
});

test('files on disk play even when Unwind has no playable next episode', () => {
  const a = titleActions(
    facts({
      id: 'tt7',
      title: film('tt7', { download: true }),
      request: request('tt7', { kind: 'film', items: [{ key: 'film', itemId: 'x', path: '' }] }),
    }),
  );
  assert.equal(a.play?.href, '/media/unwind/watch?id=tt7&ep=film');
  assert.equal(a.play?.line, 'On disk');
  assert.equal(a.seasons, false);
});

test('an Unwind show that does not play here offers Keep on disk and a way to find it', () => {
  const a = titleActions(facts({ id: 'tt8', show: show('tt8', { state: 'deck' }), where: 'none' }));
  assert.equal(a.keep, true);
  assert.equal(a.findWay, '/media/unwind/watch?id=tt8&ep=S3E1');
  assert.equal(a.notForMe, true);
  assert.equal(a.pause, false);
  // Only Unwind knows it: no IMDb rows, but it still links to IMDb.
  assert.equal(a.watched, undefined);
  assert.equal(a.link?.label, 'Open on IMDb');
  assert.equal(a.facts, 'TV series · 39 episodes');
});

test('a paused show can be picked back up; a finished unranked one is sorted with S A B C', () => {
  assert.equal(
    titleActions(facts({ id: 'tt9', show: show('tt9', { state: 'paused' }), where: 'none' }))
      .unpause,
    true,
  );
  const done = titleActions(
    facts({
      id: 'tt10',
      show: show('tt10', { state: 'finished', next: undefined }),
      where: 'none',
    }),
  );
  assert.equal(done.rank?.tiers, true);
  assert.equal(done.rank?.button, undefined);
  assert.equal(done.markWatched, undefined);
  const ranked = titleActions(
    facts({ id: 'tt11', show: show('tt11', { state: 'finished', ranked: true }), where: 'none' }),
  );
  assert.deepEqual(ranked.rank, { value: 'In your ranking', button: 'Move', tiers: false });
});

test('a kept YouTube video offers Remove and YouTube, never IMDb writes or downloads', () => {
  const v: MediaTitle = {
    id: 'yt:abcdefghijk',
    title: 'A talk',
    url: 'https://www.youtube.com/watch?v=abcdefghijk',
    source: 'youtube',
    channel: 'Dwarkesh Patel',
    collections: [],
    watched: true,
  };
  assert.deepEqual(labels(facts({ id: v.id, title: v })), [
    'Remove',
    'Favorite',
    'Rank',
    'Open on YouTube',
  ]);
  assert.equal(titleActions(facts({ id: v.id, title: v })).facts, 'Dwarkesh Patel · YouTube');
});

test('a hidden pick offers only Restore and its link', () => {
  assert.deepEqual(labels(facts({ id: 'tt12', title: film('tt12'), where: 'dismissed' })), [
    'Restore',
    'Open on IMDb',
  ]);
});

test('an episode or an unresolved type is not offered to the download manager', () => {
  const ep = titleActions(facts({ id: 'tt13', title: film('tt13', { type: 'TV Episode' }) }));
  assert.equal(ep.keep, false);
  const marked = titleActions(
    facts({ id: 'tt14', title: film('tt14'), where: 'pick', interested: true }),
  );
  assert.ok(marked.badges.includes('Interested'));
});

test('How it is tuned: leanings come from the learned tags and creators, empty rows left out', () => {
  const rows = leanings({
    votes: 5,
    ups: 4,
    downs: 1,
    tags: [
      { tag: 'agents', up: 3, down: 0, w: 0.9 },
      { tag: 'evals', up: 1, down: 0, w: 0.4 },
      { tag: 'news', up: 0, down: 1, w: -0.3 },
      { tag: 'drama', up: 0, down: 2, w: -0.8 },
    ],
    rising: [{ key: 'c1', name: 'Dwarkesh Patel', net: 2 }],
    sinking: [],
    sources: [],
  });
  assert.deepEqual(rows, [
    { label: 'Leans toward', value: 'agents, evals' },
    { label: 'Holds back', value: 'drama, news' },
    { label: 'More from', value: 'Dwarkesh Patel' },
  ]);
});

test('How it is tuned: what he does, from his library, downloads and kept channels', () => {
  const data = {
    library: [
      film('tt1', { title: 'Succession', favorite: true, download: true }),
      film('tt2', { title: '3 Idiots', yourRating: 10 }),
      film('tt3', { title: 'Psych' }),
    ],
    picks: [],
    dismissed: [],
    ranking: emptyRanking(),
  } as unknown as MediaView;
  const rows = fromWhatYouDo(
    data,
    { requests: { tt9: request('tt9', { title: 'Code Geass' }), tt1: request('tt1') } },
    {
      channels: [
        { key: 'a', name: 'Fireship', kept: 71 } as never,
        { key: 'b', name: 'TBPN', kept: 262 } as never,
        { key: 'c', name: 'Noise', kept: 0 } as never,
      ],
    },
  );
  assert.deepEqual(rows, [
    { label: 'Channels kept', value: 'TBPN 262, Fireship 71' },
    { label: 'Queued to disk', value: 'Succession, Code Geass' },
    { label: 'Favorites', value: 'Succession' },
    { label: 'Rated 10', value: '3 Idiots' },
  ]);
  assert.deepEqual(fromWhatYouDo(undefined, undefined, undefined), []);
});

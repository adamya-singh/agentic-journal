// What the Media page says and shows, checked at the level he sees it: the compass sentence,
// the OpenClaw line of "How it is tuned", the poster a title gets, how an IMDb type reads, the
// storage note on On disk, the one note over "Needs attention", and the tab the page opens on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compassSentence, curatorLine } from '../src/components/media/hub/TunedRules.ts';
import { posterResolver, typeWords } from '../src/components/media/hub/posters.ts';
import {
  attentionNote,
  onDiskGroups,
  storageNotice,
} from '../src/components/media/hub/LibraryView.ts';
import { parseHubUrl } from '../src/components/media/hub/url.ts';
import { focusTitles, parseShortTerm } from '../src/lib/media/compass.ts';
import type { Acquisition } from '../src/components/media/hub/types.ts';
import type { MediaTitle } from '../src/lib/media/types.ts';
import type { ShowCard, UnwindView } from '../src/lib/media/unwind-view.ts';

const COMPASS = `---
kind: short-term
title: Fall push
start: 2026-10-14
end: 2026-12-22
---
# Fall push

## Period
Ten weeks, ending the day Fall 2026 finals end (Rutgers: last class Dec 10).

## Focus
1. **Convert the job pipeline into offers (Spring 2027 internships that accept a Jan 2027 grad) in AI/ML, inference, infra.** Done looks like: 2 final rounds by Dec 22.
2. **Make Agentic Journal + OpenClaw the proof of capability.** Done looks like: a public demo.
3. **Close out Fall 2026 cleanly and stay on track to graduate January 2027.** Done looks like: no missed deadline.
4. Sleep before midnight. Most nights.
5. **Read one paper a week — on inference.**

## Not now
- A new side project.
`;

test('the compass sentence says what the compass asks for: its Focus bets, in rank order', () => {
  const parsed = parseShortTerm(COMPASS);
  assert.deepEqual(parsed.focus, [
    'Convert the job pipeline into offers in AI/ML',
    'Make Agentic Journal + OpenClaw the proof of capability',
    'Close out Fall 2026 cleanly and stay on track to graduate January 2027',
    'Sleep before midnight',
    'Read one paper a week',
  ]);
  const view = {
    available: true,
    excerpt: 'Ten weeks, ending the day Fall 2026 finals end (Rutgers: last class Dec 10).',
    period: { start: '2026-10-14', end: '2026-12-22' },
    focus: parsed.focus,
  };
  assert.equal(
    compassSentence('short', view, 'fallback'),
    'Tuned to your short-term compass through Dec 22: Convert the job pipeline into offers in AI/ML, Make Agentic Journal + OpenClaw the proof of capability, Close out Fall 2026 cleanly and stay on track to graduate January 2027, Sleep before midnight.',
  );
  // The panel opens it with "Follows".
  assert.match(compassSentence('short', view, '', 'Follows'), /^Follows your short-term compass/);
  // No Focus bets: the opening words, never the bare period text cut mid-word.
  assert.equal(
    compassSentence('long', { available: true, excerpt: 'Become a great ML engineer.', focus: [] }, 'x'),
    'Tuned to your long-term compass: Become a great ML engineer.',
  );
  // A compass that cannot be read gives the fallback.
  assert.equal(compassSentence('short', { available: false, excerpt: '' }, 'Only what moves you.'), 'Only what moves you.');
  assert.deepEqual(focusTitles(undefined), []);
});

test('the OpenClaw row of "How it is tuned" is one line; the pass note is its hover title', () => {
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const line = curatorLine(
    {
      counts: { queue: { short: 371, long: 12, taste: 0 }, candidate: 40 },
      curator: {
        addedToday: 5,
        lastRun: { at, note: 'Judged 30 new items.\nDropped 4 that were off compass.' },
      },
    } as never,
    'short',
  );
  assert.equal(line.text, '371 waiting · last pass today');
  assert.ok(!line.text.includes('\n'));
  assert.match(line.title, /40 held in reserve · 5 added today · Judged 30 new items/);
});

const title = (id: string, extra: Partial<MediaTitle> = {}): MediaTitle => ({
  id,
  title: id,
  url: '',
  type: 'TVSeries',
  collections: [],
  ...extra,
});
const card = (id: string, poster?: string): ShowCard => ({
  id,
  kind: 'series',
  title: id,
  poster,
  state: 'deck',
  tags: [],
  score: 0.5,
  watched: 0,
  total: 0,
  wanted: false,
  ranked: false,
});

test('a title gets a poster from whichever store has one', () => {
  const unwind = {
    continuing: [card('tt6473344', 'seal.jpg')],
    deck: [card('tt1355642', 'fma.jpg'), card('tt0468569')],
    films: [],
    finished: [],
    tonight: {},
  } as unknown as UnwindView;
  const posterOf = posterResolver(
    {
      // SEAL Team has no poster in the library; The Dark Knight has one only there.
      library: [title('tt6473344'), title('tt0468569', { poster: 'tdk.jpg', type: 'Movie' })],
      picks: [title('tt5607616', { poster: 'rezero.jpg' })],
      dismissed: [],
    },
    unwind,
  );
  assert.equal(posterOf('tt6473344'), 'seal.jpg');
  assert.equal(posterOf('tt1355642'), 'fma.jpg');
  assert.equal(posterOf('tt0468569'), 'tdk.jpg');
  assert.equal(posterOf('tt5607616'), 'rezero.jpg');
  assert.equal(posterOf('tt0000001'), undefined);
  // A YouTube video's thumbnail stands in for its poster.
  const yt = posterResolver({
    library: [title('yt:abcdefghijk', { source: 'youtube', type: 'YouTube' })],
    picks: [],
    dismissed: [],
  });
  assert.equal(yt('yt:abcdefghijk'), 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg');
});

test('IMDb types read as words', () => {
  assert.equal(typeWords('TVSeries'), 'TV series');
  assert.equal(typeWords('TV Series'), 'TV series');
  assert.equal(typeWords('TVMiniSeries'), 'Mini series');
  assert.equal(typeWords('TV mini-series'), 'Mini series');
  assert.equal(typeWords('TVMovie'), 'TV film');
  assert.equal(typeWords('Movie'), 'Film');
  assert.equal(typeWords('feature'), 'Film');
  assert.equal(typeWords('TVEpisode'), 'Episode');
  assert.equal(typeWords('YouTube Short'), 'YouTube short');
  assert.equal(typeWords(undefined), '');
  assert.equal(typeWords('Hologram'), 'Hologram');
});

const request = (id: string, extra: Partial<Acquisition> = {}): Acquisition => ({
  id,
  title: `Show ${id}`,
  kind: 'series',
  seasons: [1, 2, 3, 4],
  wanted: true,
  revision: 1,
  status: 'attention',
  items: Array.from({ length: 39 }, (_, i) => ({ key: `S1E${i}`, itemId: `${i}`, path: '' })),
  attempts: 0,
  updatedAt: '2026-12-07T00:00:00Z',
  ...extra,
});

test('On disk: progress words stay quiet, only a real storage problem is amber', () => {
  assert.deepEqual(
    storageNotice({
      available: true,
      note: 'Fetching file information before starting the download.',
    }),
    { progress: 'Fetching file information before starting the download.' },
  );
  assert.deepEqual(
    storageNotice({
      available: true,
      note: 'Storage limit reached. Free space or move the library to a larger drive.',
    }),
    { problem: 'Storage limit reached. Free space or move the library to a larger drive.' },
  );
  assert.deepEqual(
    storageNotice({ available: false, note: 'Media drive unavailable. Check its mount.' }).problem,
    'Media drive unavailable. Check its mount.',
  );
  assert.deepEqual(storageNotice({ available: true }), {});
});

test('"Needs attention" says its note once; each row says its facts', () => {
  const note = 'The manager reported a download or import problem. Check its queue before retrying.';
  const requests = Object.fromEntries(
    ['tt1', 'tt2', 'tt3', 'tt4'].map((id) => [id, request(id, { note })]),
  );
  const g = onDiskGroups(
    requests,
    [],
    () => undefined,
    { query: '', format: 'all', marked: 'all' },
    () => false,
  );
  assert.equal(g.attention.length, 4);
  assert.deepEqual(
    g.attention.map((e) => e.sub),
    Array(4).fill('Seasons 1–4 · 39 episodes on disk'),
  );
  assert.equal(attentionNote(g.attention), note);
  // Different notes: the general one.
  const mixed = [
    { request: request('a', { note: 'No release found.' }) },
    { request: request('b', { note }) },
  ];
  assert.equal(attentionNote(mixed), note);
  assert.equal(attentionNote([{ request: request('c', { note: 'No release found.' }) }]), 'No release found.');
});

test('with no tab in the address, the page opens on the tab he used last', () => {
  assert.equal(parseHubUrl('', 'unwind').tab, 'unwind');
  assert.equal(parseHubUrl('', null).tab, 'pretrain');
  assert.equal(parseHubUrl('', 'nonsense').tab, 'pretrain');
  // A link that names a tab wins.
  assert.equal(parseHubUrl('?tab=library', 'unwind').tab, 'library');
});

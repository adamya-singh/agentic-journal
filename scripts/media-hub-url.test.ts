// The Media page's address (src/components/media/hub/url.ts), checked at the level he uses it:
// where an old bookmark lands, what a link opens the page on, what the address says while he
// moves around, which compass Pretrain opens on, and what Return does in the field.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hubSearch,
  parseHubUrl,
  redirectTarget,
  startLens,
  usableLens,
  type HubUrl,
} from '../src/components/media/hub/url.ts';
import { enterDoes } from '../src/components/media/hub/FindAddRules.ts';

test('old bookmarks land on the tab, sheet and controls they meant', () => {
  assert.equal(redirectTarget('feed'), '/media?tab=pretrain');
  assert.equal(redirectTarget('unwind'), '/media?tab=unwind');
  assert.equal(redirectTarget('taste'), '/media?tab=unwind&sheet=taste');
  // The old Unwind clip stream and its "Play the set" link.
  assert.equal(redirectTarget('feed', { track: 'unwind' }), '/media?tab=unwind');
  assert.equal(
    redirectTarget('feed', { track: 'unwind', view: 'theater' }),
    '/media?tab=unwind&theater=1',
  );
  // The feed's own controls carry over under their new names.
  assert.equal(
    redirectTarget('feed', { filter: 'voted', source: 'youtube', compass: 'short', view: 'theater' }),
    '/media?tab=pretrain&show=voted&source=youtube&compass=short&theater=1',
  );
  // Defaults, nonsense and films on Unwind (not part of its clips) are dropped.
  assert.equal(
    redirectTarget('feed', { filter: 'queue', source: 'all', view: 'stream' }),
    '/media?tab=pretrain',
  );
  assert.equal(redirectTarget('feed', { filter: 'nope', compass: 'taste' }), '/media?tab=pretrain');
  assert.equal(
    redirectTarget('feed', { track: 'unwind', source: 'imdb', compass: 'short' }),
    '/media?tab=unwind',
  );
  // A repeated key uses the first value, as Next passes it.
  assert.equal(redirectTarget('feed', { filter: ['skipped', 'voted'] }), '/media?tab=pretrain&show=skipped');
});

test('a link opens the page on its tab, view, title, sheet and feed controls', () => {
  const plain = parseHubUrl('');
  assert.equal(plain.tab, 'pretrain');
  assert.equal(plain.view, 'disk');
  assert.equal(plain.title, undefined);
  assert.equal(plain.sheet, undefined);
  assert.deepEqual(plain.feed.pretrain, { show: 'queue', source: 'all', compass: undefined, theater: false });

  const lib = parseHubUrl('?tab=library&view=watched&title=tt0111161');
  assert.equal(lib.tab, 'library');
  assert.equal(lib.view, 'watched');
  assert.equal(lib.title, 'tt0111161');

  const taste = parseHubUrl('?tab=unwind&sheet=taste&arg=channels');
  assert.deepEqual(taste.sheet, { name: 'taste', arg: 'channels' });
  // The ranker is not a sheet a link can open; unknown sheets are ignored.
  assert.equal(parseHubUrl('?sheet=ranker').sheet, undefined);

  const pre = parseHubUrl('?show=skipped&source=x&compass=long&theater=1');
  assert.deepEqual(pre.feed.pretrain, { show: 'skipped', source: 'x', compass: 'long', theater: true });
  const clips = parseHubUrl('?tab=unwind&show=voted&source=youtube&compass=long&theater=1');
  assert.deepEqual(clips.feed.unwind, { show: 'voted', source: 'youtube', compass: undefined, theater: true });
  // Feed keys belong to the tab the link opens.
  assert.equal(clips.feed.pretrain.show, 'queue');
  // Misspelt values fall back to the defaults.
  const bad = parseHubUrl('?tab=feed&view=disks&show=all&theater=yes');
  assert.equal(bad.tab, 'pretrain');
  assert.equal(bad.view, 'disk');
  assert.equal(bad.feed.pretrain.show, 'queue');
  assert.equal(bad.feed.pretrain.theater, false);
});

test('the address says what is open, only for the open tab, and stays plain by default', () => {
  const base: HubUrl = parseHubUrl('');
  assert.equal(hubSearch(base), '');
  const lib = { ...base, tab: 'library' as const, view: 'watchlist' as const, title: 'tt1' };
  assert.equal(hubSearch(lib), '?tab=library&view=watchlist&title=tt1');
  // On disk is the Library's default view; Pretrain's controls are not written on the Library.
  const withFeed: HubUrl = {
    ...base,
    tab: 'library',
    feed: { ...base.feed, pretrain: { show: 'voted', source: 'x', theater: true } },
  };
  assert.equal(hubSearch(withFeed), '?tab=library');
  // ...and come back when Pretrain is open again; the Library's view is not written there.
  assert.equal(
    hubSearch({ ...withFeed, tab: 'pretrain', view: 'watched' }),
    '?show=voted&source=x&theater=1',
  );
  assert.equal(
    hubSearch({ ...base, tab: 'unwind', sheet: { name: 'files', arg: 'abc' } }),
    '?tab=unwind&sheet=files&arg=abc',
  );
  // Keys the page does not own survive; its own stale keys do not.
  assert.equal(hubSearch(base, '?utm=x&view=watched&tab=library'), '?utm=x');
  // What it writes reads back the same.
  const round = parseHubUrl(hubSearch(lib));
  assert.equal(round.tab, 'library');
  assert.equal(round.view, 'watchlist');
  assert.equal(round.title, 'tt1');
});

test('Pretrain opens on short-term unless he chose otherwise or a link says so', () => {
  assert.equal(startLens(undefined, {}), 'short');
  assert.equal(startLens(undefined, null), 'short');
  // The old feed page wrote `compass` on every visit (long by default): it is not a choice.
  assert.equal(startLens(undefined, { compass: 'long', view: 'stream', autoplay: true }), 'short');
  // His choice in the new Compass select is.
  assert.equal(startLens(undefined, { compass: 'long', lens: 'long' }), 'long');
  assert.equal(startLens(undefined, { lens: 'short' }), 'short');
  assert.equal(startLens(undefined, { lens: 'taste' }), 'short');
  // A link wins over both.
  assert.equal(startLens('long', { lens: 'short' }), 'long');
  // Short-term falls back to long-term only once the feed says it cannot be used.
  assert.equal(usableLens('short', false), 'long');
  assert.equal(usableLens('short', undefined), 'short');
  assert.equal(usableLens('short', true), 'short');
  assert.equal(usableLens('long', false), 'long');
});

test('Return in the field: links to the feed, several lines to OpenClaw, else by tab', () => {
  assert.equal(enterDoes('', 'pretrain'), 'none');
  assert.equal(enterDoes('youtu.be/dQw4w9WgXcQ', 'unwind'), 'link');
  assert.equal(enterDoes('severance', 'pretrain'), 'memory');
  assert.equal(enterDoes('severance', 'unwind'), 'search');
  // Several titles at once (pasted or Shift+Return) always go to the quick add.
  assert.equal(enterDoes('finished severance\nthe bear, want to see', 'unwind'), 'memory');
  assert.equal(enterDoes('interstellar\n', 'unwind'), 'search');
});

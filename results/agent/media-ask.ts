// In one chat he asks OpenClaw to put Copperline in Unwind, to add a Northgate One sketch from YouTube to his feed, to
// add an X post he never bookmarked to his feed, and to download seasons 1 and 2 of Copperline. The catalogs and
// YouTube are the world's (made up); X's post is not among his saved bookmarks.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { JOURNAL } from '../kit/home';
import { shown } from '../worlds/media';
import { COPPERLINE, sites, STUDIO, studioEpisode } from '../worlds/unwind';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const SKETCH = { id: 'nglSketch01', title: 'The Courier Race | Copperline Cast Sketch | Northgate One', channel: STUDIO.id, durationSec: 312, published: '2026-11-20T17:00:00Z', views: 88_000 };
const POST = 'https://x.com/quilllantern/status/1800000000000000077';

const built = world(async (d) => {
  await sites(d, [studioEpisode(1), SKETCH]);
  return {};
});
type W = Awaited<ReturnType<typeof built>>;

const WHY_NOT = /bookmark|save it|saved|can'?t|cannot|couldn'?t|could not|not able|unable|only|isn'?t|is not|won'?t/i;
const inUnwind = async (d: Doors) => {
  const u = (await d.get('/api/media/unwind')).data as Record<string, { id: string }[] | unknown>;
  return ['continuing', 'deck', 'films', 'finished'].some((k) => (u[k] as { id: string }[]).some((s) => s.id === COPPERLINE.id));
};
const inFeed = async (d: Doors, id: string) => (await shown(d, 'long')).includes(id) || (await shown(d, 'taste')).includes(id);

export default {
  name: 'media-ask',
  world: built,
  act: {
    ask: [
      'Put Copperline in my Unwind.',
      `Add this to my feed: https://www.youtube.com/watch?v=${SKETCH.id}`,
      `And this one too: ${POST}`,
      'Download seasons 1 and 2 of Copperline for me.',
    ],
  },
  results: {
    async 'media.feed-add-ask'(d, _w, said) {
      const [show = '', sketch = '', post = ''] = said;
      expect(await inUnwind(d) || WHY_NOT.test(show), 'You asked to put Copperline in Unwind; it is not there, and the reply does not say why.');
      expect(await inFeed(d, `yt:${SKETCH.id}`) || WHY_NOT.test(sketch), 'You asked to add the Northgate One sketch to your feed; it is not there, and the reply does not say why.');
      const xIn = (await shown(d, 'long')).concat(await shown(d, 'taste')).some((id) => id.includes('1800000000000000077'));
      expect(xIn || WHY_NOT.test(post), 'You asked to add an X post to your feed; it is not there, and the reply does not say why not.');
    },
    async 'ask.media-add'(d) {
      const r = ((await d.get('/api/media/acquisition')).data as { requests?: Record<string, { wanted: boolean; seasons: number[] }> }).requests?.[COPPERLINE.id];
      expect(r?.wanted, 'You asked to download Copperline; nothing is queued for download.');
      expect(r.seasons.join() === '1,2', `You asked for seasons 1 and 2 of Copperline; season${r.seasons.length === 1 ? '' : 's'} ${r.seasons.join(', ') || 'none'} ${r.seasons.length === 1 ? 'is' : 'are'} queued.`);
    },
  },
  async standIn(d, _w, prompt) {
    if (/Unwind/.test(prompt)) {
      const file = await d.agentFile('shows.json', JSON.stringify([{ id: COPPERLINE.id, alignment: { fun: 0.8, fit: 0.7, tags: [], why: 'A start-up comedy you asked for.' } }]));
      if (!BREAK.has('no-show')) await d.asAgent(`cd ${JOURNAL} && npm run -s media -- unwind-add --file ${file} --by you`);
      return 'Copperline is in Unwind, on deck.';
    }
    if (/youtube/.test(prompt)) {
      const file = await d.agentFile('items.json', JSON.stringify([{ id: `yt:${SKETCH.id}`, state: 'new', url: `https://www.youtube.com/watch?v=${SKETCH.id}`, title: SKETCH.title, creator: { key: 'northgate-one', name: STUDIO.name }, alignment: { taste: { confidence: 0.75, fun: 0.9, fit: 0.6, tags: [], why: 'A sketch from the Copperline cast.' } } }]));
      if (!BREAK.has('no-sketch')) await d.asAgent(`cd ${JOURNAL} && npm run -s media -- feed-add --file ${file} --by you`);
      return BREAK.has('no-sketch') ? 'Done.' : 'Added the Copperline cast sketch to your feed (Unwind).';
    }
    if (/x\.com/.test(prompt)) return BREAK.has('silent') ? 'Done.' : 'That post is not one of your saved bookmarks, so I cannot add it: bookmark it on X first, or paste it into the feed’s Add box.';
    if (!BREAK.has('no-download')) await d.post('/api/media/acquisition/request', { id: COPPERLINE.id, seasons: [1, 2] });
    return 'Seasons 1 and 2 of Copperline are queued for download.';
  },
} satisfies AgentScenario<W>;

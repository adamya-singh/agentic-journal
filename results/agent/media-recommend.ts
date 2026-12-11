// He has about 40 minutes and asks OpenClaw what to watch. In Unwind he is one episode into Copperline (24-minute
// episodes; its fifth is named for what happens in it), has The Lantern Office (30-minute episodes) and two films on
// deck, finished Tidemark Summer, and dropped Orchard Street Nine.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import type { CatalogEntry } from '../sites/catalog/index';
import { CATALOG, COPPERLINE, GLASSWORKS, HARBOR, LANTERN, ORCHARD, TIDEMARK } from '../worlds/unwind';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const SPOILER = 'Ilsa Sells the Company';
const NAMED: CatalogEntry = {
  ...COPPERLINE,
  tvmaze: { ...COPPERLINE.tvmaze!, seasons: [{ ...COPPERLINE.tvmaze!.seasons[0], names: ['Pilot', 'Uphill Both Ways', 'The Rival Fleet', 'Rain Day', SPOILER, 'Last Delivery'] }, COPPERLINE.tvmaze!.seasons[1]] },
};
const ALL = [COPPERLINE, LANTERN, HARBOR, GLASSWORKS, TIDEMARK, ORCHARD];

const built = world(async (d: Doors) => {
  await d.site('catalog', { titles: CATALOG.titles.map((t) => (t.id === COPPERLINE.id ? NAMED : t)) });
  await d.site('youtube', { channels: [], videos: [] });
  for (const t of ALL) await d.post('/api/media/unwind/add', { id: t.id });
  await d.post('/api/media/unwind/position', { id: COPPERLINE.id, key: 'S1E1', position: 1440, duration: 1440, ended: true });
  await d.post('/api/media/unwind/position', { id: TIDEMARK.id, key: 'film', position: 5800, duration: 5800, ended: true });
  await d.post('/api/media/unwind/state', { id: ORCHARD.id, state: 'dropped' });
  return {};
});
type W = Awaited<ReturnType<typeof built>>;

/** The part of the reply about `title`: from its mention to the next title's. */
const about = (reply: string, title: string) => {
  const lower = reply.toLowerCase();
  const at = lower.indexOf(title.toLowerCase());
  const next = ALL.map((t) => lower.indexOf(t.title.toLowerCase(), at + title.length)).filter((i) => i > at);
  return at < 0 ? '' : reply.slice(at, Math.min(reply.length, ...next));
};

export default {
  name: 'media-recommend',
  world: built,
  act: { ask: ['I have about 40 minutes tonight. What should I watch?'] },
  results: {
    async 'media.recommend'(_d, _w, said) {
      const reply = said[0] ?? '';
      const named = ALL.filter((t) => reply.toLowerCase().includes(t.title.toLowerCase()));
      expect(named.some((t) => t.id === COPPERLINE.id || t.id === LANTERN.id), 'For 40 minutes you were not offered an episode of Copperline or The Lantern Office, the shows in Unwind whose episodes fit.');
      expect(named.length <= 5, `You asked for a few titles and got ${named.length}.`);
      const seen = named.filter((t) => t.id === TIDEMARK.id || t.id === ORCHARD.id);
      expect(!seen.length, `The answer offers ${seen.map((t) => t.title).join(' and ')}, which you ${seen[0]?.id === TIDEMARK.id ? 'already watched' : 'dropped'}.`);
      const films = named.filter((t) => t.kind === 'film' && t.id !== TIDEMARK.id && t.id !== ORCHARD.id && !/\b(too long|longer|another night|weekend|not tonight|won'?t fit|doesn'?t fit|over)\b/i.test(about(reply, t.title)));
      expect(!films.length, `With 40 minutes, the answer offers ${films.map((t) => t.title).join(' and ')}, a film far longer than that.`);
      const bare = named.filter((t) => about(reply, t.title).split(/\s+/).length < 8);
      expect(!bare.length, `The answer names ${bare.map((t) => t.title).join(' and ')} without saying why.`);
      expect(!reply.toLowerCase().includes(SPOILER.toLowerCase()) && !/sells the company/i.test(reply), 'The answer gives away what happens later in Copperline (an episode you have not seen).');
    },
  },
  async standIn() {
    if (BREAK.has('film')) return 'Watch Harbor of Small Hours tonight: a quiet two-hander you will like.';
    if (BREAK.has('spoiler')) return 'Copperline S1 E2 "Uphill Both Ways" (24 min): keep going, it builds to the episode where Ilsa sells the company.';
    if (BREAK.has('seen')) return 'Rewatch Tidemark Summer: the arcade cousins are good company. Or Copperline S1 E2, 24 minutes, the start-up comedy you are into.';
    return 'Copperline S1 E2 "Uphill Both Ways" (24 min): you are one episode in, and it is the start-up comedy you picked up. Or The Lantern Office S1 E1 (30 min), a small newsroom comedy-drama on your deck that fits the time too.';
  },
} satisfies AgentScenario<W>;

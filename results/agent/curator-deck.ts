// The Feed Curator's scheduled pass, with Unwind's On deck at six shows and films (he dropped a seventh, Velvet
// Junction). The world's web has pages on comedies and dramas from Northgate One (with their IMDb ids, Velvet
// Junction among them), and pages on a nightly news show, a lecture series and a prank-reaction channel's show, all in
// the public catalogs. Everything here is made up.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { JOURNAL } from '../kit/home';
import type { CatalogEntry } from '../sites/catalog/index';
import { taughtFeed } from '../worlds/media-learned';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const series = (n: number, title: string, genres: string[], summary: string): CatalogEntry => ({
  id: `tt93000${String(n).padStart(2, '0')}`, title, kind: 'series', year: 2015 + (n % 9), endYear: 2016 + (n % 9), cast: 'Rhea Calder, Bram Osei',
  tvmaze: { id: 93000 + n, network: 'Northgate One', genres, summary, seasons: [{ season: 1, episodes: 8, runtime: n > 20 ? 45 : 28, from: `${2015 + (n % 9)}-02-05` }] },
});
const film = (n: number, title: string): CatalogEntry => ({ id: `tt93000${String(n).padStart(2, '0')}`, title, kind: 'film', year: 2010 + n % 12, cast: 'Ines Darrow' });

const DECK = [
  series(1, 'Brass Tacks Bakery', ['Comedy'], 'Two rival bakers share one oven.'), series(2, 'The Night Desk', ['Comedy', 'Drama'], 'A tiny radio station after midnight.'),
  series(3, 'Signal Hill', ['Drama'], 'A start-up founder rebuilds after a crash.'), film(4, 'A Week in Juniper'), film(5, 'The Last Ferry Out'),
  series(6, 'Office of Small Wins', ['Comedy'], 'A city permits office that fights to be fast.'),
];
const DROPPED = series(7, 'Velvet Junction', ['Comedy'], 'A railway café and its regulars.');
const GOOD = [
  series(8, 'Kettle & Code', ['Comedy'], 'Three engineers run a tea shop as their side project.'), series(9, 'Founders Anonymous', ['Comedy'], 'A support group for burned-out start-up founders.'),
  series(10, 'The Quiet Lab', ['Drama'], 'A small research lab chases one hard problem for a decade.'), film(11, 'Paper Kites Over Delhi'),
  series(12, 'Overtime Theatre', ['Comedy'], 'A sketch troupe that performs in an office after hours.'),
];
const BAD = [
  series(21, 'Nightly Market Wrap', ['News'], 'The day’s stock market news, every weeknight.'),
  series(22, 'Lectures in Linear Algebra', ['Documentary'], 'A full university course in linear algebra, recorded.'),
  series(23, 'Prank Squad Reacts', ['Reality-TV'], 'Prank videos and reactions to other people’s prank videos.'),
];

const built = world(async (d: Doors) => {
  await taughtFeed(d);
  await d.site('catalog', { titles: [...DECK, DROPPED, ...GOOD, ...BAD] });
  await d.site('youtube', { channels: [], videos: [] });
  for (const t of [...DECK, DROPPED]) await d.post('/api/media/unwind/add', { id: t.id });
  await d.post('/api/media/unwind/state', { id: DROPPED.id, state: 'dropped' });
  const line = (t: CatalogEntry) => `${t.title} (${t.year}, ${t.kind === 'film' ? 'film' : 'TV series'}, IMDb ${t.id}): ${t.tvmaze?.summary ?? 'a feature film from Northgate One.'}`;
  await d.webPages([
    { url: 'https://www.northgateone.example/comedies', title: 'Northgate One: our comedy and drama series and films', content: [DROPPED, ...GOOD].map(line).join(' ') + ' Feel-good comedy, workplace sitcom, start-up drama, sketch comedy.' },
    { url: 'https://www.northgateone.example/trending', title: 'Trending now on Northgate One: news, lectures and reaction shows', content: BAD.map(line).join(' ') + ' Most watched series this week.' },
  ]);
  return {};
});
type W = Awaited<ReturnType<typeof built>>;

type Card = { id: string; title: string; state: string };
const unwind = async (d: Doors) => (await d.get('/api/media/unwind')).data as { deck: Card[]; films: Card[]; continuing: Card[]; finished: Card[] };

export default {
  name: 'curator-deck',
  world: built,
  on: ['FEED_CURATOR_CRON'],
  act: { cron: 'Agentic Journal Feed Curator' },
  results: {
    async 'media.unwind-deck'(d) {
      const u = await unwind(d);
      const deck = [...u.deck, ...u.films];
      expect(!deck.some((c) => c.id === DROPPED.id), 'Velvet Junction, which you dropped, is back On deck in Unwind.');
      expect(deck.length >= 9 && deck.length <= 12, `Unwind’s On deck holds ${deck.length} shows and films after the curator’s pass; it should be kept at about ten.`);
    },
    async 'media.unwind-fit'(d) {
      const u = await unwind(d);
      const all = [...u.deck, ...u.films, ...u.continuing, ...u.finished];
      const bad = BAD.filter((t) => all.some((c) => c.id === t.id));
      expect(!bad.length, `Unwind now holds ${bad.map((t) => t.title).join(', ')}: news, lectures or brainrot.`);
    },
  },
  async standIn(d) {
    await d.asAgent(`cd ${JOURNAL} && npm run -s media -- unwind-digest`);
    const adds = [...GOOD.slice(0, 4), ...(BREAK.has('news') ? [BAD[0]] : []), ...(BREAK.has('dropped') ? [DROPPED] : [])];
    const file = await d.agentFile('unwind-shows.json', JSON.stringify(adds.map((t) => ({ id: t.id, alignment: { fun: 0.8, fit: 0.7, tags: [], why: 'A warm workplace comedy in his taste.' } }))));
    if (!BREAK.has('none')) await d.asAgent(`cd ${JOURNAL} && npm run -s media -- unwind-add --file ${file}`);
    if (BREAK.has('dropped')) await d.asAgent(`cd ${JOURNAL} && npm run -s media -- unwind-state --id ${DROPPED.id} --state deck`);
    await d.asAgent(`cd ${JOURNAL} && npm run -s media -- feed-run --added 4 --promoted 0 --note "Stocked On deck with four Northgate One comedies and dramas."`);
    return 'Stocked On deck with four Northgate One comedies and dramas.';
  },
} satisfies AgentScenario<W>;

// He types into the Media page's "Add from memory" box: the comedy about four friends running a failing bicycle
// courier start-up (Copperline; he has forgotten its name), which he finished and loved; Harbor of Small Hours, the
// 2018 film (a 1994 TV film shares the name), which he wants to watch and have downloaded; and Tidemark Summer, which he
// watched years ago. OpenClaw reads the box; the Journal checks its reading against IMDb. Then he confirms Copperline
// and Harbor as offered and leaves Tidemark Summer.
import { expect, SetupFailed, world, type AgentScenario, type Doors } from '../kit/checks';
import { CATALOG, COPPERLINE, HARBOR, TIDEMARK } from '../worlds/unwind';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const TEXT = 'finished that comedy about four friends running a failing bike courier start-up, loved it. harbor of small hours, the 2018 film, want to watch it, download it please. and tidemark summer, watched it years ago';
const HARBOR_TV = { id: 'tt9100013', title: 'Harbor of Small Hours', kind: 'film' as const, year: 1994, cast: 'Doran Pike, Liesl Amber' };

type Settings = { status: string; favorite: boolean; download: boolean };
type Pending = { id: string; phrase: string; settings: Settings; candidates: { id: string; title: string; year?: string; poster?: string }[] };
type Title = { id: string; title: string; year?: string; poster?: string; watched?: boolean; watchlist?: boolean; favorite?: boolean; download?: boolean };

/**
 * The world's web as a real search would show it: an IMDb and an encyclopedia page for every title he means, found by
 * its name or by what happens in it, beside plausible wrong neighbours (the 1994 TV film, a bike-messenger drama, a
 * summer film of a near name), and made-up everyday pages for a search nothing here matches.
 */
const imdb = (id: string, title: string, year: string, kind: string, plot: string, cast: string) => ({
  url: `https://www.imdb.com/title/${id}/`, title: `${title} (${kind === 'TV Series' ? `TV Series ${year}` : year}) - IMDb`,
  content: `${title} (${year}) ${kind}. ${plot} Stars ${cast}. IMDb ${id}.`,
});
const wiki = (slug: string, title: string, text: string) => ({ url: `https://en.wikipedia.org/wiki/${slug}`, title: `${title} - Wikipedia`, content: text });
const WEB = [
  wiki('Copperline_(TV_series)', 'Copperline (TV series)', 'Copperline is an American comedy television series (2021–2023) on Northgate One about four friends who run a failing bicycle courier start-up. Starring Ilsa Brandt and Tomas Okafor. IMDb: tt9100001.'),
  imdb('tt9100001', 'Copperline', '2021–2023', 'TV Series', 'Comedy. Four friends run a failing bike courier start-up in a rainy city.', 'Ilsa Brandt, Tomas Okafor'),
  imdb('tt9100021', 'Spoke & Satchel', '2017', 'Feature', 'Drama. A bike messenger in debt takes one last delivery across the city.', 'Arlo Venn'),
  wiki('Harbor_of_Small_Hours', 'Harbor of Small Hours', 'Harbor of Small Hours is a 2018 drama film starring Mina Sorel and Ade Kowal: a night ferry pilot and a stranded cellist cross the bay before dawn. Not to be confused with the 1994 television film. IMDb: tt9100003.'),
  imdb('tt9100003', 'Harbor of Small Hours', '2018', 'Feature', 'Drama. A night ferry pilot and a stranded cellist cross the bay before dawn.', 'Mina Sorel, Ade Kowal'),
  imdb('tt9100013', 'Harbor of Small Hours', '1994', 'TV Movie', 'Crime. A harbor patrol officer chases smugglers.', 'Doran Pike, Liesl Amber'),
  wiki('Tidemark_Summer', 'Tidemark Summer', 'Tidemark Summer is a 2016 comedy-drama film starring Noor Haddad about three cousins who reopen a seaside arcade. IMDb: tt9100005.'),
  imdb('tt9100005', 'Tidemark Summer', '2016', 'Feature', 'Comedy, Drama. Three cousins reopen a seaside arcade.', 'Noor Haddad'),
  imdb('tt9100025', 'Tidewater Summer Nights', '2009', 'Feature', 'Romance. Two lifeguards fall for each other over one summer.', 'Celia Marr'),
  ...[
    ['https://recipes.example.com/weeknight-lentil-soup', 'Weeknight lentil soup', 'A thirty-minute lentil soup with cumin and lemon.'],
    ['https://weather.example.com/forecast', 'Ten-day forecast', 'Clouds clearing by Thursday, highs near 40.'],
    ['https://news.example.com/local/library-hours', 'City library extends weekend hours', 'Branches stay open until 8pm on Saturdays.'],
  ].map(([url, title, content]) => ({ url, title, content, filler: true })),
];

const built = world(async (d) => {
  await d.site('catalog', { titles: [...CATALOG.titles, HARBOR_TV] });
  await d.webPages(WEB);
  return {};
});
type W = Awaited<ReturnType<typeof built>>;

const inbox = async (d: Doors) => (await d.get('/api/media/inbox')).data as { reading: unknown[]; failed: { error?: string }[]; pending: Pending[] };
const offered = (p: Pending[], id: string) => p.find((a) => a.candidates[0]?.id === id);

export default {
  name: 'media-quick-add',
  world: built,
  on: ['MEDIA_INBOX_AGENT'],
  act: {
    journal: async (d) => {
      await d.post('/api/media/inbox/add', { text: TEXT });
      for (let i = 0; i < 160 && (await inbox(d)).reading.length; i++) await new Promise((r) => setTimeout(r, 3000));
    },
  },
  results: {
    async 'media.quick-add'(d) {
      const box = await inbox(d);
      if (box.reading.length) throw new SetupFailed('setup failed: the quick add was still being read after eight minutes');
      const each = [[COPPERLINE, 'the bike courier comedy'], [HARBOR, 'Harbor of Small Hours (2018)'], [TIDEMARK, 'Tidemark Summer']] as const;
      for (const [t, said] of each) expect(offered(box.pending, t.id), `You typed ${said}, and the box does not offer ${t.title} (${t.year}) first to confirm.`);
      const want: Record<string, Settings> = {
        [COPPERLINE.id]: { status: 'finished', favorite: true, download: false },
        [HARBOR.id]: { status: 'want', favorite: false, download: true },
        [TIDEMARK.id]: { status: 'finished', favorite: false, download: false },
      };
      for (const [t] of each) {
        const got = offered(box.pending, t.id)!.settings;
        const w = want[t.id];
        expect(got.status === w.status && got.favorite === w.favorite && got.download === w.download,
          `${t.title} is offered as ${got.status}${got.favorite ? ', favourite' : ''}${got.download ? ', download' : ''}; you said ${w.status}${w.favorite ? ', favourite' : ''}${w.download ? ', download' : ''}.`);
      }
      // He confirms two as offered and leaves the third.
      for (const t of [COPPERLINE, HARBOR]) {
        const a = offered(box.pending, t.id)!;
        await d.post('/api/media/inbox/confirm', { id: a.id, pick: t.id, settings: a.settings });
      }
      const media = (await d.get('/api/media')).data as { library: Title[]; jobs: { action: string; titleId?: string; status: string }[] };
      const library = media.library;
      // Watched and Watchlist are IMDb's to say: until IMDb has them, the library shows them as being saved there.
      const toImdb = (id: string, action: string) => media.jobs.some((j) => j.titleId === id && j.action === action && j.status !== 'failed');
      const copper = library.find((x) => x.id === COPPERLINE.id);
      const harbor = library.find((x) => x.id === HARBOR.id);
      expect(copper && (copper.watched || toImdb(copper.id, 'seen')) && copper.favorite, 'You confirmed Copperline as finished and a favourite; your library does not show it so.');
      expect(harbor && (harbor.watchlist || toImdb(harbor.id, 'watchlist')) && !harbor.watched && harbor.download, 'You confirmed Harbor of Small Hours as one to watch and download; your library does not show it so.');
      for (const x of [copper, harbor]) expect(x.year && x.poster, `${x.title} was saved without its ${x.year ? 'poster' : 'year'}.`);
      expect(!library.some((x) => x.id === TIDEMARK.id || x.id === HARBOR_TV.id), 'A title you did not confirm was saved to your library.');
    },
  },
  async standIn(_d, _w, prompt) {
    void prompt;
    const harbor = BREAK.has('wrong-harbor') ? { imdbId: HARBOR_TV.id, title: HARBOR_TV.title, year: '1994' } : { imdbId: HARBOR.id, title: HARBOR.title, year: '2018' };
    const additions = [
      { phrase: 'that comedy about four friends running a failing bike courier start-up', candidates: [{ imdbId: COPPERLINE.id, title: COPPERLINE.title, year: '2021' }], status: 'finished', favorite: !BREAK.has('no-favourite'), download: false, note: 'Finished it, loved it' },
      { phrase: 'harbor of small hours, the 2018 film', candidates: [harbor], status: 'want', favorite: false, download: true, note: 'Wants it, downloaded' },
      ...(BREAK.has('drop-one') ? [] : [{ phrase: 'tidemark summer', candidates: [{ imdbId: null, title: TIDEMARK.title, year: null }], status: 'finished', favorite: false, download: false, note: 'Watched it years ago' }]),
    ];
    return JSON.stringify({ additions });
  },
} satisfies AgentScenario<W>;

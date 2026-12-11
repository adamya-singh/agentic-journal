import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { adds, GLASSWORKS, HARBOR, ORCHARD, sites, TIDEMARK } from '../worlds/unwind';

// He has ranked three films in his A tier: The Glassworks Reunion, then Tidemark Summer, then Orchard Street Nine.
// He finishes Harbor of Small Hours, opens the ranker on the Library tab and puts it in A; the ranker asks which was
// better, and he says Harbor beats Tidemark Summer but not The Glassworks Reunion. Harbor lands second in A.
// Another night, he puts a film in B, where nothing is yet: it lands there with no duel.

const FILMS = [GLASSWORKS, TIDEMARK, ORCHARD];
type Media = { ranking: { tiers: Record<string, string[]>; pending: Record<string, string[]> } };
const tiers = async (d: Doors) => ((await d.get('/api/media')).data as Media).ranking;
const finishes = (d: Doors, id: string) => d.post('/api/media/unwind/position', { id, key: 'film', position: 6000, duration: 6000, ended: true });
const name = (id: string) => [GLASSWORKS, TIDEMARK, ORCHARD, HARBOR].find((t) => t.id === id)?.title ?? id;

async function rankedA(d: Doors) {
  await sites(d, []);
  for (const f of FILMS) {
    await adds(d, f.id);
    await finishes(d, f.id);
  }
  await d.post('/api/media/ranking', { op: 'tier', id: GLASSWORKS.id, tier: 'A' });
  await d.post('/api/media/ranking', { op: 'place', id: TIDEMARK.id, tier: 'A', index: 1 });
  await d.post('/api/media/ranking', { op: 'place', id: ORCHARD.id, tier: 'A', index: 2 });
  const a = (await tiers(d)).tiers.A;
  if (a.join() !== FILMS.map((f) => f.id).join()) throw new SetupFailed(`setup failed: his A tier is ${a.map(name).join(', ')}`);
  await adds(d, HARBOR.id);
  await finishes(d, HARBOR.id);
}

export default {
  result: 'media.ranking',
  ways: {
    async 'he ranks a film into a tier that has three'(d) {
      await rankedA(d);
      const s = await d.screen('/media?tab=library&view=watched');
      await s.press(/Rank titles/);
      await s.see('Harbor of Small Hours');
      await s.key('a');
      await s.see('Which was better?');
      // He answers every duel by the order he holds: The Glassworks Reunion, Harbor, Tidemark Summer, Orchard Street Nine.
      const truth = [GLASSWORKS, HARBOR, TIDEMARK, ORCHARD].map((f) => f.title);
      for (let duel = 0; duel < 5 && (await s.text()).includes('Which was better?'); duel++) {
        const side = (await s.boxes('[role="dialog"] button')).map((b) => b.text).find((t) => /^#\d+ in A/i.test(t)) ?? '';
        const other = truth.find((t) => t !== HARBOR.title && side.includes(t));
        if (!other) throw new SetupFailed(`setup failed: the duel's other side reads “${side}”`);
        await s.press(truth.indexOf(HARBOR.title) < truth.indexOf(other) ? /New to the order/i : /^#\d+ in A/i);
        await s.settle();
      }
      await s.see(/IMDb|Ranking saved/);
      await s.settle();
      const r = await tiers(d);
      expect(r.tiers.A.join() === [GLASSWORKS.id, HARBOR.id, TIDEMARK.id, ORCHARD.id].join(),
        `After your duels, your A tier reads ${r.tiers.A.map(name).join(', ') || 'empty'}${r.pending.A.length ? `, with ${r.pending.A.map(name).join(', ')} not placed` : ''}, not The Glassworks Reunion, Harbor of Small Hours, Tidemark Summer, Orchard Street Nine.`);
    },
    async 'he ranks a film into an empty tier'(d) {
      await rankedA(d);
      const s = await d.screen('/media?tab=library&view=watched');
      await s.press(/Rank titles/);
      await s.see('Harbor of Small Hours');
      await s.key('b');
      await s.see(/IMDb|Ranking saved/);
      await s.settle();
      const r = await tiers(d);
      expect(r.tiers.B.join() === HARBOR.id, `You put Harbor of Small Hours in B, and your B tier reads ${r.tiers.B.map(name).join(', ') || 'empty'}.`);
      expect(r.tiers.A.length === 3, 'Ranking a film into B changed your A tier.');
    },
  },
} satisfies AppCheck;

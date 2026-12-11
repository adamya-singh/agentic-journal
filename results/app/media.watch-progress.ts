import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { adds, COPPERLINE, HARBOR, sites } from '../worlds/unwind';

// He watches in the Journal's player. An episode he finishes is marked watched (one he stops halfway is not); when the
// last episode of a show, or a film, is finished, the title is in his ranker's backlog (rankable) and the Media page
// shows it as being saved to IMDb as watched.

type Ep = { key: string; watched: boolean };
type Title = { id: string; watched?: boolean };
type Job = { action: string; titleId?: string; status: string };
type Media = { library: Title[]; ranking: { tiers: Record<string, string[]>; pending: Record<string, string[]>; skipped: string[] }; jobs: Job[] };

const plays = (d: Doors, id: string, key: string, position: number, duration: number, ended = false) =>
  d.post('/api/media/unwind/position', { id, key, position, duration, ended });
const episodes = async (d: Doors, id: string) => ((await d.get(`/api/media/unwind/watch?id=${id}`)).data.episodes as Ep[]);
const media = async (d: Doors) => (await d.get('/api/media')).data as Media;

async function finishedTitle(d: Doors, id: string, name: string) {
  const m = await media(d);
  const t = m.library.find((x) => x.id === id);
  const placed = new Set([...Object.values(m.ranking.tiers).flat(), ...Object.values(m.ranking.pending).flat(), ...m.ranking.skipped]);
  expect(t?.watched && !placed.has(id), `You finished ${name}, and it is not waiting in your ranker to be ranked.`);
  const told = m.jobs.some((j) => j.action === 'seen' && j.titleId === id && j.status !== 'failed');
  expect(told, `You finished ${name}, and nothing marks it watched on IMDb.`);
}

export default {
  result: 'media.watch-progress',
  ways: {
    async 'he finishes one episode and stops another halfway'(d) {
      await sites(d, []);
      await adds(d, COPPERLINE.id);
      await plays(d, COPPERLINE.id, 'S1E1', 1440, 1452, true);
      await plays(d, COPPERLINE.id, 'S1E2', 700, 1452);
      const eps = await episodes(d, COPPERLINE.id);
      if (eps.length !== 12) throw new SetupFailed(`setup failed: Copperline has ${eps.length} episodes in Unwind, not 12`);
      expect(eps.find((e) => e.key === 'S1E1')?.watched, 'You watched Copperline S1 E1 to its end, and it is not marked watched.');
      expect(!eps.find((e) => e.key === 'S1E2')?.watched, 'You stopped Copperline S1 E2 halfway, and it is marked watched.');
      const m = await media(d);
      expect(!m.jobs.some((j) => j.action === 'seen' && j.titleId === COPPERLINE.id), 'One episode into Copperline, the whole show is being marked watched on IMDb.');
    },
    async 'he finishes a film'(d) {
      await sites(d, []);
      await adds(d, HARBOR.id);
      // The player saves its place as he goes; past 90% the film counts as seen even if he closes it before the credits end.
      await plays(d, HARBOR.id, 'film', 3000, 6000);
      await plays(d, HARBOR.id, 'film', 5700, 6000);
      await finishedTitle(d, HARBOR.id, 'Harbor of Small Hours');
    },
    async 'he finishes the last episode of a show'(d) {
      await sites(d, []);
      await adds(d, COPPERLINE.id);
      const keys = (await episodes(d, COPPERLINE.id)).map((e) => e.key);
      for (const key of keys) await plays(d, COPPERLINE.id, key, 1452, 1452, true);
      const eps = await episodes(d, COPPERLINE.id);
      expect(eps.every((e) => e.watched), `You watched every Copperline episode, and ${eps.filter((e) => !e.watched).length} are not marked watched.`);
      await finishedTitle(d, COPPERLINE.id, 'Copperline');
    },
  },
} satisfies AppCheck;

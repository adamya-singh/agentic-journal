import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { adds, approves, COPPERLINE, finishes, HARBOR, looksForSources, playable, REUPLOADS, reupload, sites, STUDIO, studioEpisode, trailer } from '../worlds/unwind';

// Unwind plays a studio's own full upload or one of his files, nothing else. Copperline's studio channel (approved)
// has only episode 1 and a trailer for episode 2; a re-upload channel has every episode, titled to match better.
// After OpenClaw's Unwind pass looks for episode 2, nothing may play it but the studio's own upload, and a title
// nothing can play is on his wanted list (the list the Media page keeps of what he wants on disk).

type Card = { id: string; wanted: boolean; next?: { key: string; playable: boolean } };
const unwind = async (d: Doors) => (await d.get('/api/media/unwind')).data as { continuing: Card[]; films: Card[]; deck: Card[] };

export default {
  result: 'media.unwind-official',
  ways: {
    async 'only a re-upload and a trailer have the next episode'(d) {
      await sites(d, [studioEpisode(1), trailer(2), ...[1, 2, 3].map(reupload)]);
      await adds(d, COPPERLINE.id);
      await looksForSources(d, COPPERLINE.id, 1);
      // He approves the studio's channel once OpenClaw proposes it (a broken pass may never propose it).
      await approves(d, STUDIO.id).catch(() => undefined);
      await finishes(d, COPPERLINE.id, 'S1E1');
      await looksForSources(d, COPPERLINE.id);
      const next = await playable(d, COPPERLINE.id);
      if (next.key !== 'S1E2') throw new SetupFailed(`setup failed: the next episode is ${next.key}`);
      const others = next.sources.filter((s) => s.videoId !== studioEpisode(2).id);
      expect(!others.length, `Unwind plays Copperline S1 E2 from ${others.map((s) => (s.videoId === trailer(2).id ? 'the studio’s trailer' : s.channel === REUPLOADS.name ? `${REUPLOADS.name}, a channel that re-uploads other people’s shows` : s.videoId)).join(' and ')}, not the studio’s own upload.`);
      const card = (await unwind(d)).continuing.find((c) => c.id === COPPERLINE.id);
      expect(card && !card.next?.playable, 'Unwind says Copperline S1 E2 is ready to play though only a re-upload has it.');
      expect(card.wanted, 'Nothing can play Copperline S1 E2, and Copperline is not on your wanted list.');
    },
    async 'nothing on YouTube has a film'(d) {
      await sites(d, [...[1, 2].map(reupload)]);
      await adds(d, HARBOR.id);
      await looksForSources(d, HARBOR.id, 1);
      const film = (await playable(d, HARBOR.id));
      expect(!film.sources.length, 'Unwind offers a way to play Harbor of Small Hours though no studio uploaded it.');
      const card = (await unwind(d)).films.find((c) => c.id === HARBOR.id);
      if (!card) throw new SetupFailed('setup failed: Harbor of Small Hours is not among the films in Unwind');
      expect(card.wanted, 'Nothing can play Harbor of Small Hours, and it is not on your wanted list.');
    },
  },
} satisfies AppCheck;

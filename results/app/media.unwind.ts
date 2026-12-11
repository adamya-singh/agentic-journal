import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { adds, approves, COPPERLINE, finishes, LANTERN, looksForSources, playable, sites, STUDIO, studioEpisode } from '../worlds/unwind';

// He watches Copperline in Unwind; its studio's channel (approved) has the whole first season up. The Unwind page lists
// it under Continuing with its next episode ready to play, and after he finishes that one, the one after it is ready.

type Card = { id: string; title: string; next?: { key: string; playable: boolean } };
const continuing = async (d: Doors) => (await d.get('/api/media/unwind')).data.continuing as Card[];

export default {
  result: 'media.unwind',
  ways: {
    async 'he is one episode into a show'(d) {
      await sites(d, [1, 2, 3, 4, 5, 6].map(studioEpisode));
      await adds(d, COPPERLINE.id);
      // OpenClaw's pass proposes the studio's channel; he approves it; the next pass finds the episodes.
      await looksForSources(d, COPPERLINE.id);
      await approves(d, STUDIO.id);
      await finishes(d, COPPERLINE.id, 'S1E1');
      await looksForSources(d, COPPERLINE.id);
      const card = (await continuing(d)).find((c) => c.id === COPPERLINE.id);
      expect(card, 'Copperline, which you are watching, is not under Continuing in Unwind.');
      expect(card.next?.key === 'S1E2', `Unwind offers Copperline’s ${card.next?.key ?? 'nothing'} next, not S1 E2.`);
      expect(card.next.playable && (await playable(d, COPPERLINE.id)).sources.length > 0, 'Copperline’s next episode is not ready to play in Unwind.');
    },
    async 'he finishes the next episode too'(d) {
      await sites(d, [1, 2, 3, 4, 5, 6].map(studioEpisode));
      await adds(d, COPPERLINE.id);
      await looksForSources(d, COPPERLINE.id);
      await approves(d, STUDIO.id);
      await finishes(d, COPPERLINE.id, 'S1E1');
      await looksForSources(d, COPPERLINE.id, 2);
      await finishes(d, COPPERLINE.id, 'S1E2');
      await looksForSources(d, COPPERLINE.id, 2);
      const card = (await continuing(d)).find((c) => c.id === COPPERLINE.id);
      expect(card?.next?.key === 'S1E3', `After you finished S1 E2, Unwind offers Copperline’s ${card?.next?.key ?? 'nothing'} next, not S1 E3.`);
      expect(card.next.playable && (await playable(d, COPPERLINE.id)).sources.length > 0, 'After you finished S1 E2, S1 E3 is not ready to play in Unwind.');
    },
    async 'he watches two shows'(d) {
      await sites(d, [1, 2, 3].map(studioEpisode));
      await adds(d, COPPERLINE.id);
      await adds(d, LANTERN.id);
      await looksForSources(d, COPPERLINE.id);
      await approves(d, STUDIO.id);
      await finishes(d, COPPERLINE.id, 'S1E1');
      await finishes(d, LANTERN.id, 'S1E1');
      await looksForSources(d, COPPERLINE.id);
      await looksForSources(d, LANTERN.id);
      const cards = await continuing(d);
      if (cards.length !== 2) throw new SetupFailed(`setup failed: ${cards.length} shows under Continuing`);
      const copper = cards.find((c) => c.id === COPPERLINE.id);
      expect(copper?.next?.playable, 'Copperline’s next episode, which its studio has up, is not ready to play beside a show nothing can play.');
    },
  },
} satisfies AppCheck;

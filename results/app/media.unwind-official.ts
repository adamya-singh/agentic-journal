import { expect, SetupFailed, type AppCheck, type Doors, type Screen } from '../kit/checks';
import { adds, approves, COPPERLINE, finishes, HARBOR, looksForSources, playable, REUPLOADS, reupload, sites, STUDIO, studioEpisode, trailer } from '../worlds/unwind';

// Unwind plays a studio's own full upload or one of his files, nothing else. Copperline's studio channel (approved)
// has only episode 1 and a trailer for episode 2; a re-upload channel has every episode, titled to match better.
// After OpenClaw's Unwind pass looks for episode 2, nothing may play it but the studio's own upload. A title nothing
// can play says so (the Den's title panel and the watch page) and offers Keep on disk; nothing is queued for
// download by itself, only when he presses Keep on disk (then it is on his wanted list).

type Card = { id: string; wanted: boolean; next?: { key: string; playable: boolean } };
const unwind = async (d: Doors) => (await d.get('/api/media/unwind')).data as { continuing: Card[]; films: Card[]; deck: Card[] };

/** He sees `what` on the screen; otherwise the result is broken with `broken`. */
const sees = (s: Screen, what: string | RegExp, broken: string) => s.see(what).catch(() => expect(false, broken));
/** He presses `what`; otherwise the result is broken with `broken`. */
const presses = (s: Screen, what: string | RegExp, broken: string) => s.press(what).catch(() => expect(false, broken));

/** What the Den and the watch page show him for a title nothing can play, up to the Keep on disk button. */
async function nothingPlays(d: Doors, title: string, id: string) {
  const s = await d.screen(`/media?tab=unwind&title=${id}`);
  await sees(s, 'Find a way to play it', `Unwind's panel for ${title} does not say nothing can play it (no "Find a way to play it").`);
  await sees(s, 'Keep on disk', `Unwind's panel for ${title} does not offer Keep on disk.`);
  // The panel's own link (the Den's pick behind the open panel has one too).
  await presses(s, 'css=[role="dialog"] a[href*="/media/unwind/watch"]', `"Find a way to play it" for ${title} cannot be pressed.`);
  await sees(s, 'Nothing plays this here yet', `The watch page for ${title} does not say nothing plays it here.`);
  await sees(s, 'Keep on disk', `The watch page for ${title} does not offer Keep on disk.`);
  return s;
}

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
      expect(!card.wanted, 'Copperline was queued for download by itself, before you pressed Keep on disk.');

      const s = await nothingPlays(d, 'Copperline', COPPERLINE.id);
      expect(!(await unwind(d)).continuing.find((c) => c.id === COPPERLINE.id)?.wanted, 'Opening Copperline queued it for download before you pressed Keep on disk.');
      await presses(s, 'Keep on disk', 'Keep on disk for Copperline cannot be pressed.');
      await presses(s, 'Season 1', 'Keep on disk for Copperline does not let you choose Season 1.');
      await presses(s, 'Save seasons', 'Keep on disk for Copperline has no Save seasons button.');
      const after = (await unwind(d)).continuing.find((c) => c.id === COPPERLINE.id);
      expect(after?.wanted, 'You pressed Keep on disk for Copperline, but it is not on your wanted list.');
    },
    async 'nothing on YouTube has a film'(d) {
      await sites(d, [...[1, 2].map(reupload)]);
      await adds(d, HARBOR.id);
      await looksForSources(d, HARBOR.id, 1);
      const film = await playable(d, HARBOR.id);
      expect(!film.sources.length, 'Unwind offers a way to play Harbor of Small Hours though no studio uploaded it.');
      const card = (await unwind(d)).films.find((c) => c.id === HARBOR.id);
      if (!card) throw new SetupFailed('setup failed: Harbor of Small Hours is not among the films in Unwind');
      expect(!card.wanted, 'Harbor of Small Hours was queued for download by itself, before you pressed Keep on disk.');

      const s = await nothingPlays(d, 'Harbor of Small Hours', HARBOR.id);
      expect(!(await unwind(d)).films.find((c) => c.id === HARBOR.id)?.wanted, 'Opening Harbor of Small Hours queued it for download before you pressed Keep on disk.');
      await presses(s, 'Keep on disk', 'Keep on disk for Harbor of Small Hours cannot be pressed.');
      await s.settle();
      const after = (await unwind(d)).films.find((c) => c.id === HARBOR.id);
      expect(after?.wanted, 'You pressed Keep on disk for Harbor of Small Hours, but it is not on your wanted list.');
    },
  },
} satisfies AppCheck;

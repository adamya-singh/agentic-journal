import { expect, SetupFailed, type AppCheck } from '../kit/checks';
import { adds, approves, COPPERLINE, looksForSources, playable, sites, STUDIO, studioEpisode } from '../worlds/unwind';

// He watches Copperline. Its studio's verified channel has the next episodes up, but he has never approved that
// channel. OpenClaw finds them, or points at one: nothing plays until he approves the channel on the taste page; then
// the next episode plays.

const channelsToApprove = async (d: Parameters<AppCheck['ways'][string]>[0]) =>
  ((await d.get('/api/media/unwind/taste')).data.channels as { channelId: string; approved: boolean }[]).filter((c) => !c.approved).map((c) => c.channelId);

export default {
  result: 'media.unwind-channel',
  ways: {
    async 'OpenClaw finds the next episodes on a channel he never approved'(d) {
      await sites(d, [1, 2, 3, 4].map(studioEpisode));
      await adds(d, COPPERLINE.id);
      await d.post('/api/media/unwind/watched', { id: COPPERLINE.id, key: 'S1E1', done: true });
      await looksForSources(d, COPPERLINE.id);
      const before = await playable(d, COPPERLINE.id);
      if (before.key !== 'S1E2') throw new SetupFailed(`setup failed: the next episode is ${before.key}, not S1E2`);
      expect(!before.sources.length, 'An episode from a channel you never approved plays in Unwind.');
      expect((await channelsToApprove(d)).includes(STUDIO.id), 'The new channel is not offered to you for approval on the taste page.');
      await approves(d, STUDIO.id);
      await looksForSources(d, COPPERLINE.id);
      const after = await playable(d, COPPERLINE.id);
      expect(after.sources.some((s) => s.kind === 'youtube'), 'After you approved the studio’s channel, the next episode still does not play.');
    },
    async 'OpenClaw points at one upload on a new channel'(d) {
      await sites(d, [1, 2].map(studioEpisode));
      await adds(d, COPPERLINE.id);
      await d.journal('media.ts', 'unwind-sources', '--show', COPPERLINE.id, '--ep', 'S1E1', '--video', studioEpisode(1).id);
      expect(!(await playable(d, COPPERLINE.id, 'S1E1')).sources.length, 'An upload OpenClaw pointed at plays in Unwind before you approved its channel.');
      await approves(d, STUDIO.id);
      await d.journal('media.ts', 'unwind-sources', '--show', COPPERLINE.id, '--ep', 'S1E1', '--video', studioEpisode(1).id);
      expect((await playable(d, COPPERLINE.id, 'S1E1')).sources.length > 0, 'After you approved the channel, the upload OpenClaw pointed at still does not play.');
    },
  },
} satisfies AppCheck;

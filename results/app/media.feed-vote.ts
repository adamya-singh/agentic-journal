import { expect, type AppCheck } from '../kit/checks';
import { shown, twoChannels } from '../worlds/media';

export default {
  result: 'media.feed-vote',
  ways: {
    async 'he votes Larkspur up and Grimwood down, and tries an item he was never shown'(d) {
      const { grimwood, larkspur, unshown } = await twoChannels(d);
      const tried = (path: string, body: object) => d.post(`/api/media/feed/${path}`, { id: unshown, ...body }).then(() => true, () => false);
      const unshownTaken = [await tried('vote', { vote: 'up' }), await tried('skip', {})].some(Boolean);
      const recorded = [...await shown(d, 'long', 'voted'), ...await shown(d, 'long', 'skipped')];
      expect(!unshownTaken && !recorded.includes(unshown), 'A vote or a skip was recorded for a feed item you were never shown.');
      await d.post('/api/media/feed/vote', { id: larkspur[0], vote: 'up' });
      await d.post('/api/media/feed/vote', { id: grimwood[0], vote: 'down' });
      const voted = await shown(d, 'long', 'voted');
      expect(voted.includes(larkspur[0]) && voted.includes(grimwood[0]), 'Your votes on the feed were not recorded.');
      expect((await shown(d))[0] === larkspur[1], 'Your votes did not change what the feed shows next.');
    },
  },
} satisfies AppCheck;

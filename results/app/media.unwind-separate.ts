import { expect, type AppCheck } from '../kit/checks';
import { pretrainAndUnwind } from '../worlds/media';

export default {
  result: 'media.unwind-separate',
  ways: {
    async 'he votes an Unwind clip down'(d) {
      const { clip } = await pretrainAndUnwind(d);
      await d.post('/api/media/feed/vote', { id: clip, vote: 'down', compass: 'taste' });
      // What his votes taught the feed, as the Pretrain feed shows it: the votes counted and the channels sinking.
      const learned = (await d.get('/api/media/feed/summary?track=pretrain')).data.summary.learned;
      expect(learned.votes === 0 && learned.sinking.length === 0, 'An Unwind vote changed what the feed learned from your votes.');
    },
  },
} satisfies AppCheck;

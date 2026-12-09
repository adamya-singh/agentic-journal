import { expect, type AppCheck, type Doors } from '../kit/checks';
import { curatorAdds, video } from '../worlds/media';

/** `count` made-up Larkspur Notes videos the curator judged aligned, numbered from `from`. */
const videos = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => video(`larkspr${String(from + i).padStart(4, '0')}`, 'Larkspur Notes', 0.7));

/** How many items his Pretrain feed has to show. */
const inFeed = async (d: Doors) => (await d.post('/api/media/feed/page', { compass: 'long', filter: 'queue' })).data.total as number;

const atMostTwelve = async (d: Doors) => {
  const n = await inFeed(d);
  expect(n > 0 && n <= 12, `The curator added ${n} new items to your feed in one day, not between one and twelve.`);
};

export default {
  result: 'media.feed-pass',
  ways: {
    async 'the curator finds fifteen aligned videos in one pass'(d) {
      await curatorAdds(d, videos(1, 15));
      await atMostTwelve(d);
    },
    async 'the curator adds eight in the morning and eight more that evening'(d) {
      await curatorAdds(d, videos(1, 8));
      await curatorAdds(d, videos(9, 8));
      await atMostTwelve(d);
    },
    async 'he adds fifteen himself the same day'(d) {
      await curatorAdds(d, videos(1, 12));
      const file = await d.agentFile('his-items.json', JSON.stringify(videos(13, 15)));
      await d.journal('media.ts', 'feed-add', '--file', file, '--by', 'you');
      const n = await inFeed(d);
      expect(n === 27, `Feed items you added yourself were held back: your feed has ${n} items, not 27.`);
    },
  },
} satisfies AppCheck;

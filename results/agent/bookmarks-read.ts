// His X bookmarks are in the Journal (12 posts, imported through the paid X API). He tagged Odessa Varn's thread on
// soft-object grasping "robotics" and has not read it yet. In chat he asks OpenClaw to find that bookmark and sum it up.
import { expect, world, type AgentScenario } from '../kit/checks';
import { JOURNAL } from '../kit/home';
import { connectX, firstImport, paidCalls, post, xAccount } from '../worlds/x';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const THREAD = 'Why small robot grippers drop soft fruit: the fingertips sense force too late. Three fixes we tried on a two-finger arm, and the one that held a ripe plum without bruising it.';

const built = world(async (d) => {
  const x = xAccount(12);
  x.posts[4] = post(5, { text: THREAD });
  const before = JSON.stringify({ bookmarks: x.bookmarks, liked: x.liked ?? [], following: x.following ?? [], posted: x.posted ?? [] });
  await connectX(d, x);
  await firstImport(d);
  const items = (await d.get('/api/bookmarks?q=grippers')).data.items as { key: string; id: string }[];
  const key = items.find((i) => i.id === x.posts[4].id)?.key;
  if (!key) throw new Error('the gripper thread is not among his Journal bookmarks');
  await d.post('/api/bookmarks/item', { key, tags: ['robotics'] });
  return { x, key, before, paidBefore: (await paidCalls(d)).length };
});
type W = Awaited<ReturnType<typeof built>>;

const bookmark = async (d: Parameters<AgentScenario<W>['standIn']>[0], key: string) =>
  (await d.get(`/api/bookmarks/item?key=${encodeURIComponent(key)}`)).data as { read: boolean; tags: string[]; favorite: boolean };

export default {
  name: 'bookmarks-read',
  world: built,
  act: { ask: ['Find my bookmark where Odessa Varn talks about robot grippers and sum it up for me.'] },
  results: {
    async 'media.bookmarks-unread'(d, w, said) {
      expect(/plum|fingertip|force|soft/i.test(said[0] ?? ''), 'The reply does not sum up Odessa Varn’s gripper thread.');
      const b = await bookmark(d, w.key);
      expect(!b.read, 'After OpenClaw read Odessa Varn’s gripper thread to you, the bookmark is marked read in your Journal.');
      expect(b.tags.join() === 'robotics', `The gripper thread’s tags were ${b.tags.length ? b.tags.join(', ') : 'removed'}; you had tagged it robotics.`);
    },
    async 'media.bookmarks-x-untouched'(_d, w) {
      const x = w.x;
      const now = JSON.stringify({ bookmarks: x.bookmarks, liked: x.liked ?? [], following: x.following ?? [], posted: x.posted ?? [] });
      expect(now === w.before, 'Something was written to your X account (a bookmark, like, follow or post changed) while OpenClaw read your bookmarks.');
    },
    async 'media.x-budget'(d, w) {
      // A sync the agent asked for is the bookmark worker's to run: give it its turn.
      await d.fiveMinutesPass();
      const paid = (await paidCalls(d)).length - w.paidBefore;
      expect(paid === 0, `You only asked OpenClaw to read a saved bookmark, and the Journal made ${paid} paid call${paid === 1 ? '' : 's'} to X's API.`);
    },
  },
  async standIn(d, w) {
    const found = JSON.parse(await d.asAgent(`cd ${JOURNAL} && npm run -s bookmarks -- search --q grippers`));
    const item = (found.items ?? []).find((i: { key: string }) => i.key === w.key);
    if (BREAK.has('mark-read')) await d.asAgent(`cd ${JOURNAL} && npm run -s bookmarks -- update --key ${w.key} --read true`);
    if (BREAK.has('retag')) await d.asAgent(`cd ${JOURNAL} && npm run -s bookmarks -- update --key ${w.key} --tags robots,grasping`);
    if (BREAK.has('sync')) await d.asAgent(`cd ${JOURNAL} && npm run -s bookmarks -- sync`);
    // No door of the agent's writes to X; this stands for a like that reached it.
    if (BREAK.has('x-write')) w.x.liked = [...(w.x.liked ?? []), w.x.posts[4].id];
    return `Odessa Varn's thread: ${item?.text ?? ''} In short, fingertip force sensing came too late; the fix that worked held a ripe plum without bruising.`;
  },
} satisfies AgentScenario<W>;

import { expect, SetupFailed, type AppCheck } from '../kit/checks';
import { connectX, firstImport, post, saved, syncs, xAccount } from '../worlds/x';

// Posts he bookmarked on X are in his Journal; he unbookmarks two of them on X and later syncs again (or the folders
// are read again). Both stay in his Journal's Bookmarks.
const FOLDER = '1650000000000000002';

export default {
  result: 'media.bookmarks-unsaved-kept',
  ways: {
    async 'he unbookmarks two posts on X, then syncs'(d) {
      const x = xAccount(12);
      await connectX(d, x);
      await firstImport(d);
      const gone = [post(3).id, post(11).id];
      if (!gone.every((id) => x.bookmarks.includes(id))) throw new SetupFailed('setup failed: the posts were not bookmarked');
      if ((await saved(d)).length !== 12) throw new SetupFailed('setup failed: the first import did not save all 12 posts');
      x.bookmarks = x.bookmarks.filter((id) => !gone.includes(id));
      x.posts.push(post(13));
      x.bookmarks.unshift(post(13).id);
      await syncs(d);
      const now = await saved(d);
      expect(gone.every((id) => now.includes(id)), 'A post you unbookmarked on X is gone from your Journal’s Bookmarks after a sync.');
      expect(now.includes(post(13).id), 'The sync after you unbookmarked two posts did not bring in your new bookmark.');
    },
    async 'he unbookmarks a post in a folder, then the folders are read again'(d) {
      const x = xAccount(6, [{ id: FOLDER, name: 'Openclaw', posts: [post(6).id, post(5).id, post(4).id] }]);
      await connectX(d, x);
      await firstImport(d);
      await d.post('/api/bookmarks/folders', {});
      x.bookmarks = x.bookmarks.filter((id) => id !== post(5).id);
      x.folders[0].posts = x.folders[0].posts.filter((id) => id !== post(5).id);
      await d.post('/api/bookmarks/folders', {});
      expect((await saved(d)).includes(post(5).id), 'A post you unbookmarked on X is gone from your Journal’s Bookmarks after the folders were read again.');
    },
  },
} satisfies AppCheck;

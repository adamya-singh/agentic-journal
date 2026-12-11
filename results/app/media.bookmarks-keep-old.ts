import { expect, SetupFailed, type AppCheck } from '../kit/checks';
import { connectX, firstImport, post, saved, xAccount } from '../worlds/x';

// His "Research" bookmark folder on X: X's API gives only a folder's newest 20 posts. A folder import, after he saved
// more posts to it, still lists its older posts in his Journal.
const FOLDER = '1650000000000000001';
const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => post(from + i).id);

export default {
  result: 'media.bookmarks-keep-old',
  ways: {
    async 'he saves ten more posts to a folder of fifteen, then imports the folder'(d) {
      const x = xAccount(25, [{ id: FOLDER, name: 'Research', posts: ids(1, 15).reverse() }]);
      x.bookmarks = ids(1, 15).reverse();
      await connectX(d, x);
      await firstImport(d);
      await d.post('/api/bookmarks/folders', {});
      if ((await saved(d, FOLDER)).length !== 15) throw new SetupFailed('setup failed: the first folder import did not list its 15 posts');
      // On X he bookmarks ten newer posts into the same folder.
      x.bookmarks = ids(1, 25).reverse();
      x.folders[0].posts = ids(1, 25).reverse();
      await d.post('/api/bookmarks/sync', {});
      await d.fiveMinutesPass();
      await d.post('/api/bookmarks/folder', { id: FOLDER });
      const listed = new Set(await saved(d, FOLDER));
      const lost = ids(1, 25).filter((id) => !listed.has(id));
      expect(!lost.length, `After importing your Research folder, ${lost.length} of its older posts are no longer in it in your Journal.`);
    },
    async 'he imports all folders after the folder grew past twenty'(d) {
      const x = xAccount(30, [{ id: FOLDER, name: 'Research', posts: ids(1, 18).reverse() }]);
      x.bookmarks = ids(1, 18).reverse();
      await connectX(d, x);
      await firstImport(d);
      await d.post('/api/bookmarks/folders', {});
      x.bookmarks = ids(1, 30).reverse();
      x.folders[0].posts = ids(1, 30).reverse();
      await d.post('/api/bookmarks/sync', {});
      await d.fiveMinutesPass();
      await d.post('/api/bookmarks/folders', {});
      const listed = new Set(await saved(d, FOLDER));
      const lost = ids(1, 30).filter((id) => !listed.has(id));
      expect(!lost.length, `After importing your folders, ${lost.length} of your Research folder's older posts are no longer in it in your Journal.`);
    },
  },
} satisfies AppCheck;

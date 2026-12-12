import { expect, SetupFailed, type AppCheck } from '../kit/checks';
import { download, keeps, onDisk, stackTitle, stackUp, workerPass } from '../worlds/mediastack';
import { adds, GLASSWORKS, HARBOR, sites } from '../worlds/unwind';

// He keeps two films on disk. The manager finds both: Harbor of Small Hours gets stuck (its download failed and sits
// in the queue with a warning), The Glassworks Reunion is downloading, 40% done. On the Media page he presses Retry on
// the stuck one, and on the one that is downloading. The download worker then runs as its service does. Only the stuck
// film is searched for again; the one on its way is left as it was, still downloading.

const searches = (commands: { name: string; imdbId?: string }[], id: string) => commands.filter((c) => c.name === 'MoviesSearch' && c.imdbId === id).length;

export default {
  result: 'media.retry',
  ways: {
    async 'he presses Retry on a stuck download and on one that is downloading'(d) {
      await sites(d, []);
      await adds(d, HARBOR.id);
      await adds(d, GLASSWORKS.id);
      const stack = await stackUp(d, [stackTitle(HARBOR), stackTitle(GLASSWORKS)]);
      await keeps(d, HARBOR.id);
      await keeps(d, GLASSWORKS.id);
      await workerPass(d, [HARBOR.id, GLASSWORKS.id], (a) => [HARBOR.id, GLASSWORKS.id].every((id) => a.requests[id]?.status === 'searching'));
      if (searches(stack.commands, HARBOR.id) !== 1 || searches(stack.commands, GLASSWORKS.id) !== 1) {
        throw new SetupFailed(`setup failed: the worker's first pass asked for ${stack.commands.length} searches, not one per film`);
      }
      // What the manager found: one download stuck, one on its way.
      stack.downloads.push(
        download(HARBOR, 1, 900, 900, { running: false, problem: 'Download failed: the release has no seeders' }),
        download(GLASSWORKS, 2, 900, 540),
      );
      await workerPass(d, [HARBOR.id, GLASSWORKS.id]);
      const shown = (await onDisk(d)).requests;
      if (shown[HARBOR.id].status !== 'attention' || shown[GLASSWORKS.id].status !== 'downloading') {
        throw new SetupFailed(`setup failed: the Media page shows Harbor as ${shown[HARBOR.id].status} and Glassworks as ${shown[GLASSWORKS.id].status}, not stuck and downloading`);
      }

      await d.post('/api/media/acquisition/retry', { id: HARBOR.id });
      const refused = await d.post('/api/media/acquisition/retry', { id: GLASSWORKS.id }).then(() => '', (error: Error) => error.message);
      await workerPass(d, [HARBOR.id, GLASSWORKS.id]);

      expect(searches(stack.commands, HARBOR.id) === 2, 'You pressed Retry on Harbor of Small Hours, whose download was stuck, and it was not searched for again.');
      expect(searches(stack.commands, GLASSWORKS.id) === 1, 'You pressed Retry on The Glassworks Reunion while it was downloading, and its download was started over with a new search.');
      const glass = stack.downloads.find((x) => x.imdbId === GLASSWORKS.id)!;
      expect(glass.running && glass.left === 540 * 2 ** 20, 'The Glassworks Reunion was downloading, and after Retry its download is no longer running as it was.');
      expect(/on its way|stuck/i.test(refused), `Retry on a film that is downloading should say it is already on its way; it ${refused ? `said "${refused}"` : 'was accepted'}.`);
      const after = (await onDisk(d)).requests[GLASSWORKS.id];
      expect(after.status === 'downloading' && Math.round((after.progress ?? 0) * 100) === 40, `The Glassworks Reunion should still show downloading at 40%; it shows ${after.status}${after.progress !== undefined ? ` at ${Math.round(after.progress * 100)}%` : ''}.`);
    },
  },
} satisfies AppCheck;

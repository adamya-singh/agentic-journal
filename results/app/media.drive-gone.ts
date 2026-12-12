import { expect, SetupFailed, type AppCheck } from '../kit/checks';
import { download, driveIn, driveOut, guardPass, keeps, onDisk, stackTitle, stackUp, workerPass } from '../worlds/mediastack';
import { adds, GLASSWORKS, HARBOR, sites } from '../worlds/unwind';

// Two films he keeps on disk are downloading onto the media drive. The drive disappears (its mount point is left
// empty): the storage guard, as its service runs every ten seconds, stops both downloads in qBittorrent, and the Media
// page says the drive is missing. The drive comes back: the next look starts both again.

export default {
  result: 'media.drive-gone',
  ways: {
    async 'the drive disappears while two films download, then comes back'(d) {
      await sites(d, []);
      await adds(d, HARBOR.id);
      await adds(d, GLASSWORKS.id);
      const stack = await stackUp(d, [stackTitle(HARBOR), stackTitle(GLASSWORKS)]);
      await keeps(d, HARBOR.id);
      await keeps(d, GLASSWORKS.id);
      stack.downloads.push(download(HARBOR, 1, 300, 200), download(GLASSWORKS, 2, 300, 120));
      await workerPass(d, [HARBOR.id, GLASSWORKS.id], (a) => [HARBOR.id, GLASSWORKS.id].every((id) => a.requests[id]?.status === 'downloading'));
      await guardPass(d);
      const running = () => stack.downloads.filter((x) => x.running).length;
      if (running() !== 2) throw new SetupFailed(`setup failed: with the drive in, ${running()} of the 2 downloads run`);

      await driveOut(d);
      await guardPass(d);
      expect(running() === 0, `The media drive is gone, and ${running()} of your 2 downloads ${running() === 1 ? 'is' : 'are'} still running.`);
      const gone = (await onDisk(d)).storage;
      expect(!gone.available && /drive/i.test(gone.note ?? ''), `The media drive is gone, and the Media page does not say so${gone.note ? ` (it says "${gone.note}")` : ''}.`);

      await driveIn(d);
      await workerPass(d, [HARBOR.id, GLASSWORKS.id]);
      await guardPass(d);
      expect(running() === 2, `The media drive is back, and only ${running()} of your 2 downloads ${running() === 1 ? 'runs' : 'run'} again.`);
      const back = (await onDisk(d)).storage;
      expect(back.available, `The media drive is back, and the Media page still says: ${back.note ?? 'it is unavailable'}.`);
    },
  },
} satisfies AppCheck;

import { reconcileAcquisitions } from '../src/lib/media/acquisition-worker.ts';
import { withLock } from '../src/lib/media/store.ts';
import { subtitlePass } from '../src/lib/media/subtitle-text.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

await withLock(async () => {
  // Text subtitles for downloads whose English subtitles are pictures, in a loop of its own: reading one file takes
  // minutes (in a child process), and the reconcile below must keep its 30 seconds.
  void (async () => {
    for (;;) {
      let more = false;
      try {
        more = (await subtitlePass()).waiting > 0;
      } catch (e) {
        console.error(`Subtitle pass failed: ${(e as Error).message}`);
      }
      await sleep(more ? 5_000 : 60_000);
    }
  })();
  for (;;) {
    try {
      await reconcileAcquisitions();
    } catch {
      console.error('Media reconciliation failed; check stack configuration and local storage.');
    }
    await sleep(30_000);
  }
}, 'acquisition-worker');

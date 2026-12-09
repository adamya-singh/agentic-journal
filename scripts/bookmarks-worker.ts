import { runWorker } from '../src/lib/bookmarks/sync.ts';
import { saveBookmarkVideosIfDue } from '../src/lib/bookmarks/daily-videos.ts';

// Once a day, the videos and transcripts of bookmarks that lack them, within a daily cap (BOOKMARK_VIDEOS_DISABLED=1
// turns it off). Looked at every ten minutes; it runs beside the imports, not in their way.
const CHECK_MS = 10 * 60_000;
setTimeout(() => void saveBookmarkVideosIfDue(), 60_000).unref();
setInterval(() => void saveBookmarkVideosIfDue(), CHECK_MS).unref();

runWorker().catch((e) => {
  console.error(`Bookmark worker stopped: ${(e as Error).message}`);
  process.exitCode = 1;
});

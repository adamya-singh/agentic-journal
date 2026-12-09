// Transcribes saved bookmark videos with Google Speech-to-Text (Chirp 3), like the Omi pipeline
// (src/lib/bookmarks/transcribe.ts). The bookmark worker also does this once a day within a cap
// (src/lib/bookmarks/daily-videos.ts).
// Usage: npm run bookmarks:transcripts -- --folder <folderId> [--dry-run] [--force]
//        npm run bookmarks:transcripts -- --all [--dry-run]
// Billed by Google per audio minute (~$0.016/min).
import path from 'node:path';
import { listBookmarks, readMediaIndex, readTranscripts } from '../src/lib/bookmarks/store.ts';
import { mediaDir } from '../src/lib/bookmarks/media.ts';
import { speechConfigured, transcribeVideos } from '../src/lib/bookmarks/transcribe.ts';

const args = process.argv.slice(2);
const folder = args.includes('--folder') ? args[args.indexOf('--folder') + 1] : undefined;
const dryRun = args.includes('--dry-run'),
  force = args.includes('--force');
if (!folder && !args.includes('--all')) {
  console.error('Pass --folder <folderId> or --all.');
  process.exit(1);
}

const posts = [];
for (let offset: number | null = 0; offset !== null; ) {
  const page = listBookmarks(
    new URLSearchParams({ ...(folder ? { folder } : {}), offset: String(offset), limit: '100' }),
  );
  posts.push(...page.items);
  offset = page.nextOffset;
}
const index = readMediaIndex(),
  done = readTranscripts();
const queue = posts.flatMap((p) =>
  p.media.flatMap((m, i) => {
    const key = `${p.id}:${i}`;
    return index[key] && (force || !done[key])
      ? [{ key, file: path.join(mediaDir(), index[key].file), seconds: (m.durationMs || 0) / 1000 }]
      : [];
  }),
);
const minutes = queue.reduce((a, q) => a + q.seconds, 0) / 60;
console.log(
  JSON.stringify({
    savedVideos: posts.reduce((n, p) => n + p.media.filter((m) => m.localUrl).length, 0),
    toTranscribe: queue.length,
    minutes: Math.round(minutes * 10) / 10,
    estimatedUsd: Math.round(minutes * 0.016 * 100) / 100,
  }),
);
if (dryRun || !queue.length) process.exit(0);
if (!speechConfigured()) {
  console.error('Google Speech credentials are not configured (see the Omi setup in .env).');
  process.exit(1);
}
const { transcribed, failed } = await transcribeVideos(queue, (line) => console.log(line));
console.log(JSON.stringify({ transcribed, failed: failed.length }));
if (failed.length) process.exitCode = 1;

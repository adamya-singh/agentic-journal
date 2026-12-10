// Text subtitles for downloads whose English subtitles are pictures (src/lib/media/subtitle-text.ts).
//
//   node scripts/media-subtitles.ts pass [--reads N]    one pass over the library, as the acquisition worker runs it
//                                                       (it reads one file; --reads 0 only looks and records)
//   node scripts/media-subtitles.ts file <path>         read one video again from scratch (its path under
//                                                       <dataRoot>/library, e.g. "movies/Film (2020)/Film.mkv")
//   node scripts/media-subtitles.ts read <video> <n>    print stream <n>'s pictures as SubRip text (what the worker
//                                                       runs in a child process; writes nothing)
//
// pass and file print { success, data } JSON, as the other media scripts do.
import { spawn } from 'node:child_process';
import { readSup } from '../src/lib/media/pgs.ts';
import { pictureReader, srtCue } from '../src/lib/media/subtitle-ocr.ts';
import { subtitlePass } from '../src/lib/media/subtitle-text.ts';

/** Streams one picture track out of the video with ffmpeg and prints each subtitle as it is read. */
async function read(video: string, track: number) {
  // The OCR engine first: a short track is all out of ffmpeg before the engine has loaded, and output from a child
  // that has exited is lost unless something is already reading it.
  const reader = await pictureReader();
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', video, '-map', `0:${track}`, '-c', 'copy', '-f', 'sup', 'pipe:1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said = '';
  ff.stderr.on('data', (d: Buffer) => {
    said = (said + d.toString()).slice(-500);
  });
  const exited = new Promise<number | null>((resolve) => ff.on('close', resolve));
  let n = 0;
  try {
    for await (const cue of readSup(ff.stdout)) {
      const text = await reader.read(cue);
      // A picture with no words in it (a logo, a mark) is not a subtitle.
      if (!text) continue;
      process.stdout.write(srtCue(++n, cue.start, cue.end, text));
    }
  } catch (e) {
    // Do not leave ffmpeg blocked on a pipe nobody reads.
    ff.kill('SIGKILL');
    throw e;
  } finally {
    await reader.close();
  }
  const code = await exited;
  if (code !== 0) throw new Error(`ffmpeg could not copy the subtitle track out: ${said.trim().split('\n').at(-1) || `exit ${code}`}`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'read') {
    const track = Number(args[1]);
    if (!args[0] || !Number.isInteger(track)) throw new Error('Usage: media-subtitles.ts read <video> <stream index>');
    await read(args[0], track);
  } else if (command === 'pass') {
    // --reads 0 looks and records without writing anything beside a video.
    const at = args.indexOf('--reads');
    const reads = at >= 0 ? Number(args[at + 1]) : undefined;
    if (reads !== undefined && !(Number.isInteger(reads) && reads >= 0)) throw new Error('--reads takes a whole number.');
    console.log(JSON.stringify({ success: true, data: await subtitlePass({ reads }) }));
  } else if (command === 'file') {
    if (!args[0]) throw new Error('Usage: media-subtitles.ts file <path under the library>');
    console.log(JSON.stringify({ success: true, data: await subtitlePass({ only: args[0] }) }));
  } else throw new Error('Usage: media-subtitles.ts pass | file <path under the library> | read <video> <stream index>');
} catch (e) {
  if (command === 'read') console.error((e as Error).message);
  else console.log(JSON.stringify({ success: false, error: (e as Error).message }));
  process.exitCode = 1;
}

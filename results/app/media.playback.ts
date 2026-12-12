import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect, type AppCheck, type Doors } from '../kit/checks';
import { adds, COPPERLINE, sites } from '../worlds/unwind';

// He drops two Copperline episodes into his library's inbox: episode 1 as an .mkv with English subtitles inside it,
// episode 2 as an .mp4 with an .srt beside it (the files are made up: three seconds of a test picture and a tone,
// one subtitle line each). The library worker runs as its service does. Each episode then plays in the Journal's own
// player as it is: its watch page offers the file, the file comes as an MP4 with H.264 video and AAC sound (what every
// browser plays without a plugin or a download), and its subtitles come as WebVTT with the line he would read.

const LINES = { S1E1: 'The courier race starts at noon.', S1E2: 'Nobody signs for the last parcel.' };

/** His two files, made for the world by ffmpeg: their bytes, by name. */
function episodes(): Record<string, Buffer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'results-library-'));
  try {
    const srt = (line: string) => `1\n00:00:00,500 --> 00:00:02,500\n${line}\n`;
    const ff = (...args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc=duration=3:size=160x120:rate=10', '-f', 'lavfi', '-i', 'sine=duration=3', ...args], { cwd: dir });
    fs.writeFileSync(path.join(dir, 'one.srt'), srt(LINES.S1E1));
    ff('-i', 'one.srt', '-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'srt',
      '-metadata:s:s:0', 'language=eng', 'one.mkv');
    ff('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', 'two.mp4');
    return {
      'Copperline.S01E01.1080p.WEB.mkv': fs.readFileSync(path.join(dir, 'one.mkv')),
      'Copperline.S01E02.1080p.WEB.mp4': fs.readFileSync(path.join(dir, 'two.mp4')),
      'Copperline.S01E02.1080p.WEB.en.srt': Buffer.from(srt(LINES.S1E2)),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

type Source = { kind: string; src?: string; subtitles?: { lang: string; src: string }[] };
const fileSource = async (d: Doors, key: string) =>
  ((await d.get(`/api/media/unwind/watch?id=${COPPERLINE.id}&ep=${key}`)).data.sources as Source[]).find((s) => s.kind === 'file');

export default {
  result: 'media.playback',
  // The worker leaves a new file alone until it has held still for two minutes, as a download in progress would not.
  minutes: 5,
  ways: {
    async 'he drops two episodes into his library'(d) {
      await sites(d, []);
      await adds(d, COPPERLINE.id);
      for (const [name, bytes] of Object.entries(episodes())) await d.homeFile(`media-library/inbox/${name}`, bytes);
      await d.worker('library-worker.ts', async () => {
        const [one, two] = [await fileSource(d, 'S1E1'), await fileSource(d, 'S1E2')];
        return !!one?.subtitles?.length && !!two?.subtitles?.length;
      }, 240).catch(() => undefined);

      for (const key of ['S1E1', 'S1E2'] as const) {
        const name = `Copperline S1 E${key.slice(-1)}`;
        const source = await fileSource(d, key);
        expect(source?.src, `${name} is in your library, and its watch page does not offer it to play.`);
        const video = String(await d.get(source.src));
        expect(video.slice(4, 8) === 'ftyp' && video.includes('avc1') && video.includes('mp4a'),
          `${name} does not come as a video the browser plays as it is (an MP4 with H.264 picture and AAC sound).`);
        expect(source.subtitles?.length, `${name} plays with no subtitles, though its file has them.`);
        const subs = String(await d.get(source.subtitles[0].src));
        expect(subs.startsWith('WEBVTT') && subs.includes(LINES[key]), `${name}'s subtitles do not show its line ("${LINES[key]}").`);
      }
    },
  },
} satisfies AppCheck;

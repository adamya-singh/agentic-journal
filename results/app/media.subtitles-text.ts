import * as fs from 'fs';
import { expect, type AppCheck, type Doors } from '../kit/checks';
import { pictureDownload } from '../worlds/media';

// What the PS4 plays: the text subtitle file beside the video, named to be English and the default. The check reads
// that file as Jellyfin would, and compares its words and times with the lines the picture track showed.
const LINES = [
  { text: 'The tide comes in at nine', start: 3_000, end: 5_500 },
  { text: 'Bring the lantern to the pier', start: 8_000, end: 11_200 },
  { text: 'Nobody saw the boat leave', start: 15_400, end: 18_000 },
];
const SIGN = [{ text: 'NORTH GATE', start: 1_000, end: 2_000 }];

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean).join(' ');
const ms = (t: string) => {
  const [h, m, rest] = t.split(':');
  const [s, milli] = rest.split(/[,.]/);
  return ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(milli);
};

/** The worker's pass, as the acquisition worker runs it after an import; then what lies beside the video. */
async function afterImport(d: Doors, video: string) {
  const pass = await d.journal('media-subtitles.ts', 'pass');
  const srt = video.replace(/\.mkv$/, '.en.default.srt');
  expect(
    fs.existsSync(srt),
    `No English text subtitle file was saved beside the video, so the PS4 plays the picture subtitles (the pass said ${JSON.stringify(pass.data)}).`,
  );
  return fs.readFileSync(srt, 'utf-8').replace(/\r/g, '').trim().split(/\n\n+/).map((block) => {
    const [, times = '', ...text] = block.split('\n');
    const [start = '', end = ''] = times.split(' --> ');
    return { start: ms(start), end: ms(end), text: words(text.join(' ')) };
  });
}

function sameAs(cues: { start: number; end: number; text: string }[], lines: typeof LINES) {
  expect(cues.length === lines.length, `The text subtitles hold ${cues.length} lines; the picture track showed ${lines.length}.`);
  lines.forEach((line, i) => {
    const cue = cues[i];
    expect(cue.text === words(line.text), `Line ${i + 1} reads "${cue.text}" instead of "${words(line.text)}".`);
    expect(
      Math.abs(cue.start - line.start) <= 40 && Math.abs(cue.end - line.end) <= 40,
      `Line ${i + 1} shows ${cue.start}-${cue.end} ms instead of ${line.start}-${line.end} ms.`,
    );
  });
}

export default {
  result: 'media.subtitles-text',
  ways: {
    async 'a film whose only English subtitles are pictures lands on disk'(d) {
      const { video } = await pictureDownload('movies/Lantern Bay (2019)/Lantern Bay (2019).mkv', [{ cues: LINES, lang: 'eng' }])(d);
      sameAs(await afterImport(d, video), LINES);
    },
    async 'an episode plays a signs-only picture track by default and has its full English track as pictures'(d) {
      const { video } = await pictureDownload('shows/Harbor Lights/Season 1/S01E01 - Pilot.mkv', [
        { cues: LINES, lang: 'eng' },
        { cues: SIGN, lang: 'eng', title: 'Signs & Songs', isDefault: true },
      ])(d);
      sameAs(await afterImport(d, video), LINES);
    },
  },
} satisfies AppCheck;

// The rules the media.subtitles-text result check cannot pin on its own: the .sup reader on generated pictures, the
// decision of which files need text and which track to read, the safe OCR fixes, and a sidecar's language.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readSup, SupReader, type PgsCue } from '../src/lib/media/pgs.ts';
import { cleanLine, cleanText } from '../src/lib/media/subtitle-ocr.ts';
import { planSubtitles, sidecarTags, type SubStream } from '../src/lib/media/subtitle-text.ts';
import { sidecarLang } from '../src/lib/media/library.ts';
import { encodeSup, pictureSubtitleVideo } from './fixtures/picture-subtitles.ts';

const CUES = [
  { text: 'Hold the line', start: 2_000, end: 4_500 },
  { text: 'We leave at dawn', start: 6_000, end: 9_250 },
];
async function cuesOf(stream: AsyncIterable<Buffer>) {
  const out: PgsCue[] = [];
  for await (const cue of readSup(stream)) out.push(cue);
  return out;
}
async function* chunks(buf: Buffer, size: number) {
  for (let i = 0; i < buf.length; i += size) yield buf.subarray(i, i + size);
}

test('the .sup reader gives each picture with its show and clear times, however the stream is cut', async () => {
  const sup = encodeSup(CUES);
  for (const size of [7, 1000, sup.length]) {
    const cues = await cuesOf(chunks(sup, size));
    assert.deepEqual(cues.map((c) => [c.start, c.end]), [[2_000, 4_500], [6_000, 9_250]], `chunks of ${size}`);
    for (const c of cues) {
      assert.equal(c.pixels.length, c.width * c.height);
      // Dark letters on white: some ink, mostly paper.
      const ink = c.pixels.filter((v) => v < 128).length;
      assert.ok(ink > 200 && ink < c.pixels.length / 3, `ink ${ink} of ${c.pixels.length}`);
    }
  }
});

test('the same picture sent again keeps one subtitle on screen; a stream that is not PGS is refused', () => {
  const sup = encodeSup([{ text: 'Again', start: 1_000, end: 2_000 }]);
  // The first display set (PCS..END) repeated at 1.5 s, as an acquisition point repeats it.
  let end = 0;
  while (sup[end + 10] !== 0x80) end += 13 + sup.readUInt16BE(end + 11);
  const firstSet = sup.subarray(0, end + 13);
  const repeat = Buffer.from(firstSet);
  for (let at = 0; at < repeat.length; ) {
    repeat.writeUInt32BE(1_500 * 90, at + 2);
    at += 13 + repeat.readUInt16BE(at + 11);
  }
  const clear = sup.subarray(firstSet.length);
  const reader = new SupReader();
  const cues = [...reader.push(Buffer.concat([firstSet, repeat, clear])), ...reader.finish()];
  assert.deepEqual(cues.map((c) => [c.start, c.end]), [[1_000, 2_000]]);
  assert.throws(() => new SupReader().push(Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHi\n')), /Not a PGS/);
});

test('a PGS track muxed into a video comes back out of ffmpeg with the same times', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pgs-'));
  try {
    const video = path.join(dir, 'Film.mkv');
    pictureSubtitleVideo(video, [{ cues: CUES, isDefault: true }]);
    const out = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', video, '-map', '0:s:0', '-c', 'copy', '-f', 'sup', 'pipe:1'], { maxBuffer: 16 << 20 });
    assert.equal(out.status, 0, out.stderr?.toString());
    const cues = await cuesOf(chunks(out.stdout, 4096));
    assert.deepEqual(cues.map((c) => [c.start, c.end]), [[2_000, 4_500], [6_000, 9_250]]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const pgs = (index: number, more: Partial<SubStream> = {}): SubStream => ({ index, codec: 'hdmv_pgs_subtitle', lang: 'eng', isDefault: false, isForced: false, ...more });
const text = (index: number, more: Partial<SubStream> = {}): SubStream => ({ ...pgs(index), codec: 'subrip', ...more });

test('which files need English text, and which track is read', () => {
  // Code Geass R2: a default signs-only picture track and two full English picture tracks.
  const geass = [pgs(3, { frames: 728 }), pgs(4, { frames: 790 }), pgs(5, { isDefault: true, title: 'Signs & Songs', frames: 90 })];
  assert.deepEqual(planSubtitles(geass, [], 'Ep'), { kind: 'read', track: 4 });
  // Only signs to read: read them rather than leave a picture playing.
  assert.deepEqual(planSubtitles([pgs(2, { isDefault: true, isForced: true })], [], 'Ep'), { kind: 'read', track: 2 });
  // The Dark Knight: no default flag, English only as pictures; then with the text file OpenClaw put beside it.
  const knight = [pgs(6, { frames: 4020 }), pgs(7, { lang: 'fre' }), pgs(8, { lang: 'ger' })];
  assert.deepEqual(planSubtitles(knight, [], 'Film'), { kind: 'read', track: 6 });
  assert.deepEqual(planSubtitles(knight, ['Film.en.default.srt'], 'Film'), { kind: 'text' });
  // An English text file beside it (not default) is English text: Jellyfin has no picture to default to.
  assert.deepEqual(planSubtitles(knight, ['Film.en.srt'], 'Film'), { kind: 'text' });
  // A French file beside it is not.
  assert.deepEqual(planSubtitles(knight, ['Film.fr.srt'], 'Film'), { kind: 'read', track: 6 });
  // Attack on Titan: English pictures beside English text, nothing picture by default.
  assert.deepEqual(planSubtitles([text(2, { lang: 'eng' }), pgs(3)], [], 'Ep'), { kind: 'text' });
  // A picture by default but English text inside: copy the text, no OCR.
  assert.deepEqual(planSubtitles([pgs(2, { isDefault: true }), text(3, { codec: 'ass' })], [], 'Ep'), { kind: 'copy', track: 3 });
  // Nothing to read in English: said, not passed over.
  assert.equal(planSubtitles([pgs(2, { lang: 'ita', isDefault: true })], [], 'Ep').kind, 'unreadable');
  assert.match((planSubtitles([pgs(2, { codec: 'dvd_subtitle' })], [], 'Ep') as { why: string }).why, /dvd_subtitle/);
  // No subtitles at all, or a text default: nothing to do.
  assert.deepEqual(planSubtitles([], [], 'Ep'), { kind: 'text' });
  assert.deepEqual(planSubtitles([text(2, { isDefault: true }), pgs(3)], [], 'Ep'), { kind: 'text' });
});

test('a sidecar name gives its language and flags', () => {
  assert.deepEqual(sidecarTags('Film.en.default.srt', 'Film'), { lang: 'en', flags: ['default'] });
  assert.deepEqual(sidecarTags('Film.srt', 'Film'), { lang: undefined, flags: [] });
  assert.equal(sidecarLang('Film.en.default.srt', 'Film'), 'en');
  assert.equal(sidecarLang('Film.eng.forced.srt', 'Film'), 'eng');
  assert.equal(sidecarLang('Film.srt', 'Film'), 'und');
});

test('only the OCR slips that are safe to fix are fixed', () => {
  assert.equal(cleanLine('| know.'), 'I know.');
  assert.equal(cleanLine("l'm here, l think"), "I'm here, I think");
  assert.equal(cleanLine('-1 like reminding everybody'), '-I like reminding everybody');
  assert.equal(cleanLine('IIs--? Heh-heh.'), 'Is--? Heh-heh.');
  assert.equal(cleanLine('-lImmunity, protection...'), '-Immunity, protection...');
  assert.equal(cleanLine("...iIt's a bad joke."), "...It's a bad joke.");
  assert.equal(cleanLine("Still, I'm not very popular, am 1?"), "Still, I'm not very popular, am I?");
  assert.equal(cleanLine('wi|l you'), 'will you');
  assert.equal(cleanLine('The tide comes In at nine'), 'The tide comes in at nine');
  assert.equal(cleanLine('_ Hello there ~'), 'Hello there');
  // What must stay as it is.
  assert.equal(cleanLine('...when I said I wanted'), '...when I said I wanted');
  assert.equal(cleanLine('-1 2 3'), '-1 2 3');
  assert.equal(cleanLine('All available units, 250 52nd Street.'), 'All available units, 250 52nd Street.');
  assert.equal(cleanLine('like life'), 'like life');
  // Line breaks stay; empty or mark-only lines go.
  assert.equal(cleanText('First line\n\n~\nSecond line\n'), 'First line\nSecond line');
});

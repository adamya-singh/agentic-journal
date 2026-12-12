// Made-up Blu-ray picture subtitles for tests: lines of text drawn with ffmpeg, encoded as a minimal PGS (.sup)
// stream, and muxed into a blank video. Nothing here is cut from a real film. Used by scripts/media-subtitles.test.ts
// and the media.subtitles-text result check (results/app).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
/** A subtitle as the test writes it: its words (one line) and when it shows and goes, in milliseconds. */
export interface FixtureCue {
  text: string;
  start: number;
  end: number;
}
/** One picture subtitle track: its cues, its language and title, and whether it is the default track. */
export interface FixtureTrack {
  cues: FixtureCue[];
  lang?: string;
  title?: string;
  isDefault?: boolean;
}

/**
 * One line of text drawn white on black at a Blu-ray size, as greyscale pixels. ffmpeg's drawtext needs the text
 * escaped for its filter syntax.
 */
export function drawLine(text: string, width = 1200, height = 80): { width: number; height: number; grey: Uint8Array } {
  const escaped = text.replace(/\\/g, '\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '\\%');
  const raw = execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=black:s=${width}x${height}`,
    '-vf', `drawtext=fontfile=${FONT}:text='${escaped}':fontsize=52:fontcolor=white:x=(w-tw)/2:y=(h-th)/2`,
    '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
  ]);
  return { width, height, grey: new Uint8Array(raw) };
}

/** Run-length codes of one picture of palette indexes, as PGS writes them. */
export function encodeRle(indexes: Uint8Array, width: number, height: number): Buffer {
  const out: number[] = [];
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      const color = indexes[y * width + x];
      let n = 1;
      while (x + n < width && indexes[y * width + x + n] === color && n < 16383) n++;
      if (color !== 0 && n <= 2) for (let i = 0; i < n; i++) out.push(color);
      else if (color === 0) out.push(0, ...(n < 64 ? [n] : [0x40 | (n >> 8), n & 0xff]));
      else out.push(0, ...(n < 64 ? [0x80 | n] : [0xc0 | (n >> 8), n & 0xff]), color);
      x += n;
    }
    out.push(0, 0);
  }
  return Buffer.from(out);
}

function segment(type: number, ptsMs: number, body: Buffer): Buffer {
  const head = Buffer.alloc(13);
  head.write('PG', 0, 'latin1');
  head.writeUInt32BE(ptsMs * 90, 2);
  head.writeUInt32BE(0, 6);
  head[10] = type;
  head.writeUInt16BE(body.length, 11);
  return Buffer.concat([head, body]);
}

/**
 * A .sup stream showing each cue's line, then clearing the screen at its end. Four greys: see-through, then light
 * letters fully opaque, as discs draw them.
 */
export function encodeSup(cues: FixtureCue[], screen = { width: 1920, height: 1080 }): Buffer {
  const parts: Buffer[] = [];
  let number = 0;
  for (const cue of cues) {
    const { width, height, grey } = drawLine(cue.text);
    const indexes = new Uint8Array(grey.length);
    for (let i = 0; i < grey.length; i++) indexes[i] = Math.min(3, Math.round(grey[i] / 85));
    const x = Math.round((screen.width - width) / 2),
      y = screen.height - height - 60;
    const pcs = (objects: boolean) => {
      const b = Buffer.alloc(objects ? 19 : 11);
      b.writeUInt16BE(screen.width, 0);
      b.writeUInt16BE(screen.height, 2);
      b[4] = 0x10;
      b.writeUInt16BE(number++, 5);
      b[7] = objects ? 0x80 : 0x00;
      b[8] = 0;
      b[9] = 0;
      b[10] = objects ? 1 : 0;
      if (objects) {
        b.writeUInt16BE(0, 11);
        b[13] = 0;
        b[14] = 0;
        b.writeUInt16BE(x, 15);
        b.writeUInt16BE(y, 17);
      }
      return b;
    };
    const wds = Buffer.alloc(10);
    wds[0] = 1;
    wds[1] = 0;
    wds.writeUInt16BE(x, 2);
    wds.writeUInt16BE(y, 4);
    wds.writeUInt16BE(width, 6);
    wds.writeUInt16BE(height, 8);
    const pds = Buffer.from([0, 0, ...[0, 1, 2, 3].flatMap((i) => [i, 16 + Math.round((219 * i) / 3), 128, 128, i * 85])]);
    const rle = encodeRle(indexes, width, height);
    const ods = Buffer.alloc(11 + rle.length);
    ods.writeUInt16BE(0, 0);
    ods[2] = 0;
    ods[3] = 0xc0;
    ods.writeUIntBE(rle.length + 4, 4, 3);
    ods.writeUInt16BE(width, 7);
    ods.writeUInt16BE(height, 9);
    rle.copy(ods, 11);
    parts.push(segment(0x16, cue.start, pcs(true)), segment(0x17, cue.start, wds), segment(0x14, cue.start, pds), segment(0x15, cue.start, ods), segment(0x80, cue.start, Buffer.alloc(0)));
    parts.push(segment(0x16, cue.end, pcs(false)), segment(0x17, cue.end, wds), segment(0x80, cue.end, Buffer.alloc(0)));
  }
  return Buffer.concat(parts);
}

/**
 * A one-minute blank video at `file` carrying the given picture subtitle tracks and nothing else, as a Blu-ray rip
 * would.
 */
export function pictureSubtitleVideo(file: string, tracks: FixtureTrack[]) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pgs-fixture-'));
  try {
    const inputs = tracks.flatMap((t, i) => {
      const sup = path.join(tmp, `${i}.sup`);
      fs.writeFileSync(sup, encodeSup(t.cues));
      return ['-i', sup];
    });
    const meta = tracks.flatMap((t, i) => [
      '-metadata:s:s:' + i, `language=${t.lang ?? 'eng'}`,
      ...(t.title ? ['-metadata:s:s:' + i, `title=${t.title}`] : []),
      '-disposition:s:' + i, t.isDefault ? 'default' : '0',
    ]);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    execFileSync('ffmpeg', [
      // -copyts: keep each subtitle's own time; by default ffmpeg starts every input at zero.
      '-hide_banner', '-loglevel', 'error', '-y', '-copyts', '-f', 'lavfi', '-i', 'color=black:s=320x180:r=5:d=60', ...inputs,
      '-map', '0:v', ...tracks.map((_, i) => ['-map', `${i + 1}:s`]).flat(), '-c:v', 'libx264', '-preset', 'ultrafast',
      '-c:s', 'copy', ...meta, file,
    ]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

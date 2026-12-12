// Reads picture subtitles into text with Tesseract (tesseract.js, WebAssembly, so nothing needs installing on the
// machine). The English model ships in node_modules (@tesseract.js-data/eng), so nothing is fetched at run time.
import { createRequire } from 'node:module';
import path from 'node:path';
import Tesseract from 'tesseract.js';
import type { PgsCue } from './pgs.ts';

const require = createRequire(import.meta.url);

/** Where the English model lives: the package's integer LSTM model, the one tesseract.js itself picks for LSTM. */
export function englishModelDir() {
  return path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
}

/** Pixels of white around a picture: Tesseract misreads letters that touch the edge. */
const MARGIN = 24;
/**
 * Letters under this many pixels tall are scaled up. Blu-ray subtitles at 1080p are well over it; a 480p or 720p
 * picture is not, and Tesseract reads best with capitals around 30 pixels or more.
 */
const SMALL = 90;

/**
 * The picture as a binary PGM with a white margin, scaled up 2x when it is small. Tesseract (Leptonica) reads PGM,
 * so no image library is needed.
 */
export function pictureFile(cue: Pick<PgsCue, 'width' | 'height' | 'pixels'>): Buffer {
  const scale = cue.height < SMALL ? 2 : 1;
  const w = cue.width * scale + 2 * MARGIN,
    h = cue.height * scale + 2 * MARGIN;
  const head = Buffer.from(`P5\n${w} ${h}\n255\n`);
  const out = Buffer.alloc(head.length + w * h, 255);
  head.copy(out);
  for (let y = 0; y < cue.height * scale; y++) {
    const row = head.length + (y + MARGIN) * w + MARGIN;
    const src = Math.floor(y / scale) * cue.width;
    for (let x = 0; x < cue.width * scale; x++) out[row + x] = cue.pixels[src + Math.floor(x / scale)];
  }
  return out;
}

/**
 * Fixes the OCR slips that are safe to fix and nothing else: a bar or a lone "l" read for the word "I", "|" inside a
 * word read for "I" or "l", stray marks at the ends of a line, doubled spaces. Line breaks stay; italic tags are never
 * added (Tesseract gives none).
 */
export function cleanLine(line: string): string {
  let s = line
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  // Marks that are never the first or last thing in a subtitle line: underscores, tildes, carets, degree signs,
  // back-ticks. A bar is left for the fixes below (it is usually an "I").
  s = s.replace(/^[_~`^°]+\s*/, '').replace(/\s*[_~`^°]+$/, '');
  // "|" standing as a word is "I"; inside a word after a capital or before lower case it is "I" or "l".
  s = s.replace(/(^|[\s"'([-])\|(?=$|[\s'.,!?:;")\]-])/g, '$1I');
  s = s.replace(/(^|[\s"'([-])\|(?=[a-z])/g, '$1I');
  s = s.replace(/([a-z])\|(?=[a-z])/g, '$1l');
  s = s.replace(/\|/g, 'I');
  // "l" alone as a word, or "l'm" "l'll" "l've" "l'd", is "I".
  s = s.replace(/(^|[\s"'([-])l(?=$|[\s.,!?:;")\]-]|'(?:m|ll|ve|d)\b)/g, '$1I');
  // A capital I read twice at the start of a word ("IIs", "lImmunity", "iIt's"): no English word starts that way.
  s = s.replace(/(^|[\s"'([.-])[lIi]I(?=[a-z])/g, '$1I');
  // "1" for "I" after a speaker's dash: "-1 know." Digits after a dash are kept when a digit or capital follows.
  s = s.replace(/^-1(?=\s+[a-z']|'[a-z])/, '-I');
  // "comes In at": a capital In between two lower-case words is the word "in".
  s = s.replace(/([a-z,]) In (?=[a-z])/g, '$1 in ');
  // "am 1?" is "am I?": a lone 1 between a word and a question mark.
  s = s.replace(/([a-z]) 1\?/g, '$1 I?');
  return s.replace(/\s{2,}/g, ' ').trim();
}

export function cleanText(raw: string): string {
  return raw
    .split('\n')
    .map(cleanLine)
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .join('\n');
}

/** One Tesseract worker for a run of pictures; `close` frees it (its memory is a WebAssembly heap of its own). */
export async function pictureReader() {
  const worker = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
    langPath: englishModelDir(),
    gzip: true,
    // Never write a copy of the model next to the process (its default is the working folder).
    cacheMethod: 'none',
  });
  // A subtitle is a block of one to three centred lines.
  await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK, user_defined_dpi: '300' });
  return {
    async read(cue: Pick<PgsCue, 'width' | 'height' | 'pixels'>): Promise<string> {
      const { data } = await worker.recognize(pictureFile(cue));
      return cleanText(data.text);
    },
    close: () => worker.terminate(),
  };
}

const stamp = (ms: number) => {
  const t = Math.max(0, Math.round(ms));
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(t / 3_600_000))}:${p(Math.floor(t / 60_000) % 60)}:${p(Math.floor(t / 1000) % 60)},${p(t % 1000, 3)}`;
};
/** One SubRip cue, numbered from 1, with a blank line after it. */
export function srtCue(n: number, start: number, end: number, text: string) {
  return `${n}\n${stamp(start)} --> ${stamp(end)}\n${text}\n\n`;
}

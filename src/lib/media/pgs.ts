// Blu-ray picture subtitles (PGS, the `.sup` stream ffmpeg copies out of a file with `-c copy -f sup`), read one
// picture at a time so a whole film of bitmaps is never held in memory. Each picture comes out as a greyscale image
// with dark text on white, the way OCR reads best, with the time it shows and the time it goes.
//
// A .sup stream is a run of segments: "PG", PTS and DTS (90 kHz), a type and a length. A display set is a
// composition (PCS), its windows (WDS), palettes (PDS) and object pictures (ODS), closed by an END segment. A
// composition with no objects clears the screen.

const PDS = 0x14,
  ODS = 0x15,
  PCS = 0x16,
  END = 0x80;
const HEADER = 13;

/** One picture subtitle: when it shows and goes (milliseconds), and its picture, dark text on white. */
export interface PgsCue {
  start: number;
  end: number;
  width: number;
  height: number;
  /** Greyscale, one byte a pixel, row by row: 255 is empty, 0 is full ink. */
  pixels: Uint8Array;
}

interface Placed {
  objectId: number;
  x: number;
  y: number;
  crop?: { x: number; y: number; width: number; height: number };
}
interface Composition {
  pts: number;
  paletteUpdate: boolean;
  paletteId: number;
  objects: Placed[];
}
interface PgsObject {
  width: number;
  height: number;
  /** The RLE data as it arrives; complete once `left` is 0. */
  parts: Buffer[];
  left: number;
}
/** A shown picture, before its end is known. */
interface Shown {
  start: number;
  width: number;
  height: number;
  pixels: Uint8Array;
}

/**
 * Decodes one object's run-length data into palette indexes. A run that would spill past the picture is cut, so a
 * damaged stream gives a damaged picture, never a crash or a runaway allocation.
 */
export function decodeRle(data: Buffer, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  let x = 0,
    y = 0,
    i = 0;
  const put = (color: number, n: number) => {
    const room = Math.max(0, Math.min(n, width - x));
    if (y < height && room) out.fill(color, y * width + x, y * width + x + room);
    x += n;
  };
  while (i < data.length && y < height) {
    const b = data[i++];
    if (b !== 0) {
      put(b, 1);
      continue;
    }
    const f = data[i++] ?? 0;
    if (f === 0) {
      // End of line.
      x = 0;
      y++;
      continue;
    }
    const long = (f & 0x40) !== 0;
    const n = long ? ((f & 0x3f) << 8) | (data[i++] ?? 0) : f & 0x3f;
    const color = f & 0x80 ? (data[i++] ?? 0) : 0;
    put(color, n);
  }
  return out;
}

/**
 * The ink of each palette entry, 0 (none) to 255: brightness scaled by opacity. Subtitles are light letters with a
 * dark edge over a see-through background, so the letters carry the ink and the edge and the background do not.
 */
function inkOf(entries: Map<number, { y: number; alpha: number }>): Uint8Array {
  const ink = new Uint8Array(256);
  for (const [id, e] of entries) {
    // PGS brightness is video range, 16 to 235.
    const luma = Math.max(0, Math.min(255, Math.round(((e.y - 16) * 255) / 219)));
    ink[id] = Math.round((luma * e.alpha) / 255);
  }
  return ink;
}

/**
 * Reads a .sup stream fed in chunks, in order. `push` returns the pictures whose end it now knows; `finish` returns
 * the last one. Only the segment being read, the current epoch's objects and palettes, and the one picture on screen
 * are kept.
 */
export class SupReader {
  private pending: Buffer = Buffer.alloc(0);
  private palettes = new Map<number, Map<number, { y: number; alpha: number }>>();
  private objects = new Map<number, PgsObject>();
  private composition: Composition | undefined;
  private shown: Shown | undefined;
  /** Display sets read, cleared or not: for a report of what the stream held. */
  displaySets = 0;

  push(chunk: Buffer): PgsCue[] {
    this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    const cues: PgsCue[] = [];
    let at = 0;
    while (this.pending.length - at >= HEADER) {
      if (this.pending[at] !== 0x50 || this.pending[at + 1] !== 0x47)
        throw new Error('Not a PGS subtitle stream (a segment does not start with PG).');
      const size = this.pending.readUInt16BE(at + 11);
      if (this.pending.length - at < HEADER + size) break;
      const pts = this.pending.readUInt32BE(at + 2);
      const type = this.pending[at + 10];
      const body = this.pending.subarray(at + HEADER, at + HEADER + size);
      at += HEADER + size;
      const cue = this.segment(type, pts, body);
      if (cue) cues.push(cue);
    }
    // Copy the tail so the chunk it came from can be let go.
    this.pending = Buffer.from(this.pending.subarray(at));
    return cues;
  }

  /** The picture still on screen when the stream ends gets `lastMs` on screen. */
  finish(lastMs = 5_000): PgsCue[] {
    const s = this.shown;
    this.shown = undefined;
    return s ? [{ ...s, end: s.start + lastMs }] : [];
  }

  private segment(type: number, pts: number, b: Buffer): PgsCue | undefined {
    if (type === PCS) {
      const state = b[7];
      // An epoch start begins afresh: objects and palettes from before it are gone.
      if (state & 0x80) {
        this.objects.clear();
        this.palettes.clear();
      }
      const count = b[10];
      const objects: Placed[] = [];
      let o = 11;
      for (let i = 0; i < count && o + 8 <= b.length; i++) {
        const cropped = (b[o + 3] & 0x80) !== 0 || (b[o + 3] & 0x40) !== 0;
        const placed: Placed = { objectId: b.readUInt16BE(o), x: b.readUInt16BE(o + 4), y: b.readUInt16BE(o + 6) };
        o += 8;
        if (cropped && o + 8 <= b.length) {
          placed.crop = {
            x: b.readUInt16BE(o),
            y: b.readUInt16BE(o + 2),
            width: b.readUInt16BE(o + 4),
            height: b.readUInt16BE(o + 6),
          };
          o += 8;
        }
        objects.push(placed);
      }
      this.composition = { pts, paletteUpdate: b[8] === 0x80, paletteId: b[9], objects };
      return undefined;
    }
    if (type === PDS) {
      const id = b[0];
      const entries = this.palettes.get(id) ?? new Map<number, { y: number; alpha: number }>();
      for (let o = 2; o + 5 <= b.length; o += 5) entries.set(b[o], { y: b[o + 1], alpha: b[o + 4] });
      this.palettes.set(id, entries);
      return undefined;
    }
    if (type === ODS) {
      const id = b.readUInt16BE(0);
      const flag = b[3];
      if (flag & 0x80) {
        // The length counts the width and height that follow it.
        const length = b.readUIntBE(4, 3);
        const data = Buffer.from(b.subarray(11));
        this.objects.set(id, {
          width: b.readUInt16BE(7),
          height: b.readUInt16BE(9),
          parts: [data],
          left: Math.max(0, length - 4 - data.length),
        });
      } else {
        const obj = this.objects.get(id);
        if (obj) {
          const data = Buffer.from(b.subarray(4));
          obj.parts.push(data);
          obj.left = Math.max(0, obj.left - data.length);
        }
      }
      return undefined;
    }
    if (type === END) return this.displaySet();
    return undefined;
  }

  /** A display set is complete: close the picture on screen if this one replaces or clears it. */
  private displaySet(): PgsCue | undefined {
    const c = this.composition;
    this.composition = undefined;
    if (!c) return undefined;
    this.displaySets++;
    // A palette update only fades or recolours what is already on screen: the same words.
    if (c.paletteUpdate && this.shown) return undefined;
    const picture = c.objects.length ? this.render(c) : undefined;
    const ms = Math.round(c.pts / 90);
    const before = this.shown;
    // The same picture sent again (an acquisition point) is the same subtitle staying on screen.
    if (before && picture && sameImage(before, picture)) return undefined;
    this.shown = picture && { start: ms, ...picture };
    return before && ms > before.start ? { ...before, end: ms } : undefined;
  }

  /** Draws the composition's objects onto one picture the size of their bounding box. */
  private render(c: Composition): Omit<Shown, 'start'> | undefined {
    const ink = inkOf(this.palettes.get(c.paletteId) ?? new Map());
    const parts = c.objects.flatMap((p) => {
      const obj = this.objects.get(p.objectId);
      if (!obj || !obj.width || !obj.height) return [];
      const crop = p.crop ?? { x: 0, y: 0, width: obj.width, height: obj.height };
      return [{ p, obj, crop }];
    });
    if (!parts.length) return undefined;
    const left = Math.min(...parts.map((q) => q.p.x)),
      top = Math.min(...parts.map((q) => q.p.y));
    const width = Math.max(...parts.map((q) => q.p.x + q.crop.width)) - left;
    const height = Math.max(...parts.map((q) => q.p.y + q.crop.height)) - top;
    if (width <= 0 || height <= 0 || width * height > 4096 * 2160) return undefined;
    const pixels = new Uint8Array(width * height).fill(255);
    for (const { p, obj, crop } of parts) {
      const indexes = decodeRle(Buffer.concat(obj.parts), obj.width, obj.height);
      for (let y = 0; y < crop.height; y++) {
        const sy = crop.y + y;
        if (sy >= obj.height) break;
        for (let x = 0; x < crop.width; x++) {
          const sx = crop.x + x;
          if (sx >= obj.width) break;
          const v = 255 - ink[indexes[sy * obj.width + sx]];
          const at = (p.y - top + y) * width + (p.x - left + x);
          if (v < pixels[at]) pixels[at] = v;
        }
      }
    }
    // A picture with no ink at all (a fully see-through object) shows nothing.
    if (pixels.every((v) => v === 255)) return undefined;
    return { width, height, pixels };
  }
}

function sameImage(a: { width: number; height: number; pixels: Uint8Array }, b: typeof a) {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let i = 0; i < a.pixels.length; i++) if (a.pixels[i] !== b.pixels[i]) return false;
  return true;
}

/** Reads every picture subtitle of a .sup stream, in order, holding one picture at a time. */
export async function* readSup(stream: AsyncIterable<Buffer>): AsyncGenerator<PgsCue> {
  const reader = new SupReader();
  for await (const chunk of stream) yield* reader.push(chunk);
  yield* reader.finish();
}

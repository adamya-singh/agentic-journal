// A folder of pasted images under the data dir: Quick Capture's (lib/capture/images.ts) and the chats' (lib/chat-images-store.ts).
// Each image is saved under a random name the store made; reading takes only such a name, so a route that serves
// one can serve nothing else.
import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { IMAGE_CONTENT_TYPES, IMAGE_NAME_RE, IMAGE_TYPES, IMAGE_WORDS, imageProblem, MAX_IMAGES } from './rules';

export interface PastedImage {
  data: Buffer;
  type: string;
}

/** An image that cannot be taken; its message is said to him as it is. */
export class ImageError extends Error {}

export function checkImages(images: PastedImage[]): void {
  const problem = imageProblem(images.map((image) => ({ type: image.type, size: image.data.length })));
  if (problem) throw new ImageError(problem);
}

/** The files a multipart form carries under `field`, read; too many is refused before any is read. */
export async function readImageFiles(form: FormData, field = 'images'): Promise<PastedImage[]> {
  const files = form.getAll(field).filter((value): value is File => typeof value !== 'string');
  if (files.length > MAX_IMAGES) throw new ImageError(IMAGE_WORDS.tooMany);
  return Promise.all(files.map(async (file) => ({ data: Buffer.from(await file.arrayBuffer()), type: file.type })));
}

export interface ImageStore {
  /** Checks and writes the images; returns their file names. */
  save(images: PastedImage[]): string[];
  read(name: string): { data: Buffer; type: string } | null;
  /** Where an image of this store is on disk, or null for a name it did not make. */
  filePath(name: string): string | null;
  remove(names: string[]): void;
}

export function imageStore(dir: () => string): ImageStore {
  const filePath = (name: string) => (IMAGE_NAME_RE.test(name) ? path.join(dir(), name) : null);
  return {
    save(images) {
      checkImages(images);
      if (!images.length) return [];
      fs.mkdirSync(dir(), { recursive: true });
      return images.map((image) => {
        const name = `${randomBytes(6).toString('hex')}.${IMAGE_TYPES[image.type]}`;
        fs.writeFileSync(path.join(dir(), name), image.data);
        return name;
      });
    },
    read(name) {
      const match = IMAGE_NAME_RE.exec(name);
      if (!match) return null;
      try {
        return { data: fs.readFileSync(path.join(dir(), name)), type: IMAGE_CONTENT_TYPES[match[1]] };
      } catch {
        return null;
      }
    },
    filePath,
    remove(names) {
      for (const name of names) {
        const file = filePath(name);
        if (file) fs.rmSync(file, { force: true });
      }
    },
  };
}

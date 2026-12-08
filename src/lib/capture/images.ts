import * as path from 'path';
import { backendDataDir } from '@/lib/backend-data';
import { MAX_IMAGE_BYTES, MAX_IMAGES } from '@/lib/images/rules';
import { checkImages, ImageError, imageStore, type PastedImage } from '@/lib/images/store';

// Images pasted into Quick Capture. They live beside the task data and are linked from the
// captured task's notes as markdown images, so every notes renderer shows them.
// The rules (types, sizes, how many) are the chats' too: lib/images/rules.ts.

export const MAX_CAPTURE_IMAGES = MAX_IMAGES;
export const MAX_CAPTURE_IMAGE_BYTES = MAX_IMAGE_BYTES;

export type CaptureImage = PastedImage;
export const CaptureImageError = ImageError;

const store = imageStore(() => path.join(backendDataDir(), 'capture-images'));

export const captureImageUrl = (name: string) => `/api/capture/images/${name}`;

export const checkCaptureImages = checkImages;

/** Writes the images and returns their file names. */
export const saveCaptureImages = (images: CaptureImage[]): string[] => store.save(images);

export const removeCaptureImages = (names: string[]) => store.remove(names);

export const readCaptureImage = (name: string) => store.read(name);

/** One markdown image line per image, for the task's notes. */
export function captureImagesMarkdown(names: string[]): string {
  return names
    .map((name, i) => `![Pasted image ${i + 1}](${captureImageUrl(name)})`)
    .join('\n');
}

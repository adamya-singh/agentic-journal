// What an image he pastes into the Journal may be: Quick Capture and every chat with OpenClaw take the same ones,
// and say the same words when one is refused. Pure, so the pages check before sending and the server after.

export const MAX_IMAGES = 8;
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

/** The image types taken, each with the extension its file is saved under. */
export const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
export const IMAGE_ACCEPT = Object.keys(IMAGE_TYPES).join(',');

/** The type an image of this extension is served as. */
export const IMAGE_CONTENT_TYPES: Record<string, string> = Object.fromEntries(
  Object.entries(IMAGE_TYPES).map(([type, ext]) => [ext, type]),
);

// Random names, never reused, so an image URL can be cached forever and a name can only be one the Journal made.
export const IMAGE_NAME_RE = /^[0-9a-f]{12}\.(png|jpg|webp|gif)$/;
export const isImageName = (value: unknown): value is string => typeof value === 'string' && IMAGE_NAME_RE.test(value);

export const IMAGE_WORDS = {
  tooMany: `Keep it to ${MAX_IMAGES} images or fewer.`,
  type: 'Images must be PNG, JPEG, WebP, or GIF.',
  size: 'Each image must be under 15 MB.',
} as const;

/** What is wrong with these images, in the words the composer shows; null when they can all go. */
export function imageProblem(images: { type: string; size: number }[]): string | null {
  if (images.length > MAX_IMAGES) return IMAGE_WORDS.tooMany;
  for (const image of images) {
    if (!IMAGE_TYPES[image.type]) return IMAGE_WORDS.type;
    if (image.size > MAX_IMAGE_BYTES) return IMAGE_WORDS.size;
  }
  return null;
}

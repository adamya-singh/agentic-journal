// Images in his chats with OpenClaw: what a message keeps of them (the names of the files the Journal saved), where
// the page finds them, and how a turn tells OpenClaw about them. Pure, so the pages, the chat libraries and the
// routes share it; the files themselves are lib/chat-images-store.ts.
//
// How OpenClaw sees them: its agent runner reads every absolute image path written in a turn's message and gives
// that file to the model as an image (OpenClaw src/agents/embedded-agent-runner/run/images.ts,
// detectAndLoadPromptImages), when the model takes images and the file is under one of OpenClaw's media roots.
// So each image is copied under ~/.openclaw/media and its path goes in front of his words, with one sentence
// that points at the view_image tool in case the model was not handed it.
import { isImageName, MAX_IMAGES } from '@/lib/images/rules';

/** Where the page shows a chat image. */
export const chatImageUrl = (name: string) => `/api/chat-images/${name}`;

/** A message of images and no words, in words: "Image", "3 images". */
export const imagesWords = (count: number) => (count === 1 ? 'Image' : `${count} images`);

/** The image names stored on a message, read carefully: only names the store makes, at most MAX_IMAGES. */
export function readImageNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter(isImageName))].slice(0, MAX_IMAGES);
}

const NOTE_START = '[Adamya attached ';
// The note ends with a line that is only "]". The path detector in OpenClaw takes a path up to white space or a
// bracket, and skips "[media attached: …]" markers, which this note is not.
const NOTE_RE = /^\[Adamya attached (?:an image|\d+ images) to this message\.[^\n]*\n(?:[^\n]*\n)*?\]\n*/;

/** What goes in front of his words for a turn with images: their paths on disk, each on its own line. */
export function imagesNote(paths: string[]): string {
  if (!paths.length) return '';
  const what = paths.length === 1 ? 'an image' : `${paths.length} images`;
  return [
    `${NOTE_START}${what} to this message. ${paths.length === 1 ? 'It is' : 'They are'} in front of you; if you cannot see ${paths.length === 1 ? 'it' : 'them'}, open ${paths.length === 1 ? 'it' : 'each one'} with your view_image tool before you answer.`,
    ...paths,
    ']',
  ].join('\n');
}

/** His words with the images note in front, as the turn carries them. */
export function withImagesNote(text: string, paths: string[]): string {
  const note = imagesNote(paths);
  if (!note) return text;
  return text ? `${note}\n\n${text}` : note;
}

/** His words out of a turn that carried images: the note taken off the front. Anything else is given back as it is. */
export function withoutImagesNote(sent: string): string {
  return sent.startsWith(NOTE_START) ? sent.replace(NOTE_RE, '') : sent;
}

// The images he sends in his chats with OpenClaw (lib/chat-images.ts says how a turn carries them). They are kept
// in tasks/chat-images/ beside the chats (tasks/brief-chats.json, session-index/finder.json refer to them by name)
// and served by /api/chat-images/<name>, which serves only names this store made.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { tasksDataDir } from '@/lib/backend-data';
import { ImageError, imageStore, readImageFiles, type PastedImage } from '@/lib/images/store';

export const chatImages = imageStore(() => path.join(tasksDataDir(), 'chat-images'));

/**
 * Where OpenClaw is given a turn's images: a folder of its own under its media dir, which its agent runner may read
 * images from (OpenClaw src/media/local-roots.ts). OPENCLAW_STATE_DIR moves OpenClaw's state as it does for OpenClaw.
 */
export function openClawImagesDir(): string {
  const state = process.env.OPENCLAW_STATE_DIR?.trim() || path.join(os.homedir(), '.openclaw');
  return path.join(state, 'media', 'journal-chat');
}

/**
 * A chat POST, as JSON, or as multipart when images ride along: the JSON body in the `body` field and the images
 * as `images` files. Throws ImageError (its message is for the composer) when the images cannot be taken.
 */
export async function readChatPost(request: Request): Promise<{ body: unknown; images: PastedImage[] }> {
  if (!request.headers.get('content-type')?.includes('multipart/form-data')) {
    return { body: await request.json().catch(() => null), images: [] };
  }
  const form = await request.formData();
  const raw = form.get('body');
  let body: unknown = null;
  try { body = typeof raw === 'string' ? JSON.parse(raw) : null; } catch { body = null; }
  return { body, images: await readImageFiles(form) };
}

/**
 * Copies stored chat images to where OpenClaw reads them and returns their absolute paths, in order. The copy has the
 * same name, so the path in the turn names the image the chat shows. Throws when a name is not a stored image.
 */
export function handChatImagesToOpenClaw(names: string[]): string[] {
  if (!names.length) return [];
  const dir = openClawImagesDir();
  fs.mkdirSync(dir, { recursive: true });
  return names.map((name) => {
    const from = chatImages.filePath(name);
    if (!from || !fs.existsSync(from)) throw new ImageError('An image of this message is gone. Attach it again.');
    const to = path.join(dir, name);
    if (!fs.existsSync(to)) fs.copyFileSync(from, to);
    return to;
  });
}

/**
 * Saves the images of one message and hands them to OpenClaw: their names for the thread and their paths for the
 * turn. Nothing is left behind when either step fails.
 */
export function saveChatImages(images: PastedImage[]): { names: string[]; paths: string[] } {
  const names = chatImages.save(images);
  try {
    return { names, paths: handChatImagesToOpenClaw(names) };
  } catch (error) {
    chatImages.remove(names);
    throw error;
  }
}

export { ImageError };

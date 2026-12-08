'use client';

// Images in a chat with OpenClaw, the composer's side and the thread's: paste one into the field, drop one on the
// composer or pick one with the attach button; each shows as a thumbnail with a remove control above the words until
// the message goes; a sent message shows its images, each opening full size. Every OpenClaw chat composer in the
// Journal uses this one piece (the task's chats, the brief card's chat, Ask OpenClaw in Link a session), and they all
// send through postChat. The limits are Quick Capture's (lib/images/rules.ts), and so are the words of a refusal.
import React from 'react';
import { ImagePlus, X } from 'lucide-react';
import { chatImageUrl } from '@/lib/chat-images';
import { IMAGE_ACCEPT, IMAGE_WORDS, imageProblem, MAX_IMAGES } from '@/lib/images/rules';

export interface DraftImage { key: string; url: string; file: File }

export interface ChatImagesDraft {
  list: DraftImage[];
  /** The last image that could not be taken, in the composer's words. */
  error: string | null;
  /** Files are being dragged over the composer. */
  dragging: boolean;
  add: (files: File[]) => void;
  remove: (key: string) => void;
  clear: () => void;
  files: () => File[];
  /** For the field: a pasted image is taken; pasted text is left to the field. */
  onPaste: (event: React.ClipboardEvent) => void;
  /** For the composer around the field: files dropped on it are taken. */
  dropProps: { onDragOver: (event: React.DragEvent) => void; onDragLeave: (event: React.DragEvent) => void; onDrop: (event: React.DragEvent) => void };
}

const hasFiles = (event: React.DragEvent) => [...(event.dataTransfer?.types ?? [])].includes('Files');

/** The images waiting to go with the next message. */
export function useChatImages(): ChatImagesDraft {
  const [list, setList] = React.useState<DraftImage[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const listRef = React.useRef(list);
  listRef.current = list;
  // Previews are object URLs; free whatever is still attached when the composer goes away.
  React.useEffect(() => () => listRef.current.forEach((image) => URL.revokeObjectURL(image.url)), []);

  const add = React.useCallback((files: File[]) => {
    if (!files.length) return;
    const good = files.filter((file) => !imageProblem([{ type: file.type, size: file.size }]));
    const bad = files.find((file) => imageProblem([{ type: file.type, size: file.size }]));
    const room = Math.max(0, MAX_IMAGES - listRef.current.length);
    const taken = good.slice(0, room).map((file) => ({ key: crypto.randomUUID(), url: URL.createObjectURL(file), file }));
    setError(bad ? imageProblem([{ type: bad.type, size: bad.size }]) : good.length > room ? IMAGE_WORDS.tooMany : null);
    if (!taken.length) return;
    listRef.current = [...listRef.current, ...taken];
    setList(listRef.current);
  }, []);
  const remove = React.useCallback((key: string) => {
    listRef.current.filter((image) => image.key === key).forEach((image) => URL.revokeObjectURL(image.url));
    listRef.current = listRef.current.filter((image) => image.key !== key);
    setList(listRef.current);
    setError(null);
  }, []);
  const clear = React.useCallback(() => {
    listRef.current.forEach((image) => URL.revokeObjectURL(image.url));
    listRef.current = [];
    setList([]);
    setError(null);
  }, []);
  const files = React.useCallback(() => listRef.current.map((image) => image.file), []);

  const onPaste = React.useCallback((event: React.ClipboardEvent) => {
    const pasted = [...(event.clipboardData?.items ?? [])]
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => !!file);
    if (!pasted.length) return;
    event.preventDefault();
    // Keep the Bugs/Features drawer's document-level paste listener from grabbing it too.
    event.stopPropagation();
    add(pasted);
  }, [add]);
  const dropProps = React.useMemo(() => ({
    onDragOver: (event: React.DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDragging(true); },
    onDragLeave: (event: React.DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); },
    onDrop: (event: React.DragEvent) => {
      setDragging(false);
      const dropped = [...(event.dataTransfer?.files ?? [])];
      if (!dropped.length) return;
      event.preventDefault();
      add(dropped);
    },
  }), [add]);

  return { list, error, dragging, add, remove, clear, files, onPaste, dropProps };
}

/**
 * POSTs one chat request: JSON, or multipart when images go with it (the JSON in `body`, the images as `images`),
 * as lib/chat-images-store.ts readChatPost reads it.
 */
export function postChat(url: string, body: object, images: File[] = []): Promise<Response> {
  if (!images.length) return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const form = new FormData();
  form.set('body', JSON.stringify(body));
  for (const image of images) form.append('images', image);
  // The browser sets the multipart boundary itself.
  return fetch(url, { method: 'POST', body: form });
}

/** The images waiting to go, above the words, each with its remove control. Nothing when there are none. */
export function DraftImages({ draft }: { draft: ChatImagesDraft }) {
  if (!draft.list.length) return null;
  return (
    <div className="cim-thumbs" aria-label="Images to send">
      {draft.list.map((image, i) => (
        <span key={image.key} className="cim-thumb">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL preview */}
          <img src={image.url} alt={`Image ${i + 1} to send`} />
          <button type="button" className="cim-x" onClick={() => draft.remove(image.key)} title="Remove image" aria-label={`Remove image ${i + 1}`}>
            <X aria-hidden="true" />
          </button>
        </span>
      ))}
    </div>
  );
}

/** The attach button and the file picker behind it. */
export function AttachImages({ draft, disabled }: { draft: ChatImagesDraft; disabled?: boolean }) {
  const input = React.useRef<HTMLInputElement>(null);
  const full = draft.list.length >= MAX_IMAGES;
  return (
    <>
      <button type="button" className="cim-attach" disabled={disabled || full} onClick={() => input.current?.click()}
        title={full ? IMAGE_WORDS.tooMany : 'Attach images (or paste or drop them here)'} aria-label="Attach images">
        <ImagePlus aria-hidden="true" />
      </button>
      <input ref={input} type="file" accept={IMAGE_ACCEPT} multiple hidden tabIndex={-1}
        onChange={(event) => { draft.add([...(event.currentTarget.files ?? [])]); event.currentTarget.value = ''; }} />
    </>
  );
}

/** The images a sent message carries, in the thread. Each opens full size in a new tab. */
export function SentImages({ names }: { names?: string[] }) {
  if (!names?.length) return null;
  return (
    <div className="cim-sent">
      {names.map((name, i) => (
        <a key={name} href={chatImageUrl(name)} target="_blank" rel="noopener noreferrer" title="Open full size">
          {/* eslint-disable-next-line @next/next/no-img-element -- a stored chat image, served as it is */}
          <img src={chatImageUrl(name)} alt={`Image ${i + 1} you sent`} loading="lazy" />
        </a>
      ))}
    </div>
  );
}

/**
 * The stylesheet, under one composer's root and in its colours (light literals, so lib/dark-css.ts can turn a
 * daylight one). `.cim-drop` goes on the composer while files are dragged over it.
 */
export function chatImagesCss(root: string, c: { ink: string; dim: string; line: string; accent: string; ground: string; chip: string; chipInk: string }): string {
  return `
${root} .cim-thumbs{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
${root} .cim-thumb{position:relative;flex:none;width:46px;height:46px}
${root} .cim-thumb img{display:block;width:100%;height:100%;object-fit:cover;border-radius:9px;border:1px solid ${c.line};background:${c.ground}}
${root} .cim-x{position:absolute;top:-6px;right:-6px;display:grid;place-items:center;width:18px;height:18px;padding:0;border-radius:50%;border:1px solid ${c.ground};background:${c.chip};color:${c.chipInk};cursor:pointer;opacity:0;transition:opacity .12s}
${root} .cim-x svg{width:11px;height:11px}
${root} .cim-thumb:hover .cim-x,${root} .cim-x:focus-visible{opacity:1}
${root} .cim-x:focus-visible{outline:2px solid ${c.accent};outline-offset:1px}
@media (pointer:coarse){${root} .cim-x{opacity:1;width:22px;height:22px}}
${root} .cim-attach{flex:none;display:grid;place-items:center;width:32px;height:32px;padding:0;border-radius:50%;border:1px solid transparent;background:none;color:${c.dim};cursor:pointer}
${root} .cim-attach svg{width:17px;height:17px}
${root} .cim-attach:hover:not(:disabled),${root} .cim-attach:focus-visible{color:${c.ink};border-color:${c.line};outline:0}
${root} .cim-attach:disabled{opacity:.4;cursor:default}
${root} .cim-drop{outline:2px dashed ${c.accent};outline-offset:2px}
${root} .cim-sent{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;max-width:92%;align-self:flex-end}
${root} .cim-sent a{display:block;border-radius:12px;overflow:hidden;border:1px solid ${c.line};background:${c.ground};line-height:0}
${root} .cim-sent a:focus-visible{outline:2px solid ${c.accent};outline-offset:2px}
${root} .cim-sent img{display:block;max-width:150px;max-height:120px;width:auto;height:auto;object-fit:cover}
${root} .cim-sent a:only-child img{max-width:240px;max-height:200px}
`;
}

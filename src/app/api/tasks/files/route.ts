import fs from 'fs';
import { Readable } from 'stream';
import { NextRequest, NextResponse } from 'next/server';
import { fromThisApp } from '@/lib/same-origin';
import { fileKind, fileName, fileType, PAGE_WIDTHS, pageWidth } from '@/lib/task-files';
import { framePage, PAGE_CSP, PAGE_MAX_BYTES, pageTheme } from '@/lib/task-page';
import { mergedInto } from '../merge/store';
import { fileBlockOf, fileMeta, findWorkspaceFile, findWorkspacePicture, pdfFacts, pdfPage } from './store';
import { readPageLayoutOf, readPageState } from './state/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// The real files of a task's work, for its workspace: a `file` block of the task names a file inside OpenClaw's
// workspace folder, and this shows it as it is. A path is taken from the request for one thing only: a picture
// OpenClaw shows in a chat or a markdown file by its path, which must be a PNG, JPEG, WebP or GIF (by its bytes) inside
// that folder; anything else is a task and one of its blocks. Only this app's own pages may ask (another site's page
// could otherwise read his files through his browser).

const fail = (status: number, error: string) => NextResponse.json({ success: false, error }, { status, headers: { 'Cache-Control': 'no-store' } });
const stream = (file: string) => Readable.toWeb(fs.createReadStream(file)) as unknown as ReadableStream<Uint8Array>;

/**
 * GET /api/tasks/files?id=<taskId>&block=<blockId>                what the file is now: { name, folder, kind, size, mtime, pages, ratio }
 *                                                                  (a page: also stateRev, stateBy of what he filled in on it)
 * GET /api/tasks/files?id=<taskId>&block=<blockId>&page=N&w=W     page N of a PDF as a PNG, W one of 320 | 1600 | 2400
 * GET /api/tasks/files?id=<taskId>&block=<blockId>&raw=1[&dl=1]   the file itself (dl: as a download)
 * GET /api/tasks/files?id=<taskId>&block=<blockId>&raw=1&theme=T  a page (an .html file): as its tab runs it, fenced
 * GET /api/tasks/files?path=<path>                                 a picture in the workspace folder by its path (`~/…`,
 *                                                                  absolute, or relative to the folder)
 */
export async function GET(request: NextRequest) {
  if (!fromThisApp(request.headers)) return fail(403, 'Only the Journal’s own pages may read a task’s files.');
  const params = request.nextUrl.searchParams;
  if (params.has('path')) {
    try {
      const picture = findWorkspacePicture(params.get('path') ?? '');
      if (!picture) return fail(404, 'There is no picture at that path in OpenClaw’s workspace folder.');
      return new NextResponse(stream(picture.abs), {
        headers: {
          'Content-Type': picture.type,
          'Content-Length': String(picture.size),
          'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName(picture.rel))}`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "sandbox; default-src 'none'",
        },
      });
    } catch (error) {
      console.error('task files: could not read a picture:', error);
      return fail(500, 'The picture could not be read.');
    }
  }
  const id = params.get('id');
  const blockId = params.get('block');
  if (!id || !blockId) return fail(400, 'Missing id or block.');
  try {
    const block = fileBlockOf(id, blockId);
    if (!block) return fail(404, 'This task has no file block with that id.');
    const file = findWorkspaceFile(block.path);
    if (!file) return fail(404, `The file is not in OpenClaw’s workspace folder any more: ${block.path}`);

    if (params.has('page')) {
      const page = Number(params.get('page'));
      const asked = Number(params.get('w'));
      const pdf = fileKind(file.rel) === 'pdf' ? await pdfFacts(file) : null;
      if (!pdf) return fail(415, 'This file has no pages that can be drawn.');
      if (!Number.isInteger(page) || page < 1 || page > pdf.pages) return fail(400, `The file has ${pdf.pages} page${pdf.pages === 1 ? '' : 's'}.`);
      const image = await pdfPage(file, page, pageWidth(Number.isFinite(asked) && asked > 0 ? asked : PAGE_WIDTHS[1]));
      if (!image) return fail(500, 'The page could not be drawn.');
      return new NextResponse(stream(image), {
        headers: {
          'Content-Type': 'image/png',
          'Content-Length': String(fs.statSync(image).size),
          // The address carries the file's version (v), so a page drawn once is good for as long as it is asked for.
          'Cache-Control': params.has('v') ? 'private, max-age=31536000, immutable' : 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    if (params.has('raw') && !params.has('dl') && fileKind(file.rel) === 'page') {
      if (file.size > PAGE_MAX_BYTES) return fail(413, 'This page is too big to run here: download it.');
      // A page runs only inside the tab's frame. Opened as an address of its own it would be a whole window it could
      // send away from, so a browser that says it is not framing it gets the file as a download.
      const dest = request.headers.get('sec-fetch-dest');
      if (!dest || dest === 'iframe') {
        // The arrangement he left goes in with the page, so its boxes are where he put them from the first paint.
        const html = framePage(fs.readFileSync(file.abs, 'utf-8'), { theme: pageTheme(params.get('theme')), layout: readPageLayoutOf(mergedInto(id), blockId) });
        return new NextResponse(html, {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            // An opaque origin that runs scripts and nothing more: it cannot reach the Journal or send anything out.
            'Content-Security-Policy': PAGE_CSP,
          },
        });
      }
    }

    if (params.has('raw')) {
      const kind = fileKind(file.rel);
      const inline = kind !== 'other' && kind !== 'page' && !params.has('dl');
      return new NextResponse(stream(file.abs), {
        headers: {
          'Content-Type': fileType(file.rel),
          'Content-Length': String(file.size),
          'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(fileName(file.rel))}`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          // Whatever the file holds, it runs nothing in this app's name. (A PDF is left to the browser's own viewer,
          // which will not open inside a sandbox.)
          ...(kind === 'pdf' ? {} : { 'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" }),
        },
      });
    }

    const meta = await fileMeta(file);
    if (meta.kind === 'page') {
      const state = readPageState(id, blockId);
      Object.assign(meta, { stateRev: state?.rev ?? null, stateBy: state?.by ?? null });
    }
    return NextResponse.json({ success: true, data: meta }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('task files: could not read:', error);
    return fail(500, 'The file could not be read.');
  }
}

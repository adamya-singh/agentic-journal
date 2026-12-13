// The page a request is about, for the routes a page's tab calls (its events, its live answers): the task as it is
// now (after a merge) and one of its `file` blocks that is a page. Only this app's own pages may ask: the page
// itself runs on an opaque origin and is refused here, as everywhere.
import { NextResponse, type NextRequest } from 'next/server';
import { fromThisApp } from '@/lib/same-origin';
import type { FileBlock } from '@/lib/shapes/work';
import { fileKind } from '@/lib/task-files';
import { mergedInto } from '../merge/store';
import { fileBlockOf } from './store';

export const fail = (status: number, error: string) => NextResponse.json({ success: false, error }, { status, headers: { 'Cache-Control': 'no-store' } });

export interface PageRef { taskId: string; block: string; file: FileBlock }

/** The page, or the answer that refuses the request. */
export function pageOf(request: NextRequest, asked: unknown, block: unknown): PageRef | NextResponse {
  if (!fromThisApp(request.headers)) return fail(403, 'Only the Journal’s own pages may reach a page’s events or live answers.');
  if (typeof asked !== 'string' || !asked || typeof block !== 'string' || !block || asked.length > 200 || block.length > 60) return fail(400, 'Missing id or block.');
  const taskId = mergedInto(asked);
  const file = fileBlockOf(taskId, block);
  if (!file || fileKind(file.path) !== 'page') return fail(404, 'This task has no page with that block id.');
  return { taskId, block, file };
}

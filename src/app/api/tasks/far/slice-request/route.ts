import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { FarSideError, resolveSliceRequest } from '@/lib/far-side/store';
import { authorized } from '@/app/api/bugs-features/route-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BodySchema = z.object({ id: z.string().trim().min(1).max(40), accept: z.boolean() });

/**
 * POST /api/tasks/far/slice-request
 * { id, accept }. Adamya answers OpenClaw's request to repurpose one of his far-side slices. Accepted, the slice takes
 * the new name and stays his, and its tasks are ranked again; declined, nothing changes. 404 for an unknown request,
 * 409 for one already answered.
 */
export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ success: false, error: 'A same-origin request is required.' }, { status: 403 });
  try {
    const parsed = BodySchema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Say which request and the answer: { id, accept }.' }, { status: 400 });
    resolveSliceRequest(parsed.data.id, parsed.data.accept);
    return NextResponse.json({ success: true });
  } catch (e) {
    const status = e instanceof FarSideError ? e.status : e instanceof SyntaxError ? 400 : 500;
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : 'Could not save that answer.' }, { status });
  }
}

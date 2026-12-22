import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorized } from '@/app/api/bugs-features/route-utils';
import { undoAdvance } from '../../advance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BodySchema = z.object({ listingId: z.string().min(1).max(200) });

/**
 * POST /api/jobs/thread/advance/undo { listingId } → { reopenedTaskId: string | null, removedTaskId: string | null, keptTaskId?, kept? }
 * Takes the job's last move back (thread/advance.ts undoAdvance): its finished step is open again, the step it made
 * is removed with its "interview scheduled" milestone, unless it was changed since: then both stay, and `kept` says so.
 * 409 once the next step is done, or the finished one was opened again by hand.
 */
export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ success: false, error: 'A same-origin request is required.' }, { status: 403 });
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'Send { listingId }.' }, { status: 400 });
  try {
    const result = await undoAdvance(parsed.data.listingId);
    if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, data: { reopenedTaskId: result.reopenedTaskId ?? null, removedTaskId: result.removedTaskId ?? null, ...(result.keptTaskId ? { keptTaskId: result.keptTaskId, kept: result.kept } : {}) } });
  } catch (error) {
    console.error('Unable to undo the job thread move:', error);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'That did not run' }, { status: 500 });
  }
}

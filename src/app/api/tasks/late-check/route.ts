import { after, NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  acceptLateCheck,
  declineLateCheck,
  lateCheckCliDeps,
  retryLateCheck,
  runLateCheckTurn,
  startLateCheck,
  type LateAnswerResult,
} from './run';
import { shownLateChecks } from './card';

const BodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), taskId: z.string().trim().min(1) }),
  z.object({ action: z.literal('accept'), id: z.string().min(1) }),
  z.object({ action: z.literal('decline'), id: z.string().min(1) }),
  z.object({ action: z.literal('retry'), id: z.string().min(1) }),
]);

const STATUS = { 'not-found': 404, 'not-overdue': 409, busy: 409, conflict: 409, failed: 409 } as const;

function answer(result: LateAnswerResult) {
  return result.ok
    ? NextResponse.json({ success: true, record: result.record, ...(result.undo ? { undo: result.undo } : {}) })
    : NextResponse.json({ success: false, error: result.error }, { status: STATUS[result.code] });
}

/**
 * GET /api/tasks/late-check
 * OpenClaw's checks on overdue tasks and its "looks done" cards: every open one (thinking, proposed, failed), plus ones closed in the last
 * minute so the page can show what accepting did. Oldest first.
 */
export async function GET() {
  try {
    return NextResponse.json({ success: true, data: { records: shownLateChecks() } });
  } catch (error) {
    console.error('Error reading late checks:', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/tasks/late-check
 * { action: 'create', taskId }   ask OpenClaw whether an overdue task still matters; returns the thinking record
 * { action: 'retry', id }        ask again (a failed check, or a proposal to redo); returns the thinking record
 * { action: 'accept', id }       apply the proposal (done / let go / new date / keep); returns the accepted record, and
 *                                for a "looks done" card `undo`: the receipt POST /api/tasks/done-at/undo takes back
 * { action: 'decline', id }      drop it; the task is untouched
 */
export async function POST(request: NextRequest) {
  try {
    const parsed = BodySchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
    }
    const body = parsed.data;
    const now = new Date();

    if (body.action === 'create') {
      const started = startLateCheck(body.taskId, { auto: false }, now);
      if (!started.ok) return NextResponse.json({ success: false, error: started.error }, { status: STATUS[started.code] });
      after(() => runLateCheckTurn(started.record.id, lateCheckCliDeps));
      return NextResponse.json({ success: true, record: started.record });
    }
    if (body.action === 'retry') {
      const result = retryLateCheck(body.id, now);
      if (result.ok) after(() => runLateCheckTurn(result.record.id, lateCheckCliDeps));
      return answer(result);
    }
    if (body.action === 'decline') return answer(declineLateCheck(body.id, now));
    return answer(await acceptLateCheck(body.id, now));
  } catch (error) {
    console.error('Error handling late check:', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}

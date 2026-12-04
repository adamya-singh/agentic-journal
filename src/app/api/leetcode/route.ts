import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorized } from '@/app/api/bugs-features/route-utils';
import { syncAccount } from '@/lib/leetcode/account';
import { LeetCodeError, ensureToday, readStore, repick, report, setScore, setUsername, viewOf } from '@/lib/leetcode/store';
import { OUTCOMES } from '@/lib/leetcode/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SYNC_EVERY_MS = 10 * 60_000;

const answer = (now = new Date()) => NextResponse.json({ success: true, data: viewOf(now) }, { headers: { 'Cache-Control': 'no-store' } });
const refuse = (e: unknown) => {
  if (e instanceof LeetCodeError) return NextResponse.json({ success: false, error: e.message }, { status: e.status });
  if (e instanceof z.ZodError) return NextResponse.json({ success: false, error: e.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join(' ') }, { status: 400 });
  console.error('LeetCode request failed:', e);
  return NextResponse.json({ success: false, error: e instanceof Error ? e.message : 'The LeetCode record could not be changed.' }, { status: 500 });
};

/**
 * GET /api/leetcode: what the workspace shows. Today gets a problem by the rule if OpenClaw has not picked one yet,
 * and his public LeetCode profile is read in the background when it was last read over 10 minutes ago.
 */
export async function GET() {
  try {
    const now = new Date();
    ensureToday(now);
    const store = readStore();
    const last = store.account.syncedAt ? Date.parse(store.account.syncedAt) : 0;
    if (store.username && now.getTime() - last > SYNC_EVERY_MS) void syncAccount(now);
    return answer(now);
  } catch (e) { return refuse(e); }
}

const BodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('report'), outcome: z.enum(OUTCOMES), minutes: z.number().int().min(0).max(600).nullable().optional(), note: z.string().max(2000).optional() }),
  z.object({ action: z.literal('score'), topic: z.string().trim().min(1).max(40), score: z.number().min(1).max(10), why: z.string().max(300).optional() }),
  z.object({ action: z.literal('username'), username: z.string().max(200) }),
  z.object({ action: z.literal('repick') }),
  z.object({ action: z.literal('sync') }),
]);

/**
 * POST /api/leetcode: one change, then the view again.
 * {action: 'report', outcome, minutes, note} · {action: 'score', topic, score, why?} · {action: 'username', username} ·
 * {action: 'repick'} · {action: 'sync'} (waits for his profile to be read)
 */
export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ success: false, error: 'A same-origin request is required.' }, { status: 403 });
  try {
    const body = await req.json().catch(() => null);
    const parsed = BodySchema.safeParse(body);
    if (!parsed.success) throw new LeetCodeError('Unknown change. Use report {outcome, minutes, note}, score {topic, score, why}, username {username}, repick or sync.');
    const input = parsed.data;
    const now = new Date();
    switch (input.action) {
      case 'report': report({ outcome: input.outcome, minutes: input.minutes ?? null, note: input.note ?? '' }, now); break;
      case 'score': setScore(input.topic, input.score, input.why ?? '', 'you', now); break;
      case 'username': {
        const name = setUsername(input.username);
        if (name) await syncAccount(now);
        break;
      }
      case 'repick': repick(now); break;
      case 'sync': await syncAccount(now); break;
    }
    return answer(now);
  } catch (e) { return refuse(e); }
}

// The GET and POST of a practice track's API (/api/leetcode, /api/tensortonic): one handler, given the track, so the
// two routes answer alike. Not a route itself: each track's route.ts exports what this returns.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorized } from '@/app/api/bugs-features/route-utils';
import { PracticeError } from '@/lib/practice/error';
import { practice } from '@/lib/practice/practice';
import type { Track } from '@/lib/practice/track';
import { OUTCOMES } from '@/lib/practice/types';

const SYNC_EVERY_MS = 10 * 60_000;

const BodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('report'), outcome: z.enum(OUTCOMES), minutes: z.number().int().min(0).max(600).nullable().optional(), note: z.string().max(2000).optional() }),
  z.object({ action: z.literal('score'), topic: z.string().trim().min(1).max(40), score: z.number().min(1).max(10), why: z.string().max(300).optional() }),
  z.object({ action: z.literal('username'), username: z.string().max(200) }),
  z.object({ action: z.literal('repick') }),
  z.object({ action: z.literal('sync') }),
  z.object({ action: z.literal('plan'), paid: z.boolean() }),
]);

export function practiceRoutes(track: Track) {
  const p = practice(track);
  const changes = `report {outcome, minutes, note}, score {topic, score, why}, ${track.account ? 'username {username}, ' : ''}plan {paid}, repick${track.account ? ' or sync' : ''}`;

  const answer = (now = new Date()) => NextResponse.json({ success: true, data: p.viewOf(now) }, { headers: { 'Cache-Control': 'no-store' } });
  const refuse = (e: unknown) => {
    if (e instanceof PracticeError) return NextResponse.json({ success: false, error: e.message }, { status: e.status });
    if (e instanceof z.ZodError) return NextResponse.json({ success: false, error: e.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join(' ') }, { status: 400 });
    console.error(`${track.name} request failed:`, e);
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : `The ${track.name} record could not be changed.` }, { status: 500 });
  };

  /**
   * GET: what the workspace shows. Today gets a problem by the rule if OpenClaw has not picked one yet, and on a track
   * with a public profile, the profile is read in the background when it was last read over 10 minutes ago.
   */
  async function GET() {
    try {
      const now = new Date();
      p.ensureToday(now);
      if (track.account) {
        const store = p.readStore();
        const last = store.account.syncedAt ? Date.parse(store.account.syncedAt) : 0;
        if (store.username && now.getTime() - last > SYNC_EVERY_MS) void p.syncAccount(now).catch((e) => console.error(`${track.name} sync failed:`, e));
      }
      return answer(now);
    } catch (e) { return refuse(e); }
  }

  /**
   * POST: one change, then the view again.
   * {action: 'report', outcome, minutes, note} · {action: 'score', topic, score, why?} · {action: 'plan', paid} ·
   * {action: 'repick'} · {action: 'username', username} and {action: 'sync'} (waits for his profile to be read;
   * refused on a track with no profile the Journal can read)
   */
  async function POST(req: NextRequest) {
    if (!authorized(req)) return NextResponse.json({ success: false, error: 'A same-origin request is required.' }, { status: 403 });
    try {
      const body = await req.json().catch(() => null);
      const parsed = BodySchema.safeParse(body);
      if (!parsed.success) throw new PracticeError(`Unknown change. Use ${changes}.`);
      const input = parsed.data;
      const now = new Date();
      switch (input.action) {
        case 'report': p.report({ outcome: input.outcome, minutes: input.minutes ?? null, note: input.note ?? '' }, now); break;
        case 'score': p.setScore(input.topic, input.score, input.why ?? '', 'you', now); break;
        case 'username': {
          const name = p.setUsername(input.username);
          if (name) await p.syncAccount(now);
          break;
        }
        case 'repick': p.repick(now); break;
        case 'sync': await p.syncAccount(now); break;
        case 'plan': p.setPaidToo(input.paid); break;
      }
      return answer(now);
    } catch (e) { return refuse(e); }
  }

  return { GET, POST };
}

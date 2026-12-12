import { NextResponse } from 'next/server';
import { ClockStoryError, clockStoriesView } from '@/lib/clock-stories/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/clock/stories: the stories the phone clock shows now (OpenClaw writes them), and how long each stays. */
export async function GET() {
  try {
    return NextResponse.json({ success: true, data: clockStoriesView() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    const status = e instanceof ClockStoryError ? e.status : 500;
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : 'Could not read the clock stories.' }, { status });
  }
}

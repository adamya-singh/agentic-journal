import { NextResponse } from 'next/server';
import { readGpuQueue } from '@/lib/experiments/queue-read';
import { readGpuHistory, weekSummary } from '@/lib/experiments/gpu-history';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HOURS = [1, 6, 24, 168, 720];

/**
 * GET /api/experiments/gpu?hours=6: what the GPU's workspace shows. `queue` is the line at the GPU now, `history`
 * the last 1, 6, 24, 168 or 720 hours as evenly spaced points (never closer than a minute: there are two readings a
 * minute) with what was on it, `week` the last 7 days in short.
 */
export async function GET(request: Request) {
  const asked = Number(new URL(request.url).searchParams.get('hours'));
  const hours = HOURS.includes(asked) ? asked : 6;
  const queue = await readGpuQueue();
  const now = Date.now();
  return NextResponse.json({ success: true, data: { queue, history: readGpuHistory(hours, now, queue.gpu, Math.min(360, hours * 60), queue.machine), week: weekSummary(now) } }, { headers: { 'Cache-Control': 'no-store' } });
}

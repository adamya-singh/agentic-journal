import { NextResponse } from 'next/server';
import { readGpuQueue } from '@/lib/experiments/queue-read';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/experiments/queue: the line at the GPU, the experiment on it first (lib/experiments/queue.ts's GpuQueueView). */
export async function GET() {
  return NextResponse.json({ success: true, data: await readGpuQueue() }, { headers: { 'Cache-Control': 'no-store' } });
}

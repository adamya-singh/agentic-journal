import { NextResponse } from 'next/server';
import { ExperimentError } from '@/lib/experiments/store';
import { writeLaunchPlan } from '@/lib/experiments/launches';
import { monitorView, sendLaunch } from '@/lib/experiments/launch-pc';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
const refuse = (e: unknown) => NextResponse.json(
  { success: false, error: e instanceof Error ? e.message : 'The launch could not be changed.' },
  { status: e instanceof ExperimentError ? e.status : 500 },
);

/**
 * GET /api/experiments/launch?id=75: what its launch panel shows (lib/experiments/launches.ts's MonitorView): the
 * plan and its planSha, its place in the GPU's queue, and once sent its runs and live charts. null when it has no plan.
 */
export async function GET(request: Request) {
  try { return answer(await monitorView(new URL(request.url).searchParams.get('id') ?? '')); } catch (e) { return refuse(e); }
}

/** PUT /api/experiments/launch {id, plan}: the plan it will be sent with (LaunchPlan), or null to remove it. */
export async function PUT(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { id?: unknown; plan?: unknown } | null;
    if (!body || typeof body.id !== 'string' || body.plan === undefined) throw new ExperimentError('Send {id, plan}.');
    return answer(writeLaunchPlan(body.id, body.plan));
  } catch (e) { return refuse(e); }
}

/**
 * POST /api/experiments/launch {id, action: 'send', planSha, position: 'end' | 'next'}: sends all its jobs to the
 * queue, once (a second send gets 409). {id, action: 'check'} asks the training machine about a send whose answer was
 * lost. Answers with the launch as it stands after.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { id?: unknown; action?: unknown; planSha?: unknown; position?: unknown } | null;
    if (!body || typeof body.id !== 'string' || (body.action !== 'send' && body.action !== 'check')) throw new ExperimentError("Send {id, action: 'send' | 'check', planSha, position}.");
    const position = body.position ?? 'end';
    if (body.action === 'send' && position !== 'end' && position !== 'next') throw new ExperimentError("position is 'end' or 'next'.");
    return answer(await sendLaunch(body.id, body.action, typeof body.planSha === 'string' ? body.planSha : '', position as 'end' | 'next'));
  } catch (e) { return refuse(e); }
}

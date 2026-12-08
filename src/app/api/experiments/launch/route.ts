import { NextResponse } from 'next/server';
import { ExperimentError, askedProject } from '@/lib/experiments/projects';
import { namedExperiment } from '@/lib/experiments/store';
import { writeLaunchPlan } from '@/lib/experiments/launches';
import { monitorView, sendLaunch } from '@/lib/experiments/launch-pc';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// `experiment`: the one asked about, by its key (`id`), the number it is shown by (null before it starts) and its planned number (`plan`, "P13" while it is planned, else null); any of the three may be sent as `id`.
const answer = (data: unknown, experiment: { id: string; number: string | null; plan: string | null } | null = null) => NextResponse.json({ success: true, data, experiment }, { headers: { 'Cache-Control': 'no-store' } });
const refuse = (e: unknown) => NextResponse.json(
  { success: false, error: e instanceof Error ? e.message : 'The launch could not be changed.' },
  { status: e instanceof ExperimentError ? e.status : 500 },
);

/**
 * GET /api/experiments/launch?id=75&project=so-arm-101 (no project: SO-ARM-101): what its launch panel shows
 * (lib/experiments/launches.ts's MonitorView): the plan and its planSha, its place in the GPU's queue, and once sent
 * its runs and live charts. null when it has no plan, as every experiment of a project without launch tools.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const project = askedProject(params.get('project'));
    return answer(await monitorView(params.get('id') ?? '', project), namedExperiment(params.get('id') ?? '', project));
  } catch (e) { return refuse(e); }
}

/** PUT /api/experiments/launch {id, plan, project?}: the plan it will be sent with (LaunchPlan), or null to remove it. */
export async function PUT(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { id?: unknown; plan?: unknown; project?: unknown } | null;
    if (!body || typeof body.id !== 'string' || body.plan === undefined) throw new ExperimentError('Send {id, plan}.');
    const project = askedProject(body.project);
    return answer(writeLaunchPlan(body.id, body.plan, new Date(), project), namedExperiment(body.id, project));
  } catch (e) { return refuse(e); }
}

/**
 * POST /api/experiments/launch {id, action: 'send', planSha, position: 'end' | 'next', project?}: sends all its jobs to the
 * queue, once (a second send gets 409). {id, action: 'check'} asks the training machine about a send whose answer was
 * lost. Answers with the launch as it stands after.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { id?: unknown; action?: unknown; planSha?: unknown; position?: unknown; project?: unknown } | null;
    if (!body || typeof body.id !== 'string' || (body.action !== 'send' && body.action !== 'check')) throw new ExperimentError("Send {id, action: 'send' | 'check', planSha, position}.");
    const position = body.position ?? 'end';
    if (body.action === 'send' && position !== 'end' && position !== 'next') throw new ExperimentError("position is 'end' or 'next'.");
    const project = askedProject(body.project);
    return answer(await sendLaunch(body.id, body.action, typeof body.planSha === 'string' ? body.planSha : '', position as 'end' | 'next', { project }), namedExperiment(body.id, project));
  } catch (e) { return refuse(e); }
}

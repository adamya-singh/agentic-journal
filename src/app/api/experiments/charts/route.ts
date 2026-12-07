import { NextResponse } from 'next/server';
import { ExperimentError, askedProject } from '@/lib/experiments/projects';
import { writeChartsSpec } from '@/lib/experiments/charts';
import { chartsView } from '@/lib/experiments/launch-pc';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
const refuse = (e: unknown) => NextResponse.json(
  { success: false, error: e instanceof Error ? e.message : 'The charts could not be changed.' },
  { status: e instanceof ExperimentError ? e.status : 500 },
);

/**
 * GET /api/experiments/charts?id=61&project=so-arm-101 (no project: SO-ARM-101): what the charts band of its Write-up tab shows (lib/experiments/charts.ts's
 * ChartsView): where its runs are on W&B, and its charts with their lines. `fresh=1` reads an experiment that is
 * over again. null when no charts were chosen for it and it has no launch plan.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    return answer(await chartsView(params.get('id') ?? '', params.get('fresh') === '1', askedProject(params.get('project'))));
  } catch (e) { return refuse(e); }
}

/**
 * PUT /api/experiments/charts {id, charts, project?}: the charts chosen for an experiment, {results, wandb: {entity, project,
 * group}, charts: [up to 8]} (ChartsSpec), or null to go back to its launch plan's.
 */
export async function PUT(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { id?: unknown; charts?: unknown; project?: unknown } | null;
    if (!body || typeof body.id !== 'string' || body.charts === undefined) throw new ExperimentError('Send {id, charts}.');
    return answer(writeChartsSpec(body.id, body.charts, new Date(), askedProject(body.project)));
  } catch (e) { return refuse(e); }
}

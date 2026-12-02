import { NextResponse } from 'next/server';
import { ExperimentError } from '@/lib/experiments/store';
import { wandbPlace, writeChartsSpec } from '@/lib/experiments/charts';
import { chartsView } from '@/lib/experiments/launch-pc';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
const refuse = (e: unknown) => NextResponse.json(
  { success: false, error: e instanceof Error ? e.message : 'The charts could not be changed.' },
  { status: e instanceof ExperimentError ? e.status : 500 },
);

/**
 * GET /api/experiments/charts?id=61: what the charts band of its Write-up tab shows (lib/experiments/charts.ts's
 * ChartsView): where its runs are on W&B, and its charts with their lines. `fresh=1` reads an experiment that is
 * over again. null when no charts were chosen for it and it has no launch plan. `brief=1` answers with only
 * {wandbUrl, started}, and reads nothing from the training machine.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    if (params.get('brief') === '1') return answer(wandbPlace(params.get('id') ?? ''));
    return answer(await chartsView(params.get('id') ?? '', params.get('fresh') === '1'));
  } catch (e) { return refuse(e); }
}

/**
 * PUT /api/experiments/charts {id, charts}: the charts chosen for an experiment, {results, wandb: {entity, project,
 * group}, charts: [up to 8]} (ChartsSpec), or null to go back to its launch plan's.
 */
export async function PUT(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { id?: unknown; charts?: unknown } | null;
    if (!body || typeof body.id !== 'string' || body.charts === undefined) throw new ExperimentError('Send {id, charts}.');
    return answer(writeChartsSpec(body.id, body.charts));
  } catch (e) { return refuse(e); }
}

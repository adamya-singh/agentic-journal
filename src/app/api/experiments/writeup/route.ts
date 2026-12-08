import { NextResponse } from 'next/server';
import { ExperimentError, askedProject } from '@/lib/experiments/projects';
import { namedExperiment } from '@/lib/experiments/store';
import { readWriteup, writeWriteup } from '@/lib/experiments/writeups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// `experiment`: the one asked about, by its key (`id`), the number it is shown by (null before it starts) and its planned number (`plan`, "P13" while it is planned, else null); any of the three may be sent as `id`.
const answer = (data: unknown, experiment: { id: string; number: string | null; plan: string | null } | null = null) => NextResponse.json({ success: true, data, experiment }, { headers: { 'Cache-Control': 'no-store' } });
const refuse = (e: unknown) => NextResponse.json(
  { success: false, error: e instanceof Error ? e.message : 'The write-up could not be saved.' },
  { status: e instanceof ExperimentError ? e.status : 500 },
);

/** GET /api/experiments/writeup?id=53&project=so-arm-101: the write-up of one experiment (by its key or its number), or null. No project: SO-ARM-101. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const project = askedProject(params.get('project')), named = namedExperiment(params.get('id') ?? '', project);
    return answer(readWriteup(named?.id ?? params.get('id') ?? '', project), named);
  } catch (e) { return refuse(e); }
}

/** PUT /api/experiments/writeup {id, writeup, project?}: the whole write-up (lib/experiments/types.ts's Writeup, without `updated`), or null to remove it. */
export async function PUT(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { id?: unknown; writeup?: unknown; project?: unknown } | null;
    if (!body || typeof body.id !== 'string' || body.writeup === undefined) throw new ExperimentError('Send {id, writeup}.');
    const project = askedProject(body.project);
    return answer(writeWriteup(body.id, body.writeup, new Date(), project), namedExperiment(body.id, project));
  } catch (e) { return refuse(e); }
}

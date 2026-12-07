import { NextResponse } from 'next/server';
import { ExperimentError, askedProject } from '@/lib/experiments/projects';
import { readWriteup, writeWriteup } from '@/lib/experiments/writeups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
const refuse = (e: unknown) => NextResponse.json(
  { success: false, error: e instanceof Error ? e.message : 'The write-up could not be saved.' },
  { status: e instanceof ExperimentError ? e.status : 500 },
);

/** GET /api/experiments/writeup?id=53&project=so-arm-101: the write-up of one experiment, or null. No project: SO-ARM-101. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    return answer(readWriteup(params.get('id') ?? '', askedProject(params.get('project'))));
  } catch (e) { return refuse(e); }
}

/** PUT /api/experiments/writeup {id, writeup, project?}: the whole write-up (lib/experiments/types.ts's Writeup, without `updated`), or null to remove it. */
export async function PUT(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { id?: unknown; writeup?: unknown; project?: unknown } | null;
    if (!body || typeof body.id !== 'string' || body.writeup === undefined) throw new ExperimentError('Send {id, writeup}.');
    return answer(writeWriteup(body.id, body.writeup, new Date(), askedProject(body.project)));
  } catch (e) { return refuse(e); }
}

import { NextResponse } from 'next/server';
import { ExperimentError, askedProject } from '@/lib/experiments/projects';
import { changeNote, readNotes } from '@/lib/experiments/notes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const answer = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
const refuse = (e: unknown) => NextResponse.json(
  { success: false, error: e instanceof Error ? e.message : 'The note could not be saved.' },
  { status: e instanceof ExperimentError ? e.status : 500 },
);

/** GET /api/experiments/notes?project=qwen: his notes on a project (no project: SO-ARM-101), newest first (ProjectNote[]). */
export async function GET(request: Request) {
  try { return answer(readNotes(askedProject(new URL(request.url).searchParams.get('project')))); } catch (e) { return refuse(e); }
}

/**
 * POST /api/experiments/notes {project, id?, text}: no `id` adds a note (1 to 20,000 characters, trimmed); an `id`
 * with text changes that note's words (it keeps when it was written); an `id` with empty text removes it. Answers
 * with all the project's notes, newest first.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { project?: unknown; id?: unknown; text?: unknown } | null;
    if (!body) throw new ExperimentError('Send {project, id?, text}.');
    return answer(changeNote(askedProject(body.project), { id: body.id, text: body.text }));
  } catch (e) { return refuse(e); }
}

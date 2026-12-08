import { NextResponse } from 'next/server';
import { ExperimentError, addDirection, addExperiment, addProject, projectSummaries, readStore, removeExperiment, reviewExperiment, setDirectionActive, updateExperiment } from '@/lib/experiments/store';
import { askedProject } from '@/lib/experiments/projects';
import { experimentsView } from '@/lib/experiments/sunrise';
import { planReadiness } from '@/lib/experiments/launches';
import { experimentAnswer } from '@/lib/experiments/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Which launch plans can be sent is read from the Journal's own file; nothing here asks the training machine.
// When that file can't be read, each experiment is placed as its status says.
const plans = (project: string) => { try { return planReadiness(project); } catch { return undefined; } };
const view = (project: string) => experimentsView(readStore(project), new Date(), plans(project));
/** One project's record and sky, and the project switch (every project, with what waits in it). */
const answer = (project: string, extra: Record<string, unknown> = {}) => NextResponse.json(
  { success: true, data: view(project), projects: projectSummaries(), ...extra },
  { headers: { 'Cache-Control': 'no-store' } },
);
const refuse = (e: unknown) => NextResponse.json(
  { success: false, error: e instanceof Error ? e.message : 'The experiment record could not be changed.' },
  { status: e instanceof ExperimentError ? e.status : 500 },
);

/** GET /api/experiments?project=qwen: that project's record and its sky (no project: SO-ARM-101), and `projects`, the switch. */
export async function GET(request: Request) {
  try { return answer(askedProject(new URL(request.url).searchParams.get('project'))); } catch (e) { return refuse(e); }
}

/**
 * POST /api/experiments: one change to a project's record (`project`, SO-ARM-101 when left out), then that record again.
 * `id` is the experiment's key, its number or its planned number ("P13"). The changed experiment comes back as `experiment`, with its key as `id`
 * and the number it is shown by as `number` (null while it is planned or ready: it is given one when it starts), and
 * its planned number as `plan` ("P13" while it is planned or ready, else null).
 * {op: 'update', id, patch, seen?} · {op: 'review', id, reviewed: true | false} · {op: 'create', experiment?} · {op: 'remove', id} · {op: 'direction', id, active: true | false | null} · {op: 'add-direction', name}
 * · {op: 'add-project', name, root?}: a new project, empty; answers with its id as `project` and its record.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (body?.op === 'add-project') {
      const added = addProject({ name: body.name, ...(body.root === undefined ? {} : { root: body.root }) });
      return answer(added.id, { project: added.id });
    }
    const project = askedProject(body?.project);
    switch (body?.op) {
      // `seen`: he set the outcome himself, so its result is not new to him.
      case 'update': return answer(project, { experiment: experimentAnswer(updateExperiment(String(body.id), body.patch, { now, seen: body.seen === true, project })) });
      case 'review': {
        if (typeof body.reviewed !== 'boolean') throw new ExperimentError('Say whether the result is reviewed: true, or false to have it wait for him again.');
        return answer(project, { experiment: experimentAnswer(reviewExperiment(String(body.id), body.reviewed, now, project)) });
      }
      case 'create': return answer(project, { experiment: experimentAnswer(addExperiment(body.experiment, today, project)) });
      case 'remove': removeExperiment(String(body.id), project); return answer(project);
      case 'direction': {
        if (body.active !== null && typeof body.active !== 'boolean') throw new ExperimentError('Say whether the direction is on the sky: true, false, or null for "while it has recent work".');
        setDirectionActive(String(body.id), body.active, project);
        return answer(project);
      }
      case 'add-direction': return answer(project, { direction: addDirection({ name: body.name }, project) });
      default: throw new ExperimentError('Unknown change. Use update, review, create, remove, direction, add-direction or add-project.');
    }
  } catch (e) { return refuse(e); }
}

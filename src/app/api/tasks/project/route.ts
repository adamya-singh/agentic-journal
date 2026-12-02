import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { buildTimeline, ProjectInputSchema, projectId, projectProblems, STOPS_MAX, LABEL_MAX, type TaskProject } from '@/lib/task-project';
import { mergedInto } from '../merge/store';
import { projectFor, projectTasks } from './load';
import { mutateProjects, readProjects } from './store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Projects (lib/task-project.ts): several tasks that belong together, kept as one timeline that each of them
// shows. OpenClaw writes them from a task's chat when a task turns out to be one stage of several; nothing here
// changes a task.

/**
 * GET /api/tasks/project?taskId=<id> → { project, timeline } of the project that task is in, or null.
 * GET /api/tasks/project → every project with its timeline.
 */
export async function GET(request: NextRequest) {
  const taskId = request.nextUrl.searchParams.get('taskId');
  if (taskId) return NextResponse.json({ success: true, data: projectFor(mergedInto(taskId)) });
  const tasks = projectTasks();
  const all = Object.values(readProjects()).map((project) => ({ project, timeline: buildTimeline(project, tasks, null) }));
  return NextResponse.json({ success: true, data: all });
}

const BodySchema = z.discriminatedUnion('action', [
  ProjectInputSchema.extend({ action: z.literal('set') }),
  z.object({ action: z.literal('remove'), id: z.string().min(1).max(60) }),
]);
const USAGE = `Send { action: "set", id?, name, stops: [{ label, taskId?, date?: "YYYY-MM-DD", when?, done? }] } (2 to ${STOPS_MAX} stops in order, labels of ${LABEL_MAX} characters at most; "set" with an existing id replaces that project) or { action: "remove", id }.`;

/**
 * POST /api/tasks/project { action: 'set', id?, name, stops } → { project, timeline }: keeps the project, new or
 * replaced as a whole. { action: 'remove', id } forgets it; its tasks are untouched.
 */
export async function POST(request: NextRequest) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: USAGE }, { status: 400 });
  const body = parsed.data;
  if (body.action === 'remove') {
    const had = mutateProjects((projects) => { const was = projects[body.id]; delete projects[body.id]; return was; });
    return had
      ? NextResponse.json({ success: true, data: { removed: had.id } })
      : NextResponse.json({ success: false, error: `No project has the id ${body.id}.` }, { status: 404 });
  }
  const tasks = projectTasks();
  // A task since merged into another is named by where it went.
  const stops = body.stops.map((stop) => (stop.taskId ? { ...stop, taskId: mergedInto(stop.taskId) } : stop));
  const input = { name: body.name, stops };
  const now = new Date().toISOString();
  const result = mutateProjects((projects) => {
    let id = body.id ?? projectId(body.name);
    // A new project whose name gives an id already taken gets the next free one.
    if (!body.id) for (let n = 2; projects[id]; n++) id = `${projectId(body.name).slice(0, 56)}-${n}`;
    const problems = projectProblems(input, id, Object.values(projects), (taskId) => taskId in tasks.open || taskId in tasks.done);
    if (problems.length) return { problems };
    const project: TaskProject = { id, name: body.name, stops, createdAt: projects[id]?.createdAt ?? now, updatedAt: now };
    projects[id] = project;
    return { project };
  });
  if ('problems' in result) return NextResponse.json({ success: false, error: result.problems!.join(' ') }, { status: 409 });
  return NextResponse.json({ success: true, data: { project: result.project, timeline: buildTimeline(result.project!, tasks, null) } });
}

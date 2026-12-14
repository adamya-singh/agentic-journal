import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorized } from '@/app/api/bugs-features/route-utils';
import type { JobStepTask } from '@/lib/types';
import { stepKindOf, storedSteps } from '@/lib/interviews/thread';
import { mutateJobApplicationsStore } from '../application-store-utils';
import { adoptable, adoptThread, AdoptError } from './adopt';
import { allSteps, journalTasks, loadThread } from './load';
import { readTaskWorkFile } from '../../tasks/work/store';
import { waitsBesideStepQuestions } from '@/lib/task-work';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A job's thread, by its workspace id: GET /api/jobs/thread?id=job-<listingId>. */
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id') ?? '';
  try {
    // What OpenClaw's work record says the job waits on, when it waits (also while it only asks whether a step took place).
    const record = readTaskWorkFile().records[id];
    const waits = record?.status === 'waiting' || waitsBesideStepQuestions(record);
    const waiting = waits && record?.waiting ? { on: record.waiting.on, since: record.waiting.since, checkAfter: record.waiting.checkAfter } : undefined;
    const thread = loadThread(id, waiting ? { waiting } : {});
    if (!thread) return NextResponse.json({ success: false, error: 'No job goes by that id' }, { status: 404 });
    return NextResponse.json({ success: true, data: thread });
  } catch (error) {
    console.error('Unable to read the job thread:', error);
    return NextResponse.json({ success: false, error: 'Unable to read the job thread' }, { status: 500 });
  }
}

const ActionSchema = z.discriminatedUnion('action', [
  // Writes every tie that is only a link in a task's notes onto its application, so it no longer depends on the notes.
  z.object({ action: z.literal('backfill'), dryRun: z.boolean().default(true) }),
  // A job takes over its steps' chats, tabs and waiting state (adopt.ts). With no listingId: what each job not yet adopted would move.
  z.object({ action: z.literal('adopt'), listingId: z.string().min(1).max(200).optional(), dryRun: z.boolean().default(true) }),
]);

export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ success: false, error: 'A same-origin request is required.' }, { status: 403 });
  let input: z.infer<typeof ActionSchema>;
  try {
    input = ActionSchema.parse(await request.json());
  } catch (error) {
    const message = error instanceof z.ZodError ? error.errors[0]?.message : 'Invalid request';
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }
  try {
    if (input.action === 'adopt') {
      return NextResponse.json({ success: true, data: input.listingId ? adoptThread(input.listingId, input.dryRun) : { dryRun: true, jobs: adoptable() } });
    }
    return NextResponse.json({ success: true, data: await backfill(input.dryRun) });
  } catch (error) {
    if (error instanceof AdoptError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'That did not run' }, { status: 500 });
  }
}

async function backfill(dryRun: boolean) {
  const { open, done } = journalTasks();
  const tasks = new Map([...Object.values(done), ...open].map((task) => [task.id, task]));
  const now = new Date().toISOString();
  const added: { listingId: string; taskId: string; text: string; kind: JobStepTask['kind'] }[] = [];
  const plan = (applications: Awaited<ReturnType<typeof import('../application-store-utils').readJobApplicationsStore>>['applications'], write: boolean) => {
    for (const [taskId, listingId] of allSteps()) {
      const application = applications[listingId];
      if (!application || application.stepTasks?.some((step) => step.taskId === taskId)) continue;
      const task = tasks.get(taskId);
      // A pointer the application already holds carries its own kind and time; a linked task is read from its words.
      const stored = storedSteps(application).find((step) => step.taskId === taskId);
      const step: JobStepTask = stored ?? { taskId, kind: stepKindOf(task?.text ?? ''), createdAt: task?.completedAt ?? now };
      added.push({ listingId, taskId, text: task?.text ?? '', kind: step.kind });
      if (write) application.stepTasks = [...(application.stepTasks ?? []), step].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
  };
  if (dryRun) plan((await import('../application-store-utils')).readJobApplicationsStore().applications, false);
  else await mutateJobApplicationsStore((data) => plan(data.applications, true));
  return { dryRun, added };
}

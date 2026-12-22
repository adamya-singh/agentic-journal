import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorized } from '@/app/api/bugs-features/route-utils';
import { readJobListings } from '../job-store-utils';
import { readJobApplicationsStore } from '../application-store-utils';
import { readExtras } from '../overview/store';
import { gmailLink } from '../assessment-task-utils';
import { journalTasks } from '../thread/load';
import { readThreads } from '../thread/store';
import { jobThreadId } from '@/lib/interviews/thread';
import { taskLink } from '@/lib/task-link';
import { mutateInterviews, readInterviews } from '@/lib/interviews/store';
import { buildCasebook } from '@/lib/interviews/view';
import { addPerson, NOTE_KINDS, resolveFlag, saveNote, setDomain, setRound } from '@/lib/interviews/actions';
import type { NoteKind } from '@/lib/interviews/types';
import { noteStep, NoteStepSchema } from './note-step';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const source = () => ({ listings: readJobListings().listings, applications: readJobApplicationsStore().applications });

export async function GET() {
  try {
    const { listings, applications } = source();
    const data = buildCasebook({ index: readInterviews(), listings, applications, milestones: readExtras().milestones, tasks: journalTasks(), mail: gmailLink });
    // A job whose thread is adopted opens as one workspace on the home page.
    const threads = readThreads();
    for (const p of data.processes) if (p.listingId && threads[p.listingId]?.adoptedAt) p.threadHref = taskLink(jobThreadId(p.listingId));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Unable to read the interviews casebook:', error);
    return NextResponse.json({ success: false, error: 'Unable to read the casebook' }, { status: 500 });
  }
}

const Key = z.string().min(1).max(200);
const ActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save-note'), process: Key, noteId: z.string().max(200).optional(), title: z.string().trim().max(200).optional(),
    kind: z.enum(NOTE_KINDS as [NoteKind, ...NoteKind[]]).optional(), round: z.string().max(200).optional(), body: z.string().max(400_000),
  }).merge(NoteStepSchema),
  // A note scripts/interviews.ts saved itself (it works while the server is down): what it does to its job's steps.
  z.object({ action: z.literal('note-saved'), process: Key, noteId: z.string().min(1).max(200) }).merge(NoteStepSchema),
  z.object({
    action: z.literal('set-round'), process: Key, id: z.string().min(1).max(200), name: z.string().trim().max(120).optional(),
    at: z.string().datetime({ offset: true }).optional(), time: z.string().max(60).optional(), duration: z.string().max(60).optional(),
    people: z.array(z.string().trim().min(1).max(120)).max(12).optional(), format: z.string().max(200).optional(), note: z.string().max(1000).optional(),
  }),
  z.object({ action: z.literal('add-person'), process: Key, name: z.string().trim().min(2).max(120), role: z.string().trim().max(120).optional(), email: z.string().trim().max(200).optional() }),
  z.object({ action: z.literal('resolve-flag'), process: Key, flagId: z.string().min(1), option: z.string().min(1) }),
  z.object({ action: z.literal('set-domain'), company: z.string().trim().min(1).max(200), domain: z.string().trim().min(3).max(253) }),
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
  if (input.action === 'note-saved') return NextResponse.json({ success: true, data: { step: await noteStep(input.process, input.noteId, input) } });
  const change = input;
  try {
    const src = source();
    const data = await mutateInterviews((index) => {
      switch (change.action) {
        case 'save-note': {
          const note = saveNote(index, { key: change.process, noteId: change.noteId, title: change.title, kind: change.kind, round: change.round, body: change.body, author: 'you' }, src);
          const process = index.processes.find((p) => p.notes.includes(note))!;
          return { processId: process.id, note: { id: note.id, bytes: note.bytes } };
        }
        case 'set-round': {
          const { process, ...rest } = change;
          const { action, ...round } = rest;
          void action;
          return { round: setRound(index, process, round, src) };
        }
        case 'add-person':
          addPerson(index, change.process, { name: change.name, role: change.role, email: change.email }, src);
          return { ok: true };
        case 'resolve-flag':
          resolveFlag(index, change.process, change.flagId, change.option);
          return { ok: true };
        case 'set-domain':
          return { domain: setDomain(index, change.company, change.domain) };
      }
    });
    const step = change.action === 'save-note' && data.note ? await noteStep(data.processId, data.note.id, change) : null;
    return NextResponse.json({ success: true, data: step ? { ...data, step } : data });
  } catch (error) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'That did not save' }, { status: 400 });
  }
}

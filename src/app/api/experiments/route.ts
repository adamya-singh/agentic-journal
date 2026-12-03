import { NextResponse } from 'next/server';
import { ExperimentError, addDirection, addExperiment, readStore, removeExperiment, reviewExperiment, setDirectionActive, updateExperiment } from '@/lib/experiments/store';
import { experimentsView } from '@/lib/experiments/sunrise';
import { planReadiness } from '@/lib/experiments/launches';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Which launch plans can be sent is read from the Journal's own file; nothing here asks the training machine.
// When that file can't be read, each experiment is placed as its status says.
const plans = () => { try { return planReadiness(); } catch { return undefined; } };
const view = () => experimentsView(readStore(), new Date(), plans());
const answer = (extra: Record<string, unknown> = {}) => NextResponse.json({ success: true, data: view(), ...extra }, { headers: { 'Cache-Control': 'no-store' } });
const refuse = (e: unknown) => NextResponse.json(
  { success: false, error: e instanceof Error ? e.message : 'The experiment record could not be changed.' },
  { status: e instanceof ExperimentError ? e.status : 500 },
);

/** GET /api/experiments: the record, and the sky as Sunrise reads it. */
export async function GET() {
  try { return answer(); } catch (e) { return refuse(e); }
}

/**
 * POST /api/experiments: one change, then the record again.
 * {op: 'update', id, patch, seen?} · {op: 'review', id, reviewed: true | false} · {op: 'create', experiment?} · {op: 'remove', id} · {op: 'direction', id, active: true | false | null} · {op: 'add-direction', name}
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    switch (body?.op) {
      // `seen`: he set the outcome himself, so its result is not new to him.
      case 'update': return answer({ experiment: updateExperiment(String(body.id), body.patch, { now, seen: body.seen === true }) });
      case 'review': {
        if (typeof body.reviewed !== 'boolean') throw new ExperimentError('Say whether the result is reviewed: true, or false to have it wait for him again.');
        return answer({ experiment: reviewExperiment(String(body.id), body.reviewed, now) });
      }
      case 'create': return answer({ experiment: addExperiment(body.experiment, today) });
      case 'remove': removeExperiment(String(body.id)); return answer();
      case 'direction': {
        if (body.active !== null && typeof body.active !== 'boolean') throw new ExperimentError('Say whether the direction is on the sky: true, false, or null for "while it has recent work".');
        setDirectionActive(String(body.id), body.active);
        return answer();
      }
      case 'add-direction': return answer({ direction: addDirection({ name: body.name }) });
      default: throw new ExperimentError('Unknown change. Use update, review, create, remove, direction or add-direction.');
    }
  } catch (e) { return refuse(e); }
}

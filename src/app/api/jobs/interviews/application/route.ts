import { NextRequest, NextResponse } from 'next/server';
import { readJobApplicationsStore } from '../../application-store-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The long parts of one application for the Interviews page: the answers that were sent and the
 * form screenshots. The casebook itself carries only their counts, so it stays small.
 */
export async function GET(request: NextRequest) {
  const listingId = request.nextUrl.searchParams.get('listing') ?? '';
  try {
    const app = readJobApplicationsStore().applications[listingId];
    if (!app) return NextResponse.json({ success: false, error: 'No application for that posting' }, { status: 404 });
    const snap = app.submissionSnapshot;
    const answers = snap?.answers
      ?? app.questions.map((q) => ({ prompt: q.prompt, answer: q.answer, provenance: q.generatedAnswer ? 'generated' : q.resolution }));
    const screenshots = ((snap?.screenshots ?? app.screenshotCapture)?.screenshots ?? []).map((s) => ({
      id: s.id, label: s.label, pageNumber: s.pageNumber, capturedAt: s.capturedAt,
    }));
    return NextResponse.json({ success: true, data: { answers, screenshots, sent: !!snap && !snap.reconstructed } });
  } catch (error) {
    console.error('Unable to read the application for the casebook:', error);
    return NextResponse.json({ success: false, error: 'Unable to read the application' }, { status: 500 });
  }
}

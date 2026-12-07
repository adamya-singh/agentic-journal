import { NextResponse } from 'next/server';
import { backendDataDir } from '@/lib/backend-data';
import { appendLabel } from '../../../../../results/kit/labels';
import { readReview, saveReview } from '../../../../../results/kit/review';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NOTE_MAX = 500;

const items = (data: { items: unknown[] }) =>
  NextResponse.json({ success: true, data: { items: data.items } }, { headers: { 'Cache-Control': 'no-store' } });

/** The day's To review items. Writes nothing; the server's tick picks them. */
export async function GET() {
  try {
    return items(readReview(backendDataDir()));
  } catch (error) {
    console.error('Results review read failed:', error);
    return NextResponse.json({ success: false, error: 'To review could not be read.' }, { status: 500 });
  }
}

/** His Good or Bad on one item, with an optional note: kept on the item and added to labels.jsonl. A later press wins. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { id?: unknown; label?: unknown; note?: unknown } | null;
  const { id, label, note } = body ?? {};
  if (typeof id !== 'string' || (label !== 'good' && label !== 'bad') || (note !== undefined && typeof note !== 'string')) {
    return NextResponse.json({ success: false, error: 'Send an id, good or bad, and an optional note.' }, { status: 400 });
  }
  if (typeof note === 'string' && note.length > NOTE_MAX) {
    return NextResponse.json({ success: false, error: `A note is ${NOTE_MAX} characters at most.` }, { status: 400 });
  }
  try {
    const dataDir = backendDataDir();
    const review = readReview(dataDir);
    const item = review.items.find((i) => i.id === id);
    if (!item) return NextResponse.json({ success: false, error: 'That item is no longer in To review.' }, { status: 404 });
    item.label = label;
    item.note = note?.trim() || undefined;
    saveReview(dataDir, review);
    appendLabel(dataDir, {
      result: item.result,
      id: item.id,
      situation: item.situation,
      output: item.output,
      outputLength: item.outputLength,
      label,
      ...(item.note ? { note: item.note } : {}),
      at: new Date().toISOString(),
      producedAt: item.producedAt,
    });
    return items(review);
  } catch (error) {
    console.error('Results review save failed:', error);
    return NextResponse.json({ success: false, error: 'Not saved. Try again.' }, { status: 500 });
  }
}

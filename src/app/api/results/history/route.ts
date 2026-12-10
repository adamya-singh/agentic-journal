import { NextResponse } from 'next/server';
import { backendDataDir } from '@/lib/backend-data';
import { resultHistory } from '../../../../../results/kit/history';
import { readList } from '../../../../../results/kit/list';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * One result's history, newest first: `?result=<area.name>`, then `&before=<ISO>` (the `at` of the oldest one shown)
 * for older ones, `&limit=` (default 20, at most 200). Writes nothing.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const result = params.get('result') ?? '';
  try {
    const listed = readList().flatMap((area) => area.results).find((line) => line.id === result);
    if (!listed) return NextResponse.json({ success: false, error: `There is no result "${result}".` }, { status: 404 });
    const { entries, more } = resultHistory(backendDataDir(), result, {
      before: params.get('before') ?? undefined,
      limit: Number(params.get('limit') ?? 20),
    });
    return NextResponse.json(
      { success: true, data: { result, sentence: listed.sentence, entries, more } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Results history failed:', error);
    return NextResponse.json({ success: false, error: 'The history could not be read.' }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import { backendDataDir } from '@/lib/backend-data';
import { readList } from '../../../../results/kit/list';
import { buildReport } from '../../../../results/kit/report';
import { readState } from '../../../../results/kit/state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The results report from the last saved readings. Writes nothing. */
export async function GET() {
  try {
    const report = buildReport(readList(), readState(backendDataDir()), new Date());
    return NextResponse.json({ success: true, data: report }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Results report failed:', error);
    return NextResponse.json({ success: false, error: 'Results could not be read.' }, { status: 500 });
  }
}

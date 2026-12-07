import { NextResponse } from 'next/server';
import { backendDataDir } from '@/lib/backend-data';
import { readList } from '../../../../results/kit/list';
import { buildReport } from '../../../../results/kit/report';
import { readRuns } from '../../../../results/kit/runs';
import { readState } from '../../../../results/kit/state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The results report from the last saved live readings and test runs. Writes nothing. */
export async function GET() {
  try {
    const dataDir = backendDataDir();
    const report = buildReport(readList(), readState(dataDir), new Date(), readRuns(dataDir));
    return NextResponse.json({ success: true, data: report }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Results report failed:', error);
    return NextResponse.json({ success: false, error: 'Results could not be read.' }, { status: 500 });
  }
}

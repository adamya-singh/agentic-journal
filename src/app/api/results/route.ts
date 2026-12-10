import { NextResponse } from 'next/server';
import { backendDataDir } from '@/lib/backend-data';
import { recentMarks } from '../../../../results/kit/history';
import { readList } from '../../../../results/kit/list';
import { buildReport } from '../../../../results/kit/report';
import { readRuns } from '../../../../results/kit/runs';
import { readState } from '../../../../results/kit/state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** How many of its newest history entries each result's row carries, for the strip of marks on it. */
const STRIP = 10;

/** The results report from the last saved live readings and test runs, with each result's newest history marks. Writes nothing. */
export async function GET() {
  try {
    const dataDir = backendDataDir();
    const report = buildReport(readList(), readState(dataDir), new Date(), readRuns(dataDir), recentMarks(dataDir, STRIP));
    return NextResponse.json({ success: true, data: report }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Results report failed:', error);
    return NextResponse.json({ success: false, error: 'Results could not be read.' }, { status: 500 });
  }
}

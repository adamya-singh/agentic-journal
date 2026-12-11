import { NextRequest, NextResponse } from 'next/server';
import { hardwareView, isRange } from '@/lib/hardware/view';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The machine the Journal runs on: how it is now and its history over ?range= (d1, d7 or d30; a day unless said). */
export async function GET(request: NextRequest) {
  try {
    const asked = request.nextUrl.searchParams.get('range');
    return NextResponse.json(
      { success: true, data: hardwareView(isRange(asked) ? asked : 'd1') },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Hardware could not be read:', error);
    return NextResponse.json({ success: false, error: 'The hardware could not be read.' }, { status: 500 });
  }
}

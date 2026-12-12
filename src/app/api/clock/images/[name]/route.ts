import { NextRequest, NextResponse } from 'next/server';
import { clockImages } from '@/lib/clock-stories/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/clock/images/<name>: a picture of a clock story. Only names the clock's picture store made. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const image = clockImages.read(name);
  if (!image) return new NextResponse('Not found', { status: 404 });
  // Picture names are random and never reused, so each URL always means the same bytes.
  return new NextResponse(new Uint8Array(image.data), {
    headers: {
      'Content-Type': image.type,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

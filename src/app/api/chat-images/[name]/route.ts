import { NextRequest, NextResponse } from 'next/server';
import { chatImages } from '@/lib/chat-images-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/chat-images/<name>: an image he sent in a chat with OpenClaw. Only names the chat image store made. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const image = chatImages.read(name);
  if (!image) return new NextResponse('Not found', { status: 404 });
  // Image names are random and never reused, so each URL always means the same bytes.
  return new NextResponse(new Uint8Array(image.data), {
    headers: {
      'Content-Type': image.type,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

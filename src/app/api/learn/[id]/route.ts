import type { NextRequest } from 'next/server';
import { cardGET, cardPOST } from '../handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/**
 * /api/learn/[id]: one learning card's workspace (../handler.ts). GET: the LearnView. POST: report · score ·
 * repick · next · continue · answer · archive.
 */
export async function GET(_req: NextRequest, { params }: Context) {
  return cardGET((await params).id);
}
export async function POST(req: NextRequest, { params }: Context) {
  return cardPOST(req, (await params).id);
}

import { listGET, listPOST } from './handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * /api/learn: the learning cards (handler.ts). GET: { cards, building }. POST {prompt}: a new card, its build
 * launched; { cards, building, id }.
 */
export const GET = listGET;
export const POST = listPOST;

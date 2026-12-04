import { practiceRoutes } from '@/app/api/practice/handler';
import { TENSORTONIC } from '@/lib/tensortonic/track';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * /api/tensortonic: the TensorTonic track of the daily practice (handler: app/api/practice/handler.ts).
 * GET: the view. POST: report · score · plan · repick · next; username and sync are refused (no public profile to read).
 */
export const { GET, POST } = practiceRoutes(TENSORTONIC);

import { practiceRoutes } from '@/app/api/practice/handler';
import { LEETCODE } from '@/lib/leetcode/track';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * /api/leetcode: the LeetCode track of the daily practice (handler: app/api/practice/handler.ts).
 * GET: the view. POST: report · score · plan · repick · next · username · sync.
 */
export const { GET, POST } = practiceRoutes(LEETCODE);

// Pure rules the Media page shares between its parts, moved out of the old /media page so
// they can be tested. Nothing here fetches or touches the DOM.
import { TIERS, isImdb, outOfSync, pendingCount, rankedList, unsorted } from '@/lib/media/ranking';
import type {
  Acquisition,
  AcquisitionView,
  HubDerived,
  MediaFormat,
  MediaJob,
  MediaTitle,
  MediaView,
  RankedTitle,
  Tier,
} from './types';

/** How long the IMDb worker may stay silent before pending changes read as "waiting". */
export const WORKER_STALE_MS = 120_000;

const isActive = (j: MediaJob) => j.status === 'queued' || j.status === 'running';

/**
 * A failure stays up until a newer job for the same title and action exists (by time, not list
 * order: older stores moved pending jobs to the front). Oldest first, at most the last three.
 */
export function visibleFailures(jobs: MediaJob[]): MediaJob[] {
  return jobs
    .filter(
      (j) =>
        j.status === 'failed' &&
        !jobs.some(
          (other) =>
            other !== j &&
            other.action === j.action &&
            other.titleId === j.titleId &&
            other.createdAt > j.createdAt,
        ),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-3);
}

/** IMDb titles are liked by your IMDb rating; YouTube videos by their ranking score. Both 7+. */
export function likedBy(rankOf: Map<string, RankedTitle>) {
  return (t: MediaTitle) =>
    (t.source === 'youtube' ? rankOf.get(t.id)?.score || 0 : t.yourRating || 0) >= 7;
}

/** Everything several parts of the page need, from one MediaView and the downloads. */
export function deriveHub(
  data: MediaView | undefined,
  downloads: Pick<AcquisitionView, 'requests'> | undefined,
  now = Date.now(),
): HubDerived {
  const jobs = data?.jobs || [];
  const activeJobs = jobs.filter(isActive);
  // YouTube imports have their own status; pendingJobs are IMDb requests.
  const pendingJobs = activeJobs.filter((j) => j.action !== 'youtube-sync');
  const ratingJobs = pendingJobs.filter((j) => j.action === 'rating');
  const ranked = data ? rankedList(data.ranking) : [];
  const rankOf = new Map(ranked.map((r) => [r.id, r]));
  const pendingTier = new Map<string, Tier>(
    data ? TIERS.flatMap((t) => data.ranking.pending[t].map((id) => [id, t] as const)) : [],
  );
  const titles = new Map<string, MediaTitle>();
  for (const t of [...(data?.dismissed || []), ...(data?.picks || []), ...(data?.library || [])])
    titles.set(t.id, t);
  const unsynced = data
    ? outOfSync(data.ranking, Object.fromEntries(data.library.map((t) => [t.id, t]))).filter(
        (x) => !ratingJobs.some((j) => j.titleId === x.id && j.rating === x.rating),
      )
    : [];
  const requests = downloads?.requests || {};
  return {
    ranked,
    rankOf,
    pendingTier,
    isLiked: likedBy(rankOf),
    activeJobs,
    pendingJobs,
    ratingJobs,
    failedJobs: visibleFailures(jobs),
    youtubeSyncing: activeJobs.some((j) => j.action === 'youtube-sync'),
    imdbSyncing: pendingJobs.some((j) => j.action === 'sync'),
    imdbWaiting:
      activeJobs.length > 0 &&
      (!data?.workerAt || now - Date.parse(data.workerAt) > WORKER_STALE_MS),
    rankLeft: data ? unsorted(data.ranking, data.library).length + pendingCount(data.ranking) : 0,
    unsynced,
    titleOf: (id) => titles.get(id),
    requestOf: (id) => requests[id],
    stuckDownloads: Object.values(requests).filter((r) => r.status === 'attention'),
  };
}

/** What a failed job is about, in the words the old page used. */
export function failedJobLabel(job: MediaJob, titleOf: (id: string) => MediaTitle | undefined) {
  if (job.titleId) return titleOf(job.titleId)?.title || 'A title';
  return job.action === 'youtube-sync' ? 'YouTube sync' : 'IMDb refresh';
}

/** The request that retries a failed job. The server checks current IMDb state first. */
export function retryRequest(job: MediaJob): { path: string; body: Record<string, unknown> } {
  if (job.action === 'youtube-sync') return { path: '/youtube/sync', body: {} };
  if (job.action === 'sync') return { path: '/sync', body: {} };
  return {
    path: '/action',
    body: {
      action: job.action,
      id: job.titleId,
      ...(job.action === 'rating' ? { rating: job.rating } : {}),
    },
  };
}

/** A retry is pointless while a job for the same title and action is queued or running. */
export const retryBlocked = (job: MediaJob, activeJobs: MediaJob[]) =>
  activeJobs.some((p) => p.action === job.action && p.titleId === job.titleId);

/** The old search: title, year and genres, case-insensitive. An empty query matches all. */
export function matchesQuery(t: MediaTitle, query: string) {
  return `${t.title} ${t.year || ''} ${(t.genres || []).join(' ')}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}

/** The old format select. */
export function matchesFormat(t: MediaTitle, format: MediaFormat) {
  if (format === 'all') return true;
  const youtube = t.source === 'youtube';
  if (format === 'youtube') return youtube;
  if (youtube) return false;
  if (format === 'tv') return /TV|Series|Episode/i.test(t.type || '');
  if (format === 'anime') return !!t.genres?.some((g) => /anime/i.test(g));
  return t.type === 'Movie';
}

/** Ranked titles first in rank order; the rest keep their order after them. */
export function byRank(titles: MediaTitle[], rankOf: Map<string, RankedTitle>) {
  return titles
    .map((t, i) => ({ t, i }))
    .sort(
      (a, b) =>
        (rankOf.get(a.t.id)?.rank ?? Infinity) - (rankOf.get(b.t.id)?.rank ?? Infinity) ||
        a.i - b.i,
    )
    .map(({ t }) => t);
}

/** The old card's rule for showing "I saw it", "Watchlist" and IMDb writes. */
export { isImdb };

/** Playable files of a download request: the first is what "Play" opens. */
export function playHref(r: Acquisition | undefined) {
  const first = r?.items[0];
  return r && first
    ? `/media/unwind/watch?id=${encodeURIComponent(r.id)}&ep=${encodeURIComponent(first.key)}`
    : undefined;
}

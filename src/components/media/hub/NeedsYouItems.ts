// Which things the foot line asks him about, and in what order. Pure: no fetching, no DOM.
// The rules come from the old /media page's status lines and failed-job rows, plus the
// download health the old downloads box showed.
import { failedJobLabel, retryBlocked } from './derive';
import type { AcquisitionView, HubDerived, MediaJob, MediaView } from './types';

export type NeedsYouKind = 'connect' | 'waiting' | 'failed' | 'warning' | 'downloads' | 'service';

export interface NeedsYouItem {
  key: string;
  kind: NeedsYouKind;
  /** The sentence. */
  text: string;
  /** The full text, as the element's hover title, when the sentence is cut (a failed job). */
  title?: string;
  /** The one action's label. Absent: the sentence itself is the button (`whole`) or there is none. */
  action?: string;
  /** The whole item is one button (downloads, services). */
  whole?: boolean;
  /** The action would do nothing useful now (the same request is already queued). */
  blocked?: boolean;
  /** The failed job a "Retry" re-queues. */
  job?: MediaJob;
}

export interface NeedsYouInput {
  data?: Pick<MediaView, 'account' | 'warning'>;
  downloads?: Pick<AcquisitionView, 'enabled' | 'services'>;
  derived: Pick<
    HubDerived,
    | 'failedJobs'
    | 'activeJobs'
    | 'pendingJobs'
    | 'imdbWaiting'
    | 'imdbSyncing'
    | 'stuckDownloads'
    | 'titleOf'
  >;
  /** The Library's On disk view is on screen: it shows the downloads that need him itself. */
  onDisk?: boolean;
}

/** How many items the foot line shows before the rest fold into "and N more". */
export const NEEDS_YOU_SHOWN = 3;

/** Service names as he knows them; the worker and the guard come first (the others report through them). */
const SERVICES: Record<string, { name: string; plural?: boolean }> = {
  worker: { name: 'The download worker' },
  guard: { name: 'The storage guard' },
  network: { name: 'The download network' },
  sonarr: { name: 'Sonarr' },
  radarr: { name: 'Radarr' },
  sources: { name: 'Download sources', plural: true },
  jellyfin: { name: 'Jellyfin' },
};
const SERVICE_ORDER = Object.keys(SERVICES);
const serviceName = (key: string) =>
  SERVICES[key] || { name: key.charAt(0).toUpperCase() + key.slice(1) };

/**
 * Download services that are not ready, the most basic first. Nothing while the media stack is
 * not set up at all (the Library tab shows the setup checklist then), and never the `setup`
 * entry itself.
 */
export function servicesDown(downloads: NeedsYouInput['downloads']): string[] {
  if (!downloads?.enabled) return [];
  return Object.entries(downloads.services || {})
    .filter(([key, s]) => key !== 'setup' && !s.ok)
    .map(([key]) => key)
    .sort((a, b) => rankOf(a) - rankOf(b));
}
const rankOf = (key: string) => {
  const i = SERVICE_ORDER.indexOf(key);
  return i < 0 ? SERVICE_ORDER.length : i;
};

/** "Sonarr is not answering", or "Sonarr and 2 other services are not answering". */
export function serviceSentence(keys: string[]): string {
  const first = serviceName(keys[0]);
  const others = keys.length - 1;
  if (!others) return `${first.name} ${first.plural ? 'are' : 'is'} not answering`;
  return `${first.name} and ${others} other ${others === 1 ? 'service' : 'services'} are not answering`;
}

/** The first sentence of a message ("Sign in to IMDb." of "Sign in to IMDb. It said 401."). */
export function firstSentence(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.match(/^.*?[.!?](?=\s|$)/)?.[0] || t;
}

/**
 * Everything that needs him, in the order the foot line shows it:
 * 1. downloads the manager reported a problem with (left out while the Library's On disk view,
 *    which lists them, is on screen);
 * 2. download services that are not ready;
 * 3. IMDb is not connected (once the page has loaded and there is no account);
 * 4. IMDb requests are queued but the IMDb connection has not reported for two minutes
 *    (YouTube imports alone do not count, as on the old page);
 * 5. each failed job still shown (no newer try of the same thing), oldest first, with Retry,
 *    blocked while the same request is queued: "<what>: <the error's first sentence>", the whole
 *    error as its hover title;
 * 6. the IMDb store's warning.
 */
export function needsYouItems({
  data,
  downloads,
  derived,
  onDisk,
}: NeedsYouInput): NeedsYouItem[] {
  const items: NeedsYouItem[] = [];
  const stuck = derived.stuckDownloads.length;
  if (stuck && !onDisk)
    items.push({
      key: 'downloads',
      kind: 'downloads',
      text: `${stuck.toLocaleString('en-US')} ${stuck === 1 ? 'download needs' : 'downloads need'} you`,
      whole: true,
    });
  const down = servicesDown(downloads);
  if (down.length)
    items.push({ key: 'service', kind: 'service', text: serviceSentence(down), whole: true });
  if (data && !data.account)
    items.push({
      key: 'connect',
      kind: 'connect',
      text: 'IMDb is not connected',
      action: 'Connect IMDb',
      blocked: derived.imdbSyncing,
    });
  if (derived.pendingJobs.length > 0 && derived.imdbWaiting)
    items.push({
      key: 'waiting',
      kind: 'waiting',
      text: 'Waiting for the IMDb connection. Your changes are queued.',
    });
  for (const job of derived.failedJobs) {
    const error = job.error?.trim() || 'It did not finish.';
    items.push({
      key: `failed:${job.id}`,
      kind: 'failed',
      text: `${failedJobLabel(job, derived.titleOf)}: ${firstSentence(error)}`,
      title: error,
      action: 'Retry',
      blocked: retryBlocked(job, derived.activeJobs),
      job,
    });
  }
  if (data?.warning)
    items.push({
      key: 'warning',
      kind: 'warning',
      text: data.warning,
      action: 'Refresh IMDb',
      blocked: derived.imdbSyncing,
    });
  return items;
}

/** The items shown now and how many fold into "and N more" (nothing folds once it is open). */
export function foldNeedsYou(items: NeedsYouItem[], open: boolean, max = NEEDS_YOU_SHOWN) {
  if (open || items.length <= max) return { shown: items, more: 0 };
  return { shown: items.slice(0, max), more: items.length - max };
}

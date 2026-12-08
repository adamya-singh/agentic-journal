// What "How it is tuned" says, from real data only. Pure, so the rows can be tested.
import { ago, shortDate, type CompassView } from '@/components/media/feed/api';
import type { FeedSummary } from '@/lib/media/feed-store';
import type { YouTubeSummary } from '@/lib/media/youtube-store';
import type { AcquisitionView, MediaView } from './types';

export interface TunedRow {
  label: string;
  value: string;
}

const list = (names: string[], max: number) => names.slice(0, max).join(', ');

/**
 * What the votes taught the feed: the topics it leans toward and holds back on (the learned
 * tag weights, as LearnedPanel showed them), then the creators it brings more and less of.
 * A row with nothing in it is left out.
 */
export function leanings(l: FeedSummary['learned']): TunedRow[] {
  const up = l.tags.filter((t) => t.w > 0).map((t) => t.tag);
  const down = l.tags
    .filter((t) => t.w < 0)
    .sort((a, b) => a.w - b.w)
    .map((t) => t.tag);
  return [
    { label: 'Leans toward', value: list(up, 6) },
    { label: 'Holds back', value: list(down, 6) },
    {
      label: 'More from',
      value: list(
        l.rising.map((c) => c.name),
        5,
      ),
    },
    {
      label: 'Less from',
      value: list(
        l.sinking.map((c) => c.name),
        5,
      ),
    },
  ].filter((r) => r.value);
}

/**
 * "From what you do": the channels he keeps most, what he queued to disk, his favorites and
 * the titles he rated 10. Rows with nothing in them are left out.
 */
export function fromWhatYouDo(
  data: MediaView | undefined,
  downloads: Pick<AcquisitionView, 'requests'> | undefined,
  youtube: Pick<YouTubeSummary, 'channels'> | undefined,
): TunedRow[] {
  const channels = [...(youtube?.channels || [])]
    .filter((c) => c.kept > 0)
    .sort((a, b) => b.kept - a.kept)
    .map((c) => `${c.name} ${c.kept.toLocaleString()}`);
  const library = data?.library || [];
  const queued = new Map<string, string>();
  for (const t of library) if (t.download) queued.set(t.id, t.title);
  for (const r of Object.values(downloads?.requests || {}))
    if (r.wanted && !queued.has(r.id)) queued.set(r.id, r.title);
  return [
    { label: 'Channels kept', value: list(channels, 6) },
    { label: 'Queued to disk', value: list([...queued.values()], 10) },
    {
      label: 'Favorites',
      value: list(
        library.filter((t) => t.favorite).map((t) => t.title),
        10,
      ),
    },
    {
      label: 'Rated 10',
      value: list(
        library.filter((t) => t.yourRating === 10).map((t) => t.title),
        10,
      ),
    },
  ].filter((r) => r.value);
}

const LENS_WORD = { short: 'short-term', long: 'long-term' } as const;

/**
 * What the compass asks for, in one sentence: "Tuned to your short-term compass through Dec 22:
 * A, B, C." with the first four Focus bets. A compass without Focus bets gives its opening
 * words instead (cut at a word); one that cannot be read gives `fallback`.
 */
export function compassSentence(
  lens: 'short' | 'long',
  c: Pick<CompassView, 'available' | 'excerpt' | 'period'> & { focus?: string[] },
  fallback: string,
  opener = 'Tuned to',
): string {
  if (!c.available) return fallback;
  const through = c.period?.end ? ` through ${shortDate(c.period.end)}` : '';
  const asks = c.focus?.length ? c.focus.slice(0, 4).join(', ') : clip(c.excerpt);
  const text = `${opener} your ${LENS_WORD[lens]} compass${through}${asks ? `: ${asks}` : ''}`;
  return /[.…!?]$/.test(text) ? text : `${text}.`;
}

/** About `n` characters, cut at a word, without a closing full stop. */
function clip(text: string, n = 90) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t.replace(/[.\s]+$/, '');
  const cut = t.slice(0, n);
  const at = cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : n;
  return `${cut.slice(0, at).replace(/[,;:.\s]+$/, '')}…`;
}

/**
 * The OpenClaw row of "How it is tuned", one line: "371 waiting · last pass today". The pass's
 * note and what is held in reserve go in the hover title.
 */
export function curatorLine(
  s: Pick<FeedSummary, 'counts' | 'curator'>,
  lens: 'short' | 'long',
): { text: string; title: string } {
  const run = s.curator.lastRun;
  const text = [
    `${s.counts.queue[lens].toLocaleString()} waiting`,
    run && `last pass ${ago(run.at)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const title = [
    `${s.counts.candidate.toLocaleString()} held in reserve`,
    s.curator.addedToday > 0 && `${s.curator.addedToday.toLocaleString()} added today`,
    run?.note,
  ]
    .filter(Boolean)
    .join(' · ');
  return { text, title };
}

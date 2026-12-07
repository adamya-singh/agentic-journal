// <dataDir>/results/review.json: the To review box. Some results are about quality, and his normal use leaves no
// reaction to most outputs, so a few a day are put to him: the situation, what was produced, Good or Bad. The tick
// picks the day's items (the only writer of the pick); the route saves his labels on them and in labels.jsonl.
import * as fs from 'fs';
import * as path from 'path';
import { writeJsonFileAtomic } from '@/lib/backend-data';
import { localDay } from '@/lib/task-work';
import type { Label } from './labels';
import type { LiveContext } from './types';

export const REVIEW_PER_DAY = 3;
export const SITUATION_MAX = 160;
export const OUTPUT_MAX = 400;

/** One output a source could put to him. */
export interface ReviewCandidate {
  /** Names the output within its result, for good: an id is never offered twice. */
  key: string;
  situation: string;
  output: string;
  producedAt: string;
  link?: string;
}

export interface ReviewSource {
  /** A name from results/list.md. */
  result: string;
  /** Newest first; outputs he already reacted to are skipped. Reads only. */
  candidates(ctx: LiveContext): ReviewCandidate[];
}

export interface ReviewItem extends ReviewCandidate {
  /** `${result}:${key}` */
  id: string;
  result: string;
  /** The result's sentence from the list. */
  sentence: string;
  /** The output's full length; `output` is cut to OUTPUT_MAX and `situation` to SITUATION_MAX. */
  outputLength: number;
  label?: 'good' | 'bad';
  note?: string;
}

export interface ReviewFile {
  version: 1;
  /** The local day (YYYY-MM-DD) of the last pick. */
  day: string;
  items: ReviewItem[];
  /** Every id ever offered. */
  offered: string[];
}

const reviewPath = (dataDir: string) => path.join(dataDir, 'results', 'review.json');

export function readReview(dataDir: string): ReviewFile {
  try {
    return JSON.parse(fs.readFileSync(reviewPath(dataDir), 'utf-8')) as ReviewFile;
  } catch {
    return { version: 1, day: '', items: [], offered: [] };
  }
}

export function saveReview(dataDir: string, file: ReviewFile): void {
  writeJsonFileAtomic(reviewPath(dataDir), file);
}

/** Text cut to `max` characters, ending in "…" when cut. Line breaks are kept. */
export function cut(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
}

/**
 * Once a local day: yesterday's unmarked items are dropped for good, and REVIEW_PER_DAY new ones are offered, one each
 * from the sources whose results have the fewest labels (then the fewest offered, so the rest take turns), newest
 * output first; an id in `offered` is never offered again. Same day: unchanged.
 */
export function pickReview(
  prev: ReviewFile,
  sources: ReviewSource[],
  ctx: LiveContext,
  labels: Label[],
  sentences: Map<string, string>,
  now: Date,
): ReviewFile {
  const today = localDay(now);
  if (prev.day === today) return prev;
  const offered = new Set(prev.offered);
  const labelled = (result: string) => labels.filter((label) => label.result === result).length;
  const asked = (result: string) => prev.offered.filter((id) => id.startsWith(`${result}:`)).length;
  const order = [...sources].sort((a, b) => labelled(a.result) - labelled(b.result) || asked(a.result) - asked(b.result));
  const items: ReviewItem[] = [];
  for (const source of order) {
    if (items.length === REVIEW_PER_DAY) break;
    const sentence = sentences.get(source.result);
    if (sentence === undefined) throw new Error(`A review source names ${source.result}, which is not in results/list.md.`);
    const fresh = source.candidates(ctx).find((c) => !offered.has(`${source.result}:${c.key}`));
    if (!fresh) continue;
    items.push({
      ...fresh,
      id: `${source.result}:${fresh.key}`,
      result: source.result,
      sentence,
      situation: cut(fresh.situation, SITUATION_MAX),
      output: cut(fresh.output, OUTPUT_MAX),
      outputLength: fresh.output.trim().length,
    });
  }
  return { version: 1, day: today, items, offered: [...prev.offered, ...items.map((item) => item.id)] };
}

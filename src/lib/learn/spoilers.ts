// Answers given away before he asks for them. An item's title, its post's title and tldr, every section's gist and
// its story are what he sees on the way into a question (detail is two zooms in and is not linted); the first real
// build put "ridge point B=500" in a tldr and the four blanks' answers in a gist. This is a mechanical check on
// numbers: the ones in the worked answer that the question itself does not contain are the answer's own, and none of
// them may show on the way in.
//
// What counts as a number, chosen to keep false alarms low:
// - integers of two or more digits (one digit is too common: steps, parts, small sizes), with or without thousands
//   commas ("1,500" is 1500), decimals ("0.50" is 0.5), and fractions written a/b, \frac{a}{b}, \tfrac{a}{b} or
//   \dfrac{a}{b} (also \tfrac14); a fraction counts as itself, not as its two parts;
// - a number glued to a letter or digit before it is a label, not a value ("B1", "PC2", "x10", "v2"), and is skipped;
// - a/b with a slash on either side (a path) is not a fraction, and dates (12/15/2026, 2026-12-15) are no numbers;
// - numbers are compared whole, never as substrings: 500 does not match 1500, and 0.5 matches 0.50;
// - numbers in the item's source labels ("Final 2025, B12") are citations, not answers.
import type { PostBlock, RunPost } from '../experiments/types.ts';
import type { LearnItem } from './types.ts';

export interface Spoiler { slug: string; where: string; found: string }

const DATE = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b/g;
const TEX_FRACTION = /\\[dt]?frac\s*(?:\{\s*(\d+)\s*\}|(\d))\s*(?:\{\s*(\d+)\s*\}|(\d))/g;
const PLAIN_FRACTION = /(?<![\w./])(\d+)\s*\/\s*(\d+)(?![\w./])/g;
// A thousands-grouped number, a decimal, or an integer of two or more digits; not glued to a letter, digit or dot before it.
const NUMBER = /(?<![A-Za-z_\d.])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+|\d{2,})(?!\d|\.\d|,\d{3}(?!\d))/g;

/** The numbers in a piece of text, normalised ("1,500" → "1500", "0.50" → "0.5", "\tfrac14" → "1/4"). */
export function numberTokens(text: string): Set<string> {
  const out = new Set<string>();
  let rest = text.replace(DATE, ' ').replace(TEX_FRACTION, (_m, a, a1, b, b1) => { out.add(`${Number(a ?? a1)}/${Number(b ?? b1)}`); return ' '; });
  rest = rest.replace(PLAIN_FRACTION, (_m, a, b) => { out.add(`${Number(a)}/${Number(b)}`); return ' '; });
  for (const m of rest.matchAll(NUMBER)) {
    const n = Number(m[1]!.replace(/,/g, ''));
    if (Number.isFinite(n)) out.add(String(n));
  }
  return out;
}

const blockTexts = (b: PostBlock): string[] =>
  b.kind === 'text' || b.kind === 'listing' ? [b.text] : b.kind === 'table' ? [...b.head, ...b.rows.flat()] : [];
const tokensOf = (texts: string[]) => {
  const out = new Set<string>();
  for (const t of texts) for (const n of numberTokens(t)) out.add(n);
  return out;
};

/** The places he sees before he asks for the answer, by name. */
function visible(item: Pick<LearnItem, 'title'> & { post: RunPost }): [string, string[]][] {
  const out: [string, string[]][] = [['title', [item.title]], ['post title', [item.post.title]], ['tldr', [item.post.tldr]]];
  for (const s of item.post.sections) {
    out.push([`gist: ${s.name}`, [s.gist]]);
    out.push([`story: ${s.name}`, s.story.flatMap(blockTexts)]);
  }
  return out;
}

/** The answer's own numbers that show on the way into the item. */
export function spoilersOf(item: LearnItem): Spoiler[] {
  const given = tokensOf([...item.question.flatMap(blockTexts), ...item.sources.map((s) => s.label)]);
  const answer = [...tokensOf(item.answer.flatMap(blockTexts))].filter((n) => !given.has(n));
  if (answer.length === 0) return [];
  const own = new Set(answer);
  const out: Spoiler[] = [];
  for (const [where, texts] of visible(item)) {
    for (const n of tokensOf(texts)) if (own.has(n)) out.push({ slug: item.slug, where, found: n });
  }
  return out;
}

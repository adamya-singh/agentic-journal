/**
 * Simplify Copilot's resume match for a posting: the gauge it shows in its popup on the application
 * page ("80 · Strong Resume Match · matches 4 out of 5 keywords"). The worker reads it off the popup
 * and reports it; the Journal only keeps it. Not every application page gets one.
 */
export interface JobApplicationResumeMatch {
  /** The number in the gauge, 0 to 100. */
  score: number;
  /** Simplify's own wording for the score, such as "Strong Resume Match". */
  label?: string;
  keywordsMatched?: number;
  keywordsTotal?: number;
  /** The posting's keywords Simplify found in the resume, when the worker could read them. */
  matchedKeywords?: string[];
  /** The posting's keywords Simplify did not find in the resume. */
  missingKeywords?: string[];
  /** The resume Simplify scored: the one in its profile, which is not always the one uploaded. */
  resumeName?: string;
  recordedAt: string;
  /** The attempt whose run read it. */
  attemptCount: number;
}

const KEYWORD_LIMIT = 60;

const text = (value: unknown, max = 120) =>
  typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ').slice(0, max) : undefined;
const count = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 500 ? value : undefined;

function keywords(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const list: string[] = [];
  for (const entry of value) {
    const word = text(entry, 80);
    if (!word || seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    list.push(word);
  }
  return list.length ? list.slice(0, KEYWORD_LIMIT) : undefined;
}

/**
 * A clean match from what the worker sent or what the store holds, or undefined when there is no
 * usable score. Keyword counts are kept only as a pair that makes sense (matched ≤ total); when the
 * worker sent the keyword lists but no counts, the counts come from the lists.
 */
export function normalizeResumeMatch(
  value: unknown,
  fallback: { recordedAt?: string; attemptCount?: number } = {},
): JobApplicationResumeMatch | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw.score !== 'number' || !Number.isFinite(raw.score) || raw.score < 0 || raw.score > 100) return undefined;
  const recordedAt = text(raw.recordedAt, 40) ?? fallback.recordedAt;
  if (!recordedAt) return undefined;
  const matchedKeywords = keywords(raw.matchedKeywords);
  const missingKeywords = keywords(raw.missingKeywords);
  let matched = count(raw.keywordsMatched);
  let total = count(raw.keywordsTotal);
  if (matched === undefined && total === undefined && matchedKeywords && missingKeywords) {
    matched = matchedKeywords.length;
    total = matchedKeywords.length + missingKeywords.length;
  }
  const countsFit = matched !== undefined && total !== undefined && matched <= total;
  const label = text(raw.label);
  const resumeName = text(raw.resumeName);
  return {
    score: Math.round(raw.score),
    ...(label ? { label } : {}),
    ...(countsFit ? { keywordsMatched: matched, keywordsTotal: total } : {}),
    ...(matchedKeywords ? { matchedKeywords } : {}),
    ...(missingKeywords ? { missingKeywords } : {}),
    ...(resumeName ? { resumeName } : {}),
    recordedAt,
    attemptCount: count(raw.attemptCount) ?? fallback.attemptCount ?? 0,
  };
}

/** One line for the application window: "80 · Strong Resume Match · 4 of 5 keywords". */
export function describeResumeMatch(match: JobApplicationResumeMatch): string {
  return [
    String(match.score),
    match.label,
    match.keywordsTotal !== undefined ? `${match.keywordsMatched} of ${match.keywordsTotal} keywords` : undefined,
  ].filter(Boolean).join(' · ');
}

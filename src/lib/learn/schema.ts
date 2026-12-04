// What OpenClaw may write into a learning card, checked before anything is saved. Every refusal is a sentence that
// says where the problem is and what to do, because the one reading it is OpenClaw in the middle of a build: a
// vague "invalid input" costs it a guess and him a broken card. Math in the words is parsed with KaTeX (math.ts).
import { z } from 'zod';
import { post as postSchema } from '../experiments/writeups.ts';
import type { PostBlock, RunPost } from '../experiments/types.ts';
import { introProblem } from '../practice/store.ts';
import { mathProblem } from './math.ts';
import { ITEM_ORIGINS, type LearnCard, type LearnItem } from './types.ts';

export const LIMITS = {
  topics: { min: 3, max: 30 },
  tiers: { min: 1, max: 5 },
  itemTopics: { min: 1, max: 4 },
  blocks: 12,                         // a question's or an answer's blocks
  sources: 60,                        // the card's files
  itemSources: 6,
  readyItems: 10,                     // a card is ready with at least this many items
  readyPerTopic: 2,                   // saving the map of a ready card keeps this many items on every topic
  thinTopic: 3,                       // a topic needs max(this, importance) items as their main topic before `ready`
  minutes: 180,
} as const;

const ID_RULE = 'lowercase words and digits joined by hyphens, like "attention-math"';
const idSchema = z.string().trim().min(1).max(40).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, `Use ${ID_RULE}.`);
const words = (max: number) => z.string().trim().min(1, 'Must not be empty.').max(max, `At most ${max} characters.`);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A YYYY-MM-DD that is a real day of the calendar. */
export const realDate = (s: string) => {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** A path inside the card's folder in OpenClaw's workspace: relative, no "..", no hidden parts. */
const relPath = z.string().trim().min(1).max(300).refine(
  (p) => !p.startsWith('/') && !p.startsWith('~') && !p.includes('\\') && p.split('/').every((part) => part !== '' && part !== '..' && !part.startsWith('.')),
  { message: 'Give the path relative to the card\'s folder (learn/<id>/ in your workspace), like "sources/final-2024.pdf": no leading /, no "..", no hidden files.' },
);

// ---- Blocks of a question or an answer: text (markdown, with math), listing (fixed-width) and table only.

const BLOCKS: Record<string, z.ZodTypeAny> = {
  text: z.object({ kind: z.literal('text'), text: words(2000) }).strict(),
  listing: z.object({ kind: z.literal('listing'), text: z.string().min(1).max(2400) }).strict(),
  table: z.object({
    kind: z.literal('table'),
    head: z.array(z.string().trim().max(120)).min(1).max(8),
    rows: z.array(z.array(z.string().trim().max(240)).min(1).max(8)).max(24),
  }).strict(),
};
const blockSchema = z.unknown().superRefine((b, ctx) => {
  const kind = b && typeof b === 'object' && !Array.isArray(b) ? (b as { kind?: unknown }).kind : undefined;
  const schema = typeof kind === 'string' ? BLOCKS[kind] : undefined;
  if (!schema) {
    ctx.addIssue({ code: 'custom', message: `${kind === undefined ? 'A block with no "kind"' : `A "${String(kind)}" block`}: use only text, listing and table blocks here.` });
    return;
  }
  const parsed = schema.safeParse(b);
  if (!parsed.success) for (const issue of parsed.error.issues) ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
}).transform((b) => b as PostBlock);
const blocksSchema = (what: string) => z.array(blockSchema)
  .min(1, `Give ${what}: at least one block.`)
  .max(LIMITS.blocks, `At most ${LIMITS.blocks} blocks.`);

/** The words of a block that are drawn as markdown (and so may carry math). Listings are fixed-width text, drawn as they are. */
const blockWords = (b: PostBlock): string[] => (b.kind === 'text' ? [b.text] : b.kind === 'table' ? [...b.head, ...b.rows.flat()] : []);

/** The first broken math in some blocks, named by where it is, or ''. */
function blocksMath(blocks: PostBlock[], where: string): string {
  for (const [i, b] of blocks.entries()) for (const text of blockWords(b)) {
    const wrong = mathProblem(text);
    if (wrong) return `${where}, block ${i + 1} (${b.kind}): ${wrong}`;
  }
  return '';
}
/** A table whose rows do not match its head, or ''. */
function blocksShape(blocks: PostBlock[], where: string): string {
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== 'table') continue;
    const odd = b.rows.find((row) => row.length !== b.head.length);
    if (odd) return `${where}, block ${i + 1} (table): the row starting "${odd[0]}" has ${odd.length} cells and the table has ${b.head.length} columns.`;
  }
  return '';
}
/** Everything wrong in an item's post (the way into the question) beyond its shape, or ''. */
function postMath(post: RunPost): string {
  const texts: [string, string][] = [['its title', post.title], ['its tldr', post.tldr]];
  for (const s of post.sections) {
    texts.push([`section "${s.name}" gist`, s.gist]);
    for (const [i, b] of [...s.story, ...s.detail].entries()) for (const t of blockWords(b)) texts.push([`section "${s.name}", block ${i + 1}`, t]);
  }
  for (const [where, text] of texts) {
    const wrong = mathProblem(text);
    if (wrong) return `post, ${where}: ${wrong}`;
  }
  return '';
}

// ---- Problems as sentences.

type Issue = { path: (string | number)[]; message: string };
const pathWords = (path: (string | number)[]) => path.map((p, i) => (typeof p === 'number' ? `[${p}]` : i === 0 ? p : `.${p}`)).join('') || 'input';
// zod's own "Required" says nothing about what to do.
const issueWords = (issues: Issue[]) => issues.map((i) => `${pathWords(i.path)}: ${i.message === 'Required' ? 'Missing; this field is required.' : i.message}`);

// ---- The definition: what the card is, its map and its files.

const topicSchema = z.object({
  id: idSchema,
  name: words(80),
  tier: idSchema,
  importance: z.number({ invalid_type_error: 'A number from 1 to 10.' }).int('A whole number from 1 to 10.').min(1, 'From 1 to 10.').max(10, 'From 1 to 10.'),
  needs: z.array(idSchema).max(8, 'At most 8 needed topics.').default([]),
  about: z.string().trim().max(300).default(''),
  companies: z.string().trim().max(200).default(''),   // where the topic shows up: "Part C3, 16 of 100 points"
}).strict();

export const definitionSchema = z.object({
  name: words(80),
  goal: words(600),
  deadline: z.string().trim().refine(realDate, 'A real day, YYYY-MM-DD.').nullable().default(null),
  basis: z.string().trim().max(1500).default(''),
  tiers: z.array(z.object({ id: idSchema, name: words(40) }).strict())
    .min(LIMITS.tiers.min, `Give ${LIMITS.tiers.min} to ${LIMITS.tiers.max} tiers.`).max(LIMITS.tiers.max, `Give ${LIMITS.tiers.min} to ${LIMITS.tiers.max} tiers.`),
  topics: z.array(topicSchema)
    .min(LIMITS.topics.min, `Give ${LIMITS.topics.min} to ${LIMITS.topics.max} topics.`).max(LIMITS.topics.max, `Give ${LIMITS.topics.min} to ${LIMITS.topics.max} topics.`),
  sources: z.array(z.object({ path: relPath, label: words(120) }).strict()).max(LIMITS.sources).default([]),
}).strict();
export type Definition = z.infer<typeof definitionSchema>;

/** A needs-chain that comes back to where it started, as ids ("a -> b -> a"), or null. */
export function needsCycle(topics: { id: string; needs: string[] }[]): string[] | null {
  const needs = new Map(topics.map((t) => [t.id, t.needs]));
  const state = new Map<string, 'open' | 'done'>();
  const trail: string[] = [];
  const visit = (id: string): string[] | null => {
    if (state.get(id) === 'done') return null;
    if (state.get(id) === 'open') return [...trail.slice(trail.indexOf(id)), id];
    state.set(id, 'open');
    trail.push(id);
    for (const n of needs.get(id) ?? []) {
      const found = visit(n);
      if (found) return found;
    }
    trail.pop();
    state.set(id, 'done');
    return null;
  };
  for (const t of topics) {
    const found = visit(t.id);
    if (found) return found;
  }
  return null;
}

/**
 * The definition checked whole: its shape, then what its shape cannot say (tiers and topics that exist, ids used
 * once, no needs-cycle, files that are in the card's folder). Every problem found, or the definition.
 */
export function parseDefinition(input: unknown, fileExists: (rel: string) => boolean): { definition: Definition } | { problems: string[] } {
  const parsed = definitionSchema.safeParse(input);
  if (!parsed.success) return { problems: issueWords(parsed.error.issues) };
  const d = parsed.data;
  const problems: string[] = [];
  const dup = (ids: string[]) => ids.find((id, i) => ids.indexOf(id) !== i);
  const tierIds = d.tiers.map((t) => t.id), topicIds = d.topics.map((t) => t.id);
  const twiceTier = dup(tierIds), twiceTopic = dup(topicIds);
  if (twiceTier) problems.push(`tiers: the id "${twiceTier}" is used twice; every tier needs its own id.`);
  if (twiceTopic) problems.push(`topics: the id "${twiceTopic}" is used twice; every topic needs its own id.`);
  d.topics.forEach((t, i) => {
    const at = `topics[${i}] ("${t.id}")`;
    if (!tierIds.includes(t.tier)) problems.push(`${at}.tier: there is no tier "${t.tier}". Use one of: ${tierIds.join(', ')}.`);
    for (const n of t.needs) {
      if (n === t.id) problems.push(`${at}.needs: a topic cannot need itself.`);
      else if (!topicIds.includes(n)) problems.push(`${at}.needs: there is no topic "${n}". Use topic ids of this card: ${topicIds.join(', ')}.`);
    }
  });
  const cycle = problems.length === 0 ? needsCycle(d.topics) : null;
  if (cycle) problems.push(`topics: the needs go round in a circle (${cycle.join(' -> ')}). A topic's needs must be things learnt before it; take one of these out.`);
  const unused = d.tiers.filter((tier) => !d.topics.some((t) => t.tier === tier.id));
  if (unused.length > 0) problems.push(`tiers: no topic is in ${unused.map((t) => `"${t.id}"`).join(', ')}; remove ${unused.length === 1 ? 'it' : 'them'} or put topics in ${unused.length === 1 ? 'it' : 'them'}.`);
  const twicePath = dup(d.sources.map((s) => s.path));
  if (twicePath) problems.push(`sources: "${twicePath}" is listed twice.`);
  d.sources.forEach((s, i) => {
    if (!fileExists(s.path)) problems.push(`sources[${i}].path: there is no file "${s.path}" in the card's folder. Copy it there first (into sources/), then save.`);
  });
  for (const [what, text] of [['name', d.name], ['goal', d.goal], ['basis', d.basis]] as const) {
    const wrong = mathProblem(text);
    if (wrong) problems.push(`${what}: ${wrong}`);
  }
  return problems.length > 0 ? { problems } : { definition: d };
}

// ---- Items: the questions to practise on.

const itemSchema = z.object({
  slug: idSchema,
  title: words(200),
  difficulty: z.enum(['easy', 'medium', 'hard'], { errorMap: () => ({ message: 'One of easy, medium, hard.' }) }),
  topics: z.array(z.string().trim())
    .min(LIMITS.itemTopics.min, 'Give the topic it trains (its main one first).').max(LIMITS.itemTopics.max, `At most ${LIMITS.itemTopics.max} topics, the main one first.`),
  kind: words(40),
  origin: z.enum(ITEM_ORIGINS, { errorMap: () => ({ message: `One of ${ITEM_ORIGINS.join(', ')}.` }) }),
  minutes: z.number().int('Whole minutes.').min(1).max(LIMITS.minutes).nullable().default(null),
  question: blocksSchema('the question exactly as it would be asked'),
  post: postSchema,
  answer: blocksSchema('the worked answer'),
  sources: z.array(z.object({
    label: words(160),
    path: relPath.optional(),
    page: z.number().int().min(1).optional(),
  }).strict()).max(LIMITS.itemSources).default([]),
  carries: z.string().trim().regex(/^q[1-9]\d*$/, 'A question id from the reading ledger, like "q7".').optional(),
  varies: z.string().trim().regex(/^q[1-9]\d*$/, 'The id of the model question it is a variation of, like "q125".').optional(),
  // Written only by `learn solved`: an item read back with `show --slug` and saved again may carry it; it is dropped.
  solved: z.unknown().optional(),
  // Likewise the count of disagreements (`learn solved`): an item saved again keeps the count it has on the card.
  disagreements: z.unknown().optional(),
}).strict();

/**
 * Items checked whole, against the card's topics. All or nothing: every problem of every item is named, by the
 * item's slug (or its place in the list), so one pass fixes them all.
 */
export function parseItems(input: unknown, card: Pick<LearnCard, 'topics' | 'sources'>, fileExists: (rel: string) => boolean): { items: LearnItem[] } | { problems: string[] } {
  if (!Array.isArray(input)) return { problems: ['The file must hold a JSON array of items.'] };
  if (input.length === 0) return { problems: ['The array is empty: give at least one item.'] };
  if (input.length > 200) return { problems: ['At most 200 items at once; send them in smaller files.'] };
  const topicIds = card.topics.map((t) => t.id);
  const problems: string[] = [];
  const items: LearnItem[] = [];
  const seen = new Map<string, number>();
  input.forEach((raw, i) => {
    const slug = raw && typeof raw === 'object' && typeof (raw as { slug?: unknown }).slug === 'string' ? (raw as { slug: string }).slug : '';
    const at = slug ? `Item "${slug}"` : `Item ${i + 1}`;
    const mine: string[] = [];
    const parsed = itemSchema.safeParse(raw);
    if (!parsed.success) {
      for (const w of issueWords(parsed.error.issues)) mine.push(`${at}, ${w}`);
      problems.push(...mine);
      return;
    }
    // `solved` is the CLI's own record (`learn solved`): an item given with one is taken without it.
    const { solved, disagreements, ...item } = parsed.data;
    void solved; void disagreements;
    if (seen.has(item.slug)) mine.push(`${at}: the slug is used twice in this file (items ${seen.get(item.slug)! + 1} and ${i + 1}); every item needs its own slug.`);
    seen.set(item.slug, i);
    const twice = item.topics.find((t, j) => item.topics.indexOf(t) !== j);
    if (twice) mine.push(`${at}, topics: "${twice}" is listed twice.`);
    for (const t of item.topics) if (!topicIds.includes(t)) mine.push(`${at}, topics: there is no topic "${t}" on this card. Use one of: ${topicIds.join(', ')}.`);
    const post = item.post as RunPost;
    const intro = introProblem(post);
    if (intro) mine.push(`${at}, post: ${intro}`);
    for (const wrong of [
      blocksShape(item.question, 'question'), blocksShape(item.answer, 'answer'),
      blocksMath(item.question, 'question'), blocksMath(item.answer, 'answer'), postMath(post),
    ]) if (wrong) mine.push(`${at}, ${wrong}`);
    const titleMath = mathProblem(item.title);
    if (titleMath) mine.push(`${at}, title: ${titleMath}`);
    item.sources.forEach((s, j) => {
      if (s.path && !fileExists(s.path)) mine.push(`${at}, sources[${j}].path: there is no file "${s.path}" in the card's folder.`);
    });
    if (mine.length > 0) problems.push(...mine);
    else items.push({ ...item, post, sources: item.sources.map((s) => ({ label: s.label, ...(s.path ? { path: s.path } : {}), ...(s.page ? { page: s.page } : {}) })) });
  });
  return problems.length > 0 ? { problems } : { items };
}

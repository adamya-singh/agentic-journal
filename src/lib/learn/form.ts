// An item's form, checked before it is saved (`items` refuses) and before the card is ready (`check` blocks):
//
// - Unfilled template slots. The first variations OpenClaw wrote showed "For a sequence of <<m>> keys" and
//   "S = [<<s1>>, <<s2>>, <<s3>>]": the numbers were to be filled into a template and were not. Flagged anywhere:
//   `<<name>>`. Flagged outside math and code only (LaTeX is full of braces, so nothing that could be LaTeX is):
//   `{{name}}`, a Python format leftover `{name}` (also `{g.V1}`, `{v[0]}`, `{x:.2f}`) not glued to a command, a
//   letter, `^`, `_` or a brace before it, and `${name}` (a JavaScript template) that opens a math span ending in
//   a space. Listings are code: only `<<name>>` there.
// - Lettered parts on a light exam question. Every variation of a 2-point multiple choice grew "(a) Identify the
//   correct option. (b) prove… (c) compute… (d) explain the wrong options": a 2-point question became a 5-minute
//   workbook problem, and the items that carry the model questions did the same. For practice the item must look
//   like the test: an item that carries or varies a model question worth less than VARIATIONS.heavyPoints poses one
//   task. A part is a line that starts with a lowercase letter label, "(a) " or "a) " (bold allowed, "Part (a)" too);
//   a bulleted line ("- (a) 4608") is a multiple choice's option, never a part; a lettered line with a blank in it
//   ("(a) The output is ____.") is a fill-in's blank. On a multiple choice with no bulleted options, its first run of
//   lettered lines is its options. Heavy questions (hand calculations) keep the parts their original has.
// - An answer that works parts its question does not pose. Told to pose one task, a fix run deleted the extra
//   lettered parts from a 2-point multiple choice's question and left its answer as it was: "**Answer.** (a) (b) σ=αz+β.
//   (b) W_eff = … (c) weights … (d) …" under headings "**(a) Correct Option:**", "**(b) Proof …:**", one of them false;
//   the blind solve compared only the option and agreed. An answer answers what is asked, so an answer's part labels
//   are held to the question's: its summary line's labels (those that open a clause: at the start, after a label, or
//   after ".", ";" or ":") and its part headings (a line of its own that is a lettered label and a title: bold, a
//   markdown heading, or ending in ":"). A question with lettered parts allows labels up to its last part; a fill-in
//   with k unlettered blanks allows one label per blank or per line of blanks; any other question (a multiple choice, a
//   single task) allows no run of labels: a summary that names its chosen option once ("**Answer.** (b) sums to less
//   than 1"), or a line that names it, is fine, and so is a heading that repeats an option's own words.
//
// Pure rules over items and the card's models; build.ts refuses and gates.ts blocks with them.
import { mathSpans } from './math.ts';
import { VARIATIONS } from './models.ts';
import type { PostBlock, RunPost } from '../experiments/types.ts';
import type { LearnCard, LearnItem } from './types.ts';

export interface FormProblem {
  slug: string;
  kind: 'slot' | 'parts' | 'answer-parts';
  where: string;          // "question", "answer", "post tldr", ...
  found: string;          // the slot text, the parts' labels "(a) to (d)", or the answer's labels the question does not pose
  model?: { id: string; points: number; how: 'carries' | 'varies' };
  asked?: string;         // answer-parts: what the answer gives first, as the question asks it
}

// ---- Template slots.

const IDENT = '[A-Za-z_][A-Za-z0-9_]*';
/** `<<name>>` (a `fill()` slot): flagged everywhere, math and listings too. */
const ANGLE = new RegExp(`<<\\s*${IDENT}(?:\\.${IDENT})*\\s*>>`, 'g');
/** `{{name}}` (a mustache or doubled f-string brace): outside math only, not after a command, a letter, `^` or `_`. */
const DOUBLE = new RegExp(`(?<![\\w\\\\^_])\\{\\{\\s*${IDENT}(?:\\.${IDENT})*\\s*\\}\\}`, 'g');
/** `{name}`, `{g.V1}`, `{v[0]}`, `{x:.2f}`, `{x!r}` (a Python format field): outside math only, not after a command, a letter, a digit, `^`, `_`, `\`, `$` or a brace. */
const FORMAT = new RegExp(`(?<![\\w\\\\^_{}$])\\{${IDENT}(?:\\.${IDENT}|\\[[^\\]{}\\s]{1,12}\\])*(?:![rsa])?(?::[^{}\\s]{1,12})?\\}`, 'g');
/** A math span that is really a `${name}` JavaScript slot: it starts with `{name}` and ends in a space ("${a} and ${b}"). */
const JS_SPAN = new RegExp(`^\\{${IDENT}\\}[\\s\\S]*\\s$`);

/** A piece of markdown without its code spans (as the renderer leaves them alone), and its math spans. */
function split(text: string): { prose: string; math: { tex: string; raw: string }[] } {
  const noCode = text.replace(/(`+)[\s\S]*?\1/g, (m) => ' '.repeat(m.length));
  const { spans } = mathSpans(noCode);
  let prose = '';
  let at = 0;
  for (const s of spans) {
    const i = noCode.indexOf(s.raw, at);
    if (i < 0) break;
    prose += `${noCode.slice(at, i)} `;
    at = i + s.raw.length;
  }
  prose += noCode.slice(at);
  return { prose, math: spans.map((s) => ({ tex: s.tex, raw: s.raw })) };
}

/** The unfilled template slots in a piece of text: markdown (math and code spans spared) or a listing (code: only `<<name>>`). */
export function slotsIn(text: string, listing = false): string[] {
  const found = [...text.matchAll(ANGLE)].map((m) => m[0]);
  if (listing) return found;
  const { prose, math } = split(text.replace(ANGLE, ' '));
  found.push(...[...prose.matchAll(DOUBLE)].map((m) => m[0]));
  found.push(...[...prose.replace(DOUBLE, ' ').matchAll(FORMAT)].map((m) => m[0]));
  for (const s of math) if (!s.raw.startsWith('$$') && JS_SPAN.test(s.tex)) found.push(`$${/^\{[^}]*\}/.exec(s.tex)![0]}`);
  return [...new Set(found)];
}

const blockTexts = (b: PostBlock): [string, boolean][] =>
  b.kind === 'text' ? [[b.text, false]] : b.kind === 'listing' ? [[b.text, true]] : b.kind === 'table' ? [...b.head, ...b.rows.flat()].map((t) => [t, false]) : [];

/** Every place of an item, by name, with its texts: what he sees before he asks, the question, and the answer. */
function places(item: Pick<LearnItem, 'title' | 'question' | 'answer'> & { post: RunPost }): [string, [string, boolean][]][] {
  const out: [string, [string, boolean][]][] = [
    ['title', [[item.title, false]]], ['question', item.question.flatMap(blockTexts)], ['answer', item.answer.flatMap(blockTexts)],
    ['post title', [[item.post.title, false]]], ['post tldr', [[item.post.tldr, false]]],
  ];
  for (const s of item.post.sections) {
    out.push([`post gist: ${s.name}`, [[s.gist, false]]]);
    out.push([`post story: ${s.name}`, s.story.flatMap(blockTexts)]);
    out.push([`post detail: ${s.name}`, s.detail.flatMap(blockTexts)]);
  }
  return out;
}

/** An item's unfilled template slots, by where they are. */
export function slotsOf(item: LearnItem): FormProblem[] {
  const out: FormProblem[] = [];
  for (const [where, texts] of places(item)) {
    const found = [...new Set(texts.flatMap(([t, listing]) => slotsIn(t, listing)))];
    if (found.length > 0) out.push({ slug: item.slug, kind: 'slot', where, found: found.slice(0, 6).join(', ') });
  }
  return out;
}

// ---- Lettered parts.

/** A line labelled as a lettered part: "(a) ", "a) ", "**(b)**", "Part (c):", "**Part d)**". Group 1 is the letter. */
const PART = /^\s*(?:\*\*|__)?\s*(?:part\s+)?(?:\(([a-h])\)|([a-h])\))(?:\*\*|__)?(?=[\s:.]|$)/i;
/** A bulleted or numbered list line: a multiple choice's option ("- (a) 4608", "1. (a) …"). */
const BULLET = /^\s*(?:[-*+•]|\d{1,2}[.)])\s+/;
/** A blank to fill in: underscores, an \underline or \rule, a box. */
const BLANK = /_{3,}|(?:\\_){3,}|\\underline\s*\{|\\rule\s*\{|\\boxed\s*\{\s*\}|\[\s*\]|\(\s*\)\s*$/;
/** A kind that is a multiple choice. */
export const isChoice = (kind: string) => /choice|mcq|choose|select|true\s*(?:\/|or)\s*false/i.test(kind);

/** The question's lettered lines in order: each its letter, whether it is bulleted, and whether it holds a blank. */
function letteredLines(question: PostBlock[]) {
  const out: { letter: string; bullet: boolean; blank: boolean }[] = [];
  for (const b of question) {
    if (b.kind !== 'text') continue;
    for (const line of b.text.split('\n')) {
      const bullet = BULLET.test(line);
      const m = PART.exec(bullet ? line.replace(BULLET, '') : line);
      if (!m) continue;
      out.push({ letter: (m[1] ?? m[2])!.toLowerCase(), bullet, blank: BLANK.test(line) });
    }
  }
  return out;
}

/** Runs of lettered lines that count a, b, c… from (a): a run of one is no list. */
function runs(lines: { letter: string }[]): string[][] {
  const out: string[][] = [];
  let run: string[] = [];
  for (const l of lines) {
    const next = String.fromCharCode('a'.charCodeAt(0) + run.length);
    if (l.letter === next) { run.push(l.letter); continue; }
    if (run.length > 1) out.push(run);
    run = l.letter === 'a' ? ['a'] : [];
  }
  if (run.length > 1) out.push(run);
  return out;
}

/**
 * The lettered parts a question poses, as labels ("a".."d"): its unbulleted lettered lines with no blank in them,
 * counted in runs from (a); on a multiple choice with no bulleted options, its first run is its options, not parts.
 */
export function partsOf(item: Pick<LearnItem, 'kind' | 'question'>): string[] {
  const lines = letteredLines(item.question);
  const bulletOptions = runs(lines.filter((l) => l.bullet)).length > 0;
  let found = runs(lines.filter((l) => !l.bullet && !l.blank));
  if (isChoice(item.kind) && !bulletOptions) found = found.slice(1);
  return found.flat();
}

/** The model question an item carries or varies with its points, when they are known and the question is light. */
export function lightModelOf(card: Pick<LearnCard, 'models'>, item: Pick<LearnItem, 'carries' | 'varies'>): FormProblem['model'] | null {
  const id = item.varies ?? item.carries;
  if (!id || !card.models) return null;
  const q = card.models.questions.find((m) => m.id === id);
  if (!q || q.points === undefined || q.points >= VARIATIONS.heavyPoints) return null;
  return { id, points: q.points, how: item.varies ? 'varies' : 'carries' };
}

// ---- An answer's parts.

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const LETTERS = 'abcdefgh';
/** A letter's place: a = 1. */
const rank = (letter: string) => LETTERS.indexOf(letter) + 1;
const textsOf = (blocks: PostBlock[]) => blocks.flatMap((b) => (b.kind === 'text' ? [b.text] : []));
const blankCode = (t: string) => t.replace(/(`+)[\s\S]*?\1/g, (m) => ' '.repeat(m.length));
/** Every blank of a fill-in: underscores (in code or not), an \underline, a \rule, an empty \boxed. */
const BLANKS = /_{3,}|(?:\\_){3,}|\\underline\s*\{|\\rule\s*\{|\\boxed\s*\{\s*\}/g;

/**
 * The labels "(b)" of a summary line that open a clause, in order: at its start or after its "Answer." / "Answer:",
 * right after another such label, or after ".", ";" or ":". "(b) sums to less than 1" names one option; "(a) (b) σ.
 * (b) W = … (c) …" labels parts; "(c), not (a) or (b)" names one option and mentions two.
 */
export function summaryLabels(line: string): string[] {
  const prose = split(line).prose.replace(/\*\*|__/g, '').replace(/\bpart\s+(?=\()/gi, '');
  const out: string[] = [];
  let after = -1;
  for (const m of prose.matchAll(/\(([a-h])\)/gi)) {
    const before = prose.slice(0, m.index).trimEnd();
    const opens = before === '' || /[.;:]$/.test(before) || /^answer$/i.test(before) || (after >= 0 && prose.slice(after, m.index).trim() === '');
    if (!opens) continue;
    out.push(m[1]!.toLowerCase());
    after = m.index! + m[0].length;
  }
  return out;
}

/** A line that starts with a lettered label ("(b)", "b)", bold or not, "Part (b)", after a markdown "###"); group 1 or 2 the letter, 3 the rest. */
const LABELLED = /^\s*(?:#{1,6}\s*)?(?:\*\*|__)?\s*(?:part\s+)?(?:\(([a-h])\)|([a-h])\))(?:\*\*|__)?\s*(.*)$/i;

/**
 * A part heading: a line of its own that is a lettered label and a title, never a bulleted line. It is bold whole
 * ("**(c) Explicit network**"), a markdown heading ("### (c) …") or ends in a colon ("**(b) Proof:**", "(b) Proof:").
 * "**(b) sums to less than 1** is the correct statement." names an option in a sentence: no heading.
 */
export function headingOf(line: string): { letter: string; title: string } | null {
  if (BULLET.test(line)) return null;
  const m = LABELLED.exec(line);
  if (!m) return null;
  const t = line.trim();
  // Bold whole: its first bold run closes at the line's end (a ":" or "." after it allowed).
  const mark = /^(\*\*|__)/.exec(t)?.[1];
  const body = t.replace(/\s*[:.]$/, '');
  const bold = !!mark && body.length > 4 && body.indexOf(mark, 2) === body.length - 2;
  const heading = /^#{1,6}\s/.test(t) || bold || (/:\s*(?:\*\*|__)?$/.test(t) && t.length <= 200);
  if (!heading) return null;
  return { letter: (m[1] ?? m[2])!.toLowerCase(), title: m[3]!.replace(/\*\*|__/g, '').replace(/:\s*$/, '').trim() };
}

/** A choice question's options by letter, bulleted or not: "- (b) $\sigma(z) = \alpha z$ (affine)". */
function optionsOf(question: PostBlock[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of textsOf(question)) {
    for (const line of t.split('\n')) {
      const m = LABELLED.exec(line.replace(BULLET, ''));
      if (m && !out.has((m[1] ?? m[2])!.toLowerCase())) out.set((m[1] ?? m[2])!.toLowerCase(), m[3]!);
    }
  }
  return out;
}
const words = (s: string) => s.toLowerCase().replace(/\*\*|__|\\[a-z]+|[^a-z0-9]+/g, '');
/** A heading that repeats its option's own words ("**(b) sums to less than 1**" for the option "(b) sums to less than 1"). */
const namesOption = (title: string, option: string | undefined) => {
  if (option === undefined) return false;
  const [a, b] = [words(title), words(option)];
  const n = Math.min(20, a.length, b.length);
  return n >= 3 && a.slice(0, n) === b.slice(0, n);
};

/** What a question asks for, as the answer may label it: parts up to a last one, blanks, or one task (a choice, a single ask). */
export type Asked = { kind: 'parts'; last: string } | { kind: 'blanks'; blanks: number; lines: number } | { kind: 'one'; choice: boolean };
export function askedOf(item: Pick<LearnItem, 'kind' | 'question'>): Asked {
  const texts = textsOf(item.question);
  if (isChoice(item.kind)) {
    const parts = partsOf(item);
    if (parts.length > 0) return { kind: 'parts', last: parts.reduce((x, y) => (rank(y) > rank(x) ? y : x)) };
  } else {
    // Every label it has, from (a) on: lettered parts, lettered blanks, parts written inline ("Find (a) V; (b) i").
    const seen = new Set<string>();
    for (const t of texts) {
      const prose = split(t).prose;
      for (const m of prose.matchAll(/\(([a-h])\)/gi)) seen.add(m[1]!.toLowerCase());
      for (const line of prose.split('\n')) {
        const m = PART.exec(line.replace(BULLET, ''));
        if (m) seen.add((m[1] ?? m[2])!.toLowerCase());
      }
    }
    let n = 0;
    while (n < LETTERS.length && seen.has(LETTERS[n]!)) n++;
    if (n > 0) return { kind: 'parts', last: LETTERS[n - 1]! };
  }
  let blanks = 0, lines = 0;
  for (const t of texts) {
    for (const line of t.split('\n')) {
      const k = (line.match(BLANKS) ?? []).length;
      if (k > 0) { blanks += k; lines++; }
    }
  }
  return blanks > 0 ? { kind: 'blanks', blanks, lines } : { kind: 'one', choice: isChoice(item.kind) };
}

/**
 * The part labels an item's answer has that its question does not pose, as words ("(a), (b), (c) and (d), on a
 * question of one task"); null when the answer answers what is asked. Looked at: the answer's summary line (its first
 * line: the labels that open a clause) and its part headings (headings that repeat an option's words are the option).
 */
export function answerPartsOf(item: Pick<LearnItem, 'kind' | 'question' | 'answer'>): { found: string; asked: Asked } | null {
  const asked = askedOf(item);
  const texts = textsOf(item.answer);
  const lines = texts.flatMap((t) => blankCode(t).split('\n'));
  const first = lines.find((l) => l.trim() !== '') ?? '';
  const summary = summaryLabels(first);
  const options = asked.kind === 'one' && asked.choice ? optionsOf(item.question) : new Map<string, string>();
  const heads = lines.flatMap((l) => { const h = headingOf(l); return h && !namesOption(h.title, options.get(h.letter)) ? [h.letter] : []; });
  const used = [...new Set([...summary, ...heads])].sort();
  if (used.length === 0) return null;
  const list = (ls: string[]) => ls.map((l) => `(${l})`).join(', ').replace(/, ([^,]*)$/, ' and $1');
  if (asked.kind === 'parts') {
    const beyond = used.filter((l) => rank(l) > rank(asked.last));
    return beyond.length > 0 ? { found: `${list(beyond)}, past the question's last part (${asked.last})`, asked } : null;
  }
  if (asked.kind === 'blanks') {
    const n = Math.max(...used.map(rank));
    const { blanks, lines: rows } = asked;
    if (n <= blanks && (n <= rows || n === blanks)) return null;
    return { found: `labels (a) to (${LETTERS[n - 1]}), on a question of ${plural(blanks, 'blank')}${rows !== blanks ? ` on ${plural(rows, 'line')}` : ''}`, asked };
  }
  const run = runs(summary.map((letter) => ({ letter }))).length > 0;
  if (!run && new Set(heads).size < 2) return null;
  return { found: `${list(used)}, on a question of one task${asked.choice ? ' (a multiple choice: its answer names one option)' : ''}`, asked };
}

/** An item's form problems on this card: its slots, and lettered parts on a light model question. */
export function formOf(card: Pick<LearnCard, 'models'>, item: LearnItem): FormProblem[] {
  const out = slotsOf(item);
  const model = lightModelOf(card, item);
  if (model) {
    const parts = partsOf(item);
    if (parts.length > 1) out.push({ slug: item.slug, kind: 'parts', where: 'question', found: `(${parts[0]}) to (${parts.at(-1)})${parts.length > new Set(parts).size ? `, ${parts.length} parts in all` : ''}`, model });
  }
  // An answer that labels or works parts its question does not pose (every item, light or heavy).
  const extra = answerPartsOf(item);
  if (extra) {
    const a = extra.asked;
    const asked = a.kind === 'parts' ? `an answer to each of its parts (a) to (${a.last}) and to no other` : a.kind === 'blanks' ? `the ${plural(a.blanks, 'blank')}' values, in order` : a.choice ? 'the option it chose (its letter and words), once' : 'the one result it asks for';
    out.push({ slug: item.slug, kind: 'answer-parts', where: 'answer', found: extra.found, asked, ...(model ? { model } : {}) });
  }
  return out;
}

/** A form problem as a sentence that says what to do. */
export function formSentence(p: FormProblem, kind = ''): string {
  if (p.kind === 'answer-parts') {
    return `Item "${p.slug}" has an answer that labels or works parts its question does not pose: ${p.found}. An answer answers what is asked: rewrite the answer to give first ${p.asked ?? 'what the question asks'}, then the worked reasoning as prose under it (why it is right${isChoice(kind) ? ', and why each other option is wrong' : ''}), with no part labels or part headings for parts the question does not have. Drop what only the removed parts needed (or move it to the post), and check again every number and claim you keep: the item is solved again blind after the edit.`;
  }
  if (p.kind === 'slot') {
    return `Item "${p.slug}" has an unfilled template slot in its ${p.where}: ${p.found}. Fill every value from the code that computed it (plain f-strings or concatenation, no slots), and check no slot text is left before saving.`;
  }
  const m = p.model!;
  const how = isChoice(kind) ? 'a multiple choice asks him to pick one option' : /fill|blank/i.test(kind) ? 'a fill-in asks for its blanks' : 'one task, as the test sets it';
  return `Item "${p.slug}" (${m.how} ${m.id}, ${plural(m.points, 'point')}) poses lettered parts ${p.found} in its question; a question worth under ${VARIATIONS.heavyPoints} points is one task on the test. Pose it as the test does (${how}), with the same parts as the model question and no more. Move the derivations, the checks and why the other options are wrong to the answer (the worked solution) and the post.`;
}

/** Every form problem of the card's items, as sentences. */
export function formProblems(card: LearnCard): string[] {
  return card.items.flatMap((item) => formOf(card, item).map((p) => formSentence(p, item.kind)));
}

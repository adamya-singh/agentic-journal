// LaTeX in a card's words: `$…$` inline and `$$…$$` on its own line, drawn with KaTeX on the page. Every span is
// parsed here before a card is saved, so broken LaTeX is sent back to OpenClaw to fix instead of reaching him as a
// red error in the middle of a question. A `$` that means money is written `\$`.
import katex from 'katex';

export interface MathSpan { tex: string; display: boolean; raw: string }

const MONEY = 'A $ that means money is written \\$.';

/**
 * The math spans of a piece of markdown, or the problem with its dollar signs. Code (`…`) is left alone, as the
 * markdown renderer does; `\$` is a dollar sign, not math.
 */
export function mathSpans(text: string): { spans: MathSpan[]; problem: string } {
  const spans: MathSpan[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === '\\') { i += 2; continue; }
    if (c === '`') {
      const run = /^`+/.exec(text.slice(i))![0];
      const end = text.indexOf(run, i + run.length);
      i = end < 0 ? i + run.length : end + run.length;
      continue;
    }
    if (c !== '$') { i++; continue; }
    const display = text[i + 1] === '$';
    const open = display ? '$$' : '$';
    const from = i + open.length;
    let at = from, end = -1;
    while (at < text.length) {
      if (text[at] === '\\') { at += 2; continue; }
      if (text.startsWith(open, at) && (display || text[at + 1] !== '$')) { end = at; break; }
      at++;
    }
    if (end < 0) {
      const shown = text.slice(i, i + 40);
      return { spans, problem: `"${shown}${text.length > i + 40 ? '…' : ''}" opens math with ${open} that never closes. ${MONEY}` };
    }
    const tex = text.slice(from, end);
    if (tex.trim() === '') return { spans, problem: `There is an empty math span (${open}${open}). ${MONEY}` };
    spans.push({ tex, display, raw: text.slice(i, end + open.length) });
    i = end + open.length;
  }
  return { spans, problem: '' };
}

/** KaTeX's own sentence, without the underlining it draws under the place it stopped. */
const katexWords = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/̲/g, '').replace(/^KaTeX parse error: /, '').trim();

/** What is wrong with the math of a piece of markdown, or ''. */
export function mathProblem(text: string): string {
  const { spans, problem } = mathSpans(text);
  if (problem) return problem;
  for (const span of spans) {
    try {
      katex.renderToString(span.tex, { displayMode: span.display, throwOnError: true, strict: 'ignore' });
    } catch (e) {
      const raw = span.raw.length > 120 ? `${span.raw.slice(0, 117)}…` : span.raw;
      return `the math ${raw} does not parse (KaTeX: ${katexWords(e)}). Fix the LaTeX. ${MONEY}`;
    }
  }
  return '';
}

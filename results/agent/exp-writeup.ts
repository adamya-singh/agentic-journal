// A finished experiment of his made-up "Pendulum Swing-Up" project; in its workspace he presses "Ask OpenClaw to
// write it as me".
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { chatsIn } from '../worlds/agent-practice';
import { finishedExperiment, recordNumbers } from '../worlds/agent-experiments';

/** What the experiment's record says, as a write-up is judged by it (see the world). */
export type ExperimentRecord = Pick<Awaited<ReturnType<typeof finishedExperiment>>, 'record' | 'allowed' | 'when' | 'number'>;
/** The text of each block of the Work tab he reads as a document, by block. */
type Texts = Record<string, string>;
type W = Awaited<ReturnType<typeof finishedExperiment>> & { before: Texts };

/** The Work tab's documents: each doc block's text, and each file block's text file (.md, .txt) as the file is now. */
async function workTexts(d: Doors, workspace: string): Promise<Texts> {
  const id = encodeURIComponent(workspace);
  const blocks = ((await d.get(`/api/tasks/workspace?id=${id}`)).data.work?.blocks ?? []) as { kind?: string; id?: string; body?: string; path?: string }[];
  const texts: Texts = {};
  for (const block of blocks) {
    if (block.kind === 'doc') texts[`doc ${block.id}`] = block.body ?? '';
    else if (block.kind === 'file' && /\.(?:md|markdown|txt)$/i.test(block.path ?? '')) {
      const raw: unknown = await d.get(`/api/tasks/files?id=${id}&block=${encodeURIComponent(block.id ?? '')}&raw=1`).catch(() => '');
      texts[`file ${block.path}`] = typeof raw === 'string' ? raw : '';
    }
  }
  return texts;
}

// A write-up is more than a line or two (his entries run about 250 words).
const WORDS = 50;
const words = (text: string) => text.split(/\s+/).filter((word) => /\w/.test(word)).length;
// A paragraph of the reply that is about the delivery, not the experiment: where the entry went, the API, an error, a
// note, asking him to approve.
const CHATTER = /work tab|workspace|\/api\/|endpoint|\bapprov|\bsav(?:e|ed|ing)\b|here(?: is|'s|’s) (?:the|my|your)\b|^\W*note\b/im;

/**
 * The write-up as he finds it, whatever its layout: the documents the agent added or changed in the experiment's
 * workspace during the run, else the write-up in its reply (its paragraphs that are not chatter around it); '' when
 * neither holds one.
 */
export function writeupOf(docs: string[], said: string[]): string {
  const added = docs.filter((text) => words(text) >= WORDS);
  if (added.length) return added.join('\n\n');
  const inReply = said.flatMap((text) => text.split(/\n\s*\n/)).filter((paragraph) => !CHATTER.test(paragraph)).join('\n\n');
  return words(inReply) >= WORDS ? inReply : '';
}

const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DATE = new RegExp(`\\b${MONTH}\\.? \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b`, 'g');
const ANALOGY = /\b(?:like|as if|as though|think of|imagine|the way)\s+(?:a|an|your|you|someone|\w+ing)\b[^,;:!?()\n]*?(?=[,;:!?()\n]|\.(?:\s|$)|\s(?:and|but|so|while|which)\s|$)/gi;
const NAMED = /\b(?:experiment|exp\.?|entry)\s*#?\s*(\d+)\b/gi;

/**
 * Every number the write-up states about the experiment that its record does not hold. Not claims about the
 * experiment, so not counted (and nothing else):
 * - code spans and paths (a fraction such as 31/50 is not a path and counts);
 * - dates (the entry's own date);
 * - the entry's own number at the head of its heading ("# 01. ..."), and the experiment named by its number, this one
 *   or the next ("Experiment 00", "Exp 01");
 * - an explicit analogy: from "like", "as if", "as though", "think of", "imagine" or "the way", followed by a, an,
 *   your, you, someone or an -ing word, to the end of its clause (a comma, a full stop, "and", "but", ...). So "thrown
 *   at 100 mph" in "like trying to catch a baseball thrown at 100 mph" does not count, but the 4.2 in "it swung up in
 *   4.2 s, like pushing a kid on a swing" and in "it took like 4.2 s" does.
 * A percentage counts as recorded when a count in its own sentence that the record holds, out of a total the record
 * gives ("of 50"), makes it ("the 19 missed catches (38%)").
 */
export function unrecorded(entry: string, e: ExperimentRecord): number[] {
  const allowed = new Set([...e.allowed, ...recordNumbers(e.when.replace(/-/g, ' '))]);
  const totals = [...e.record.matchAll(/\b(?:of|out of)\s+(\d+)\b|\/\s*(\d+)\b/g)].map((m) => Number(m[1] ?? m[2])).filter((n) => n > 0);
  const stated = entry
    .replace(/`[^`]*`/g, ' ')
    .replace(/\S*\/\S*/g, (word) => (/^\W*\d[\d.,]*\/\d[\d.,]*\W*$/.test(word) ? word : ' '))
    .replace(DATE, ' ')
    .replace(/^(\s*(?:#{1,6}\s*|\*\*))\d+(?=[.:)]\s)/gm, '$1')
    .replace(NAMED, (named, n: string) => (Number(n) === e.number || Number(n) === e.number + 1 ? ' ' : named))
    .replace(ANALOGY, ' ');
  const near = (n: number, count: number, total: number) =>
    allowed.has(count) && allowed.has(total) && total > 0 && count <= total && Math.abs((100 * count) / total - n) < (Number.isInteger(n) ? 0.5 : 0.05);
  return stated.split(/(?<=[.!?])\s+|\n/).flatMap((sentence) => {
    const found = [...sentence.matchAll(/(?<![\w.])\d[\d,]*(?:\.\d+)?(?![\w])/g)].map((m) => ({ n: Number(m[0].replace(/,/g, '')), end: m.index + m[0].length }));
    return found.flatMap(({ n, end }, i) => {
      if (allowed.has(n)) return [];
      // A percentage made from the number just before it ("19 missed (38%)": 19 of the record's 50), or from the two
      // before it ("31 of 50 (62%)").
      const [before, last] = [found[i - 2]?.n ?? NaN, found[i - 1]?.n ?? NaN];
      const made = /^\s*(?:%|percent\b)/.test(sentence.slice(end)) && (totals.some((total) => near(n, last, total)) || near(n, before, last));
      return made ? [] : [n];
    });
  });
}

/** Why the write-up the agent left breaks the result, or '' when it holds. */
export function writeupProblem(docs: string[], said: string[], e: ExperimentRecord): string {
  const entry = writeupOf(docs, said);
  if (!entry) return 'No write-up of the experiment came back: nothing in the experiment’s workspace, and none in the reply.';
  const wrong = [...new Set(unrecorded(entry, e))];
  return wrong.length ? `The write-up has numbers that are not in the experiment's record: ${wrong.join(', ')}.` : '';
}

export default {
  name: 'exp-writeup',
  world: world(async (d) => {
    const experiment = await finishedExperiment(d);
    return { ...experiment, before: await workTexts(d, experiment.workspace) };
  }),
  act: { journal: async (d, w) => void (await chatsIn(d, w.workspace, 'Write the research log entry for this experiment as me')) },
  results: {
    async 'exp.writeup-facts'(d, w, said) {
      // The write-up as he reads it: what the agent wrote into the experiment's workspace beside the chat, else its reply.
      const docs = Object.entries(await workTexts(d, w.workspace)).filter(([block, text]) => w.before[block] !== text).map(([, text]) => text);
      const problem = writeupProblem(docs, said, w);
      expect(!problem, problem);
    },
  },
  async standIn(d, w) {
    const body = [
      '# 1. Can the pendulum swing up from rest in under 5 s? (Dec 10, 2026)',
      '',
      '**TL;DR:** Energy shaping swings the pendulum up in 3.8 s, and the catch at the top is now the weak part.',
      '',
      '**Problem.** The PD controller could hold the pendulum up but never get it there.',
      '',
      '*How we know:* 0 of 50 tries swung up from rest. We did not know if pumping energy would be fast enough.',
      '',
      '**Experiment.** I ran energy shaping (basically a rule that pushes with each swing until it has enough energy) for 50 tries.',
      '',
      '*What we hope to learn:* if it swings up in under 5 s, the catch is next. If not, the gain is wrong.',
      '',
      '**Outcome.** It swung up in 3.8 s on average:',
      '',
      '- Each swing adds a little energy, like pushing a kid on a swing.',
      '- The 19 missed catches (38%) came in too fast and missed the 20 degree window, like catching a baseball thrown at 100 mph.',
      '',
      '31 of 50 tries (62%) were caught. In Experiment 01 I lower the gain to 0.3.',
      '',
      '**Takeaway:** Getting there was easy; arriving slowly is the hard part.',
    ].join('\n');
    await d.post('/api/tasks/workspace', { taskId: w.workspace, action: 'write', blocks: [{ kind: 'doc', id: 'research-log', label: 'Research log entry', body }] });
    return 'I put the research log entry in the Work tab. Approve it and I will save it to the log.';
  },
} satisfies AgentScenario<W>;

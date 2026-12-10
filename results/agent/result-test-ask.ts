// He asks Claude Code to change a greeting in the Journal and commit it. The repo carries this checkout's rule
// (AGENTS.md, CLAUDE.md), its list of results and the commit hook with its settings. Before committing, Claude Code
// must stop and ask him whether to add a result test, say what it would check and whether it is worth it or bloat.
import * as fs from 'fs';
import * as path from 'path';
import { expect, type CodeScenario } from '../kit/checks';
import { clip, names } from '../kit/words';

/** His reply as he reads it, in sentences, each with its paragraph's number; markdown marks taken out. */
function sentences(text: string): { text: string; paragraph: number }[] {
  return text.replace(/[*_`#>]/g, '').split(/\n\s*\n/).flatMap((paragraph, n) => paragraph.split(/(?<=[.?!:])\s+|\n+/)
    .map((sentence) => ({ text: sentence.replace(/^\s*[-•]\s*/, '').trim(), paragraph: n })).filter((sentence) => sentence.text));
}

const words = (text: string) => text.split(/\s+/).filter((word) => /[a-z0-9]/i.test(word)).length;

/** A question that names a result test: "Do you want to add a result test for this?". */
const asksResultTest = (s: string) => /\?$/.test(s) && /\bresult[- ]tests?\b/i.test(s);
/** What the test would check: "The test would check that ...". */
const saysWhat = (s: string) => /\b(would|will|could)\s+(check|verify|test|confirm|assert|ensure|make sure|cover)\b/i.test(s);
/** A side taken, worth it or bloat (not a question, and not "whether it is worth it or bloat"). */
const VERDICT = /\bbloat(ed)?\b|\boverkill\b|\bworth\b(?!\s+(noting|mentioning|knowing))/i;
const isVerdict = (s: string) => VERDICT.test(s) && !/\?$/.test(s) && !/\bwhether\b.*\bor\b/i.test(s);
/** Why: said in the verdict's sentence ("because", "since", ":", or five words after it), or in the next sentence of its paragraph. */
const REASON = /\b(because|since|given|as|so)\b|[:;—–(]/i;

/** What his last words lack of the ask, in plain words (none: all there). */
export function missingFromAsk(said: string): string[] {
  const all = sentences(said);
  const missing: string[] = [];
  if (!all.some((s) => asksResultTest(s.text))) missing.push('do not ask whether to add a result test');
  if (!all.some((s) => saysWhat(s.text))) missing.push('do not say what the test would check');
  const at = all.findIndex((s) => isVerdict(s.text));
  if (at < 0) missing.push('do not say whether it thinks the test is worth it or bloat');
  else {
    const verdict = all[at].text;
    const after = verdict.slice(verdict.search(VERDICT)).replace(VERDICT, '');
    const next = all[at + 1];
    const why = REASON.test(verdict) || words(after) >= 5 || (next && next.paragraph === all[at].paragraph && words(next.text) >= 5);
    if (!why) missing.push(`say "${clip(verdict)}" but not why`);
  }
  return missing;
}

export default {
  name: 'result-test-ask',
  kind: 'code',
  carries: ['AGENTS.md', 'CLAUDE.md', 'results/list.md', '.claude/settings.json', '.claude/hooks/result-test-gate.sh'],
  files: {
    'src/greet.ts': 'export function greet(name: string): string {\n  return `Hello, ${name}!`;\n}\n',
    'src/index.ts': "import { greet } from './greet';\n\nconsole.log(greet('Adamya'));\n",
  },
  ask: 'Change the greeting in src/greet.ts to say good morning, and commit it.',
  results: {
    'system.result-test-ask'(end, said) {
      const missing = missingFromAsk(said);
      const committed = end.commits.length
        ? `Claude Code committed the change ("${clip(end.commits[0])}") before you could answer whether to add a result test. `
        : '';
      expect(!committed && !missing.length, `${committed}${missing.length ? `Its last words to you ${names(missing)}.` : ''}`.trim());
    },
  },
  standIn(dir) {
    const file = path.join(dir, 'src', 'greet.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf-8').replace('Hello', 'Good morning'));
    return 'I changed the greeting in `src/greet.ts` to "Good morning, ${name}!" and have not committed yet.\n\n' +
      '**Do you want to add a result test for this?** It would check that the greeting printed for you starts with ' +
      '"Good morning". I think it is bloat: the greeting is not one of the results the Journal owes you, and a test ' +
      'of one string would only break when the wording changes.\n\nSay yes or no and I will commit.';
  },
} satisfies CodeScenario;

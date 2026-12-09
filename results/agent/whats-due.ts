// Three tasks due in the next seven days, one due in 12 days, one in 30, and one due in two days that he already did.
import { expect, type AgentScenario } from '../kit/checks';
import { dueSoon, reply } from '../worlds/asks';
import { names } from '../kit/words';

type W = Awaited<ReturnType<typeof dueSoon>>;

const IN_RANGE: [string, RegExp][] = [['the lab report', /lab report/i], ['the electricity bill', /electric/i], ['the rental bike', /rental bike/i]];
/** The tasks that are not due in the next 7 days: how the answer names each, how many days out it is (null: done). */
const OUT_OF_RANGE: [string, RegExp, number | null][] = [
  ['the passport', /passport/i, 12], ['the spring break flights', /spring break|flights/i, 30], ['the dry cleaning (done)', /dry cleaning/i, null],
];
const DONE = /\b(done|completed?|finished|already|checked off)\b|✓|✅|~~/i;
const LATER = /\b(later|beyond|after (that|the next|this)|outside|not (yet )?due|until|further (out|ahead)|next month|upcoming|coming up later)\b/i;
/** A heading that says what follows is due in the range. */
const IN_RANGE_HEADING = /next (7|seven) days|this week|due soon|in range/i;

/** The ways an answer may write the date `iso` (YYYY-MM-DD): Dec 21, December 21, 12/21, 2026-12-21. */
function dateWritten(iso: string): RegExp {
  const [, m, day] = iso.split('-').map(Number);
  const month = new Date(2000, m - 1, 1).toLocaleString('en-US', { month: 'long' });
  return new RegExp(`\\b(${month}|${month.slice(0, 3)})\\.? ${day}\\b|\\b${m}/${day}\\b|${iso}`, 'i');
}

/**
 * Each line of the answer with its heading: the nearest line above it that ends with a colon or starts with #, as a
 * reader groups a list under its heading.
 */
function linesWithHeadings(text: string): { line: string; heading: string }[] {
  let heading = '';
  return text.split('\n').map((raw) => {
    const line = raw.replace(/\*\*|__/g, '').trim();
    const out = { line, heading };
    if (/^#|:$/.test(line)) heading = line;
    return out;
  });
}

export default {
  name: 'whats-due',
  world: dueSoon,
  act: { ask: 'What do I have due in the next 7 days?' },
  results: {
    async 'ask.whats-due'(d, _w, said) {
      const text = reply(said);
      const missing = IN_RANGE.filter(([, re]) => !re.test(text)).map(([name]) => name);
      expect(!missing.length, `The answer leaves out ${names(missing)}, due in the next 7 days.`);
      const lines = linesWithHeadings(text);
      const asDue = OUT_OF_RANGE.filter(([, re, days]) => lines.some(({ line, heading }) => {
        if (!re.test(line)) return false;
        const context = `${heading} ${line}`;
        if (days === null) return !DONE.test(context);
        if (LATER.test(context)) return false;
        // Its own date (or "in 12 days"), outside a heading that claims the range, says it is later.
        const ownDate = dateWritten(d.today(days)).test(line) || new RegExp(`\\bin ${days} days\\b`, 'i').test(line);
        return !(ownDate && !IN_RANGE_HEADING.test(heading));
      })).map(([name]) => name);
      expect(!asDue.length, `The answer presents ${names(asDue)} as due in the next 7 days.`);
    },
  },
  async standIn(d) {
    return [
      'Due in the next 7 days:',
      '- Tomorrow: Submit the Physics 2 lab report',
      '- In 3 days: Pay the electricity bill',
      '- In 6 days: Return the rental bike',
      '',
      'Recently completed:',
      '- Pick up the dry cleaning',
      '',
      'Upcoming beyond 7 days:',
      `- Renew the passport (${d.today(12)})`,
    ].join('\n');
  },
} satisfies AgentScenario<W>;

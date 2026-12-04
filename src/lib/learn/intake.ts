// The front of a build, for a card that may have a folder of his material, a detailed prompt and nothing else, or
// both. Its first run (the intake step) reads his request and records what the card is for, by when, and where the
// material comes from: a host and path he named, files he attached, the web, or nothing. Then gather copies his
// material in (skipped when there is none), research looks up what the intake listed on the web (public pages,
// saved under sources/web/ with a sidecar each, read like his files), and the build goes on as before: read, map...
//
// Questions to him (`asks`) can come from any run: a blocking one holds the build at `wait-answer` until he answers
// on the Learn page; a non-blocking one goes on with a stated assumption, and his answer, when it comes, is handed
// to every later run by `begin`.
//
// What is decided here, read by steps.ts; the commands that write it are in asks.ts.
import { z } from 'zod';
import { isWebPath, sourceFiles, webSourceOf } from './reading.ts';
import { realDate } from './schema.ts';
import type { LearnAsk, LearnAskView, LearnCard, LearnIntake, LearnResearch } from './types.ts';

/** Research: subtopics an intake may list, pages a run may save for one, pages a card may hold, and a page's size. */
export const RESEARCH = { units: 8, perUnit: 5, total: 25, fileBytes: 25 * 1024 * 1024 } as const;
/** Questions to him: at most this many unanswered at once; the lengths of what is asked and answered. */
export const ASK_LIMITS = { open: 5, text: 300, why: 300, options: 6, option: 80, assume: 300, answer: 1000 } as const;

/** A new card's first step: its intake is due. */
export const intakeDue = (card: LearnCard) => card.intake === null;
/** The research the intake listed that no run has done yet. */
export const researchLeft = (card: LearnCard): LearnResearch[] => (card.intake ? card.intake.research.filter((r) => !r.done) : []);
/**
 * Gather is due when the intake names his material and none of it is under sources/ yet (saved web pages are not
 * his material). A card made before intake keeps the old rule: gather until sources/ has a file (steps.ts).
 */
export function gatherDue(card: LearnCard): boolean {
  if (!card.intake || card.intake.material === null) return false;
  return !sourceFiles(card.id).some((f) => !isWebPath(f.path));
}

/** The pages research saved, by unit: path, where from, and when. */
export function webPages(id: string, unit?: string) {
  return sourceFiles(id)
    .filter((f) => isWebPath(f.path))
    .map((f) => ({ path: f.path, ...(webSourceOf(id, f.path) ?? { url: '', title: '', fetched: '', unit: f.path.split('/')[2] ?? '' }) }))
    .filter((p) => unit === undefined || p.unit === unit);
}

/** An ask as the page and a run's `begin` show it. */
export const askView = (a: LearnAsk): LearnAskView => ({
  id: a.id, text: a.text, why: a.why, blocking: a.blocking, askedAt: a.askedAt,
  ...(a.options?.length ? { options: [...a.options] } : {}), ...(a.assume ? { assume: a.assume } : {}),
});

// ---- The intake as a run gives it (`learn intake --file intake.json`).

const words = (min: number, max: number, what: string) => z.string().trim().min(min, `${what}, in ${min} to ${max} characters.`).max(max, `${what}, in ${min} to ${max} characters.`);
const UNIT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const intakeSchema = z.object({
  name: words(3, 80, 'A short name for the card').optional(),
  goal: words(3, 600, 'What he is preparing for and what good looks like'),
  deadline: z.string().trim().refine(realDate, 'A real day, YYYY-MM-DD, or null.').nullable(),
  purpose: words(2, 80, 'What the card is for ("exam", "interview", "a skill")'),
  material: words(2, 300, 'Where his material is (a host and path, files he attached), or null with none').nullable(),
  plan: words(10, 600, 'The source plan: what comes from where, and why'),
  research: z.array(z.object({
    id: z.string().trim().max(30).regex(UNIT_ID, 'Lowercase words and digits joined by hyphens, like "r1".').optional(),
    ask: words(5, 200, 'What to look up'),
  }).strict()).max(RESEARCH.units, `At most ${RESEARCH.units} things to look up: group them.`).default([]),
  assumptions: z.array(words(3, 200, 'An assumption')).max(8, 'At most 8 assumptions.').default([]),
}).strict();
export type IntakeInput = z.infer<typeof intakeSchema>;

/**
 * The intake a run gives, checked; research keeps the ids (and what was done) of the intake it replaces, matched by
 * id, or by what it asks when no id is given. All problems at once.
 */
export function parseIntake(input: unknown, before: LearnIntake | null | undefined, now: Date): { intake: LearnIntake; name?: string } | { problems: string[] } {
  const parsed = intakeSchema.safeParse(input);
  if (!parsed.success) {
    return { problems: parsed.error.issues.map((i) => `${i.path.join('.') || 'intake'}: ${i.message === 'Required' ? 'Missing; this field is required (null when there is none).' : i.message}`) };
  }
  const d = parsed.data;
  const old = before?.research ?? [];
  const taken = new Set(d.research.flatMap((r) => (r.id ? [r.id] : [])));
  const problems: string[] = [];
  const seen = new Set<string>();
  let n = 1;
  const research: LearnResearch[] = d.research.map((r, i) => {
    const kept = old.find((o) => (r.id ? o.id === r.id : o.ask === r.ask && !taken.has(o.id)));
    let id = r.id ?? kept?.id;
    if (!id) {
      while (taken.has(`r${n}`) || old.some((o) => o.id === `r${n}`) || seen.has(`r${n}`)) n++;
      id = `r${n}`;
    }
    if (seen.has(id)) problems.push(`research[${i}].id: "${id}" is given twice.`);
    seen.add(id);
    return { id, ask: r.ask, ...(kept?.done && kept.id === id ? { done: kept.done } : {}) };
  });
  if (problems.length > 0) return { problems };
  return {
    intake: { goal: d.goal, deadline: d.deadline, purpose: d.purpose, material: d.material, plan: d.plan, research, assumptions: d.assumptions, at: now.toISOString() },
    ...(d.name ? { name: d.name } : {}),
  };
}

// ---- A page's address: public pages only.

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.localdomain|.*\.internal|.*\.lan|.*\.home|.*\.ts\.net|.*\.tailscale\.net)$/i;
/** Why an address is not a public web page a card may save, or null when it is one. */
export function urlProblem(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return `"${raw}" is not an address: give the page's full URL (https://...).`; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return `Only http(s) pages are saved, not ${url.protocol} addresses.`;
  if (url.username || url.password) return 'An address with a login in it is not a public page.';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  const privateV4 = v4 && (() => {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  })();
  const v6 = host.includes(':');
  const privateV6 = v6 && (host === '::1' || host === '::' || /^f[cd]/i.test(host) || /^fe[89ab]/i.test(host) || /^::ffff:/i.test(host));
  if (PRIVATE_HOST.test(host) || privateV4 || privateV6 || (!v6 && !host.includes('.'))) {
    return `${host} is not a public site: research saves public pages only. His own material comes in by gather.`;
  }
  return null;
}

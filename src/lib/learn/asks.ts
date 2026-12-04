// The commands of the front of a build (intake.ts): the intake recorded, a question asked of him and his answer, a
// public page saved by research and a research unit done. Each is one short read-check-write under the card's lock
// that lets go of the claims whose units it delivered, as build.ts's commands do.
import fs from 'node:fs';
import path from 'node:path';
import { isRunId, settleSaved } from './claims.ts';
import { ASK_LIMITS, parseIntake, RESEARCH, urlProblem, webPages } from './intake.ts';
import { kindOf, SIDECAR, WEB_DIR } from './reading.ts';
import { fillCard } from './requests.ts';
import { blockingAsks, cardFolder, cardOrRefuse, changeCard, LearnError, openAsks, withCardLock } from './store.ts';
import type { LearnAsk, LearnCard, WebSource } from './types.ts';

const KEEP_NOTES = 40;
const NOTE_MAX = 200;
const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
const progress = (c: LearnCard, now: Date, note: string) => {
  c.progress = [...c.progress, { at: now.toISOString(), note: clip(note, NOTE_MAX) }].slice(-KEEP_NOTES);
};
const building = (card: LearnCard, what: string) => {
  if (card.status !== 'building') throw new LearnError(`"${card.id}" is ${card.status}: ${what} while it is being built${card.status === 'requested' ? ` (run \`learn begin --id ${card.id}\` first)` : ''}.`, 409);
};

/**
 * What the card is for and where its material comes from, recorded by the intake step (or corrected by a later run
 * before the map is saved). The card's name, goal and deadline follow it until the map is saved.
 */
export function recordIntake(id: string, input: unknown, now = new Date()) {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    building(card, 'the intake is recorded');
    if (card.topics.length > 0) throw new LearnError(`The map of "${id}" is saved: the intake is recorded before the map, not after. Say what changed with \`learn note\`.`, 409);
    const parsed = parseIntake(input, card.intake, now);
    if ('problems' in parsed) throw new LearnError(`The intake was refused. Nothing was saved. Fix these:\n- ${parsed.problems.join('\n- ')}`);
    const { intake, name } = parsed;
    const saved = changeCard(id, (c) => {
      c.intake = intake;
      c.goal = intake.goal;
      c.deadline = intake.deadline;
      if (name) c.name = name;
      progress(c, now, `Intake: ${intake.purpose}${intake.deadline ? ` by ${intake.deadline}` : ''}; ${intake.material ? 'his material' : 'no material of his'}${intake.research.length ? `, ${intake.research.length} thing${intake.research.length === 1 ? '' : 's'} to look up on the web` : ''}.`);
    }, now);
    settleSaved(saved, now);
    return { id, intake: saved.intake, openAsks: openAsks(saved).length };
  });
}

export interface AskInput { text?: string; why?: string; options?: string; blocking?: boolean; assume?: string; run?: string }

/**
 * A question for him. Blocking: the build stops at `wait-answer` until he answers (not on a ready card, which does
 * not wait). Otherwise the run states what it assumes meanwhile (`assume`) and goes on.
 */
export function askQuestion(id: string, input: AskInput, now = new Date()) {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    if (card.status !== 'building' && card.status !== 'ready') throw new LearnError(`"${id}" is ${card.status}: questions are asked while it is built or grown (run \`learn begin --id ${id}\` first).`, 409);
    const text = clean(input.text), why = clean(input.why), assume = clean(input.assume);
    const problems: string[] = [];
    if (text.length < 5 || text.length > ASK_LIMITS.text) problems.push(`--text: the question in 5 to ${ASK_LIMITS.text} characters, as he would read it.`);
    if (why.length < 5 || why.length > ASK_LIMITS.why) problems.push(`--why: in 5 to ${ASK_LIMITS.why} characters, what the answer changes in the card.`);
    const options = input.options === undefined ? [] : input.options.split('|').map(clean).filter(Boolean);
    if (input.options !== undefined && (options.length < 2 || options.length > ASK_LIMITS.options || options.some((o) => o.length > ASK_LIMITS.option))) {
      problems.push(`--options: 2 to ${ASK_LIMITS.options} answers joined by "|", each at most ${ASK_LIMITS.option} characters.`);
    }
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) problems.push('--options: an answer is given twice.');
    if (input.blocking && assume) problems.push('--blocking or --assume, not both: a blocking question stops the build; a non-blocking one goes on with what it assumes.');
    if (!input.blocking && (assume.length < 5 || assume.length > ASK_LIMITS.assume)) problems.push(`--assume: what the build assumes until he answers, in 5 to ${ASK_LIMITS.assume} characters (or --blocking when it cannot go on without his answer).`);
    if (input.blocking && card.status === 'ready') problems.push('A ready card does not wait: ask without --blocking, with --assume.');
    const open = openAsks(card);
    if (open.length >= ASK_LIMITS.open) problems.push(`${open.length} questions wait for his answer already (${open.map((a) => a.id).join(', ')}): ask more once he has answered.`);
    if (open.some((a) => a.text.toLowerCase() === text.toLowerCase())) problems.push('That question is asked already and not answered yet.');
    if (input.run !== undefined && !isRunId(input.run)) problems.push(`--run: "${input.run}" is not a run id ("r-…" as \`begin\` named it).`);
    if (problems.length > 0) throw new LearnError(`The question was refused. Nothing was saved. Fix these:\n- ${problems.join('\n- ')}`);
    const n = Math.max(0, ...(card.asks ?? []).map((a) => Number(a.id.slice(1)) || 0)) + 1;
    const ask: LearnAsk = {
      id: `a${n}`, text, why, blocking: !!input.blocking, askedAt: now.toISOString(),
      ...(options.length ? { options } : {}), ...(input.blocking ? {} : { assume }), ...(input.run ? { run: input.run } : {}),
    };
    const saved = changeCard(id, (c) => {
      c.asks = [...(c.asks ?? []), ask];
      progress(c, now, `${ask.blocking ? 'Waiting for your answer' : 'A question for you'}: ${text}`);
    }, now);
    settleSaved(saved, now);
    return {
      id, ask, waiting: blockingAsks(saved).length > 0,
      next: ask.blocking ? 'The build waits for his answer: note what you have done in notes.md, then `handoff` and stop. His answer launches the next run.' : `Go on with what you assume ("${assume}"); write it in notes.md. His answer, when it comes, is in every later run's \`begin\` ("asks").`,
    };
  });
}

/**
 * His answer to a question, from the Learn page. Recorded with a line in the card's progress; when no blocking
 * question is left and the card is being built, its next runs are launched (fillCard), as a handoff would.
 */
export async function answerAsk(id: string, askId: string, answer: string, now = new Date()) {
  const text = clean(answer);
  if (text.length < 1 || text.length > ASK_LIMITS.answer) throw new LearnError(`Write your answer in 1 to ${ASK_LIMITS.answer} characters.`);
  const saved = withCardLock(id, () => {
    const card = cardOrRefuse(id);
    const ask = (card.asks ?? []).find((a) => a.id === askId);
    if (!ask) throw new LearnError(`"${card.name}" has no question ${askId}.`, 404);
    const saved = changeCard(id, (c) => {
      c.asks = (c.asks ?? []).map((a) => (a.id === askId ? { ...a, answer: text, answeredAt: now.toISOString() } : a));
      progress(c, now, `You answered "${clip(ask.text, 70)}": ${text}`);
    }, now);
    settleSaved(saved, now);
    return saved;
  });
  const go = (saved.status === 'building' || saved.status === 'requested') && blockingAsks(saved).length === 0;
  const launched = go ? (await fillCard(id, now)).length : 0;
  return { card: cardOrRefuse(id), launched };
}

// ---- Research: public pages saved under sources/web/<unit>/, each with its sidecar.

const SAVED_KINDS = new Set(['pdf', 'text']);
const slugOf = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'page';

export interface WebInput { unit: string; url: string; title: string; file: string; run?: string }

/**
 * A public page a research run fetched, put under sources/web/<unit>/ with its sidecar (where it came from, when).
 * Only into a unit not done yet, only from a public http(s) address, never the same address twice, and no more than
 * RESEARCH's caps. The read step then reads it like his files.
 */
export function saveWebPage(id: string, input: WebInput, now = new Date()) {
  const from = path.resolve(input.file);
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    building(card, 'pages are saved');
    const unit = card.intake?.research.find((r) => r.id === input.unit);
    const problems: string[] = [];
    if (!card.intake) problems.push(`"${id}" has no intake, so nothing is listed to look up: record one with \`learn intake\` first.`);
    else if (!unit) problems.push(`--unit: "${input.unit}" is not one of its research units (${card.intake.research.map((r) => r.id).join(', ') || 'none'}).`);
    else if (unit.done) problems.push(`--unit: ${unit.id} is done already (${unit.done.note}).`);
    const bad = urlProblem(clean(input.url));
    if (bad) problems.push(`--url: ${bad}`);
    const title = clean(input.title);
    if (title.length < 3 || title.length > 160) problems.push('--title: the page\'s title in 3 to 160 characters.');
    let bytes = 0;
    try {
      const stat = fs.statSync(from);
      bytes = stat.isFile() ? stat.size : 0;
    } catch { /* below */ }
    const kind = kindOf(from);
    if (bytes === 0) problems.push(`--file: there is no file at ${from} (or it is empty). Save the page there first.`);
    else if (bytes > RESEARCH.fileBytes) problems.push(`--file: ${Math.round(bytes / 1024 / 1024)} MB is too big; at most ${RESEARCH.fileBytes / 1024 / 1024} MB a page.`);
    if (!SAVED_KINDS.has(kind) || /\.html?$/i.test(from)) problems.push('--file: save the page as text (.md or .txt: its words, with headings) or as its PDF, not as HTML or a picture.');
    const all = webPages(id);
    const url = clean(input.url);
    const twice = all.find((p) => p.url === url);
    if (twice) problems.push(`--url: that page is saved already (${twice.path}).`);
    if (unit && all.filter((p) => p.unit === unit.id).length >= RESEARCH.perUnit) problems.push(`${unit.id} has ${RESEARCH.perUnit} pages, the most one thing to look up may: keep the best (they are read whole), and record it done.`);
    if (all.length >= RESEARCH.total) problems.push(`The card has ${RESEARCH.total} saved pages, the most it may.`);
    if (input.run !== undefined && !isRunId(input.run)) problems.push(`--run: "${input.run}" is not a run id.`);
    if (problems.length > 0) throw new LearnError(`The page was refused. Nothing was saved. Fix these:\n- ${problems.join('\n- ')}`);
    const dir = path.join(cardFolder(id), WEB_DIR, unit!.id);
    fs.mkdirSync(dir, { recursive: true });
    const ext = path.extname(from).toLowerCase() || '.md';
    let name = `${slugOf(title)}${ext}`;
    for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = `${slugOf(title)}-${n}${ext}`;
    const rel = `${WEB_DIR}/${unit!.id}/${name}`;
    const sidecar: WebSource = { url, title, fetched: now.toISOString(), unit: unit!.id };
    // The sidecar first, so the page is never there without it.
    fs.writeFileSync(path.join(dir, `${name}${SIDECAR}`), JSON.stringify(sidecar, null, 2));
    const tmp = path.join(dir, `.${name}.tmp-${process.pid}`);
    fs.copyFileSync(from, tmp);
    fs.renameSync(tmp, path.join(dir, name));
    const mine = all.filter((p) => p.unit === unit!.id).length + 1;
    return { id, saved: rel, ...sidecar, unitPages: mine, unitLeft: Math.max(0, RESEARCH.perUnit - mine), cardPages: all.length + 1, cardLeft: Math.max(0, RESEARCH.total - all.length - 1) };
  });
}

/** A research unit done: what was found and what is missing, in a line (pages saved or none). */
export function recordResearched(id: string, unitId: string, note: string, now = new Date(), run?: string) {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    building(card, 'research is recorded');
    const text = clean(note);
    if (text.length < 10 || text.length > 300) throw new LearnError('--note: in 10 to 300 characters, what you found and what is missing.');
    if (run !== undefined && !isRunId(run)) throw new LearnError(`--run: "${run}" is not a run id.`);
    const unit = card.intake?.research.find((r) => r.id === unitId);
    if (!unit) throw new LearnError(`"${unitId}" is not one of its research units (${card.intake?.research.map((r) => r.id).join(', ') || 'none'}).`, 404);
    if (unit.done) throw new LearnError(`${unitId} is done already (${unit.done.note}).`, 409);
    const saved = webPages(id, unitId).length;
    const after = changeCard(id, (c) => {
      c.intake!.research = c.intake!.research.map((r) => (r.id === unitId ? { ...r, done: { at: now.toISOString(), note: text, saved, ...(run ? { run } : {}) } } : r));
      progress(c, now, `Looked up ${clip(unit.ask, 60)}: ${saved} page${saved === 1 ? '' : 's'} saved.`);
    }, now);
    settleSaved(after, now);
    return { id, unit: unitId, saved, left: after.intake!.research.filter((r) => !r.done).map((r) => r.id) };
  });
}

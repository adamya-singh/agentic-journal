// What OpenClaw does to a card while it builds it (and later, when it grows it): begin, note what it is doing, save
// the definition, add items, check, and say it is ready or that it failed. Each is one short read-check-write, held
// under the card's lock (several runs of a build call these at once, each in its own process), and each lets go of
// the claims (claims.ts) whose units it delivered.
import fs from 'node:fs';
import path from 'node:path';
import { readStore } from '../practice/store.ts';
import { fixWork, needOf, questionsLeft, readyProblems, structureProblems, thinTopics } from './gates.ts';
import { dropWaivers, ledgerQuestions, recordReading, sourceFiles, unreadFiles, writeWaiver } from './reading.ts';
import { claimStep, heldKeys, isRunId, newRunId, notHeld, readClaims, settle, settleSaved, writeClaims } from './claims.ts';
import { mappedPoints, paceProblems, parseModels, pointless, variationWants, type ModelsInput } from './models.ts';
import { pdfFactsOf } from './pages.ts';
import { HANDOFFS_MAX } from './requests.ts';
import { LIMITS, parseDefinition, parseItems } from './schema.ts';
import { prepareStep, readStepPaths, RUN_MINUTES, stepOf, warmPdfFacts } from './steps.ts';
import { recordTriage, triageBatch, verdictOf } from './triage.ts';
import { spoilersOf } from './spoilers.ts';
import { formOf, formSentence } from './form.ts';
import { answerText, currentSolve, disagreeRounds, itemSig, lastRound, SOLVE_LIMITS, solveSummary, toSolve } from './solve.ts';
import { blockingAsks, cardFile, cardFolder, cardOrRefuse, changeCard, fileInCard as fileIn, isStale, LearnError, withCardLock } from './store.ts';
import { cardTrack, cardTrackId } from './track.ts';
import type { LearnCard, LearnItem } from './types.ts';

export { needOf };
const KEEP_NOTES = 40;
/** The notes `begin` leaves itself: a run starting is not yet a sign of progress (watchdog.ts). */
export const BEGIN_NOTES = ['Started the build.', 'Picked the build up again.'];
const NOTE_MAX = 200;

const notOpen = (card: LearnCard, what: string) =>
  new LearnError(`"${card.id}" is ${card.status}: run \`learn begin --id ${card.id}\` first, then ${what}.`, 409);

/**
 * The build starts (or picks up where a cut-off run stopped): the card is marked building and the run is told
 * everything it needs. A ready card stays ready (a run that grows it reads the same), so begin is always safe.
 *
 * `runId` names the run (its launch message gives it; one is made when it is not given). In a parallel step the run
 * gets a unit nobody else holds, claimed for it (the same one when it begins again), or, with every unit held, the
 * step `wait`: it hands off at once.
 */
export function begin(id: string, now = new Date(), runId?: string) {
  cardOrRefuse(id);
  if (runId !== undefined && !isRunId(runId)) throw new LearnError(`"${runId}" is not a run id: give --run as the launch message names it ("r-…"), or leave it out.`);
  const run = runId ?? newRunId();
  const folder = cardFolder(id);
  for (const sub of ['sources', 'work']) fs.mkdirSync(path.join(folder, sub), { recursive: true });
  warmPdfFacts(id);
  const { before, card, taken } = withCardLock(id, () => {
    const before = cardOrRefuse(id);
    const resumed = before.status === 'building' || before.items.length > 0 || before.topics.length > 0;
    const card = before.status === 'ready' ? before : changeCard(id, (c) => {
      c.status = 'building';
      c.error = null;
      delete c.reopened;              // a run has begun on a reopened card: it is no longer waiting to be continued
      c.progress = [...c.progress, { at: now.toISOString(), note: resumed ? BEGIN_NOTES[1]! : BEGIN_NOTES[0]! }].slice(-KEEP_NOTES);
    }, now);
    return { before, card, taken: claimStep(card, run, now) };
  });
  const runDir = path.join(folder, 'work', 'runs', run);
  fs.mkdirSync(runDir, { recursive: true });
  // What this run does, from what is saved; the files of a read step are drawn for it here, outside the lock.
  const step = prepareStep(id, taken.step);
  if ('say' in step && step.kind !== 'finish') {
    step.say += ` This is run ${run}: other runs may work on this card at the same time, so keep your files in ${runDir}${path.sep} and end with \`handoff --id ${id} --run ${run} --note "..."\`.`;
  }
  const handoffs = card.handoffs ?? 0;
  // A solve run solves blind: the card it is shown holds no item's answer or post.
  const blind = taken.step.kind === 'solve' || (taken.step.kind === 'wait' && taken.step.step === 'solve');
  const shown = blind ? { ...card, items: card.items.map((i) => ({ slug: i.slug, title: i.title, kind: i.kind, topics: i.topics, origin: i.origin })) } : card;
  const handedOn = [...card.progress].reverse().find((p) => p.note.startsWith('Handed on ('));
  return {
    id, run, workspaceId: cardTrackId(id), status: card.status, wasStale: isStale(before, now),
    step,
    // What this run holds (a serial step's claim holds the step, no unit; null for `wait` or a ready card), and how many runs are at work.
    claim: taken.claim ? { step: taken.claim.step, unit: taken.claim.unit, until: taken.claim.until } : null,
    parallel: taken.parallel,
    runMinutes: RUN_MINUTES,
    request: card.request,
    // What the intake decided (null: this run's step is the intake; missing on a card made before intake), and every
    // question asked of him: his answers (and the assumptions of those not answered yet) bind every run.
    intake: card.intake,
    asks: (card.asks ?? []).map((a) => ({ id: a.id, text: a.text, blocking: a.blocking, ...(a.answer !== undefined ? { answer: a.answer, answeredAt: a.answeredAt } : { open: true, ...(a.assume ? { assume: a.assume } : {}) }) })),
    handoffs, handoffsLeft: Math.max(0, HANDOFFS_MAX - handoffs),
    // What the run that handed this one on said is left, when one did.
    lastHandoff: handedOn ? { at: handedOn.at, note: handedOn.note } : null,
    // Cheap: the files are listed, none is opened. `learn inventory` has pages and pictures.
    inventory: { files: sourceFiles(id).length, unread: unreadFiles(id) },
    saved: { definition: card.topics.length > 0, items: card.items.length, sources: card.sources.length },
    card: shown,
    paths: {
      cardFile: cardFile(id), folder: folder + path.sep, sources: path.join(folder, 'sources') + path.sep, work: path.join(folder, 'work') + path.sep,
      run: runDir + path.sep,
    },
    limits: LIMITS,
  };
}

/** What OpenClaw is doing now, in a line; the page shows the last few. Allowed until the card is archived. */
export function note(id: string, text: string, now = new Date()) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new LearnError('Say what you are doing in a line: --text "<what I am doing now>".');
  const card = changeCard(id, (c) => {
    c.progress = [...c.progress, { at: now.toISOString(), note: clean.slice(0, NOTE_MAX) }].slice(-KEEP_NOTES);
  }, now);
  return { id, progress: card.progress.slice(-5) };
}

const refusal = (head: string, problems: string[]) => new LearnError(`${head} Nothing was saved. Fix these:\n- ${problems.join('\n- ')}`);

/**
 * The definition (name, goal, deadline, basis, tiers, topics, sources) replaces the one saved. Items already saved
 * stay, unless one of their topics is no longer there: then it is refused, naming them. On a ready card (OpenClaw
 * correcting a weight, a need or a topic's words after he argues with the map) the card must still be ready after
 * it, and no topic his record already speaks of may go.
 */
export function saveDefinition(id: string, input: unknown, now = new Date()) {
  return withCardLock(id, () => {
    const out = saveDefinitionLocked(id, input, now);
    settleSaved(cardOrRefuse(id), now);
    return out;
  });
}
function saveDefinitionLocked(id: string, input: unknown, now: Date) {
  const card = cardOrRefuse(id);
  if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'save');
  const unread = unreadFiles(id);
  if (unread.length > 0) throw new LearnError(`The map is written from all of his material, and ${unread.length} file${unread.length === 1 ? ' is' : 's are'} not read yet (${unread.slice(0, 5).join(', ')}${unread.length > 5 ? ', …' : ''}). Nothing was saved; run \`begin\` for the read step.`, 409);
  const parsed = parseDefinition(input, (rel) => fileIn(id, rel));
  if ('problems' in parsed) throw refusal('The definition was refused.', parsed.problems);
  const d = parsed.definition;
  const ids = new Set(d.topics.map((t) => t.id));
  const orphans = card.items.filter((item) => item.topics.some((t) => !ids.has(t)));
  if (orphans.length > 0) {
    throw refusal('The definition was refused: it leaves out topics that saved items train.',
      orphans.map((item) => `Item "${item.slug}" trains ${item.topics.filter((t) => !ids.has(t)).map((t) => `"${t}"`).join(', ')}: keep the topic, or drop the item first (learn drop --id ${id} --slug ${item.slug}).`));
  }
  if (card.status === 'ready') {
    // His record names topics by id: one he has practised or been scored on keeps its id.
    const track = cardTrack(card, now);
    const store = readStore(track);
    const kept = card.topics.filter((t) => !ids.has(t.id)).flatMap((t) => {
      const why = [
        store.attempts.some((a) => a.topics.includes(t.id)) ? 'he has tried items on it' : '',
        store.changes.some((c) => c.topic === t.id) ? 'his score on it has changed' : '',
        (store.skills[t.id]?.score ?? track.startScore) !== track.startScore ? `his score on it is ${store.skills[t.id]!.score}, not the starting ${track.startScore}` : '',
      ].filter(Boolean);
      return why.length > 0 ? [`Topic "${t.id}" stays: ${why.join(', and ')}. Keep its id (its name, weight and needs may change).`] : [];
    });
    if (kept.length > 0) throw refusal('The definition was refused: the card is ready and his record speaks of topics it removes.', kept);
    const after = structureProblems({ ...card, topics: d.topics as LearnCard['topics'] }, LIMITS.readyPerTopic);
    if (after.length > 0) throw refusal('The definition was refused: the card is ready and would not be after it. Add items first (learn items), then save.', after);
  }
  const saved = changeCard(id, (c) => {
    Object.assign(c, { name: d.name, goal: d.goal, deadline: d.deadline, basis: d.basis, tiers: d.tiers, topics: d.topics, sources: d.sources });
    c.items = inTopicOrder(c.items, c);
  }, now);
  return { id, saved: { topics: saved.topics.length, tiers: saved.tiers.length, sources: saved.sources.length, items: saved.items.length } };
}

/** Items grouped by main topic in the map's order; within a topic, in the order they were given. */
function inTopicOrder(items: LearnItem[], card: Pick<LearnCard, 'topics'>): LearnItem[] {
  const at = new Map(card.topics.map((t, i) => [t.id, i]));
  return [...items].sort((a, b) => (at.get(a.topics[0]!) ?? 999) - (at.get(b.topics[0]!) ?? 999));
}

/** Items added, or replaced by slug. All or nothing: every problem of every item is named. */
export function saveItems(id: string, input: unknown, now = new Date()) {
  return withCardLock(id, () => {
    const out = saveItemsLocked(id, input, now);
    settleSaved(cardOrRefuse(id), now);
    return out;
  });
}
function saveItemsLocked(id: string, input: unknown, now: Date) {
  const card = cardOrRefuse(id);
  if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'add items');
  if (card.topics.length === 0) throw new LearnError(`Save the definition first (learn save --id ${id} --file card.json): items name its topics.`, 409);
  const parsed = parseItems(input, card, (rel) => fileIn(id, rel));
  if ('problems' in parsed) throw refusal('The items were refused.', parsed.problems);
  const carriedWrong = carriesProblems(card, parsed.items);
  if (carriedWrong.length > 0) throw refusal('The items were refused.', carriedWrong);
  // Unfilled template slots, and lettered parts on a light exam question (form.ts): refused.
  const form = parsed.items.flatMap((item) => formOf(card, item).map((p) => formSentence(p, item.kind)));
  if (form.length > 0) throw refusal('The items were refused.', form);
  const given = new Map(parsed.items.map((item) => [item.slug, item]));
  // An item blind solves have disagreed with DISAGREE_ROUNDS times is not rewritten again (solve.ts): it stands or goes.
  // An item with a form problem may still be rewritten for its form.
  const stuck = card.items.filter((item) => given.has(item.slug) && lastRound(item) && itemSig(given.get(item.slug)!) !== item.solved!.sig && formOf(card, item).length === 0);
  if (stuck.length > 0) {
    throw refusal('The items were refused.', stuck.map((item) => `Item "${item.slug}": blind solves have disagreed with it ${disagreeRounds(item)} times, so its question and answer are not rewritten again. Work it out once more from its givens: when it is right, \`learn solved --id ${id} --slug ${item.slug} --item-right "<why the item's answer stands>"\`; else drop it (\`learn drop --id ${id} --slug ${item.slug}\`).`));
  }
  const replaced = card.items.filter((item) => given.has(item.slug)).map((item) => item.slug);
  const saved = changeCard(id, (c) => {
    // A blind solve stays with an item saved again unchanged in its question and answer; any change and it is solved
    // again. The count of its disagreements stays whatever changes.
    const kept = c.items.map((item) => {
      const next = given.get(item.slug);
      if (!next) return item;
      const rounds = disagreeRounds(item);
      const base = rounds > 0 ? { ...next, disagreements: rounds } : next;
      return item.solved && item.solved.sig === itemSig(next) ? { ...base, solved: item.solved } : base;
    });
    const added = parsed.items.filter((item) => !c.items.some((old) => old.slug === item.slug));
    c.items = inTopicOrder([...kept, ...added], c);
  }, now);
  // A question now carried is no longer set aside.
  dropWaivers(id, parsed.items.flatMap((i) => (i.carries ? [i.carries] : [])));
  // Saved all the same; `ready` is refused while any stands.
  const warnings = parsed.items.flatMap(spoilersOf);
  // Items of a model question off the test's pace: saved too; `ready` is refused while any stands.
  const slugs = new Set(parsed.items.map((i) => i.slug));
  const offPace = paceProblems({ ...saved, items: saved.items.filter((i) => slugs.has(i.slug)) });
  return { id, added: parsed.items.length - replaced.length, replaced, items: saved.items.length, warnings, offPace };
}

/**
 * What `carries` may say: an item of origin "source" carries the id of the question of his material it takes; a
 * "variation" may (the completed version of an incomplete question); a "new" one carries none. One item per id.
 */
function carriesProblems(card: LearnCard, items: LearnItem[]): string[] {
  const ids = new Map(ledgerQuestions(card.id).map((q) => [q.id, q]));
  const given = new Set(items.map((i) => i.slug));
  const holder = new Map(card.items.filter((i) => i.carries && !given.has(i.slug)).map((i) => [i.carries!, i.slug]));
  const problems: string[] = [];
  const models = new Set((card.models?.questions ?? []).map((q) => q.id));
  for (const item of items) {
    const at = `Item "${item.slug}"`;
    if (item.varies) {
      if (item.origin !== 'variation') problems.push(`${at}, varies: only an item of origin "variation" varies a model question.`);
      else if (item.carries) problems.push(`${at}: a variation either carries a question it completes or varies a model question, not both. Leave "carries" out.`);
      else if (!card.models) problems.push(`${at}, varies: the model questions are not recorded yet (\`learn models\`), so nothing can be varied.`);
      else if (!models.has(item.varies)) problems.push(`${at}, varies: ${item.varies} is not a model question. Vary one of: ${[...models].join(', ') || 'none (the card has none)'}.`);
      continue;
    }
    if (!item.carries) {
      if (item.origin === 'source') problems.push(`${at}: an item of origin "source" carries the id of the question it takes ("carries": "q7"; \`begin\` or \`check\` lists them). For a question not in the ledger, use origin "new".`);
      continue;
    }
    if (item.origin === 'new') { problems.push(`${at}, carries: a "new" item carries no question of his material. Make it origin "source" (or "variation"), or leave "carries" out.`); continue; }
    if (!ids.has(item.carries)) { problems.push(`${at}, carries: there is no question ${item.carries} in the reading ledger.`); continue; }
    const other = holder.get(item.carries);
    if (other) { problems.push(`${at}, carries: ${item.carries} is carried by item "${other}" already; one item carries a question (the others of a split question carry none).`); continue; }
    holder.set(item.carries, item.slug);
  }
  return problems;
}

/**
 * Sets a listed question aside so that no item has to carry it: a duplicate, or something the target cannot ask. A
 * question triage confirmed may be waived too (writing its item showed triage was wrong): it is no longer confirmed.
 */
export function waive(id: string, q: string, why: string, now = new Date()) {
  return withCardLock(id, () => {
    const out = waiveLocked(id, q, why, now);
    settleSaved(cardOrRefuse(id), now);
    return out;
  });
}
function waiveLocked(id: string, q: string, why: string, now: Date) {
  const card = cardOrRefuse(id);
  if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'waive a question');
  const clean = String(why ?? '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 200) throw new LearnError('Say why in 1 to 200 characters: --why "<a duplicate of q3>".');
  const question = ledgerQuestions(id).find((x) => x.id === q);
  if (!question) throw new LearnError(`There is no question ${q} in the reading ledger.`, 404);
  const carrier = card.items.find((i) => i.carries === q);
  if (carrier) throw new LearnError(`Item "${carrier.slug}" carries ${q}, so it is not waived. Drop the item (or its "carries") first.`, 409);
  writeWaiver(id, q, clean, now);
  return { id, waived: questionsLeft(cardOrRefuse(id)).waived };
}

/** Takes an item off the card. Refused once he has tried it: his record keeps naming it. */
export function dropItem(id: string, slug: string, now = new Date()) {
  return withCardLock(id, () => {
    const out = dropItemLocked(id, slug, now);
    settleSaved(cardOrRefuse(id), now);
    return out;
  });
}
function dropItemLocked(id: string, slug: string, now: Date) {
  const card = cardOrRefuse(id);
  if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'drop items');
  const item = card.items.find((i) => i.slug === slug);
  if (!item) throw new LearnError(`There is no item "${slug}" on "${id}".`, 404);
  const tried = readStore(cardTrack(card, now)).attempts.find((a) => a.slug === slug);
  if (tried) throw new LearnError(`He has tried "${item.title}" (on ${tried.date}), so it stays. Replace it with a better version under the same slug instead.`, 409);
  const saved = changeCard(id, (c) => { c.items = c.items.filter((i) => i.slug !== slug); }, now);
  return { id, dropped: slug, items: saved.items.length };
}

const countBy = (values: string[]) => {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
};

/** A report to read before `ready`: where the card is thin, how its items spread, and what would refuse it. */
export function check(id: string) {
  const card = cardOrRefuse(id);
  const topics = [...card.topics]
    .sort((a, b) => b.importance - a.importance)
    .map((t) => ({
      id: t.id, name: t.name, importance: t.importance, where: t.companies,
      main: card.items.filter((i) => i.topics[0] === t.id).length,
      need: needOf(t.importance),
      items: card.items.filter((i) => i.topics.includes(t.id)).length,
    }));
  const blocking = readyProblems(card);
  const left = questionsLeft(card);
  return {
    id, status: card.status, items: card.items.length,
    canBeReady: blocking.length === 0,
    blocking,
    step: stepOf(card).kind,
    unread: unreadFiles(id),
    questionsInMaterial: left.all.length,
    sourceItems: card.items.filter((i) => i.origin === 'source').length,
    uncarried: left.uncarried,
    // Not judged by triage yet, and judged as posed by the material (and not waived).
    untriaged: left.untriaged.length,
    confirmed: left.confirmed.length,
    // Waivers counted by the verdict their reason starts with ("content: …"); "other" for one waived by hand.
    waivedBy: countBy(left.waived.map((w) => verdictOf(w.why))),
    waived: left.waived.map((w) => ({ ...w, verdict: verdictOf(w.why) })),
    spoilers: card.items.flatMap(spoilersOf),
    noItems: topics.filter((t) => t.items === 0).map((t) => t.id),
    thin: thinTopics(card),
    byKind: countBy(card.items.map((i) => i.kind)),
    byDifficulty: countBy(card.items.map((i) => i.difficulty)),
    byOrigin: countBy(card.items.map((i) => i.origin)),
    // The model questions with the variations each wants and has; null until recorded.
    models: card.models ? {
      why: card.models.why,
      none: card.models.questions.length === 0,
      ...(card.models.override ? { override: card.models.override } : {}),
      ...(card.models.pointsWhy ? { pointsWhy: card.models.pointsWhy } : {}),
      // Model questions with no points while the test's total is known: the build goes back to models for them.
      noPoints: pointless(card),
      questions: variationWants(card).map((w) => ({ id: w.id, points: w.points ?? null, heavy: w.heavy, want: w.want, have: w.have.length, carrier: w.carrier?.slug ?? null })),
      unvaried: card.models.unvaried ?? [],
    } : null,
    pace: card.pace ?? null,
    offPace: paceProblems(card),
    // Unfilled template slots and lettered parts on a light exam question, item by item (form.ts).
    form: card.items.flatMap((i) => formOf(card, i)),
    // The blind solves: counted, and each disagreement (solve.ts).
    solve: solveSummary(card),
    // The fix step's work: items with a problem that blocks ready, and whether the card as a whole lacks something.
    fix: (({ items, card: whole }) => ({ items: items.length, card: whole.length > 0 }))(fixWork(card)),
    // The topics' points as the map states them, against the test's total (known from the pace).
    points: mappedPoints(card),
    topics,
    missingSources: card.sources.filter((s) => !fileIn(id, s.path)).map((s) => s.path),
  };
}

/** What OpenClaw read of his material: entries added or replaced by path (reading.ts). While building, or to grow a ready card. */
export function recordRead(id: string, input: unknown, now = new Date()) {
  if (cardOrRefuse(id).status === 'building') {
    // Its PDFs' pages counted before the lock (slow the first time).
    pdfFactsOf(id, sourceFiles(id).filter((f) => f.kind === 'pdf'));
  }
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'record what you read');
    // The files runs hold now, and the next batch nobody holds (what `begin` would hand out).
    const claims = settle(card, readClaims(id), now);
    const allowed = new Set([...heldKeys(claims), ...readStepPaths(id, notHeld(claims))]);
    const out = recordReading(id, input, allowed, now);
    settleSaved(cardOrRefuse(id), now);
    return out;
  });
}

/** Triage's verdicts (triage.ts), for the questions runs hold now or the next batch nobody holds. */
export function triage(id: string, input: unknown, now = new Date()) {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    const claims = settle(card, readClaims(id), now);
    const inStep = new Set([...heldKeys(claims), ...triageBatch(card, notHeld(claims)).questions.map((q) => q.id)]);
    const out = recordTriage(id, input, now, inStep);
    settleSaved(cardOrRefuse(id), now);
    return out;
  });
}

/**
 * The card can be practised. Refused, with every reason, until the definition is saved, every file is accounted for,
 * every topic has the items its importance calls for, no item gives its answer away, and the questions of his
 * material are on the card. A card already ready stays ready.
 */
export function markReady(id: string, now = new Date()) {
  return withCardLock(id, () => {
    const out = markReadyLocked(id, now);
    settleSaved(cardOrRefuse(id), now);
    return out;
  });
}
function markReadyLocked(id: string, now: Date) {
  const card = cardOrRefuse(id);
  if (card.status === 'ready') return { id, status: card.status, items: card.items.length };
  if (card.status !== 'building') throw notOpen(card, 'mark it ready');
  const waiting = blockingAsks(card);
  if (waiting.length > 0) throw refusal('The card is not ready yet.', waiting.map((a) => `Question ${a.id} ("${a.text}") waits for his answer; the build goes on once he answers.`));
  const problems = readyProblems(card);
  if (problems.length > 0) throw refusal('The card is not ready yet.', problems);
  const saved = changeCard(id, (c) => {
    c.status = 'ready';
    c.error = null;
    c.progress = [...c.progress, { at: now.toISOString(), note: `Ready: ${c.items.length} items on ${c.topics.length} topics.` }].slice(-KEEP_NOTES);
  }, now);
  return { id, status: saved.status, items: saved.items.length };
}

/** The build stopped and cannot go on: why, in a sentence he reads on the card. */
export function failBuild(id: string, why: string, now = new Date()) {
  const card = cardOrRefuse(id);
  if (card.status === 'ready') throw new LearnError(`"${id}" is ready; a ready card does not fail. Say what went wrong with a note instead.`, 409);
  const clean = String(why ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new LearnError('Say why in one sentence: --why "<what stopped the build>".');
  const saved = changeCard(id, (c) => { c.status = 'failed'; c.error = clean.slice(0, 300); }, now);
  return { id, status: saved.status, error: saved.error };
}

const triesOf = (card: LearnCard, now: Date) => {
  const attempts = readStore(cardTrack(card, now)).attempts;
  return (slug: string) => attempts.filter((a) => a.slug === slug).length;
};

/**
 * The card as stored, for OpenClaw to read back what it wrote: the definition, its status and an index of the items
 * with how many tries he has made on each. Item bodies are left out (showItem has them).
 */
export function showCard(id: string, now = new Date()) {
  const card = cardOrRefuse(id);
  const tries = triesOf(card, now);
  const { name, goal, deadline, basis, tiers, topics, sources, status, error } = card;
  return {
    id, status, error,
    definition: { name, goal, deadline, basis, tiers, topics, sources },
    items: card.items.map((i) => ({ slug: i.slug, title: i.title, topics: i.topics, difficulty: i.difficulty, kind: i.kind, origin: i.origin, minutes: i.minutes, attempts: tries(i.slug) })),
  };
}

/** One item whole (question, post, answer, sources), and how many tries he has made on it. */
export function showItem(id: string, slug: string, now = new Date()) {
  const card = cardOrRefuse(id);
  const item = card.items.find((i) => i.slug === slug);
  if (!item) throw new LearnError(`There is no item "${slug}" on "${id}". Its items are: ${card.items.map((i) => i.slug).join(', ') || 'none yet'}.`, 404);
  return { id, item, attempts: triesOf(card, now)(slug) };
}

/**
 * The model questions and the test's pace (models.ts), recorded or corrected; or, with --points or --pace and no --q,
 * points (and the pace) added to the models recorded, their variations and the runs at work left as they are. While
 * building, or to grow a ready card.
 */
export function recordModels(id: string, input: ModelsInput, now = new Date()) {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'record the model questions');
    if (card.topics.length === 0) throw new LearnError(`Save the map first (learn save --id ${id} --file card.json); the model questions come after triage.`, 409);
    const parsed = parseModels(card, input, now);
    if ('problems' in parsed) throw refusal('The model questions were refused.', parsed.problems);
    const kept = new Set(parsed.models.questions.map((q) => q.id));
    const orphans = card.items.filter((i) => i.varies && !kept.has(i.varies));
    if (orphans.length > 0) {
      throw refusal('The model questions were refused: they leave out questions that saved items vary.',
        orphans.map((i) => `Item "${i.slug}" varies ${i.varies}: keep ${i.varies} among the model questions, or drop the item first (learn drop --id ${id} --slug ${i.slug}).`));
    }
    const saved = changeCard(id, (c) => {
      c.models = parsed.models;
      if (parsed.pace) c.pace = parsed.pace;
    }, now);
    settleSaved(cardOrRefuse(id), now);
    return {
      id, models: saved.models, pace: saved.pace ?? null,
      wants: variationWants(saved).map((w) => ({ id: w.id, heavy: w.heavy, want: w.want, have: w.have.length })),
    };
  });
}

/**
 * The recorded model questions forgotten, so the models step comes again: for a card whose models were recorded on a
 * wrong reading (none, though the practice exam is the test's source). Only while building (`learn reopen` a ready
 * card first); the pace stays. Items that vary a model question keep it: recording the models again must keep it.
 */
export function clearModels(id: string, why: string, now = new Date()) {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    if (card.status !== 'building') throw new LearnError(`"${id}" is ${card.status}: the model questions are cleared only while building.${card.status === 'ready' ? ` Reopen it first (learn reopen --id ${id} --why "...").` : ''}`, 409);
    const clean = String(why ?? '').replace(/\s+/g, ' ').trim();
    if (clean.length < 3 || clean.length > NOTE_MAX) throw new LearnError(`Say why in 3 to ${NOTE_MAX} characters: --why "<why they are recorded again>".`);
    if (!card.models) throw new LearnError(`The model questions of "${id}" are not recorded: there is nothing to clear.`, 409);
    const saved = changeCard(id, (c) => {
      delete c.models;
      c.progress = [...c.progress, { at: now.toISOString(), note: `Model questions cleared: ${clean}`.slice(0, NOTE_MAX) }].slice(-KEEP_NOTES);
    }, now);
    settleSaved(cardOrRefuse(id), now);
    return { id, models: null, pace: saved.pace ?? null, step: stepOf(saved).kind };
  });
}

/** A model question that cannot be varied (a definition, a proof whose numbers change nothing): no variations wanted, with why. */
export function waiveVariations(id: string, q: string, why: string, now = new Date()) {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'waive variations');
    const clean = String(why ?? '').replace(/\s+/g, ' ').trim();
    if (clean.length < 3 || clean.length > 200) throw new LearnError('Say why in 3 to 200 characters: --why "<why it cannot be varied>".');
    if (!card.models) throw new LearnError(`The model questions of "${id}" are not recorded yet: \`learn models\` first.`, 409);
    if (!card.models.questions.some((m) => m.id === q)) throw new LearnError(`${q} is not a model question of "${id}". Its model questions are: ${card.models.questions.map((m) => m.id).join(', ') || 'none'}.`, 404);
    changeCard(id, (c) => {
      const models = c.models!;
      models.unvaried = [...(models.unvaried ?? []).filter((u) => u.id !== q), { id: q, why: clean }];
    }, now);
    settleSaved(cardOrRefuse(id), now);
    return { id, unvaried: cardOrRefuse(id).models!.unvaried };
  });
}

/**
 * A ready card goes back to building, because he (or Claude Code for him) asked: its items, map and his record stay,
 * and the next run picks up the steps it is missing (the model questions and their variations, a newer gate). Never
 * done automatically. It reads as stale until a run begins, so the page offers to continue it and `continue` launches
 * the next run.
 */
export function reopenCard(id: string, why: string, now = new Date()) {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    if (card.status !== 'ready') throw new LearnError(`"${id}" is ${card.status}, not ready: only a ready card is reopened.${card.status === 'failed' ? ' Continue a failed build from the page.' : ''}`, 409);
    const clean = String(why ?? '').replace(/\s+/g, ' ').trim();
    if (clean.length < 3 || clean.length > NOTE_MAX) throw new LearnError(`Say why in 3 to ${NOTE_MAX} characters: --why "<what the build should add>".`);
    const saved = changeCard(id, (c) => {
      c.status = 'building';
      c.error = null;
      c.handoffs = 0;
      delete c.tend;
      c.reopened = { at: now.toISOString(), why: clean };
      c.progress = [...c.progress, { at: now.toISOString(), note: `Reopened: ${clean}`.slice(0, NOTE_MAX) }].slice(-KEEP_NOTES);
    }, now);
    writeClaims(id, { version: 1, claims: [], scheduled: [] });
    return { id, status: saved.status, items: saved.items.length, step: stepOf(saved).kind, next: 'Press "Continue building" on the card (POST /api/learn/<id> {action: "continue"}) to launch its next run.' };
  });
}

export interface SolvedInput { slug: string; run?: string; answer?: string; agree?: boolean; disagree?: string; notCheckable?: string; itemRight?: string }
const SOLVED_USAGE = 'learn solved --id <id> --slug <slug> [--run <run id>] (--answer "<your own final answer>" | --agree | --disagree "<your final answer, and where the item\'s answer goes wrong>" | --not-checkable "<why it has no result to check>" | --item-right "<why the item\'s answer stands>")';

/**
 * A blind solve of one item, recorded in two calls so that the solver's answer is its own (solve.ts): `--answer`
 * records it and only then shows the item's answer; `--agree` or `--disagree` follows. `--not-checkable` for an item
 * with no result to check. `--item-right` answers a disagreement (the fix step), keeping it. While building or ready.
 */
export function recordSolved(id: string, input: SolvedInput, now = new Date()) {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    if (card.status !== 'building' && card.status !== 'ready') throw notOpen(card, 'record a solve');
    const item = card.items.find((i) => i.slug === input.slug);
    if (!item) throw new LearnError(`There is no item "${input.slug}" on "${id}".`, 404);
    const actions = [input.answer !== undefined, !!input.agree, input.disagree !== undefined, input.notCheckable !== undefined, input.itemRight !== undefined].filter(Boolean).length;
    if (actions !== 1) throw new LearnError(`Give exactly one of --answer, --agree, --disagree, --not-checkable, --item-right. Usage: ${SOLVED_USAGE}`);
    const clean = (s: string | undefined) => String(s ?? '').replace(/\s+/g, ' ').trim();
    const sig = itemSig(item);
    const cur = currentSolve(item);
    const base = { sig, ...(input.run ? { run: input.run } : {}), at: now.toISOString() };
    const done = (what: string) => new LearnError(`Item "${item.slug}" is already solved against its question and answer as they are (${what}). It is solved again when its question or answer changes.`, 409);
    let solved: LearnItem['solved'];
    let out: Record<string, unknown> = {};
    if (input.answer !== undefined) {
      const answer = clean(input.answer);
      if (answer.length < 1 || answer.length > SOLVE_LIMITS.answer) throw new LearnError(`--answer: your own final answer in 1 to ${SOLVE_LIMITS.answer} characters: every quantity the question asks for, or the option you chose.`);
      if (cur?.verdict) throw done(cur.verdict);
      // An item with a form problem is rewritten by the fix step before it is solved (solve.ts toSolve): skip it.
      const form = formOf(card, item);
      if (form.length > 0) throw new LearnError(`Item "${item.slug}" has a form problem the fix step rewrites first (${form.map((p) => p.kind).join(', ')}); it is solved after that. Skip it: record nothing for it in this run.`, 409);
      solved = { ...base, answer };
      out = {
        recorded: answer,
        itemAnswer: answerText(item),
        answer: item.answer,
        next: `Read the item's whole answer ("itemAnswer"), not only its first line. \`learn solved --id ${id} --slug ${item.slug} --agree\` only when its final answer is yours (the same quantities, or the same option) and every number and claim in its working is right; else \`--disagree "<your final answer, and where the item's answer goes wrong: the wrong number or claim, and what it should be>"\`. Do not change your answer now: a disagreement goes to the fix step, which works it out again.`,
      };
    } else if (input.agree || input.disagree !== undefined) {
      if (cur?.verdict) throw done(cur.verdict);
      if (!cur?.answer) throw new LearnError(`Record your own final answer first, before you see the item's: \`learn solved --id ${id} --slug ${item.slug} --answer "<your final answer>"\`. Then --agree or --disagree.`, 409);
      if (input.agree) solved = { ...base, answer: cur.answer, verdict: 'agree' };
      else {
        const why = clean(input.disagree);
        if (why.length < 10 || why.length > SOLVE_LIMITS.disagree) throw new LearnError(`--disagree: say in 10 to ${SOLVE_LIMITS.disagree} characters your final answer and where the item's answer goes wrong.`);
        solved = { ...base, answer: cur.answer, verdict: 'disagree', why };
      }
    } else if (input.notCheckable !== undefined) {
      const why = clean(input.notCheckable);
      if (why.length < 10 || why.length > SOLVE_LIMITS.notCheckable) throw new LearnError(`--not-checkable: say in 10 to ${SOLVE_LIMITS.notCheckable} characters why the item has no result to check (an essay, an open explanation).`);
      if (cur?.verdict) throw done(cur.verdict);
      solved = { ...base, ...(cur?.answer ? { answer: cur.answer } : {}), verdict: 'not-checkable', why };
    } else {
      const why = clean(input.itemRight);
      if (cur?.verdict !== 'disagree') throw new LearnError(`Item "${item.slug}" has no disagreement to answer: --item-right answers a blind solve that disagrees with the item${cur?.verdict ? ` (its solve says ${cur.verdict})` : ''}.`, 409);
      if (why.length < 10 || why.length > SOLVE_LIMITS.itemRight) throw new LearnError(`--item-right: say in 10 to ${SOLVE_LIMITS.itemRight} characters why the item's answer stands against the solver's (worked out again from the givens).`);
      solved = { ...base, ...(cur.answer ? { answer: cur.answer } : {}), verdict: 'item-right', why, disagreed: { ...(cur.answer ? { answer: cur.answer } : {}), why: cur.why ?? '' } };
    }
    // A disagreement is counted on the item, over its rewrites (solve.ts DISAGREE_ROUNDS).
    const disagreed = solved?.verdict === 'disagree';
    const saved = changeCard(id, (c) => {
      c.items = c.items.map((i) => (i.slug === item.slug ? { ...i, solved, ...(disagreed ? { disagreements: (i.disagreements ?? 0) + 1 } : {}) } : i));
    }, now);
    settleSaved(saved, now);
    return { id, slug: item.slug, solved, ...out, left: toSolve(saved).length };
  });
}

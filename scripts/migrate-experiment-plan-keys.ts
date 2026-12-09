// The numbers cleanup. An experiment's number is the order it was run in, so the timeline's numbers run without gaps
// and no unstarted experiment holds one. Two things broke that before Dec 7 2026, and this fixes both in one run:
//
// - Experiments planned before numbers were given at the start still hold a number as their key (SO-ARM-101's 64 to
//   81). Each gets a plan key instead (9001 up, PLAN_KEYS_FROM), in the order the Planned box lists them. One put back
//   to planned that kept the number it was given has that number taken back: it is given a new one when it starts.
// - The started ones then have gaps (SO-ARM-101: 00 to 63, then 70). In each project they are renumbered in the
//   order of their numbers, from the lowest one that exists, so the numbers run without gaps (70 becomes 64) and the
//   next experiment to start gets the number after the last one that ran. One whose key is under 9001 has its number
//   as its key, so its key moves too; one with a plan key keeps its key and only its number changes.
//
// Everything filed under a key that moves goes with it: the record (its id, and every buildsOn that names it), the
// project's writeups.json, launches.json and charts.json, monitor/<key>.*, the GPU history's stretches
// (gpu-history/*.jsonl, "60" or "qwen:00"), and everything the workspace keeps under its workspace id ("exp-70" →
// "exp-64") in the stores of tasks/*.json (its work, chats, chat model, tabs…). A chat's OpenClaw session keeps its
// name (it says the old id), so a started experiment that moves and has chats is refused: those sessions call it by a
// number that is now another's or nobody's. The training machine is not touched: the files named by an old key there
// are printed (pc_renumber.py renames them).
//
// Text written before the run names experiments by their old numbers ("experiment 70", "Experiments 64 and 65"). The
// run lists every such mention of a number that moved or no longer belongs to the experiment it meant, in the record,
// the write-ups and the charts. --rewrites <file> gives exact replacements, applied in the same run: a JSON list of
//   { "project"?: "so-arm-101", "file": "experiments.json" | "writeups.json" | "charts.json",
//     "key": "<the experiment's key before the run>", "from": "<exact text>", "to": "<its replacement>", "count": <n> }
// each matched against the text as it is before the run, in that experiment's entry of that file (the record's
// question, answer, numbers, details and notes), where `from` must occur exactly `count` times.
//
//   node --import ./scripts/test-register.mjs scripts/migrate-experiment-plan-keys.ts [--write] [--data-dir <dir>] [--rewrites <file>]
//   npm run migrate:experiment-plan-keys -- [--write] [--data-dir <dir>] [--rewrites <file>]
//
// Without --write it only says what it would do. With --write it copies every file it changes into
// experiments/backup-plan-keys-<time>/, writes the new files beside the old ones, renames them into place last, and
// puts everything back if anything fails or a file changed meanwhile. It writes experiments/plan-keys-<date>.json
// with every key and number that moved and every rewrite applied. A second run finds nothing to do; it can be run
// again whenever a gap appears (an experiment removed, or one put back to planned). It refuses to write while an
// experiment of a project it would change is running, one it would move has a launch in flight, a rewrite does not
// apply exactly as stated, or a started experiment that moves has chats.
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const write = argv.includes('--write');
const valueOf = (flag: string): string | null => {
  const at = argv.indexOf(flag);
  if (at < 0) return null;
  const given = argv[at + 1];
  if (!given || given.startsWith('--')) { console.error(`${flag} needs a path.`); process.exit(2); }
  return given;
};
const dataDir = valueOf('--data-dir');
const rewritesFile = valueOf('--rewrites');
if (dataDir) process.env.BACKEND_DATA_DIR = path.resolve(dataDir);
const unknown = argv.filter((a, i) => a !== '--write' && a !== '--data-dir' && a !== '--rewrites' && argv[i - 1] !== '--data-dir' && argv[i - 1] !== '--rewrites');
if (unknown.length > 0) { console.error(`Unknown argument: ${unknown.join(' ')}. Use [--write] [--data-dir <dir>] [--rewrites <file>].`); process.exit(2); }

const { backendDataDir, tasksDataDir } = await import('../src/lib/backend-data.ts');
const { readStore, projectDir, experimentsDir, experimentTextProblem } = await import('../src/lib/experiments/store.ts');
const { readProjects, projectRoot, QWEN_PROJECT } = await import('../src/lib/experiments/projects.ts');
const { readLaunch } = await import('../src/lib/experiments/launches.ts');
const { writeupProblem } = await import('../src/lib/experiments/writeups.ts');
const { chartsSpecProblem } = await import('../src/lib/experiments/charts.ts');
const { SEED_WRITEUPS } = await import('../src/lib/experiments/seed-writeups.ts');
const { SEED_QWEN_WRITEUPS } = await import('../src/lib/experiments/seed-qwen.ts');
const { byTime } = await import('../src/lib/experiments/sunrise.ts');
const { FIRST_PROJECT, PLAN_KEYS_FROM, nextNumber, nextPlanKey, shownNumber, unstarted, workspaceId } = await import('../src/lib/experiments/types.ts');
type Experiment = import('../src/lib/experiments/types.ts').Experiment;
type ExperimentStore = import('../src/lib/experiments/types.ts').ExperimentStore;

const data = backendDataDir();
const rel = (file: string) => path.relative(data, file);
const asJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
const readJsonOr = <T>(file: string, otherwise: T): T => { try { return readJson(file) as T; } catch { return otherwise; } };
const asInt = (text: string | undefined) => { const n = Number.parseInt(text ?? '', 10); return Number.isFinite(n) ? n : -1; };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);
const SEEDS: Record<string, Record<string, unknown>> = { [FIRST_PROJECT]: SEED_WRITEUPS, [QWEN_PROJECT]: SEED_QWEN_WRITEUPS };
const RECORD_TEXT = ['question', 'answer', 'numbers', 'details', 'notes'] as const;
const TEXT_FILES = ['experiments.json', 'writeups.json', 'charts.json'] as const;
type TextFile = typeof TEXT_FILES[number];

interface Move { project: string; old: string; new: string; question: string; status: string }                       // unstarted: to a plan key
interface Renumber { project: string; oldKey: string; newKey: string; old: string; new: string; question: string; status: string }   // started: a new number
interface Freed { project: string; key: string; number: string; question: string }                                     // unstarted: its kept number taken back
interface Rewrite { project: string; file: TextFile; key: string; from: string; to: string; count: number }

/** What one run would do: files given new contents, files renamed, and what to say. */
const changes = new Map<string, string>();         // file -> its new contents
const renames: [string, string][] = [];            // monitor files: from -> to
const notes: string[] = [];                        // what stays under an old name
const moves: Move[] = [];
const renumbered: Renumber[] = [];
const freed: Freed[] = [];
const keyMoves: { project: string; old: string; new: string }[] = [];
const refusals: string[] = [];
const pcFiles: string[] = [];
const nextNumbers: string[] = [];
const chatLines: string[] = [];
const mentions: string[] = [];
const rewriteProblems: string[] = [];
const applied: (Rewrite & { newKey: string })[] = [];
const onGpuNames = new Map<string, string>();       // what the GPU history says was on it: old -> new

// ---- The rewrites he gave, checked for shape. Where each applies is checked below, against the text before the run.

let rewrites: Rewrite[] = [];
if (rewritesFile) {
  let given: unknown;
  try { given = readJson(path.resolve(rewritesFile)); } catch (e) { console.error(`--rewrites: ${rewritesFile} could not be read as JSON: ${e instanceof Error ? e.message : String(e)}`); process.exit(2); }
  const list = Array.isArray(given) ? given : (given as { rewrites?: unknown } | null)?.rewrites;
  if (!Array.isArray(list)) { console.error('--rewrites: give a JSON list of { project?, file, key, from, to, count }.'); process.exit(2); }
  rewrites = list.map((entry, index): Rewrite => {
    const r = entry as Record<string, unknown>;
    const wrong = (why: string): never => { console.error(`--rewrites: entry ${index + 1}: ${why}`); process.exit(2); };
    const extra = Object.keys(r ?? {}).filter((k) => !['project', 'file', 'key', 'from', 'to', 'count'].includes(k));
    if (!r || typeof r !== 'object' || extra.length > 0) wrong(`only project, file, key, from, to and count are taken${extra.length > 0 ? ` (not ${extra.join(', ')})` : ''}.`);
    if (!TEXT_FILES.includes(r.file as TextFile)) wrong(`file is one of ${TEXT_FILES.join(', ')}.`);
    if (typeof r.key !== 'string' || !/^\d+$/.test(r.key)) wrong('key is the experiment\'s key before the run, in digits ("63").');
    if (typeof r.from !== 'string' || r.from === '') wrong('from is the exact text to replace.');
    if (typeof r.to !== 'string') wrong('to is its replacement.');
    if (!Number.isInteger(r.count) || (r.count as number) < 1) wrong('count is how many times from occurs there, 1 or more.');
    if (r.project !== undefined && typeof r.project !== 'string') wrong('project is a project id.');
    return { project: (r.project as string | undefined) ?? FIRST_PROJECT, file: r.file as TextFile, key: r.key as string, from: r.from as string, to: r.to as string, count: r.count as number };
  });
  const projects = new Set(readProjects().map((p) => p.id));
  for (const r of rewrites) if (!projects.has(r.project)) rewriteProblems.push(`${r.project}: there is no such project (${r.file} ${r.key}: "${clip(r.from, 60)}").`);
}

// ---- Text: every string in a value, with where it is.

type Strings = { at: string; text: string }[];
function strings(value: unknown, at = ''): Strings {
  if (typeof value === 'string') return [{ at, text: value }];
  if (Array.isArray(value)) return value.flatMap((each, i) => strings(each, `${at}[${i}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, each]) => strings(each, at === '' ? k : `${at}.${k}`));
  return [];
}
/** The value with `from` replaced by `to` in every string in it. */
function replaced(value: unknown, from: string, to: string): unknown {
  if (typeof value === 'string') return value.split(from).join(to);
  if (Array.isArray(value)) return value.map((each) => replaced(each, from, to));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, each]) => [k, replaced(each, from, to)]));
  return value;
}
const occurrences = (value: unknown, from: string) => strings(value).reduce((n, s) => n + s.text.split(from).length - 1, 0);
const recordText = (e: Experiment) => Object.fromEntries(RECORD_TEXT.map((k) => [k, e[k]])) as Pick<Experiment, typeof RECORD_TEXT[number]>;

/**
 * The rewrites of one place (an experiment's entry in one file), applied in the order given. Each must occur as often
 * as it says in the text before the run, and still so when its turn comes (no earlier rewrite of the place changed it).
 */
function rewrite<T>(project: string, file: TextFile, key: string, value: T, newKey: string): T {
  let out: unknown = value;
  for (const r of rewrites.filter((x) => x.project === project && x.file === file && x.key === key)) {
    const where = `${file} ${key}: "${clip(r.from, 70)}"`;
    const before = occurrences(value, r.from), now = occurrences(out, r.from);
    if (before !== r.count) { rewriteProblems.push(`${where} occurs ${plural(before, 'time')} there, not ${r.count}.`); continue; }
    if (now !== r.count) { rewriteProblems.push(`${where} is changed by an earlier rewrite of the same place.`); continue; }
    out = replaced(out, r.from, r.to);
    applied.push({ ...r, newKey });
  }
  return out as T;
}

// ---- Mentions of an old number in text: "experiment 70", "its own experiment, 72", "Experiments 64, 65, and 77",
// "experiments 63 to 65", "Exps 64-65", "Experiment 70/77"; a post's title that starts with its number ("64. Is ..."); and a file on the
// training machine named by an old key ("notes/journal-writeups/77.launch.json").
const WORD = String.raw`\bexp(?:eriment)?s?\b\.?`;
const NUM = String.raw`\d{1,4}(?!\d)`;
const JOIN = String.raw`(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|to|through)\s+|\s*[&/–—-]\s*)`;
const MENTION = new RegExp(`${WORD}[\\s#:,-]*${NUM}(?:${JOIN}(?:${WORD}\\s*)?${NUM})*`, 'gi');
const RANGE = /^\s*(?:to|through|[–—-])\s*$/i;
const TITLE = /^(\d{1,4})\s*[.:·]\s/;
const PC_FILE = /journal-writeups\/(\d{1,4})(?=[._])/g;
interface Named { n: number; at: number; length: number; kind: 'number' | 'key'; mention: [number, number] }   // mention: where the whole mention is
function named(text: string, at: string): Named[] {
  const out: Named[] = [];
  for (const m of text.matchAll(MENTION)) {
    const mention: [number, number] = [m.index!, m.index! + m[0].length];
    const digits = [...m[0].matchAll(/\d{1,4}/g)];
    digits.forEach((d, i) => {
      out.push({ n: Number(d[0]), at: m.index! + d.index!, length: d[0].length, kind: 'number', mention });
      const next = digits[i + 1];
      if (next && RANGE.test(m[0].slice(d.index! + d[0].length, next.index))) {
        for (let n = Number(d[0]) + 1; n < Number(next[0]) && n - Number(d[0]) <= 50; n += 1) out.push({ n, at: m.index! + d.index!, length: next.index! + next[0].length - d.index!, kind: 'number', mention });
      }
    });
  }
  const title = at === 'post.title' ? TITLE.exec(text) : null;
  if (title) out.push({ n: Number(title[1]), at: 0, length: title[1]!.length, kind: 'number', mention: [0, title[0].length] });
  for (const m of text.matchAll(PC_FILE)) out.push({ n: Number(m[1]), at: m.index! + 'journal-writeups/'.length, length: m[1]!.length, kind: 'key', mention: [m.index!, m.index! + m[0].length] });
  return out;
}

// ---- What each project's run would do.

const tasks = tasksDataDir();
const taskStores = (fs.existsSync(tasks) ? fs.readdirSync(tasks) : [])
  .filter((name) => name.endsWith('.json') && !name.startsWith('.') && !/\.(pre-[\w-]+|v\d+)\.json$/.test(name))
  .map((name) => path.join(tasks, name));
const chatRuns = fs.existsSync(path.join(tasks, 'chat-runs')) ? fs.readdirSync(path.join(tasks, 'chat-runs')) : [];
/** The chats the Journal files under a workspace id: its threads, its coding sessions, and the turn logs of OpenClaw sessions named for it. */
function chatsUnder(ws: string): { count: number; words: string[] } {
  const threads = (readJsonOr<{ threads?: Record<string, { title?: string }[]> }>(path.join(tasks, 'brief-chats.json'), {}).threads ?? {})[ws] ?? [];
  const code = (readJsonOr<{ sessions?: Record<string, unknown[]> }>(path.join(tasks, 'code-sessions.json'), {}).sessions ?? {})[ws] ?? [];
  const runs = chatRuns.filter((name) => new RegExp(`_journal-chat-${ws}-\\d+\\.json$`).test(name));
  const model = readJsonOr<{ models?: Record<string, string> }>(path.join(tasks, 'chat-models.json'), {}).models?.[ws];
  const words = [
    threads.length > 0 ? `${plural(threads.length, 'chat')} in tasks/brief-chats.json (${threads.map((t) => `"${clip(t.title ?? '', 40)}"`).join(', ')})` : '',
    code.length > 0 ? `${plural(code.length, 'coding session')} in tasks/code-sessions.json` : '',
    runs.length > 0 ? `${plural(runs.length, 'chat turn log')} in tasks/chat-runs/ (${runs.join(', ')})` : '',
    model ? `its chat model (${model}) in tasks/chat-models.json` : '',
  ].filter(Boolean);
  return { count: threads.length + code.length + runs.length, words };
}

for (const project of readProjects()) {
  const store: ExperimentStore = readStore(project.id);
  const keys = new Map<string, string>();                       // old key -> new key
  const shownAfter = new Map<string, string>();                 // old key -> the number it is shown by after the run ('' for none)
  const numberAfter = new Map<string, string | undefined>();    // old key -> its `number` field after the run

  // Unstarted ones holding a number as their key get plan keys, in the Planned box's order.
  const planning = store.experiments.filter((e) => unstarted(e) && asInt(e.id) < PLAN_KEYS_FROM).sort((a, b) => a.order - b.order || byTime(a, b));
  let next = Number(nextPlanKey(store.experiments, store.lastPlanKey));
  for (const e of planning) {
    keys.set(e.id, String(next));
    moves.push({ project: project.id, old: e.id, new: String(next), question: e.question, status: e.status });
    next += 1;
  }
  // An unstarted one that kept the number it was given (put back to planned) gives it back.
  for (const e of store.experiments) if (unstarted(e) && e.number !== undefined) {
    freed.push({ project: project.id, key: e.id, number: e.number, question: e.question });
    numberAfter.set(e.id, undefined);
  }
  for (const e of store.experiments) if (unstarted(e)) shownAfter.set(e.id, '');
  // The started ones, in the order of their numbers, from the lowest one: no gaps.
  const started = store.experiments.filter((e) => !unstarted(e)).sort((a, b) => asInt(shownNumber(a)) - asInt(shownNumber(b)) || byTime(a, b));
  const lowest = started.length > 0 ? Math.max(0, asInt(shownNumber(started[0]!))) : 0;
  started.forEach((e, i) => {
    const shown = shownNumber(e), want = lowest + i;
    const number = asInt(shown) === want ? shown : String(want).padStart(2, '0');
    shownAfter.set(e.id, number);
    if (asInt(e.id) < PLAN_KEYS_FROM) {
      if (number !== e.id) keys.set(e.id, number);
      if (e.number !== undefined) numberAfter.set(e.id, undefined);   // a key under 9001 is its number
    } else if (e.number !== number) numberAfter.set(e.id, number);
    if (number !== shown) renumbered.push({ project: project.id, oldKey: e.id, newKey: keys.get(e.id) ?? e.id, old: shown, new: number, question: e.question, status: e.status });
  });
  const nothing = keys.size === 0 && numberAfter.size === 0 && !rewrites.some((r) => r.project === project.id);
  const record: ExperimentStore = nothing ? store : {
    ...store,
    experiments: store.experiments.map((e): Experiment => {
      const out: Experiment = { ...e, ...rewrite(project.id, 'experiments.json', e.id, recordText(e), keys.get(e.id) ?? e.id), id: keys.get(e.id) ?? e.id, buildsOn: e.buildsOn.map((id) => keys.get(id) ?? id) };
      if (numberAfter.has(e.id)) { const n = numberAfter.get(e.id); if (n === undefined) delete out.number; else out.number = n; }
      const problem = experimentTextProblem(out);
      if (problem && !experimentTextProblem(e)) rewriteProblems.push(`experiments.json ${e.id}: after the rewrites ${problem}`);
      return out;
    }),
  };
  nextNumbers.push(`${store.project}: the next experiment to start is given ${nextNumber(record.experiments)}`);
  if (rewrites.some((r) => r.project === project.id && r.file === 'experiments.json' && !store.experiments.some((e) => e.id === r.key))) {
    for (const r of rewrites.filter((x) => x.project === project.id && x.file === 'experiments.json' && !store.experiments.some((e) => e.id === x.key))) rewriteProblems.push(`experiments.json ${r.key}: there is no experiment with that key.`);
  }
  if (nothing) continue;
  const ids = record.experiments.map((e) => e.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) refusals.push(`${store.project}: two experiments would have the key ${twice}.`);
  for (const [old, key] of keys) keyMoves.push({ project: project.id, old, new: key });

  const running = store.experiments.filter((e) => e.status === 'running');
  if (running.length > 0 && (keys.size > 0 || numberAfter.size > 0)) refusals.push(`${store.project}: experiment${running.length === 1 ? '' : 's'} ${running.map((e) => shownNumber(e) || e.id).join(', ')} ${running.length === 1 ? 'is' : 'are'} running.`);
  for (const old of keys.keys()) {
    const launch = readLaunch(old, Date.now(), project.id);
    if (launch && (launch.state === 'sending' || launch.state === 'queued' || launch.state === 'unknown')) refusals.push(`${store.project}: key ${old} has a launch ${launch.state}.`);
  }

  // The record. The first project's file is kept without its id.
  const kept: ExperimentStore = { ...record };
  if (project.id === FIRST_PROJECT) delete kept.id;
  const recordFile = path.join(projectDir(project.id), 'experiments.json');
  if (asJson(kept) !== (fs.existsSync(recordFile) ? fs.readFileSync(recordFile, 'utf8') : '')) changes.set(recordFile, asJson(kept));

  // Its write-ups, launch plans and charts, by key, with the rewrites applied. A write-up only the project's seed has
  // is written into the file when it moves or is rewritten; a key left (or taken) with nothing filed under it that the
  // seed has is kept empty (null), so no experiment shows another's seeded write-up.
  const seed = SEEDS[project.id] ?? {};
  for (const [name, field] of [['writeups.json', 'writeups'], ['launches.json', 'launches'], ['charts.json', 'charts']] as const) {
    const file = path.join(projectDir(project.id), name);
    const keptFile = fs.existsSync(file) ? readJson(file) as Record<string, Record<string, unknown>> : { version: 1, [field]: {} };
    const entries: Record<string, unknown> = { ...(keptFile[field] ?? {}) };
    if (field === 'writeups') for (const old of new Set([...keys.keys(), ...rewrites.filter((r) => r.project === project.id && r.file === name).map((r) => r.key)])) {
      if (!Object.hasOwn(entries, old) && Object.hasOwn(seed, old)) entries[old] = seed[old];
    }
    let changed = false;
    if (name !== 'launches.json') for (const [old, entry] of Object.entries(entries)) {
      if (!rewrites.some((r) => r.project === project.id && r.file === name && r.key === old)) continue;
      const after = rewrite(project.id, name, old, entry, keys.get(old) ?? old);
      if (after === entry) continue;
      const problem = name === 'writeups.json' ? writeupProblem(after) : chartsSpecProblem(after);
      if (problem && !(name === 'writeups.json' ? writeupProblem(entry) : chartsSpecProblem(entry))) rewriteProblems.push(`${name} ${old}: after the rewrites, ${problem}`);
      entries[old] = after;
      changed = true;
    }
    for (const r of rewrites.filter((x) => x.project === project.id && x.file === name && (entries[x.key] === undefined || entries[x.key] === null))) rewriteProblems.push(`${name} ${r.key}: there is nothing filed under that key.`);
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(entries)) {
      const to = keys.get(key) ?? key;
      if (Object.hasOwn(out, to) || (!keys.has(key) && [...keys.values()].includes(key))) refusals.push(`${rel(file)} already has an entry ${to} that is not moving.`);
      out[to] = entry;
      if (to !== key) changed = true;
    }
    if (field === 'writeups') for (const key of new Set([...keys.keys(), ...keys.values()])) {
      if (!Object.hasOwn(out, key) && Object.hasOwn(seed, key)) { out[key] = null; changed = true; }
    }
    if (changed) changes.set(file, asJson({ ...keptFile, [field]: out }));
  }
  const monitor = path.join(projectDir(project.id), 'monitor');
  const monitorNames = fs.existsSync(monitor) ? fs.readdirSync(monitor) : [];
  for (const name of monitorNames) {
    const key = /^(\d+)\./.exec(name)?.[1];
    if (!key || !keys.has(key)) continue;
    const to = `${keys.get(key)}${name.slice(key.length)}`;
    const toKey = keys.get(key)!;
    if (monitorNames.includes(to) && !keys.has(toKey)) refusals.push(`${rel(path.join(monitor, to))} is there already and does not move.`);
    renames.push([path.join(monitor, name), path.join(monitor, to)]);
  }
  for (const [old, key] of keys) onGpuNames.set(project.id === FIRST_PROJECT ? old : `${project.id}:${old}`, project.id === FIRST_PROJECT ? key : `${project.id}:${key}`);

  // The workspace: everything kept under its workspace id, in every store of tasks/ (not the backups beside them).
  const names = new Map([...keys].map(([old, key]) => [workspaceId(project.id, old), workspaceId(project.id, key)]));
  for (const file of taskStores) {
    const text = changes.get(file) ?? fs.readFileSync(file, 'utf8');
    if (![...names.keys()].some((old) => text.includes(`"${old}"`))) continue;
    const before = JSON.parse(text) as unknown;
    let after: unknown;
    try { after = renamed(before, names, rel(file)); } catch (e) { refusals.push(e instanceof Error ? e.message : String(e)); continue; }
    const out = asJson(after);
    if (out === asJson(before)) continue;
    changes.set(file, out);
    // A chat keeps its OpenClaw session, whose name says the old id.
    for (const [old] of names) for (const session of new Set(text.match(new RegExp(`"sessionKey":\\s*"[^"]*\\b${old}\\b[^"]*"`, 'g')) ?? [])) {
      notes.push(`${rel(file)}: a chat moved to ${names.get(old)} keeps its OpenClaw session ${JSON.parse(`{${session}}`).sessionKey}`);
    }
  }
  // Chats under a workspace id that moves, or that becomes another experiment's. A started experiment that moves
  // keeps no chats: their OpenClaw sessions call it by a number that is now another's or nobody's.
  const byKey = new Map(store.experiments.map((e) => [e.id, e]));
  const nowOf = (key: string) => { const e = byKey.get(key)!; return unstarted(e) ? `planned, key ${keys.get(key) ?? key}` : `${shownAfter.get(key)}`; };
  for (const [old, key] of keys) {
    const chats = chatsUnder(workspaceId(project.id, old));
    if (chats.words.length === 0) continue;
    const e = byKey.get(old)!;
    const taker = [...keys].find(([, k]) => k === old)?.[0];
    const becomes = taker ? `; ${workspaceId(project.id, old)} becomes the workspace of ${shownNumber(byKey.get(taker)!) || `key ${taker}`} (${nowOf(taker)} now), and its OpenClaw sessions still say ${workspaceId(project.id, old)}` : '';
    chatLines.push(`  ${store.project}: ${workspaceId(project.id, old)} -> ${workspaceId(project.id, key)} (${unstarted(e) ? 'planned' : `experiment ${shownNumber(e)}, ${shownAfter.get(old)} now`}): ${chats.words.join('; ')}${becomes}`);
    if (!unstarted(e) && chats.count > 0) refusals.push(`${store.project}: experiment ${shownNumber(e)} would become ${shownAfter.get(old)} and has chats (${chats.words.filter((w) => !w.startsWith('its chat model')).join('; ')}); their OpenClaw sessions would still call it ${shownNumber(e)}.`);
  }
  for (const [old, key] of keys) {
    if (keys.has(key)) continue;   // the one there moves away, and its chats with it: said above
    const chats = chatsUnder(workspaceId(project.id, key));
    if (chats.words.length === 0) continue;
    const e = byKey.get(old)!;
    chatLines.push(`  ${store.project}: ${workspaceId(project.id, key)}, which ${shownNumber(e) ? `experiment ${shownNumber(e)}` : `key ${old}`} would take, already has ${chats.words.join('; ')}`);
    refusals.push(`${store.project}: ${workspaceId(project.id, key)} already has chats of its own that ${shownNumber(e) ? `experiment ${shownNumber(e)}` : `key ${old}`} would inherit (${chats.words.join('; ')}).`);
  }

  // Mentions of an old number in the record, the write-ups and the charts, as they are before the run.
  const oldNamed = new Map<number, Experiment>();
  for (const e of store.experiments) {
    if (!unstarted(e)) oldNamed.set(asInt(shownNumber(e)), e);
    else if (asInt(e.id) < PLAN_KEYS_FROM) oldNamed.set(asInt(e.id), e);
    else if (e.number !== undefined) oldNamed.set(asInt(e.number), e);
  }
  const movedKey = new Map([...keys].map(([old, key]) => [asInt(old), [old, key] as const]));
  const stale = (one: Named): string => {
    if (one.kind === 'key') { const moved = movedKey.get(one.n); return moved ? `key ${moved[0]} is ${moved[1]} now` : ''; }
    const e = oldNamed.get(one.n);
    if (!e) return '';
    const after = shownAfter.get(e.id) ?? shownNumber(e);
    if (after !== '' && asInt(after) === one.n) return '';
    return after === '' ? `${one.n} is planned, with no number (key ${keys.get(e.id) ?? e.id})` : `${one.n} is ${after} now`;
  };
  const places: [TextFile, string, unknown][] = store.experiments.map((e) => ['experiments.json', e.id, recordText(e)]);
  const keptWriteups = readJsonOr<{ writeups?: Record<string, unknown> }>(path.join(projectDir(project.id), 'writeups.json'), {}).writeups ?? {};
  for (const [key, w] of Object.entries({ ...seed, ...keptWriteups })) if (w) places.push(['writeups.json', key, w]);
  for (const [key, c] of Object.entries(readJsonOr<{ charts?: Record<string, unknown> }>(path.join(projectDir(project.id), 'charts.json'), {}).charts ?? {})) places.push(['charts.json', key, c]);
  for (const [file, key, value] of places) {
    const mine = rewrites.filter((r) => r.project === project.id && r.file === file && r.key === key);
    for (const { at, text } of strings(value)) {
      const covers = mine.flatMap((r) => { const spans: [number, number][] = []; for (let i = text.indexOf(r.from); i >= 0; i = text.indexOf(r.from, i + r.from.length)) spans.push([i, i + r.from.length]); return spans; });
      const left = named(text, at).map((one) => ({ one, why: stale(one) })).filter(({ one, why }) => why !== '' && !covers.some(([a, b]) => a <= one.at && one.at + one.length <= b));
      for (const [from, to] of new Map(left.map(({ one }) => [one.mention.join(), one.mention])).values()) {
        const context = `${from > 50 ? '…' : ''}${text.slice(Math.max(0, from - 50), to + 40)}${to + 40 < text.length ? '…' : ''}`.replace(/\s+/g, ' ');
        const why = left.filter(({ one }) => one.mention[0] === from).map((x) => x.why);
        mentions.push(`  ${project.id} ${file} ${key} ${at}: ${context}  (${[...new Set(why)].join('; ')})`);
      }
    }
  }

  // What the training machine has under an old key: pc_renumber.py renames it there.
  const root = projectRoot(project);
  if (root && keys.size > 0) pcFiles.push(`${root}/notes/journal-writeups/: <old>.json, <old>.charts.json and <old>.launch.json become <new>.*, for ${[...keys].map(([old, key]) => `${old} -> ${key}`).join(', ')}`);
}

/** Replaces, anywhere in a JSON value, an object key or a whole string equal to an old name, all at once. Never a part of a string. */
function renamed(value: unknown, names: Map<string, string>, where: string): unknown {
  if (typeof value === 'string') return names.get(value) ?? value;
  if (Array.isArray(value)) return value.map((each) => renamed(each, names, where));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, each] of Object.entries(value)) {
      const to = names.get(key) ?? key;
      if (Object.hasOwn(out, to) || (to === key && [...names.values()].includes(key) && !names.has(key))) throw new Error(`${where} already has an entry "${to}" that is not moving: nothing was changed.`);
      out[to] = renamed(each, names, where);
    }
    return out;
  }
  return value;
}

// The GPU history: a stretch of an experiment whose key moves names its new key.
const gpuDir = path.join(experimentsDir(), 'gpu-history');
/** A day of readings with what was on the GPU renamed; only the lines that change are written anew. */
function gpuRenamed(text: string): { text: string; lines: number } {
  let lines = 0;
  const out = text.split('\n').map((row) => {
    if (row === '') return row;
    let line: unknown;
    try { line = JSON.parse(row); } catch { return row; }
    if (!Array.isArray(line) || typeof line[6] !== 'string' || !onGpuNames.has(line[6])) return row;
    lines += 1;
    return JSON.stringify([...line.slice(0, 6), onGpuNames.get(line[6]), ...line.slice(7)]);
  });
  return { text: out.join('\n'), lines };
}
const gpuFiles: string[] = [];
let gpuLines = 0;
if (onGpuNames.size > 0) for (const name of fs.existsSync(gpuDir) ? fs.readdirSync(gpuDir).filter((n) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n)).sort() : []) {
  const { lines } = gpuRenamed(fs.readFileSync(path.join(gpuDir, name), 'utf8'));
  if (lines > 0) { gpuFiles.push(path.join(gpuDir, name)); gpuLines += lines; }
}

// ---- Say what it is

if (moves.length === 0 && renumbered.length === 0 && freed.length === 0 && changes.size === 0) {
  console.log(`Nothing to do: no planned or ready experiment holds a number, and the numbers run without gaps.${rewrites.length > 0 ? ' The rewrites given were not looked at.' : ''}`);
  for (const line of nextNumbers) console.log(`${line}.`);
  process.exit(0);
}
const question = (q: string) => (q.length > 90 ? `${q.slice(0, 89)}…` : q);
if (moves.length > 0) {
  console.log(`${write ? 'Moving' : 'Would move (dry run; --write to do it)'} ${moves.length} experiment${moves.length === 1 ? '' : 's'} that ha${moves.length === 1 ? 's' : 've'} not started to a plan key:`);
  for (const m of moves) console.log(`  ${m.project}  ${m.old} -> ${m.new}  (${m.status})  ${question(m.question)}`);
}
if (freed.length > 0) {
  console.log(`\n${write ? 'Taking back' : 'Would take back'} the number kept by ${plural(freed.length, 'experiment')} put back to planned (it is given a new one when it starts):`);
  for (const f of freed) console.log(`  ${f.project}  key ${f.key} kept ${f.number}  ${question(f.question)}`);
}
if (renumbered.length > 0) {
  console.log(`\n${write ? 'Renumbering' : 'Would renumber'} ${plural(renumbered.length, 'started experiment')} so the timeline's numbers run without gaps:`);
  for (const r of renumbered) console.log(`  ${r.project}  ${r.old} -> ${r.new}  (${r.status}; key ${r.oldKey === r.newKey ? `${r.oldKey} stays` : `${r.oldKey} -> ${r.newKey}`})  ${question(r.question)}`);
}
console.log(`\nFiles ${write ? 'changed' : 'it would change'}:`);
for (const file of changes.keys()) console.log(`  ${rel(file)}`);
for (const [from, to] of renames) console.log(`  ${rel(from)} -> ${path.basename(to)}`);
if (gpuFiles.length > 0) console.log(`  ${rel(gpuDir)}/: ${plural(gpuLines, 'reading')} in ${plural(gpuFiles.length, 'day')} (${gpuFiles.map((f) => path.basename(f, '.jsonl')).join(', ')}) name an experiment whose key moves (${[...onGpuNames].filter(([old]) => gpuFiles.some((f) => fs.readFileSync(f, 'utf8').includes(`"${old}"`))).map(([old, key]) => `${old} -> ${key}`).join(', ')})`);
console.log(chatLines.length > 0 ? `\nChats under a workspace id that moves or becomes another experiment's:\n${chatLines.join('\n')}` : '\nNo chats are filed under a workspace id that moves or becomes another experiment\'s.');
if (rewrites.length > 0) console.log(`\nRewrites given: ${rewrites.length}; ${applied.length} apply as stated.`);
if (rewriteProblems.length > 0) console.log(`Rewrites that do not apply as stated:\n${rewriteProblems.map((p) => `  ${p}`).join('\n')}`);
console.log(mentions.length > 0
  ? `\nText that names an experiment by an old number, not covered by a rewrite (${mentions.length}):\n${mentions.join('\n')}`
  : '\nText that names an experiment by an old number, not covered by a rewrite: none.');
if (notes.length > 0) console.log(`\nKept under the old name:\n${notes.map((n) => `  ${n}`).join('\n')}`);
if (pcFiles.length > 0) console.log(`\nOn the training machine, the files named by an old key (if they are there) to rename (pc_renumber.py with the plan-keys record); nothing was done there:\n${pcFiles.map((f) => `  ${f}`).join('\n')}`);
const sayNext = () => { console.log(''); for (const line of nextNumbers) console.log(`${line}.`); };

if (!write) { sayNext(); process.exit(0); }
const blocking = [...refusals, ...(rewriteProblems.length > 0 ? [`${plural(rewriteProblems.length, 'rewrite')} did not apply as stated (above).`] : [])];
if (blocking.length > 0) {
  console.error(`\nNot written: ${blocking.join(' ')} Nothing was changed.`);
  process.exit(1);
}

// ---- Do it: back up, write beside, rename into place (the records last), and put everything back on any failure.

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backup = path.join(data, 'experiments', `backup-plan-keys-${stamp}`);
const touched = [...changes.keys(), ...renames.map(([from]) => from), ...gpuFiles];
const seen = new Map([...changes.keys(), ...renames.map(([from]) => from)].filter((f) => fs.existsSync(f)).map((f) => [f, fs.statSync(f).mtimeMs]));
for (const file of touched) {
  if (!fs.existsSync(file)) continue;
  const to = path.join(backup, rel(file));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(file, to);
}
const records = [...changes.keys()].filter((f) => path.basename(f) === 'experiments.json');
const ordered = [...[...changes.keys()].filter((f) => !records.includes(f)), ...records];
const made: string[] = [];        // files that did not exist before
const temps: string[] = [];
const targets = new Set(renames.map(([, to]) => to));
try {
  for (const file of ordered) { const tmp = `${file}.plan-keys-tmp`; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, changes.get(file)!); temps.push(tmp); }
  for (const [from, to] of renames) { const tmp = `${to}.plan-keys-tmp`; fs.copyFileSync(from, tmp); temps.push(tmp); }
  // Something else wrote one of these files since it was read: stop before anything is in place.
  for (const [file, at] of seen) if (fs.statSync(file).mtimeMs !== at) throw new Error(`${rel(file)} changed while this ran: run it again.`);
  // The GPU history is added to every half minute: each day is read again and renamed now, keeping what was added.
  for (const file of gpuFiles) {
    const now = fs.readFileSync(file, 'utf8');
    const kept = fs.readFileSync(path.join(backup, rel(file)), 'utf8');
    if (!now.startsWith(kept)) throw new Error(`${rel(file)} changed while this ran (not only added to): run it again.`);
    const tmp = `${file}.plan-keys-tmp`;
    fs.writeFileSync(tmp, gpuRenamed(now).text);
    temps.push(tmp);
    fs.renameSync(tmp, file);
  }
  // Monitor files: each is copied to its new name first, so a key that another takes (64 -> 9001, 70 -> 64) is free when it is taken.
  for (const [, to] of renames) { if (!fs.existsSync(to)) made.push(to); fs.renameSync(`${to}.plan-keys-tmp`, to); }
  for (const [from] of renames) if (!targets.has(from)) fs.rmSync(from);
  for (const file of ordered) { if (!fs.existsSync(file)) made.push(file); fs.renameSync(`${file}.plan-keys-tmp`, file); }
} catch (error) {
  for (const tmp of temps) fs.rmSync(tmp, { force: true });
  for (const file of made) fs.rmSync(file, { force: true });
  for (const file of touched) { const from = path.join(backup, rel(file)); if (fs.existsSync(from)) fs.copyFileSync(from, file); }
  console.error(`\nNothing was changed (everything was put back from ${rel(backup)}): ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
const day = new Date().toISOString().slice(0, 10);
let mapping = path.join(data, 'experiments', `plan-keys-${day}.json`);
for (let n = 2; fs.existsSync(mapping); n += 1) mapping = path.join(data, 'experiments', `plan-keys-${day}-${n}.json`);
fs.writeFileSync(mapping, asJson({
  version: 2,
  at: new Date().toISOString(),
  moves: moves.map(({ project, old, new: key, question: q }) => ({ project, old, new: key, question: q })),
  renumbered: renumbered.map(({ project, oldKey, newKey, old, new: number, question: q }) => ({ project, oldKey, newKey, old, new: number, question: q })),
  freed,
  keys: keyMoves,
  rewrites: applied.map(({ project, file, key, newKey, from, to, count }) => ({ project, file, key, newKey, from, to, count })),
  backup: rel(backup),
  notes,
  trainingMachine: pcFiles,
}));
console.log(`\nDone. The mapping is in ${rel(mapping)}; the files as they were are in ${rel(backup)}.`);
sayNext();

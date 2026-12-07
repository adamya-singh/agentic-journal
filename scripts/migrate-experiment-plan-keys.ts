// One-time cleanup: experiments planned before numbers were given at the start still hold a number as their key
// (SO-ARM-101's 64 to 81). This gives each of them a plan key instead (9001 up, PLAN_KEYS_FROM), in the order the
// Planned box lists them, so no unstarted experiment holds a number and the next experiment to start gets the next
// number after the last one that ran (lib/experiments/types.ts's nextNumber).
//
// Everything filed under an old key moves with it: the record (its id, and every buildsOn that names it), the
// project's writeups.json, launches.json and charts.json, monitor/<key>.*, and everything the workspace keeps under
// its workspace id ("exp-64" → "exp-9001") in the stores of tasks/*.json (its work, chats, chat model, tabs…). A chat's
// OpenClaw session keeps its name (it says the old id): the Journal's own record of the chat moves, so it stays
// reachable. The training machine is not touched: the files named by an old key there are printed, to rename by hand.
//
//   node --import ./scripts/test-register.mjs scripts/migrate-experiment-plan-keys.ts [--write] [--data-dir <dir>]
//   npm run migrate:experiment-plan-keys -- [--write] [--data-dir <dir>]
//
// Without --write it only says what it would do. With --write it copies every file it changes into
// experiments/backup-plan-keys-<time>/, writes the new files beside the old ones, renames them into place last, and
// puts everything back if anything fails or a file changed meanwhile. It writes experiments/plan-keys-<date>.json
// with the mapping. A second run finds nothing to do. It refuses to write while an experiment of a project it would
// change is running, or one it would move has a launch in flight.
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const write = argv.includes('--write');
const dirAt = argv.indexOf('--data-dir');
if (dirAt >= 0) {
  const given = argv[dirAt + 1];
  if (!given) { console.error('--data-dir needs a folder.'); process.exit(2); }
  process.env.BACKEND_DATA_DIR = path.resolve(given);
}
const unknown = argv.filter((a, i) => a !== '--write' && a !== '--data-dir' && (dirAt < 0 || i !== dirAt + 1));
if (unknown.length > 0) { console.error(`Unknown argument: ${unknown.join(' ')}. Use [--write] [--data-dir <dir>].`); process.exit(2); }

const { backendDataDir, tasksDataDir } = await import('../src/lib/backend-data.ts');
const { readStore, projectDir } = await import('../src/lib/experiments/store.ts');
const { readProjects, projectRoot } = await import('../src/lib/experiments/projects.ts');
const { readLaunch } = await import('../src/lib/experiments/launches.ts');
const { readWriteup } = await import('../src/lib/experiments/writeups.ts');
const { byTime } = await import('../src/lib/experiments/sunrise.ts');
const { FIRST_PROJECT, PLAN_KEYS_FROM, nextNumber, nextPlanKey, unstarted, workspaceId } = await import('../src/lib/experiments/types.ts');
type Experiment = import('../src/lib/experiments/types.ts').Experiment;
type ExperimentStore = import('../src/lib/experiments/types.ts').ExperimentStore;

const data = backendDataDir();
const rel = (file: string) => path.relative(data, file);
const asJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

interface Move { project: string; old: string; new: string; question: string; status: string }
/** What one run would do: files given new contents, files renamed, and what to say. */
const changes = new Map<string, string>();         // file -> its new contents
const renames: [string, string][] = [];            // monitor files: from -> to
const notes: string[] = [];                        // what stays under an old name
const moves: Move[] = [];
const refusals: string[] = [];
const pcFiles: string[] = [];
const nextNumbers: string[] = [];

/** Replaces, anywhere in a JSON value, an object key or a whole string equal to an old name. Never a part of a string. */
function renamed(value: unknown, names: Map<string, string>, where: string): unknown {
  if (typeof value === 'string') return names.get(value) ?? value;
  if (Array.isArray(value)) return value.map((each) => renamed(each, names, where));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, each] of Object.entries(value)) {
      const to = names.get(key) ?? key;
      if (to !== key && Object.hasOwn(value, to)) throw new Error(`${where} already has an entry "${to}": nothing was changed.`);
      out[to] = renamed(each, names, where);
    }
    return out;
  }
  return value;
}

for (const project of readProjects()) {
  const store: ExperimentStore = readStore(project.id);
  const moving = store.experiments.filter((e) => unstarted(e) && Number.parseInt(e.id, 10) < PLAN_KEYS_FROM)
    .sort((a, b) => a.order - b.order || byTime(a, b));
  if (moving.length === 0) continue;
  const keys = new Map<string, string>();
  let next = Number(nextPlanKey(store.experiments));
  for (const e of moving) {
    keys.set(e.id, String(next));
    moves.push({ project: project.id, old: e.id, new: String(next), question: e.question, status: e.status });
    next += 1;
  }
  const running = store.experiments.filter((e) => e.status === 'running');
  if (running.length > 0) refusals.push(`${store.project}: experiment${running.length === 1 ? '' : 's'} ${running.map((e) => e.number ?? e.id).join(', ')} ${running.length === 1 ? 'is' : 'are'} running.`);
  for (const e of moving) {
    const launch = readLaunch(e.id, Date.now(), project.id);
    if (launch && (launch.state === 'sending' || launch.state === 'queued' || launch.state === 'unknown')) refusals.push(`${store.project}: key ${e.id} has a launch ${launch.state}.`);
  }

  // The record: each one's key, and every buildsOn that names it. The first project's file is kept without its id.
  const record: ExperimentStore = { ...store, experiments: store.experiments.map((e): Experiment => ({ ...e, id: keys.get(e.id) ?? e.id, buildsOn: e.buildsOn.map((id) => keys.get(id) ?? id) })) };
  if (project.id === FIRST_PROJECT) delete record.id;
  changes.set(path.join(projectDir(project.id), 'experiments.json'), asJson(record));
  nextNumbers.push(`${store.project}: the next experiment to start is given ${nextNumber(record.experiments)}`);

  // Its write-ups, launch plans and charts, by key. A write-up the project's seed has and the file does not is written under the new key.
  for (const [name, field] of [['writeups.json', 'writeups'], ['launches.json', 'launches'], ['charts.json', 'charts']] as const) {
    const file = path.join(projectDir(project.id), name);
    const kept = fs.existsSync(file) ? readJson(file) as Record<string, Record<string, unknown>> : { version: 1, [field]: {} };
    const entries = kept[field] ?? {};
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(entries)) { out[keys.get(key) ?? key] = entry; if (keys.has(key)) changed = true; }
    if (field === 'writeups') for (const [old, key] of keys) {
      if (Object.hasOwn(entries, old)) continue;
      const seeded = readWriteup(old, project.id);
      if (seeded) { out[key] = seeded; changed = true; }
    }
    if (changed) changes.set(file, asJson({ ...kept, [field]: out }));
  }
  const monitor = path.join(projectDir(project.id), 'monitor');
  for (const name of fs.existsSync(monitor) ? fs.readdirSync(monitor) : []) {
    const key = /^(\d+)\./.exec(name)?.[1];
    if (key && keys.has(key)) renames.push([path.join(monitor, name), path.join(monitor, `${keys.get(key)}${name.slice(key.length)}`)]);
  }

  // The workspace: everything kept under its workspace id, in every store of tasks/ (not the backups beside them).
  const names = new Map([...keys].map(([old, key]) => [workspaceId(project.id, old), workspaceId(project.id, key)]));
  const tasks = tasksDataDir();
  for (const name of fs.existsSync(tasks) ? fs.readdirSync(tasks) : []) {
    if (!name.endsWith('.json') || name.startsWith('.') || /\.(pre-[\w-]+|v\d+)\.json$/.test(name)) continue;
    const file = path.join(tasks, name);
    const text = changes.get(file) ?? fs.readFileSync(file, 'utf8');
    if (![...names.keys()].some((old) => text.includes(`"${old}"`))) continue;
    const before = JSON.parse(text) as unknown;
    const after = renamed(before, names, rel(file));
    const out = asJson(after);
    if (out === asJson(before)) continue;
    changes.set(file, out);
    // A chat keeps its OpenClaw session, whose name says the old id.
    for (const [old] of names) for (const session of new Set(text.match(new RegExp(`"sessionKey":\\s*"[^"]*\\b${old}\\b[^"]*"`, 'g')) ?? [])) {
      notes.push(`${rel(file)}: a chat moved to ${names.get(old)} keeps its OpenClaw session ${JSON.parse(`{${session}}`).sessionKey}`);
    }
  }

  // What the training machine has under an old key: for him to rename there by hand.
  const root = projectRoot(project);
  if (root) pcFiles.push(`${root}/notes/journal-writeups/: <old>.json, <old>.charts.json and <old>.launch.json become <new>.*, for ${[...keys].map(([old, key]) => `${old} -> ${key}`).join(', ')}`);
}

// ---- Say what it is

if (moves.length === 0) {
  console.log('Nothing to do: no planned or ready experiment holds a number.');
  process.exit(0);
}
console.log(`${write ? 'Moving' : 'Would move (dry run; --write to do it)'} ${moves.length} experiment${moves.length === 1 ? '' : 's'} that ha${moves.length === 1 ? 's' : 've'} not started to a plan key:`);
for (const m of moves) console.log(`  ${m.project}  ${m.old} -> ${m.new}  (${m.status})  ${m.question.length > 90 ? `${m.question.slice(0, 89)}…` : m.question}`);
console.log(`\nFiles ${write ? 'changed' : 'it would change'}:`);
for (const file of changes.keys()) console.log(`  ${rel(file)}`);
for (const [from, to] of renames) console.log(`  ${rel(from)} -> ${path.basename(to)}`);
for (const line of nextNumbers) console.log(`\n${line}.`);
if (notes.length > 0) console.log(`\nKept under the old name:\n${notes.map((n) => `  ${n}`).join('\n')}`);
console.log(`\nOn the training machine, the files named by an old key (if they are there) to rename by hand; nothing was done there:\n${pcFiles.map((f) => `  ${f}`).join('\n')}`);

if (!write) process.exit(0);
if (refusals.length > 0) {
  console.error(`\nNot written: ${refusals.join(' ')} Run it again once nothing is running or being sent.`);
  process.exit(1);
}

// ---- Do it: back up, write beside, rename into place (the records last), and put everything back on any failure.

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backup = path.join(data, 'experiments', `backup-plan-keys-${stamp}`);
const touched = [...changes.keys(), ...renames.map(([from]) => from)];
const seen = new Map(touched.filter((f) => fs.existsSync(f)).map((f) => [f, fs.statSync(f).mtimeMs]));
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
try {
  for (const file of ordered) { const tmp = `${file}.plan-keys-tmp`; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, changes.get(file)!); temps.push(tmp); }
  for (const [from, to] of renames) { const tmp = `${to}.plan-keys-tmp`; fs.copyFileSync(from, tmp); temps.push(tmp); }
  // Something else wrote one of these files since it was read: stop before anything is in place.
  for (const [file, at] of seen) if (fs.statSync(file).mtimeMs !== at) throw new Error(`${rel(file)} changed while this ran: run it again.`);
  for (const [, to] of renames) { if (!fs.existsSync(to)) made.push(to); fs.renameSync(`${to}.plan-keys-tmp`, to); }
  for (const file of ordered) { if (!fs.existsSync(file)) made.push(file); fs.renameSync(`${file}.plan-keys-tmp`, file); }
  for (const [from] of renames) fs.rmSync(from);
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
fs.writeFileSync(mapping, asJson({ version: 1, at: new Date().toISOString(), moves: moves.map(({ project, old, new: key, question }) => ({ project, old, new: key, question })), backup: rel(backup), notes, trainingMachine: pcFiles }));
console.log(`\nDone. The mapping is in ${rel(mapping)}; the files as they were are in ${rel(backup)}.`);

#!/usr/bin/env node
// The far side of Sunrise from the command line: every open task with no deadline, ranked by OpenClaw by payoff of
// doing it now. Reads and writes go straight to the Journal's files, so this works while the web server is down.
//   node scripts/far-side.ts status              (how many tasks, placed, OpenClaw's own, per slice, the head, an open request)
//   node scripts/far-side.ts slices              (the slices as stored)
//   node scripts/far-side.ts list [--limit N]    (the ranking: position, score, slice, title)
//   node scripts/far-side.ts rank-all            (the one-time pass: rank everything now, then order the top; asks OpenClaw)
// OpenClaw's own verbs (skill agentic-journal-action-cards):
//   node scripts/far-side.ts digest                              (everything for one pass: slices, its tasks, his let-go reasons, the Openclaw folder, the X refresh)
//   node scripts/far-side.ts validate --file tasks.json          (what add would do with an array of tasks; writes nothing)
//   node scripts/far-side.ts add --file tasks.json               (add or update its tasks by key; all-or-nothing)
//   node scripts/far-side.ts withdraw --key KEY --why "..."      (take back one of its own tasks he has not approved)
//   node scripts/far-side.ts set-slice --key fluidA|fluidB --name "..." --about "..."   (name a fluid slice; an empty name gives it up)
//   node scripts/far-side.ts request-slice --key SLICE --name "..." --about "..." --why "..."   (ask him to repurpose one of his slices)
//   node scripts/far-side.ts migrate-cards [--dry-run]           (the one-time move from action cards to tasks)
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

// OpenClaw runs this from its own workspace, and the data dir otherwise follows the working directory.
process.env.BACKEND_DATA_DIR ||= path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'backend', 'data');
register('./test-alias-loader.mjs', import.meta.url);
const runner = await import('../src/app/api/tasks/far/rank.ts');
const store = await import('../src/lib/far-side/store.ts');
const writer = await import('../src/lib/far-side/writer.ts');

const [command = 'help', ...args] = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const flag = (name: string) => args.includes(`--${name}`);
const out = (data: unknown) => console.log(JSON.stringify({ success: true, data }, null, 2));
const need = (name: string, usage: string) => {
  const value = opt(name);
  if (value === undefined) throw new Error(`${command} needs --${name}. Usage: ${usage}`);
  return value;
};
const readTaskFile = (): unknown[] => {
  const file = opt('file');
  if (!file) throw new Error(`${command} needs --file path/to/tasks.json (an array of tasks).`);
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(parsed) ? parsed : [parsed];
};

try {
  if (command === 'status') {
    const view = runner.loadFarSide();
    const file = store.readFarSide();
    const perSlice: Record<string, number> = Object.fromEntries(view.slices.map((s) => [s.key, 0]));
    for (const t of view.tasks) perSlice[t.slice] = (perSlice[t.slice] ?? 0) + 1;
    const placed = view.tasks.filter((t) => t.placed).length;
    out({
      tasks: view.tasks.length,
      placed,
      unplaced: view.tasks.length - placed,
      theirs: view.tasks.filter((t) => t.theirs).length,
      perSlice,
      head: file.head.length,
      openRequest: view.request,
      rankRuns: file.meta.rankRuns,
      compassPeriod: file.meta.lastCompassPeriod,
    });
  } else if (command === 'slices') {
    out({ slices: store.readFarSide().slices });
  } else if (command === 'list') {
    const raw = opt('limit');
    const limit = raw === undefined ? Infinity : Number(raw);
    if (!Number.isInteger(limit) && limit !== Infinity) throw new Error('--limit must be a whole number');
    const view = runner.loadFarSide();
    out({
      total: view.tasks.length,
      tasks: view.tasks.slice(0, limit).map((t, i) => ({
        position: i + 1, score: t.score, slice: t.slice, title: t.title, ...(t.theirs ? { theirs: true } : {}),
      })),
    });
  } else if (command === 'rank-all') {
    const totals = await runner.rankAll(runner.cliDeps, (result, sum) => {
      console.error(`turn ${sum.turns}: ${result.kind ?? '?'} ${result.decision}, sent ${result.sent ?? 0}, placed ${result.placed ?? 0}${result.problems?.length ? ` (${result.problems.slice(0, 3).join('; ')})` : ''}`);
    });
    out(totals);
    if (totals.stopped !== 'idle') process.exitCode = 1;
  } else if (command === 'digest') {
    out(writer.farDigest());
  } else if (command === 'validate') {
    out(writer.validateOpenClawTasks(readTaskFile()));
  } else if (command === 'add') {
    const results = writer.addOpenClawTasks(readTaskFile());
    const count = (a: string) => results.filter((r) => r.action === a).length;
    out({ added: count('added'), updated: count('updated'), skipped: count('skipped'), tasks: results });
  } else if (command === 'withdraw') {
    const usage = 'withdraw --key KEY --why "<what resolved it>"';
    out(writer.withdrawOpenClawTask(need('key', usage), need('why', usage)));
  } else if (command === 'set-slice') {
    const usage = 'set-slice --key fluidA|fluidB --name "<name, or empty to give it up>" --about "<what belongs there>"';
    const key = need('key', usage);
    const name = need('name', usage);
    out({ slice: store.setFluidSlice(key, name, opt('about') ?? '') });
  } else if (command === 'request-slice') {
    const usage = 'request-slice --key <one of his slice keys> --name "..." --about "..." --why "..."';
    out({ request: store.addSliceRequest({ sliceKey: need('key', usage), name: need('name', usage), about: need('about', usage), why: need('why', usage) }) });
  } else if (command === 'migrate-cards') {
    out(writer.migrateCards({ dryRun: flag('dry-run') }));
  } else {
    const lines = fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1);
    console.log(lines.slice(0, lines.findIndex((l) => !l.startsWith('//'))).join('\n'));
  }
} catch (e) {
  console.error(JSON.stringify({ success: false, error: e instanceof Error ? e.message : String(e) }));
  process.exit(1);
}

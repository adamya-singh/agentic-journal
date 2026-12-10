#!/usr/bin/node
// What the test Journal runs as OpenClaw in an agent scenario (results/kit/scenario.ts). Every call is recorded in
// sent.jsonl ($RESULTS_SENT). An agent turn the Journal asks for is handed to the runner as turns/<n>.json in the run's
// scratch folder; the runner answers in turns/<n>.reply.json ({ reply } or { error }), and the reply is printed as
// OpenClaw's gateway prints it. Its cron table is a file beside sent.jsonl, as in results/kit/fence/openclaw.mjs: `cron add`
// adds a job, `cron list` lists them and `cron edit` switches one, but `cron run` only answers that the run was queued, so
// the Journal never wakes a cron by itself: the scenario's act runs it. Anything else fails, as results/kit/fence/openclaw.mjs does.
// Run by the Journal as `node openclaw.ts <args>` and as a program; node builtins only.
import { appendFileSync, existsSync, linkSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const sent = process.env.RESULTS_SENT!;
appendFileSync(sent, JSON.stringify({ by: 'journal', via: 'openclaw', args }) + '\n');

/** Hands one turn to the runner and waits for its answer. */
async function turn(message: string, timeoutSeconds: number): Promise<string> {
  const dir = join(dirname(sent), 'turns');
  const draft = join(dir, `.${process.pid}.json`);
  writeFileSync(draft, JSON.stringify({ message, timeoutSeconds }));
  // A link appears whole and fails when the number is taken, so two turns never share one.
  let n = readdirSync(dir).filter((name) => /^\d+\.json$/.test(name)).length + 1;
  for (;; n++) {
    try {
      linkSync(draft, join(dir, `${n}.json`));
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  unlinkSync(draft);
  const reply = join(dir, `${n}.reply.json`);
  while (!existsSync(reply)) await new Promise((resolve) => setTimeout(resolve, 500));
  const answer = JSON.parse(readFileSync(reply, 'utf-8')) as { reply?: string; error?: string };
  if (answer.error !== undefined) {
    console.error(`openclaw: ${answer.error}`);
    process.exit(1);
  }
  return answer.reply!;
}

const flag = (name: string) => args[args.indexOf(name) + 1];
const table = join(dirname(sent), 'crons.json');
const jobs = (existsSync(table) ? JSON.parse(readFileSync(table, 'utf-8')) : []) as { id: string; name: string; enabled: boolean }[];
const job = jobs.find((one) => one.id === args[2]);
if (args[0] === 'cron' && args[1] === 'list') console.log(JSON.stringify({ jobs }));
else if (args[0] === 'cron' && args[1] === 'add') {
  const added = { id: `cron-${jobs.length + 1}`, name: flag('--name'), enabled: !args.includes('--disabled') };
  writeFileSync(table, JSON.stringify([...jobs, added]));
  console.log(JSON.stringify(added));
} else if (args[0] === 'cron' && args[1] === 'edit' && job) {
  job.enabled = args.includes('--enable') ? true : args.includes('--disable') ? false : job.enabled;
  writeFileSync(table, JSON.stringify(jobs));
  console.log(JSON.stringify(job));
} else if (args[0] === 'cron' && args[1] === 'run' && job) console.log(JSON.stringify({ ok: true, runId: `run-${Date.now()}` }));
else if (args[0] === 'agent') {
  const text = await turn(flag('--message'), Number(flag('--timeout')));
  console.log(JSON.stringify({ status: 'ok', result: { payloads: [{ text }] } }));
} else {
  console.error('openclaw: not available to the test Journal');
  process.exit(1);
}

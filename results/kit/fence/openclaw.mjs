#!/usr/bin/node
// The test Journal's OpenClaw: it records the call into sent.jsonl ($RESULTS_SENT). Its cron table is a file beside
// sent.jsonl: `cron add` adds a job, `cron list` lists them, `cron edit <id> --enable/--disable` switches one and
// `cron run <id>` answers that the run was queued (nothing runs). `gateway call models.list` lists two made-up models
// a task chat can be set to. Anything else fails. The Journal runs it as `node openclaw.mjs <args>` and as a program.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
appendFileSync(process.env.RESULTS_SENT, JSON.stringify({ by: 'journal', via: 'openclaw', args }) + '\n');

const table = join(dirname(process.env.RESULTS_SENT), 'crons.json');
const jobs = existsSync(table) ? JSON.parse(readFileSync(table, 'utf-8')) : [];
const save = () => writeFileSync(table, JSON.stringify(jobs));
const job = jobs.find((one) => one.id === args[2]);

if (args[0] === 'cron' && args[1] === 'list') console.log(JSON.stringify({ jobs }));
else if (args[0] === 'cron' && args[1] === 'add') {
  const added = { id: `cron-${jobs.length + 1}`, name: args[args.indexOf('--name') + 1], enabled: !args.includes('--disabled') };
  jobs.push(added);
  save();
  console.log(JSON.stringify(added));
} else if (args[0] === 'cron' && args[1] === 'edit' && job) {
  job.enabled = args.includes('--enable') ? true : args.includes('--disable') ? false : job.enabled;
  save();
  console.log(JSON.stringify(job));
} else if (args[0] === 'gateway' && args[1] === 'call' && args[2] === 'models.list') {
  const levels = ['off', 'low', 'high'];
  console.log(JSON.stringify({ models: [
    { provider: 'acme', id: 'swift-1', name: 'Swift 1', tags: ['default'], thinkingLevels: levels, thinkingDefault: 'low' },
    { provider: 'acme', id: 'deep-2', name: 'Deep 2', tags: [], thinkingLevels: levels, thinkingDefault: 'low' },
  ] }));
} else if (args[0] === 'cron' && args[1] === 'run' && job) console.log(JSON.stringify({ ok: true, runId: `run-${Date.now()}` }));
else {
  console.error('openclaw: not available to the test Journal');
  process.exit(1);
}

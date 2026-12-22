#!/usr/bin/node
// The test Journal's OpenClaw: it records the call into sent.jsonl ($RESULTS_SENT). Its cron table is a file beside
// sent.jsonl: `cron add` adds a job, `cron list` lists them, `cron edit <id> --enable/--disable` switches one and
// `cron run <id>` answers that the run was queued (nothing runs). `gateway call models.list` lists two made-up models
// a task chat can be set to. `sessions --active <minutes> --json` lists the chats of the world's session stores
// (~/.openclaw/agents/<agent>/sessions/sessions.json in the fake home: each session's key and its `updatedAt`, ms, as
// OpenClaw keeps them) that moved within those minutes, none when there are none. `health --json` is the gateway's
// health as the world gave the laptop's services (results/kit/system.ts); with none given it fails. An agent turn
// is answered once with what the world said OpenClaw answers next (Doors.openClawAnswers), else it fails. Anything else
// fails. The Journal runs it as `node openclaw.mjs <args>` and as a program.
import { appendFileSync, existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
appendFileSync(process.env.RESULTS_SENT, JSON.stringify({ by: 'journal', via: 'openclaw', args }) + '\n');

const table = join(dirname(process.env.RESULTS_SENT), 'crons.json');
const jobs = existsSync(table) ? JSON.parse(readFileSync(table, 'utf-8')) : [];
const answer = join(dirname(process.env.RESULTS_SENT), 'answer.txt');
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
else if (args[0] === 'health') {
  const answer = await fetch(`${process.env.AGENTIC_JOURNAL_URL}/__test/system/call`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ program: 'openclaw', args }),
  }).then((r) => r.json(), () => ({ handled: false }));
  if (!answer.handled) {
    console.error('openclaw: not available to the test Journal');
    process.exit(1);
  }
  if (answer.stdout) process.stdout.write(answer.stdout);
  if (answer.stderr) process.stderr.write(answer.stderr);
  process.exitCode = answer.code ?? 0;
} else if (args[0] === 'sessions' && args.includes('--json')) {
  const agents = join(process.env.HOME ?? '', '.openclaw', 'agents');
  const minutes = args.includes('--active') ? Number(args[args.indexOf('--active') + 1]) : Infinity;
  const sessions = [];
  for (const agent of existsSync(agents) ? readdirSync(agents) : []) {
    const store = join(agents, agent, 'sessions', 'sessions.json');
    if (!existsSync(store)) continue;
    for (const [key, entry] of Object.entries(JSON.parse(readFileSync(store, 'utf-8')))) {
      if (Date.now() - entry.updatedAt > minutes * 60_000) continue;
      const kind = /:cron:/.test(key) ? 'cron' : /:group:|:channel:/.test(key) ? 'group' : 'direct';
      sessions.push({ key, kind, agentId: agent, updatedAt: entry.updatedAt, ...(entry.label ? { label: entry.label } : {}) });
    }
  }
  console.log(JSON.stringify({ count: sessions.length, sessions }));
}
else if (args[0] === 'agent' && existsSync(answer)) {
  const text = readFileSync(answer, 'utf-8');
  unlinkSync(answer);
  console.log(JSON.stringify({ status: 'ok', result: { payloads: [{ text }] } }));
} else {
  console.error('openclaw: not available to the test Journal');
  process.exit(1);
}

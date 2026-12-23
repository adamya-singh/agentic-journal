// npm run results:agent [-- <name>] [-- --stand-in] [-- --save]
// Runs every Agent scenario in results/agent (or the one named), each in a fresh test Journal: the world, the Journal's
// start-up declarations of its scheduled jobs, the act (a cron job's message, something the Journal does, or the
// messages he types in a direct chat, one after another in one chat; answered by the real agent, or with --stand-in by
// the scenario's stand-in, which calls no model), then every sentence's check on the end state and the agent's replies. Prints one line per sentence, "works", "broken: <why>" or "not checked: <why>", and a closing
// line with the model, seconds, tokens and peak memory. With --save each checked sentence is recorded in the data folder's
// results/runs.json, and every sentence run (checked or not) is added to its history, results/history.jsonl, with the
// commit (never for a --stand-in run). A run that does not all work, or that the fence refused something
// in, keeps its scratch folder under /home/openclaw/aj-results-runs (the agent's prompts, output and fence log are in
// its agent/ folder, for the owner; the checks never read them).
// A sentence whose test is off (disabled in results/list.md) is not judged: it prints "<result>: disabled (why)" and is
// never saved. A scenario whose every sentence is off is skipped when all run, and still runs when named.
// With AJ_RESULTS_SKILL_PATCHES=<folder> the run's own copy of the skills gets that folder's patches first
// (results/kit/skill-patches.ts); such a run cannot be saved.
// A coding agent scenario (`kind: 'code'`) runs Claude Code in a throwaway git repo instead, with no test Journal
// (results/kit/code.ts); it runs on this laptop only.
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { backendDataDir } from '@/lib/backend-data';
import { agentTurn, directiveTurn, journalUnreachable, liveJob, SETTLED_FALLBACK, saveTranscript, sessionModel, type AgentTurn } from './agent';
import { startBrowser, stopBrowser } from './browser';
import { startHosts, stopHosts } from './hosts';
import { isCodeScenario, SetupFailed, type AgentScenario, type CodeScenario, type Doors, type TurnInfo } from './checks';
import { runCodeScenario } from './code';
import { doors } from './doors';
import { startGateway } from './gateway';
import { relocated } from './home';
import { buildFence, clockOffset, newScratch, refused, startJournal } from './launcher';
import { disabledLine, disabledResults, readList } from './list';
import { runOn } from './pc/laptop';
import { skillsPatched } from './skill-patches';
import { saveAgentOutcome } from './runs';
import { num, plural } from './words';

type Scenario = AgentScenario<unknown>;
type Line = { result: string; kind: 'works' | 'broken' | 'not checked' | 'disabled'; why: string };

const AGENT = path.resolve(import.meta.dirname, '../agent');
const TURN_LIMIT_SECONDS = 900;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function loadScenarios(only: string | undefined): Promise<(Scenario | CodeScenario)[]> {
  const listed = new Set(readList().flatMap((area) => area.results.map((result) => result.id)));
  const scenarios: (Scenario | CodeScenario)[] = [];
  for (const file of fs.readdirSync(AGENT).filter((name) => name.endsWith('.ts')).sort()) {
    const scenario = (await import(path.join(AGENT, file))).default as Scenario | CodeScenario;
    const unknown = Object.keys(scenario.results).find((result) => !listed.has(result));
    if (unknown) throw new Error(`results/agent/${file} checks ${unknown}, which is not in results/list.md`);
    scenarios.push(scenario);
  }
  const chosen = scenarios.filter((scenario) => !only || scenario.name === only);
  if (!chosen.length) throw new Error(`no Agent scenario named ${only}`);
  return chosen;
}

/**
 * The message a cron job carries: from the Journal's own declaration of it (`openclaw cron add --name … --message …`),
 * or, for a job OpenClaw owns (Compass Pulse, the heartbeat...), from OpenClaw's live job table, read-only, with the
 * production paths it names moved into the fake home (as the Journal's own messages are, from its relocated code),
 * so the agent can do what it says.
 */
async function cronMessage(d: Doors, scratch: string, name: string): Promise<string> {
  for (let tries = 0; tries < 20; tries++) {
    for (const call of await d.sent()) {
      const flag = (f: string) => call.args[call.args.indexOf(f) + 1];
      if (call.by === 'journal' && call.via === 'openclaw' && call.args[1] === 'add' && flag('--name') === name) return flag('--message');
    }
    await sleep(500);
  }
  const live = await liveJob(scratch, name).catch((error) => {
    throw new SetupFailed(`setup failed at the cron "${name}": OpenClaw's live job table could not be read: ${message(error)}`);
  });
  if (live && !live.journal) return relocated(live.message);
  throw new SetupFailed(`setup failed at the cron "${name}": the Journal never declared it to OpenClaw` +
    (live ? ' (its switch is off: name it in `on`)' : ', and OpenClaw has no job by that name'));
}

/** The message as OpenClaw's scheduler hands it to the agent: a cron header, then the time (the world's, when it is set). */
function cronPrompt(name: string, text: string): string {
  const now = new Date(Date.now() + clockOffset());
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h12',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  const d = Number(part.day);
  const suffix = d % 100 >= 11 && d % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][d % 10] ?? 'th';
  const time = `${part.weekday}, ${part.month} ${d}${suffix}, ${part.year} - ${part.hour}:${part.minute} ${part.dayPeriod}`;
  const utc = `${now.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
  return `[cron:${randomUUID()} ${name}] ${text}\nCurrent time: ${time} (${zone})\nReference UTC: ${utc}`;
}

/** Answers the turns the Journal hands to OpenClaw (results/kit/openclaw.ts) until `done` is settled and none waits. */
async function serveTurns(scratch: string, done: Promise<unknown>, take: (prompt: string, limit: number) => Promise<AgentTurn>) {
  let settled = false;
  void done.finally(() => { settled = true; }).catch(() => {});
  const dir = path.join(scratch, 'turns');
  for (;;) {
    const waiting = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f) && !fs.existsSync(path.join(dir, f.replace('.json', '.reply.json'))));
    if (!waiting.length && settled) return;
    for (const file of waiting) {
      const { message: prompt, timeoutSeconds } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8'));
      const turn = await take(prompt, timeoutSeconds);
      const reply = path.join(dir, file.replace('.json', '.reply.json'));
      fs.writeFileSync(`${reply}.tmp`, JSON.stringify(turn.ok ? { reply: turn.reply } : { error: turn.reply }));
      fs.renameSync(`${reply}.tmp`, reply);
    }
    if (!waiting.length) await sleep(500);
  }
}

type Ask = Extract<Scenario['act'], { ask: unknown }>['ask'];

/**
 * He types each message in turn in one direct chat, each after the reply to the last; `{ newChat: true }` opens a new
 * chat; `{ cron }` runs that scheduled job now, in a chat of its own, and the messages after it are his answers to
 * what it sent him.
 */
async function askInTurn(ask: Ask, d: Doors, w: unknown, scratch: string, take: (prompt: string, limit: number, session?: string) => Promise<AgentTurn>) {
  let chat = 1;
  let session = 'chat-1';
  for (const item of Array.isArray(ask) ? ask : [ask]) {
    if (typeof item === 'object' && 'newChat' in item) {
      session = `chat-${++chat}`;
      continue;
    }
    let prompt: string;
    if (typeof item === 'object') {
      await item.before?.(w, d);
      session = `cron-${++chat}`;
      prompt = cronPrompt(item.cron, await cronMessage(d, scratch, item.cron));
    } else prompt = typeof item === 'string' ? item : await item(w, d);
    const turn = await take(prompt, TURN_LIMIT_SECONDS, session);
    if (!turn.ok) return;
  }
}

/** The sentences whose test is off, by name: their reason. */
const off = disabledResults();
const disabled = (result: string): Line | null => (off.has(result) ? { result, kind: 'disabled', why: off.get(result)!.why } : null);
const judged = (line: Line): line is Line & { kind: Exclude<Line['kind'], 'disabled'> } => line.kind !== 'disabled';

async function runScenario(scenario: Scenario, standIn: boolean): Promise<{ lines: Line[]; closing: string; turns: AgentTurn[] }> {
  const scratch = newScratch(scenario.name);
  const journal = await startJournal(scratch, { agent: true, on: scenario.on ?? [], clock: scenario.clock });
  const d = doors(journal);
  const turns: AgentTurn[] = [];
  const info: TurnInfo[] = [];
  let lines: Line[];
  let agentFailed = '';
  let gateway: { stop(): number } | null = null;
  try {
    if (scenario.sites?.length) {
      await startBrowser(scratch, scenario.sites).catch((error) => { throw new SetupFailed(`setup failed at the browser: ${message(error)}`); });
    }
    if (scenario.hosts?.length) {
      await startHosts(scratch, scenario.hosts, path.join(scratch, 'agent-tmp'))
        .catch((error) => { throw new SetupFailed(`setup failed at the world's hosts: ${message(error)}`); });
    }
    journalUnreachable(scenario.journalDown === true);
    gateway = await startGateway(scratch).catch((error) => {
      throw new SetupFailed(`setup failed at the agent's gateway: ${message(error)}`);
    });
    const w = await scenario.world(d);
    d.worldBuilt();
    const startUp = await d.post('/__test/start-up', {});
    if (startUp.failed.length) throw new SetupFailed(`setup failed at the Journal's start-up: ${startUp.failed.join('; ')}`);
    let queue = Promise.resolve();
    /** One turn at a time, by the real agent or the stand-in; a turn in a chat `session` carries on that chat. */
    const take = (prompt: string, limit: number, session?: string) => {
      const chat = session ?? `results-${turns.length + 1}`;
      let sentBefore = 0;
      const next = queue.then(async (): Promise<AgentTurn> => {
        sentBefore = (await d.sent()).length;
        // A message of directives only (/model, /think) is answered by OpenClaw's chat itself, for the real agent and a stand-in alike.
        const directed = directiveTurn(scratch, chat, prompt);
        if (directed) return directed;
        if (!standIn) return agentTurn(scratch, turns.length + 1, prompt, limit, chat);
        const started = Date.now();
        const [ok, reply] = await scenario.standIn(d, w, prompt).then((text) => [true, text] as const, (error) => [false, message(error)] as const);
        return { ok, reply, model: 'stand-in', seconds: Math.round((Date.now() - started) / 1000), tokens: 0, peakMb: 0 };
      }).then(async (turn) => {
        info.push({ prompt, chat, ok: turn.ok, reply: turn.reply, model: turn.model === 'stand-in' ? sessionModel(scratch, chat) : turn.model, sentBefore, sentAfter: (await d.sent()).length });
        turns.push(turn);
        if (!turn.ok) agentFailed = turn.reply;
        return turn;
      });
      queue = next.then(() => {});
      return next;
    };
    const { act } = scenario;
    const acting = 'cron' in act ? cronMessage(d, scratch, act.cron).then((text) => take(cronPrompt(act.cron, text), TURN_LIMIT_SECONDS)).then((turn) => {
        // A scheduled run that ends on NO_REPLY is quiet in OpenClaw (trigger cron or heartbeat). Played as a chat turn
        // here, the same ending comes back as OpenClaw's fallback line: it is that quiet ending, not a message to him.
        if (turn.reply === SETTLED_FALLBACK) turn.reply = '';
        return turn;
      })
      : 'ask' in act ? askInTurn(act.ask, d, w, scratch, take)
      : act.journal(d, w);
    await Promise.all([acting, serveTurns(scratch, acting, take)]);
    const said = turns.map((turn) => (turn.ok ? turn.reply : ''));
    lines = [];
    for (const [result, check] of Object.entries(scenario.results)) {
      lines.push(disabled(result) ?? await check(d, w, said, info).then(
        (): Line => ({ result, kind: 'works', why: '' }),
        (error): Line => ({ result, kind: 'broken', why: message(error) }),
      ));
    }
  } catch (error) {
    const why = error instanceof SetupFailed ? error.message : `the act failed: ${message(error)}`;
    lines = Object.keys(scenario.results).map((result) => disabled(result) ?? { result, kind: 'not checked', why });
  }
  await d.closeScreen(lines.some((line) => judged(line) && line.kind !== 'works'));
  stopHosts();
  journalUnreachable(false);
  const browserPeak = stopBrowser();
  const gatewayPeak = gateway?.stop() ?? 0;
  const journalPeak = journal.stop();
  const refusals = [...refused(scratch), ...refused(path.join(scratch, 'agent'))];
  const keep = lines.some((line) => judged(line) && line.kind !== 'works') || refusals.length > 0 || agentFailed !== '';
  if (!keep) fs.rmSync(scratch, { recursive: true });
  else if (!standIn && turns.length) await saveTranscript(scratch).catch(() => undefined);
  const closing = `${scenario.name}: ${turns[0]?.model ?? 'no agent turn'}, ${plural(turns.length, 'turn')}, ${sum(turns, 'seconds')} s, ` +
    `${num(sum(turns, 'tokens'))} tokens; peak ${Math.max(0, ...turns.map((t) => t.peakMb))} MB (agent), ${journalPeak} MB (Journal), ${gatewayPeak} MB (gateway)` +
    (scenario.sites?.length ? `, ${browserPeak} MB (browser)` : '') +
    (agentFailed ? `; the agent failed: ${agentFailed}` : '') +
    (refusals.length ? `; the fence refused ${refusals.length} things` : '') + (keep ? `; kept ${scratch}` : '');
  return { lines, closing, turns };
}

const sum = (turns: AgentTurn[], key: 'seconds' | 'tokens') => turns.reduce((total, turn) => total + turn[key], 0);

const args = process.argv.slice(2);
const standIn = args.includes('--stand-in');
const save = args.includes('--save') && !standIn;
// --on pc: the same runs on the PC, several at once (results/kit/pc).
if (args.includes('--on') || args.includes('--fetch')) await runOn(args);
else try {
  if (save && skillsPatched()) throw new Error('--save: a run on patched skills is not a run of the live ones, so it is not saved');
  const named = args.find((arg) => !arg.startsWith('--'));
  const scenarios = await loadScenarios(named);
  if (scenarios.some((scenario) => !isCodeScenario(scenario))) buildFence();
  for (const scenario of scenarios) {
    const sentences = Object.keys(scenario.results);
    if (!named && sentences.every((result) => off.has(result))) {
      console.log(`${scenario.name}: skipped, the test of every sentence it checks is disabled (${sentences.join(', ')})`);
      continue;
    }
    const { lines, closing, turns } = isCodeScenario(scenario) ? await runCodeScenario(scenario, standIn, disabled) : await runScenario(scenario, standIn);
    for (const line of lines) {
      console.log(line.kind === 'disabled' ? disabledLine(line.result, line.why) : `${line.result}: ${line.kind}${line.why ? `: ${line.why}` : ''}`);
    }
    if (!lines.some(judged)) console.log(`${scenario.name}: nothing judged, the test of every sentence it checks is disabled`);
    console.log(closing);
    // For the PC's runner (results/kit/pc/remote.ts), which hands the outcome back to the laptop.
    if (process.env.AJ_RESULTS_JSON) fs.appendFileSync(process.env.AJ_RESULTS_JSON, `${JSON.stringify({ name: scenario.name, lines, closing, turns })}\n`);
    if (save) {
      const commit = execFileSync('git', ['-C', path.resolve(AGENT, '../..'), 'rev-parse', '--short', 'HEAD'], { encoding: 'utf-8' }).trim();
      const at = new Date().toISOString();
      for (const line of lines.filter(judged)) {
        saveAgentOutcome(backendDataDir(), line.result, {
          kind: line.kind, detail: line.why, at, commit, scenario: scenario.name,
          model: turns[0]?.model ?? '', seconds: sum(turns, 'seconds'), tokens: sum(turns, 'tokens'),
        });
      }
    }
  }
} catch (error) {
  console.error(`results:agent: ${message(error)}`);
  process.exitCode = 1;
}

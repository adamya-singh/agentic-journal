// `npm run -s learn -- <command>`: how OpenClaw (skill agentic-journal-learning-card) builds and grows a learning
// card. Output is JSON on stdout like the other Journal CLIs (scripts/learn.ts wraps it).
import fs from 'node:fs';
import { digest } from '../practice/cli.ts';
import { begin, check, clearModels, dropItem, failBuild, markReady, note, recordModels, recordRead, recordSolved, reopenCard, saveDefinition, saveItems, showCard, showItem, triage, waive, waiveVariations } from './build.ts';
import { inventory } from './reading.ts';
import { askQuestion, recordIntake, recordResearched, saveWebPage } from './asks.ts';
import { handoffCard } from './requests.ts';
import { cardOrRefuse, LearnError, listCards } from './store.ts';
import { isRunId } from './claims.ts';
import { cardTrack } from './track.ts';
import { learnView, summaryOf } from './view.ts';
import { ensureWatchdog, removeWatchdog, tend } from './watchdog.ts';

export const LEARN_USAGE = [
  'learn list',
  'learn begin --id <id> [--run <run id>]',
  'learn note --id <id> --text "<what I am doing now>"',
  'learn intake --id <id> --file intake.json',
  'learn ask --id <id> --text "<question>" --why "<what the answer changes>" [--options "a|b|c"] (--blocking | --assume "<what the build assumes until he answers>") [--run <run id>]',
  'learn web --id <id> --unit <r1> --url <url> --title "<title>" --file <page.md|page.pdf> [--run <run id>]',
  'learn researched --id <id> --unit <r1> --note "<what was found, what is missing>" [--run <run id>]',
  'learn save --id <id> --file card.json',
  'learn items --id <id> --file items.json',
  'learn drop --id <id> --slug <slug>',
  'learn show --id <id> [--slug <slug>]',
  'learn inventory --id <id>',
  'learn read --id <id> --file reading.json',
  'learn triage --id <id> --file verdicts.json',
  'learn waive --id <id> --q <q7> --why "<why it is not an item>"',
  'learn models --id <id> (--q q1,q2 [--points q1=2,q2=10] | --none [--override "<why each test-like file is not the source>"]) [--pace 60/100] --why "<why these>"',
  'learn models --id <id> --points q1=2,q2=10 [--pace 60/100] --why "<where the points come from>"',
  'learn models --id <id> --clear --why "<why they are recorded again>"',
  'learn waive-variations --id <id> --q <q7> --why "<why it cannot be varied>"',
  'learn solved --id <id> --slug <slug> [--run <run id>] (--answer "<your own final answer>" | --agree | --disagree "<your answer, and where the item goes wrong>" | --not-checkable "<why>" | --item-right "<why the item stands>")',
  'learn reopen --id <id> --why "<what the build should add>"',
  'learn handoff --id <id> [--run <run id>] --note "<where it stands and what is left>"',
  'learn check --id <id>',
  'learn ready --id <id>',
  'learn fail --id <id> --why "<one sentence>"',
  'learn view --id <id>',
  'learn digest --id <id>',
  'learn tend',
].join(' | ');

const flag = (args: string[], name: string) => {
  const at = args.indexOf(`--${name}`);
  const value = at >= 0 ? args[at + 1] : undefined;
  return value !== undefined && !value.startsWith('--') ? value : undefined;
};
const needed = (args: string[], name: string, usage: string) => {
  const value = flag(args, name);
  if (value === undefined || value.trim() === '') throw new LearnError(`Usage: ${usage}`);
  return value;
};
function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new LearnError(`Could not read ${file} as JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Adds the watchdog's answer to what a command returned. */
const withWatchdog = async <T extends object>(out: T, watchdog: Promise<string>) => ({ ...out, watchdog: await watchdog });

/**
 * One command. Most answer at once; begin, handoff, ready, fail and tend also talk to OpenClaw's scheduler (the next
 * run, the watchdog), so they return a Promise that scripts/learn.ts awaits.
 */
export function learnCommand(command: string | undefined, args: string[], now = new Date()): unknown {
  const id = (usage: string) => needed(args, 'id', usage);
  switch (command) {
    case 'list': return listCards().filter((c) => !c.archived).map((c) => summaryOf(c, now));
    case 'begin': {
      const usage = 'learn begin --id <id> [--run <run id>]';
      if (args.includes('--run') && !flag(args, 'run')) throw new LearnError(`Usage: ${usage}`);
      const out = begin(id(usage), now, flag(args, 'run'));
      // A run has begun: the watchdog starts the next one if this one dies.
      return out.status === 'building' ? withWatchdog(out, ensureWatchdog()) : out;
    }
    case 'note': {
      const usage = 'learn note --id <id> --text "<what I am doing now>"';
      return note(id(usage), needed(args, 'text', usage), now);
    }
    case 'intake': {
      const usage = 'learn intake --id <id> --file intake.json  ({name?, goal, deadline, purpose, material, plan, research: [{id?, ask}], assumptions})';
      return recordIntake(id(usage), readJson(needed(args, 'file', usage)), now);
    }
    case 'ask': {
      const usage = 'learn ask --id <id> --text "<the question, as he reads it>" --why "<what the answer changes>" [--options "a|b|c"] (--blocking | --assume "<what the build assumes until he answers>") [--run <run id>]';
      for (const name of ['text', 'why', 'options', 'assume', 'run']) if (args.includes(`--${name}`) && flag(args, name) === undefined) throw new LearnError(`Usage: ${usage}`);
      return askQuestion(id(usage), {
        text: needed(args, 'text', usage), why: needed(args, 'why', usage), options: flag(args, 'options'),
        blocking: args.includes('--blocking'), assume: flag(args, 'assume'), run: flag(args, 'run'),
      }, now);
    }
    case 'web': {
      const usage = 'learn web --id <id> --unit <r1> --url <url> --title "<the page\'s title>" --file <the page saved as .md text, or its PDF> [--run <run id>]';
      if (args.includes('--run') && !flag(args, 'run')) throw new LearnError(`Usage: ${usage}`);
      return saveWebPage(id(usage), { unit: needed(args, 'unit', usage), url: needed(args, 'url', usage), title: needed(args, 'title', usage), file: needed(args, 'file', usage), run: flag(args, 'run') }, now);
    }
    case 'researched': {
      const usage = 'learn researched --id <id> --unit <r1> --note "<what you found and what is missing>" [--run <run id>]';
      if (args.includes('--run') && !flag(args, 'run')) throw new LearnError(`Usage: ${usage}`);
      return recordResearched(id(usage), needed(args, 'unit', usage), needed(args, 'note', usage), now, flag(args, 'run'));
    }
    case 'save': {
      const usage = 'learn save --id <id> --file card.json  ({name, goal, deadline, basis, tiers, topics, sources})';
      return saveDefinition(id(usage), readJson(needed(args, 'file', usage)), now);
    }
    case 'items': {
      const usage = 'learn items --id <id> --file items.json  ([LearnItem, ...])';
      return saveItems(id(usage), readJson(needed(args, 'file', usage)), now);
    }
    case 'drop': {
      const usage = 'learn drop --id <id> --slug <slug>';
      return dropItem(id(usage), needed(args, 'slug', usage), now);
    }
    case 'show': {
      const usage = 'learn show --id <id> [--slug <slug>]';
      const slug = flag(args, 'slug');
      if (args.includes('--slug') && !slug) throw new LearnError(`Usage: ${usage}`);
      return slug === undefined ? showCard(id(usage), now) : showItem(id(usage), slug, now);
    }
    case 'check': return check(id('learn check --id <id>'));
    case 'inventory': return inventory(cardOrRefuse(id('learn inventory --id <id>')).id);
    case 'read': {
      const usage = 'learn read --id <id> --file reading.json  ([{path, read, why?, questions, gives}, ...])';
      return recordRead(id(usage), readJson(needed(args, 'file', usage)), now);
    }
    case 'triage': {
      const usage = 'learn triage --id <id> --file verdicts.json  ([{id, verdict: "posed"|"content"|"not-askable"|"duplicate", why, of?}, ...])';
      return triage(id(usage), readJson(needed(args, 'file', usage)), now);
    }
    case 'waive': {
      const usage = 'learn waive --id <id> --q <q7> --why "<why this question is not an item, 200 characters at most>"';
      return waive(id(usage), needed(args, 'q', usage), needed(args, 'why', usage), now);
    }
    case 'models': {
      const usage = 'learn models --id <id> (--q q1,q2,... [--points q2=10,...] | --none [--override "<for each test-like file by name, why the test is not drawn from it>"]) [--pace <minutes>/<total points>] --why "<why these are the questions the test is drawn from>"  |  learn models --id <id> --points q1=2,q2=10,... [--pace <minutes>/<total points>] --why "<where the points come from>"  (no --q: adds points to the models recorded)  |  learn models --id <id> --clear --why "<why>"';
      for (const name of ['q', 'points', 'pace', 'why', 'override']) if (args.includes(`--${name}`) && flag(args, name) === undefined) throw new LearnError(`Usage: ${usage}`);
      if (args.includes('--clear')) {
        if (['q', 'points', 'pace', 'override', 'none'].some((name) => args.includes(`--${name}`))) throw new LearnError(`--clear takes only --why. Usage: ${usage}`);
        return clearModels(id(usage), needed(args, 'why', usage), now);
      }
      return recordModels(id(usage), { q: flag(args, 'q'), points: flag(args, 'points'), pace: flag(args, 'pace'), none: args.includes('--none'), why: flag(args, 'why'), override: flag(args, 'override') }, now);
    }
    case 'waive-variations': {
      const usage = 'learn waive-variations --id <id> --q <q7> --why "<why this model question cannot be varied, 200 characters at most>"';
      return waiveVariations(id(usage), needed(args, 'q', usage), needed(args, 'why', usage), now);
    }
    case 'solved': {
      const usage = 'learn solved --id <id> --slug <slug> [--run <run id>] (--answer "<your own final answer, recorded before you see the item\'s>" | --agree | --disagree "<your final answer, and where the item\'s answer goes wrong>" | --not-checkable "<why it has no result to check>" | --item-right "<why the item\'s answer stands>")';
      for (const name of ['slug', 'run', 'answer', 'disagree', 'not-checkable', 'item-right']) if (args.includes(`--${name}`) && flag(args, name) === undefined) throw new LearnError(`Usage: ${usage}`);
      const run = flag(args, 'run');
      if (run !== undefined && !isRunId(run)) throw new LearnError(`"${run}" is not a run id: give --run as \`begin\` named it ("r-…"), or leave it out.`);
      return recordSolved(id(usage), {
        slug: needed(args, 'slug', usage), ...(run ? { run } : {}),
        answer: flag(args, 'answer'), agree: args.includes('--agree'), disagree: flag(args, 'disagree'),
        notCheckable: flag(args, 'not-checkable'), itemRight: flag(args, 'item-right'),
      }, now);
    }
    case 'reopen': {
      const usage = 'learn reopen --id <id> --why "<what the build should add>"';
      return reopenCard(id(usage), needed(args, 'why', usage), now);
    }
    case 'handoff': {
      const usage = 'learn handoff --id <id> [--run <run id>] --note "<where it stands and what is left>"';
      if (args.includes('--run') && !flag(args, 'run')) throw new LearnError(`Usage: ${usage}`);
      const run = flag(args, 'run');
      if (run !== undefined && !isRunId(run)) throw new LearnError(`"${run}" is not a run id: give --run as \`begin\` named it ("r-…"), or leave it out.`);
      return handoffCard(id(usage), needed(args, 'note', usage), now, run);
    }
    case 'ready': return withWatchdog(markReady(id('learn ready --id <id>'), now), removeWatchdog());
    case 'fail': {
      const usage = 'learn fail --id <id> --why "<one sentence>"';
      return withWatchdog(failBuild(id(usage), needed(args, 'why', usage), now), removeWatchdog());
    }
    case 'view': return learnView(cardOrRefuse(id('learn view --id <id>')), now);
    case 'digest': return digest(cardTrack(cardOrRefuse(id('learn digest --id <id>')), now), now);
    case 'tend': return tend(now);
  }
  throw new LearnError(`Usage: ${LEARN_USAGE}`);
}

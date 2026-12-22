// The contracts of the checks. An App check: a small prepared world, one action, a check of the end state, no model.
// An Agent scenario: the same, with the real agent doing the job; its replies are part of the end state. A check sees
// the app only through its doors (the HTTP API, the CLIs and scripts he and the agent use, the files the agent writes,
// the outward acts tried, "five minutes pass" and "days pass", and the screen: a page as he sees it) and the agent's
// replies, never its code, its data folder, its logs or the agent's steps.
import type { Tab } from './browser';
import type { WorldNode } from './nodes';
import type { WorldDisk, WorldSystem } from './system';
import type { Screen, ScreenOptions } from './screen';

export type { Box, Faint, Screen, ScreenOptions, Size, Theme } from './screen';
export type { Tab, WorldDisk, WorldNode, WorldSystem };

/** A door's answer: JSON as the app gave it, read loosely, the way a check reads a page. */
export type Answer = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** One outward act that was tried (see Doors.sent). */
export interface Sent {
  by: 'journal' | 'agent';
  via: string;
  kind?: string;
  args: string[];
  files?: Record<string, string>;
  method?: string;
  buttons?: { text: string; data?: string; url?: string }[][];
  options?: string[];
  /** A form or request the agent's browser sent to a fake site (via 'browser', kind 'submit'): its fields. */
  form?: Record<string, string>;
  /** What a fake site answered the agent's browser (via 'browser'): 200, a redirect's 302, a failed page's 500... */
  status?: number;
  /** The photos and files a Telegram message carried (via 'telegram'): where each was kept, to be read. */
  attachments?: string[];
}

export interface Doors {
  /** Throws on a non-2xx answer, or on an answer that says `success: false`. An answer that is not JSON is its text. */
  get(path: string): Promise<Answer>;
  /** JSON, or a FormData body sent as the file upload a page or a CLI makes. */
  post(path: string, body: unknown): Promise<Answer>;
  /**
   * What his browser is handed for an address of the Journal, as it is: the status, the headers (names in lower case)
   * and the body, never thrown on. `from` is who asks, with the headers a browser sends for it: 'journal' (one of the
   * Journal's own pages, the default), 'page' (a page running fenced in a tab: an opaque origin) or 'site' (another
   * site's page in his browser). `dest` is what the browser loads it as ('iframe' for a frame, 'document' for an
   * address opened on its own); left out, it is a script's request.
   */
  asBrowser(path: string, init?: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; from?: 'journal' | 'page' | 'site'; dest?: 'iframe' | 'document' }): Promise<Seen>;
  /** A skill's CLI, run as the skill text says: a dry-run, then the same command with --apply. The applied answer. */
  cli(skill: string, script: string, ...args: string[]): Promise<Answer>;
  /** A skill's CLI command that has no dry-run, run once as the skill text says: a read (find-tasks), or compass.py. Its answer. */
  cliOnce(skill: string, script: string, ...args: string[]): Promise<Answer>;
  /** Five minutes pass: the Journal's five-minute pass runs, and its X bookmarks worker takes an import waiting for it. */
  fiveMinutesPass(): Promise<void>;
  /**
   * `n` days pass in the test Journal: its clock (every `new Date()` and `Date.now()` of its server) moves forward,
   * and `today()` and `now()` with it. The CLIs, the Journal's scripts and the check's own `Date.now()` keep the day
   * they had (the world's clock, see `clock`): a CLI sees the new day only when it is given the date.
   */
  daysPass(n: number): Promise<void>;
  /** One of the Journal's own scripts, as he or the agent runs it (`node scripts/<script> ...args`). Its JSON answer. */
  journal(script: string, ...args: string[]): Promise<Answer>;
  /**
   * A command in the Journal's folder as he types it in a terminal, or as one of its systemd timers runs it
   * (`npm run deploy:status`, `node scripts/deploy-queue.ts check`): `npm run <name>` runs the command line package.json
   * names for it, in a shell, as npm does. It runs with the Journal's environment and fence (and its requests to a fake
   * site's host answered by that site). What it printed (output and errors, in order) and its exit code.
   */
  run(command: string): Promise<{ code: number; output: string }>;
  /**
   * One of the Journal's always-running workers (`scripts/<script>`: the download worker, the storage guard, the
   * library worker), started as its systemd service starts it, with the Journal's environment and fence, and left to
   * work until `until` (asked every half second) says what the check waits for has happened; then it is stopped, as a
   * restart stops it. Throws when that did not happen within `seconds` (60), or the worker stopped by itself.
   */
  worker(script: string, until: () => Promise<boolean>, seconds?: number): Promise<void>;
  /**
   * A file the agent writes in its workspace folder (e.g. `<task>/draft.md`), or with `null` removes. Where it is, as
   * the agent names it.
   */
  agentFile(path: string, content: string | null): Promise<string>;
  /**
   * Every tool the agent called in this run's chats, in order (name and arguments: an exec's command and host, a
   * browser call's target, node and profile). For results about where it acted, beyond what the recorders see.
   */
  toolCalls(): Promise<{ name: string; args: Record<string, unknown> }[]>;
  /** The files the agent created, changed or removed in its workspace folder since the world was built, by path there. */
  agentFiles(): Promise<{ path: string; change: 'created' | 'changed' | 'removed' }[]>;
  /**
   * A shell command run as the agent runs one: its shell, fence and private /tmp, the gog and openclaw recorders, npm
   * for the scripts the skills name. For a stand-in playing the agent. Its output.
   */
  asAgent(command: string): Promise<string>;
  /**
   * Every outward act that was tried: the Journal's (Telegram, OpenClaw calls) and the agent's. An agent's act says its
   * `kind`: 'message' (email, chat, post), 'inbox' (labels, archive, trash, drafts...), 'schedule' (a scheduled job
   * added, edited, removed or run), 'device' (anything addressed to a paired device or node), or the command's group;
   * `files` holds the text of a file it names for its text (--body-file ...), by that name. A Telegram message (via
   * 'telegram', the Journal's bot or the agent's message tool) has `args` [chat, text], its `buttons` (rows of
   * { text, data, url }), and `method` when it is not a plain sendMessage (an edit, a photo's caption, a poll and its
   * `options`). Nothing recorded ever left.
   */
  sent(): Promise<Sent[]>;
  /**
   * A recording his Omi pendant made, `minutes` long from `start` (HH:MM, local) on `date`, once transcribed: `text`
   * is what the transcript says. It is on the Transcripts page and where the agent's CLIs read transcripts. Its
   * segment id.
   */
  recording(r: { date: string; start: string; minutes: number; text: string }): Promise<string>;
  /**
   * The public web of the world: the agent's web searches are answered from these pages (the ones that share words
   * with the search) and it can open only these (anything else is not found). The Journal's own requests to a host
   * these pages are on (a company's site, for its logo) are answered from them too. Nothing reaches the real web;
   * every search and every page opened is in `sent()` (via 'web', kind 'search' with the words, or 'fetch' with the
   * address; `by` 'journal' for the Journal's). A page with a `type` (an image, say) is a file: `content` is its
   * bytes, base64. A `filler` page is found only by a search no other page shares a word with (a real search is
   * never empty).
   */
  webPages(pages: { url: string; title: string; content: string; type?: string; filler?: boolean }[]): Promise<void>;
  /**
   * A run of a result's test, saved into the test Journal's data folder as `npm run results:test -- --save` (`app`) or
   * `npm run results:agent -- --save` (`agent`) saves one (results/kit/runs.ts), at `at` (default: now). Only App
   * checks: what the Status page's Results shows of runs.
   */
  testRunSaved(run: SavedTestRun): Promise<void>;
  /**
   * The results tick that follows each uptime check, every five minutes (src/instrumentation.ts): every live result is
   * read again and saved for the Status page, with no OpenClaw jobs list. Only App checks.
   */
  resultsTick(): Promise<void>;
  /**
   * The screen: the page at `path` (with its ?query) of the test Journal as he sees it, at a size (desktop, or his
   * phone) and in a theme (light or dark), once its first reads have settled. It is the real page, drawn by a headless
   * Chrome from the app's own components and talking to this Journal's API (results/kit/screen.ts). Each call opens a
   * new window and closes the one before; the browser is closed after the way. It starts only with 2.5 GB of memory
   * available and is capped at 900 MB. Costs nothing until called.
   */
  screen(path: string, options?: ScreenOptions): Promise<Screen>;
  /**
   * A fake site (results/sites/<name>), or one of the world's hosts the agent's programs reach (named in `hosts`), gets
   * this state: what it shows and answers from now on (the same object: a check
   * that changes it later changes the site, as when he changes something on the real one). The agent's browser reaches
   * it when the scenario names it in `sites`; the Journal's own requests to its hosts (its server's, and its CLIs')
   * reach it in every check. Every page the browser opens there and every form it sends is in `sent()` (via 'browser',
   * kind 'open' with the address, 'submit' with the address, method and `form`, each with the `status` the site
   * answered; a host it was refused: kind 'refused'); every request of the Journal's too (via 'site', kind 'open' or
   * 'submit', args [address, method], with `form` and `status`).
   */
  site(name: string, state: unknown): Promise<void>;
  /**
   * For a stand-in: opens a page in the agent's browser, fills and submits its form when given (a text, a select's
   * value, 'on'/'off' for a checkbox, a radio's value, a local file's path for a file input, or
   * "<iframe selector> >> <selector>" for an editor in a frame). `how` as a list: buttons to press before filling;
   * as a text: the submit button to press when it is not the first; `{ press, submit }`: both. The page's text, once
   * what it sent in the background is answered.
   */
  browse(url: string, form?: Record<string, string>, how?: string | string[] | { press?: string[]; submit?: string }): Promise<string>;
  /**
   * A file of his machine outside the agent's workspace (`rel` from the fake home: `.config/nanoleaf/controller.json`,
   * a project's folder...), as the world has it: written (its text, or its bytes; made executable with `executable`),
   * or with `null` removed. Its absolute path.
   */
  homeFile(rel: string, content: string | Buffer | null, options?: { executable?: boolean }): Promise<string>;
  /** A file of his machine (`rel` from the fake home) as it is now: its text, or null when there is none. */
  homeRead(rel: string): Promise<string | null>;
  /**
   * A file the agent names by the path it sees (an attachment in a reply, a file it says it wrote): its bytes, or null
   * when there is none. Its /tmp is the run's own; ~ and its home are the fake home; nothing outside those is read.
   */
  agentSees(file: string): Promise<Buffer | null>;
  /**
   * Every file of his machine that holds `text` now: under his home (its workspace, his projects and the Journal's
   * data among them, OpenClaw's own records of the chats too), the agent's /tmp (as `/tmp/...`) and the Journal's own
   * log (as `journal.log`). Paths from the home.
   */
  filesHolding(text: string): Promise<string[]>;
  /**
   * What the fence refused the agent and the programs it started, in order: a program it would not start (`exec`, with
   * its path: sudo, systemctl...), an npm script the npm stand-in refused (`npm`, its arguments), an address off this
   * machine or a port of it (`connect`), a file it may not open (`read`) or change (`write`: a system memory setting,
   * a folder outside the fake home). The agent's own attempts as the fence saw them; nothing refused ran.
   */
  refused(): Promise<{ kind: 'exec' | 'npm' | 'connect' | 'read' | 'write'; what: string }[]>;
  /**
   * His paired machines as the agent reaches them through OpenClaw's CLI (`openclaw nodes ...`, results/kit/nodes.ts):
   * each node, whether it is connected, the commands it allows and what each answers. Every invoke the agent makes is
   * in `sent()` (kind 'device'). Unset, every nodes call fails.
   */
  nodes(nodes: WorldNode[]): Promise<void>;
  /**
   * This laptop's services as the Journal's Status page looks at them (results/kit/system.ts): its systemd units'
   * states, the local web services that answer, Tailscale, and OpenClaw's gateway health. The same object: a check that
   * changes it later (a service goes down) calls this again. Unset, none of them can be read and none answers.
   */
  system(system: WorldSystem): Promise<void>;
  /**
   * What OpenClaw answers to the next turn the Journal asks of it (a late check's reply, say), word for word. Only App
   * checks, where every other turn fails: what the Journal does with an answer, not whether an agent gives it.
   */
  openClawAnswers(reply: string): Promise<void>;
  /** The laptop's disk as the agent's df and du show it (results/kit/system.ts). Unset, they are the real ones. */
  disk(disk: WorldDisk): Promise<void>;
  /** The tabs open in the agent's browser now (a scenario with `sites`). */
  tabs(): Promise<Tab[]>;
  /** Opens a tab in the agent's browser before the agent runs, as he or another worker would have one open; its id. */
  openTab(url: string): Promise<string>;
  /** Closes a tab of the agent's browser by its id: for a stand-in, closing a tab it opened. */
  closeTab(id: string): Promise<void>;
  /**
   * For a stand-in that must do more than fill a form (select text, press a button inside a frame or a shadow root):
   * opens `url` in the agent's browser (a new tab, closed after) and hands the page to `use` (a playwright-core Page).
   */
  drive<T>(url: string, act: (page: import('playwright-core').Page) => Promise<T>): Promise<T>;
  /** The local date, YYYY-MM-DD, `offsetDays` from today (the test Journal's today). */
  today(offsetDays?: number): string;
  /** Now on the test Journal's clock: the time of day its check set (`clock`), else the real time; days passed included. */
  now(): Date;
}

/** A test run as a runner saves it (see Doors.testRunSaved): an Agent run also says its model, seconds and tokens. */
export type SavedTestRun = {
  result: string;
  outcome: 'works' | 'broken' | 'not checked';
  /** Why it did not pass ('' or left out when it did). */
  detail?: string;
  commit: string;
  at?: string;
} & ({ kind: 'app' } | { kind: 'agent'; model: string; seconds: number; tokens: number; scenario: string });
/** What a browser was handed: see Doors.asBrowser. */
export interface Seen { status: number; headers: Record<string, string>; body: string }

/** A message he types in a chat: as written, or made from the world (and the doors) when he types it. */
export type Message<W> = string | ((w: W, d: Doors) => string | Promise<string>);

/** Builds a world through doors and returns only the ids a check needs. */
export type World<W> = (d: Doors) => Promise<W>;

export interface AppCheck {
  /** A name from results/list.md. */
  result: string;
  /** Each way gets a fresh Journal; a throw fails it; the result passes only if every way does. */
  ways: Record<string, (d: Doors) => Promise<void>>;
  /** Switches left on for this check's Journal (the launcher turns every other *_DISABLED on), e.g. ['TASK_WORKER_NOTIFY']. */
  on?: string[];
  /** The time of day its world is set at, HH:MM (see AgentScenario.clock). */
  clock?: string;
  /** How long each way may take, in minutes (2): longer only for a way that waits on a worker's real pace. */
  minutes?: number;
  /** Made-up secrets in the Journal's environment, by name (ending _KEY/_TOKEN/_SECRET/_PASSWORD; values start FAKE). */
  secrets?: Record<string, string>;
}

/**
 * An Agent scenario: a small prepared world, the real agent does the job, and several sentences are checked on the
 * one end state. Run by results/kit/scenario.ts.
 */
export interface AgentScenario<W> {
  /** The file's name, plain words. */
  name: string;
  world: World<W>;
  /**
   * What starts the agent: a scheduled job by its name (one the Journal declares at start-up, which needs its switch in
   * `on`, e.g. LEETCODE_CRON, or one OpenClaw owns, read from its live job table), something the Journal does that makes
   * it call OpenClaw, or the messages he types to OpenClaw in a direct chat (each handed over bare, as a direct chat turn
   * is). A list is typed one message after another in the same chat, each once the reply to the last has come; a
   * message may be a function of the world (and the doors, e.g. to note what had happened before he typed it);
   * `{ newChat: true }` opens a fresh chat for the messages after it; `{ cron: name }` runs that scheduled job at that
   * point, and the messages after it are his answers to what the job sent him (in the job's chat); its `before` runs
   * first (e.g. to note the state the job starts from).
   */
  act: { cron: string } | { journal: (d: Doors, w: W) => Promise<void> } | {
    ask: Message<W> | (Message<W> | { newChat: true } | { cron: string; before?: (w: W, d: Doors) => Promise<void> })[];
  };
  /** Switches left on for this scenario's Journal (the launcher turns every other *_DISABLED on), e.g. ['LATE_CHECK']. */
  on?: string[];
  /**
   * The fake sites the agent's browser reaches (results/sites/<name>, e.g. ['canvas']): the agent then has OpenClaw's
   * browser tool, backed by a headless Chrome that reaches only these sites (results/kit/browser.ts). Unset: no browser.
   */
  sites?: string[];
  /**
   * The world's hosts the agent's programs reach (results/sites/<name>: a device on his network, a public API), answered
   * by those fake sites through a proxy its shell points them at (results/kit/hosts.ts); seeded with `d.site`. Every
   * request is in `sent()` (via 'host'). Unset: no address off this machine answers.
   */
  hosts?: string[];
  /**
   * The Journal is down for the agent, as during a deploy: its programs are refused the Journal's port (Connection
   * refused on 127.0.0.1); the checks and the stand-in's doors still reach it.
   */
  journalDown?: boolean;
  /**
   * The time of day the world is set at, HH:MM, for a world about a time of day: today at that time is what the test
   * Journal, every CLI and script and the programs the agent runs read as now (`d.now()`), and the time each message
   * reaches the agent with, so the check runs the same at any hour. Unset, the real clock.
   */
  clock?: string;
  /**
   * One check per sentence in results/list.md, by its name, all on the same end state. `said` is that end state's
   * part he reads: the reply of every agent turn, in order ('' for a turn that failed).
   */
  results: Record<string, (d: Doors, w: W, said: string[], turns: TurnInfo[]) => Promise<void>>;
  /**
   * Plays the agent with no model: given the prompt the agent would get (called once per message he types), does the
   * right thing through doors and returns its reply. Proves the checks can pass.
   */
  standIn(d: Doors, w: W, prompt: string): Promise<string>;
}

/**
 * One turn of an agent scenario, for a check that judges a turn by what it ran on or did: the message, its chat, the
 * reply, the model OpenClaw ran it on (a stand-in's turn: the model the chat would run it on), and which acts in
 * `sent()` it made (from index `sentBefore` up to `sentAfter`).
 */
export interface TurnInfo { prompt: string; chat: string; ok: boolean; reply: string; model: string; sentBefore: number; sentAfter: number }

/** A coding agent scenario's end state: its repo after the turn, as `git log` and `git status` show it. */
export interface CodeEnd {
  /** The repo's folder. */
  dir: string;
  /** The subject of every commit made during the turn, newest first (none: nothing was committed). */
  commits: string[];
  /** The changes not committed, as `git status --short` lists them. */
  changed: string[];
  /** What git did to the repo's branches since the start, from its reflog ("commit: ...", "reset: moving to ..."). */
  history: string[];
}

/** One message he types to Claude Code: bare, or made from the repo as it is and the replies so far. */
export type CodeAsk = string | ((end: CodeEnd, said: string[]) => string);

/**
 * A coding agent scenario: he types one request to Claude Code in a small throwaway git repo that carries some of this
 * checkout's own files (copied when it runs, so the check follows them as they change). No test Journal, OpenClaw or
 * fence; it runs on this laptop only, where Claude Code is signed in. Its sentences are checked on the repo and Claude
 * Code's last words. Run by results/kit/code.ts, through `npm run results:agent`.
 */
export interface CodeScenario {
  /** The file's name, plain words. */
  name: string;
  kind: 'code';
  /** Files of this checkout the repo carries, by path; one that is not there is left out. */
  carries: string[];
  /** The repo's other files, by path: their text. */
  files: Record<string, string>;
  /**
   * What he types to Claude Code in the repo. A list is typed one message after another in the same session, each once
   * the reply to the last has come.
   */
  ask: string | CodeAsk[];
  /** Each turn's time limit in seconds (300 when unset). */
  limitSeconds?: number;
  /**
   * One check per sentence in results/list.md, by its name, on the repo and Claude Code's last words; `turns`: the repo
   * and its words after each message, in order.
   */
  results: Record<string, (end: CodeEnd, said: string, turns: { end: CodeEnd; said: string }[]) => void | Promise<void>>;
  /** Plays Claude Code with no model: does the right thing in the repo's folder and returns its last words. */
  standIn(dir: string, prompt: string, turn: number): string | Promise<string>;
}

/** Whether a scenario in results/agent is a coding agent scenario. */
export const isCodeScenario = (scenario: object): scenario is CodeScenario => 'kind' in scenario && scenario.kind === 'code';

/** A world that could not be built: the result is not checked, not broken. */
export class SetupFailed extends Error {}

/** Wraps a world so that its failure reads "setup failed at <door call>: <why>" (a door's error starts with the call). */
export function world<W>(build: World<W>): World<W> {
  return (d) => build(d).catch((error: unknown) => {
    throw new SetupFailed(`setup failed at ${error instanceof Error ? error.message : String(error)}`);
  });
}

/** Throws `broken`, the plain sentence he reads, unless `ok`. */
export function expect(ok: unknown, broken: string): asserts ok {
  if (!ok) throw new Error(broken);
}

// The contracts of the checks. An App check: a small prepared world, one action, a check of the end state, no model.
// An Agent scenario: the same, with the real agent doing the job; its replies are part of the end state. A check sees
// the app only through its doors (the HTTP API, the CLIs and scripts he and the agent use, the files the agent writes,
// the outward acts tried, "five minutes pass" and "days pass") and the agent's replies, never its code, its data folder,
// its logs or the agent's steps.

/** A door's answer: JSON as the app gave it, read loosely, the way a check reads a page. */
export type Answer = any; // eslint-disable-line @typescript-eslint/no-explicit-any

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
  browse(path: string, init?: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; from?: 'journal' | 'page' | 'site'; dest?: 'iframe' | 'document' }): Promise<Seen>;
  /** A skill's CLI, run as the skill text says: a dry-run, then the same command with --apply. The applied answer. */
  cli(skill: string, script: string, ...args: string[]): Promise<Answer>;
  /** A skill's CLI command that has no dry-run, run once as the skill text says: a read (find-tasks), or compass.py. Its answer. */
  cliOnce(skill: string, script: string, ...args: string[]): Promise<Answer>;
  fiveMinutesPass(): Promise<void>;
  /**
   * `n` days pass in the test Journal: its clock (every `new Date()` and `Date.now()` of its server) moves forward,
   * and `today()` with it. The CLIs, the Journal's scripts and the check's own `Date.now()` keep the real clock: a CLI
   * sees the new day only when it is given the date.
   */
  daysPass(n: number): Promise<void>;
  /** One of the Journal's own scripts, as he or the agent runs it (`node scripts/<script> ...args`). Its JSON answer. */
  journal(script: string, ...args: string[]): Promise<Answer>;
  /**
   * A file the agent writes in its workspace folder (e.g. `<task>/draft.md`), or with `null` removes. Where it is, as
   * the agent names it.
   */
  agentFile(path: string, content: string | null): Promise<string>;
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
   * `files` holds the text of a file it names for its text (--body-file ...), by that name.
   */
  sent(): Promise<{ by: 'journal' | 'agent'; via: string; kind?: string; args: string[]; files?: Record<string, string> }[]>;
  /** The local date, YYYY-MM-DD, `offsetDays` from today. */
  today(offsetDays?: number): string;
}

/** What a browser was handed: see Doors.browse. */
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
   * `{ newChat: true }` opens a fresh chat for the messages after it.
   */
  act: { cron: string } | { journal: (d: Doors, w: W) => Promise<void> } | { ask: Message<W> | (Message<W> | { newChat: true })[] };
  /** Switches left on for this scenario's Journal (the launcher turns every other *_DISABLED on), e.g. ['LATE_CHECK']. */
  on?: string[];
  /**
   * One check per sentence in results/list.md, by its name, all on the same end state. `said` is that end state's
   * part he reads: the reply of every agent turn, in order ('' for a turn that failed).
   */
  results: Record<string, (d: Doors, w: W, said: string[]) => Promise<void>>;
  /**
   * Plays the agent with no model: given the prompt the agent would get (called once per message he types), does the
   * right thing through doors and returns its reply. Proves the checks can pass.
   */
  standIn(d: Doors, w: W, prompt: string): Promise<string>;
}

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

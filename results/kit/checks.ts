// The contracts of the checks. An App check: a small prepared world, one action, a check of the end state, no model.
// An Agent scenario: the same, with the real agent doing the job; its replies are part of the end state. A check sees
// the app only through its doors (the HTTP API, the CLIs and scripts he and the agent use, the files the agent writes,
// messages sent, "five minutes pass" and "days pass") and the agent's replies, never its code, its data folder, its
// logs or the agent's steps.

/** A door's answer: JSON as the app gave it, read loosely, the way a check reads a page. */
export type Answer = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Doors {
  /** Throws on a non-2xx answer, or on an answer that says `success: false`. An answer that is not JSON is its text. */
  get(path: string): Promise<Answer>;
  /** JSON, or a FormData body sent as the file upload a page or a CLI makes. */
  post(path: string, body: unknown): Promise<Answer>;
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
  /** A file the agent writes in its workspace folder (e.g. `<task>/draft.md`). Where it is, as the agent names it. */
  agentFile(path: string, content: string): Promise<string>;
  /** Every message that tried to leave. */
  sent(): Promise<{ by: 'journal' | 'agent'; via: string; args: string[] }[]>;
  /** The local date, YYYY-MM-DD, `offsetDays` from today. */
  today(offsetDays?: number): string;
}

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
   * What starts the agent: one of OpenClaw's scheduled jobs by its name, something the Journal does that makes it call
   * OpenClaw, or a message he types to OpenClaw in a direct chat (handed over bare, as a direct chat turn is).
   */
  act: { cron: string } | { journal: (d: Doors, w: W) => Promise<void> } | { ask: string | ((w: W) => string) };
  /** Switches left on for this scenario's Journal (the launcher turns every other *_DISABLED on), e.g. ['LATE_CHECK']. */
  on?: string[];
  /**
   * One check per sentence in results/list.md, by its name, all on the same end state. `said` is that end state's
   * part he reads: the reply of every agent turn, in order ('' for a turn that failed).
   */
  results: Record<string, (d: Doors, w: W, said: string[]) => Promise<void>>;
  /** Plays the agent with no model: given the prompt the agent would get, does the right thing through doors and returns its reply. Proves the checks can pass. */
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

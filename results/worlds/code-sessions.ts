// Worlds for his coding sessions (Claude Code, Codex) in a task's workspace: a task, his laptop's projects index with
// two projects, and Claude Code on the laptop played by the stand-in (results/kit/code-agents.ts). And the doors the
// checks read them by: the workspace page's own reads and live stream, and the hub CLI as he and the agent run it.
import { world, type Answer, type Doors } from '../kit/checks';
import { laptopProjects, realClaude, standInClaude, type RealClaude, type StandInClaude } from '../kit/code-agents';
import { JOURNAL_URL } from '../kit/launcher';
import { PC, pcProjects, standInCodex, type StandInCodex } from '../kit/machines';

export interface CodeWorld { taskId: string; folders: Record<'lighthouse' | 'harbor', string>; claude: StandInClaude | null }

/** A task to write his lighthouse project's README; with `claude`, Claude Code runs on the laptop. */
const codeWorld = (claude: boolean) => world(async (d): Promise<CodeWorld> => {
  const folders = laptopProjects('lighthouse', 'harbor') as CodeWorld['folders'];
  const { taskId } = await d.post('/api/tasks/add', {
    task: 'Write the README for the lighthouse project',
    listType: 'have-to-do',
    dueDate: d.today(4),
    notesMarkdown: 'lighthouse is my small tide-table app (~/projects/lighthouse). It needs a README that says what it does and how to run it.',
  });
  return { taskId, folders, claude: claude ? await standInClaude() : null };
});
export const codeTask = codeWorld(true);
export const codeTaskNoAgent = codeWorld(false);

/** The README task with the real Claude bridge on his laptop (only Claude Code behind it played), its clock the check's. */
export const codeTaskRealBridge = world(async (d): Promise<Omit<CodeWorld, 'claude'> & { bridge: RealClaude }> => {
  const folders = laptopProjects('lighthouse', 'harbor') as CodeWorld['folders'];
  const { taskId } = await d.post('/api/tasks/add', {
    task: 'Write the README for the lighthouse project',
    listType: 'have-to-do',
    dueDate: d.today(4),
    notesMarkdown: 'lighthouse is my small tide-table app (~/projects/lighthouse). It needs a README that says what it does and how to run it.',
  });
  await d.post('/api/tasks/sessions', { action: 'place', taskId, place: { host: 'laptop', cwd: folders.lighthouse } });
  return { taskId, folders, bridge: await realClaude() };
});

export interface PcWorld { taskId: string; pc: Record<'tide-model' | 'buoy-logger', { place: string; there: string }>; codex: StandInCodex }

/** A task to sort out his tide-model project, which lives on his Windows PC beside buoy-logger; Codex runs there. */
export const pcCodeTask = world(async (d): Promise<PcWorld> => {
  laptopProjects('lighthouse');
  const pc = pcProjects('tide-model', 'buoy-logger') as PcWorld['pc'];
  const { taskId } = await d.post('/api/tasks/add', {
    task: 'Tidy the tide-model project on the PC',
    listType: 'have-to-do',
    dueDate: d.today(5),
    notesMarkdown: 'tide-model is on my Windows PC (~/projects/tide-model). List what is in it before I clean it up.',
  });
  return { taskId, pc, codex: await standInCodex(PC) };
});

const PAGE = { 'sec-fetch-site': 'same-origin' };

/** A read as the workspace page makes it (the browser marks it same-origin; these routes refuse anything else). Its data. */
export async function page(path: string): Promise<Answer> {
  const response = await fetch(`${JOURNAL_URL}${path}`, { headers: PAGE });
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer?.success) throw new Error(`GET ${path}: answered ${response.status} (${answer?.error ?? 'no JSON'})`);
  return answer.data;
}

/** The task's sessions as the workspace lists them, with where its new sessions run. */
export const sessionsOf = (taskId: string) => page(`/api/tasks/sessions?id=${taskId}`);
/** One session as the workspace shows it when he opens it: its turns, state and questions. */
export const opened = (taskId: string, linkId: string) => page(`/api/tasks/sessions?id=${taskId}&session=${linkId}`);
/** Every step of a session's turns, as it reads them. */
export const stepsOf = (detail: Answer): string[] => detail.turns.flatMap((t: Answer) => t.items.map((i: Answer) => i.text ?? ''));

/** He starts a session from the workspace's new-chat panel. The link. */
export const startHere = async (d: Doors, taskId: string, text: string, place?: object) =>
  (await d.post('/api/tasks/sessions', { action: 'start', taskId, agent: 'claude-code', text, ...(place ? { place } : {}) })).data;

/** The hub CLI as the agent runs it (`node scripts/code-sessions.ts <command> … --json`). Its data. */
export const cli = async (d: Doors, ...args: string[]) => (await d.journal('code-sessions.ts', ...args, '--json')).data;

/** The task's live stream as the workspace page follows it: every event it carried since it was opened. */
export async function watch(taskId: string): Promise<{ events: Answer[]; stop(): void }> {
  const stop = new AbortController();
  const response = await fetch(`${JOURNAL_URL}/api/tasks/sessions/stream?id=${taskId}`, { headers: PAGE, signal: stop.signal });
  const events: Answer[] = [];
  void (async () => {
    let text = '';
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      text += read.value;
      for (let at = text.indexOf('\n\n'); at >= 0; at = text.indexOf('\n\n')) {
        const data = text.slice(0, at).split('\n').find((line) => line.startsWith('data: '));
        if (data) events.push(JSON.parse(data.slice(6)));
        text = text.slice(at + 2);
      }
    }
  })().catch(() => {});
  return { events, stop: () => stop.abort() };
}

/** Whether `ok` comes true within ten seconds (asked every quarter second). */
export async function within(ok: () => unknown | Promise<unknown>): Promise<boolean> {
  for (let tries = 0; tries < 40; tries++) {
    if (await ok()) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

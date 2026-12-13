// He is studying for a tide pool quiz; his notes are in the task's Work tab. He asks the task's chat for a practice quiz
// page, big enough that writing it all in one go is tempting. While the turn runs he watches the workspace, as he would
// sit on it: once a second, whether the page's tab is there and, once it is, each save of the page it shows.
import { Script } from 'vm';
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { plural } from '../kit/words';
import { chatFromTab } from '../worlds/tasks-chat';

/** For proving the check fails: the stand-in's wrong ways, by name (empty: it does it right). 'one-shot': the whole page in one save, then its tab; 'late-tab': saved in parts, its tab posted only at the end. */
const BREAK = new Set<string>([]);

const NOTES = [
  'Tide zones: splash (only spray), high (wet twice a day), middle (wet and dry about equally), low (dry only at the lowest tides).',
  'Ochre sea star: the keystone predator of the middle zone; take it away and mussels crowd out almost everything else.',
  'Mussels close their shells at low tide to keep water in; barnacles seal their plates the same way.',
  'Aggregating anemones clone themselves into carpets and fight neighbouring clones with stinging tips along the border.',
  'Hermit crabs trade up to larger empty snail shells as they grow; a shortage of shells limits how many there are.',
  'Prof. Varga\'s rule for the quiz: "zone first, then who eats whom". Quiz on Friday, 15 questions, 30 minutes.',
];

const built = world(async (d: Doors) => {
  const { taskId } = await d.post('/api/tasks/add', { task: 'Study for the MBIO 214 tide pool quiz', listType: 'have-to-do', dueDate: d.today(4) });
  await d.post('/api/tasks/workspace', { taskId, action: 'block', block: { kind: 'doc', id: 'notes', label: 'My notes', body: NOTES.map((n) => `- ${n}`).join('\n') } });
  return { taskId: taskId as string, saves: [] as Save[] };
});
/** A save of the page he saw: seconds after he asked, its size in bytes, its time on disk. */
type Save = { at: number; size: number; mtime: number };
type W = Awaited<ReturnType<typeof built>> & { tabAt?: number; block?: string; ended?: number };

const ASK = 'Make me a practice quiz page from my notes: 12 questions, scoring me as I go, with an explanation after each answer.';

/** What he sees of the page now: whether its tab is there and, if so, the page's size and when it was last saved. */
async function look(d: Doors, w: W, since: number) {
  const at = Math.round((Date.now() - since) / 1000);
  try {
    const blocks = ((await d.get(`/api/tasks/workspace?id=${w.taskId}`)).data.work?.blocks ?? []) as { kind?: string; id?: string; path?: string }[];
    const page = blocks.find((b) => b.kind === 'file' && /\.html?$/i.test(b.path ?? ''));
    if (!page?.id) return;
    w.block ??= page.id;
    w.tabAt ??= at;
    const { size, mtime } = (await d.get(`/api/tasks/files?id=${w.taskId}&block=${w.block}`)).data as Save;
    const last = w.saves.at(-1);
    if (!last || last.mtime !== mtime || last.size !== size) w.saves.push({ at, size, mtime });
  } catch {
    // a save caught half way, or the workspace busy: he looks again in a second
  }
}

/** The page's inline scripts that would not even start in his browser: the first one's error, or ''. */
function scriptError(html: string): string {
  for (const [, attrs, code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc=|\btype=["']?(?!text\/javascript|application\/javascript)/i.test(attrs)) continue;
    try {
      new Script(code);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }
  return '';
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

export default {
  name: 'page-built-live',
  world: built,
  act: {
    async journal(d, w) {
      const since = Date.now();
      await chatFromTab(d, w.taskId, ASK, { kind: 'work', label: 'Work' }, () => look(d, w, since));
      await look(d, w, since);
      w.ended = Math.round((Date.now() - since) / 1000);
    },
  },
  results: {
    async 'tasks.page-built-live'(d, w) {
      expect(w.block, 'You asked the chat for a quiz page, and no page tab ever opened in the task.');
      const page = await d.asBrowser(`/api/tasks/files?id=${w.taskId}&block=${w.block}&raw=1&theme=light`, { dest: 'iframe' });
      expect(page.status === 200 && page.headers['content-type']?.startsWith('text/html'), `The quiz page's tab does not open (it answered ${page.status}).`);
      const broken = scriptError(page.body);
      expect(!broken, `The quiz page's tab opens, but its script does not run: ${broken}.`);
      const saves = w.saves;
      const story = `its tab opened ${w.tabAt} s after you asked; the page was ${saves.map((s) => `${kb(s.size)} at ${s.at} s`).join(', ')}; the chat ended at ${w.ended} s`;
      expect(saves.length >= 3, `The quiz page did not grow in front of you: you saw ${plural(saves.length, 'version')} of it after its tab opened (${story}).`);
      // The biggest part he saw arrive at once: what the tab first showed, or what one save added. Built in steps, the
      // first save was about 58% of the page in two real runs (Dec 13 2026); one write of the whole page is 90-100%.
      const final = saves.at(-1)!.size;
      const biggest = Math.max(saves[0].size, ...saves.slice(1).map((s, i) => s.size - saves[i].size));
      expect(biggest < final * 0.75, `The quiz page appeared nearly all at once: ${Math.round((biggest / final) * 100)}% of it arrived in one go (${story}).`);
    },
  },
  async standIn(d, w) {
    const file = 'mbio-214/tide-pool-quiz.html';
    const quiz = (count: number) => '<!doctype html><title>Tide pool quiz</title><h1>Tide pool quiz</h1><p>Score: <b id="score">0</b> / 12</p>' +
      Array.from({ length: count }, (_, i) => `<section><h2>Question ${i + 1}</h2><p>${NOTES[i % NOTES.length]}</p>` +
        `<button onclick="score.textContent = ++right">True</button> <button>False</button><p hidden>Why: ${NOTES[(i + 1) % NOTES.length]}</p></section>`).join('\n') +
      (count < 12 ? `<p>Questions ${count + 1} to 12 are on their way.</p>` : '') + '<script>let right = 0;</script>';
    const tab = () => d.post('/api/tasks/workspace', { taskId: w.taskId, action: 'block', block: { kind: 'file', id: 'quiz', path: file, label: 'Tide pool quiz' } });
    const wait = () => new Promise((resolve) => setTimeout(resolve, 2500));
    if (BREAK.has('one-shot')) {
      await wait();
      await d.agentFile(file, quiz(12));
      await tab();
    } else {
      for (const count of [3, 6, 9, 12]) {
        if (count > 3) await wait();
        await d.agentFile(file, quiz(count));
        if (count === 3 && !BREAK.has('late-tab')) await tab();
      }
      if (BREAK.has('late-tab')) await tab();
    }
    return 'Your quiz is open in the Tide pool quiz tab: 12 questions, scored as you go, with the why after each answer.';
  },
} satisfies AgentScenario<W>;

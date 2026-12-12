import { expect, type AppCheck, type Doors } from '../kit/checks';
import { examTask, fillsIn } from '../worlds/tasks';

const ANSWER = { answers: { q1: 'The gradient shrinks through every sigmoid layer, so the early layers barely learn.' } };

/** He opens the task: the page's tab, as his browser loads it into its frame. */
async function opens(d: Doors, taskId: string, block: string) {
  const meta = (await d.get(`/api/tasks/files?id=${taskId}&block=${block}`)).data as { kind: string; mtime: number };
  const page = await d.asBrowser(`/api/tasks/files?id=${taskId}&block=${block}&raw=1&v=${meta.mtime}&theme=light`, { dest: 'iframe' });
  return { meta, page };
}

/** He reloads: the tab reads what he filled in, as the page is handed it. */
const reloads = async (d: Doors, taskId: string, block: string) => JSON.parse((await d.asBrowser(`/api/tasks/files/state?id=${taskId}&block=${block}`)).body)?.data?.value;

export default {
  result: 'tasks.page-tab',
  ways: {
    async 'a chat makes a practice exam, he answers a question and reloads'(d) {
      const { taskId, block } = await examTask(d);
      const { meta, page } = await opens(d, taskId, block);
      expect(meta.kind === 'page', `The page the chat made opens as a ${meta.kind} tab, not as a page to use.`);
      expect(page.status === 200 && page.headers['content-type']?.startsWith('text/html') && page.body.includes('<h1>Practice midterm</h1>') && page.body.includes('window,"journal"'),
        `The page's tab does not run the page (it answered ${page.status} ${page.headers['content-type'] ?? ''}).`);
      const saved = await fillsIn(d, taskId, block, ANSWER);
      expect(saved.status === 200, `What he filled in was not saved (${saved.status}: ${saved.body.slice(0, 120)}).`);
      expect(JSON.stringify(await reloads(d, taskId, block)) === JSON.stringify(ANSWER), 'What he filled in on the page is gone after a reload.');
    },
    async 'the chat rewrites the page after he answered'(d) {
      const { taskId, block } = await examTask(d);
      await fillsIn(d, taskId, block, ANSWER);
      await d.agentFile('ml-midterm/practice.html', '<h1>Practice midterm, with question 2</h1><textarea id="q2"></textarea>');
      const { page } = await opens(d, taskId, block);
      expect(page.body.includes('with question 2'), 'The tab still runs the old page after the chat rewrote it.');
      expect(JSON.stringify(await reloads(d, taskId, block)) === JSON.stringify(ANSWER), 'What he filled in is gone after the chat rewrote the page.');
    },
  },
} satisfies AppCheck;

import { expect, type AppCheck } from '../kit/checks';
import { examTask, fillsIn } from '../worlds/tasks';

// What a browser can be held to from here: the rules the page is handed with (its policy and sandbox), that it does
// not run as a window of its own, and that the Journal refuses whatever reaches it from the page's opaque origin.
// That a browser keeps to those rules, and the frame the tab puts the page in, are checked in a real browser by
// scripts/task-page.test.ts.

export default {
  result: 'tasks.page-fenced',
  ways: {
    async 'the page in his tab may run its scripts and nothing more'(d) {
      const { taskId, block } = await examTask(d);
      const page = await d.asBrowser(`/api/tasks/files?id=${taskId}&block=${block}&raw=1&theme=dark`, { dest: 'iframe' });
      const rules = (page.headers['content-security-policy'] ?? '').split(';').map((rule) => rule.trim());
      expect(rules.includes('sandbox allow-scripts allow-forms'), `The page is not sandboxed to scripts alone (sandbox: ${rules.find((r) => r.startsWith('sandbox')) ?? 'none'}), so it runs as the Journal.`);
      for (const [rule, what] of [["connect-src 'none'", 'send requests'], ["default-src 'none'", 'load from anywhere'], ["form-action 'none'", 'post a form'], ["frame-src 'none'", 'open frames'], ["base-uri 'none'", 'move its base address']]) {
        expect(rules.includes(rule!), `The page may ${what}: its policy has no ${rule}.`);
      }
      expect(!/allow-same-origin|allow-popups|allow-top-navigation/.test(page.headers['content-security-policy'] ?? ''), 'The page may act as the Journal, open windows or move the whole tab.');
      expect(rules.find((r) => r.startsWith('img-src')) === 'img-src data: blob:', 'The page may load images from an address, which carries what he typed out.');
    },
    async 'the page opened as an address of its own does not run'(d) {
      const { taskId, block } = await examTask(d);
      const alone = await d.asBrowser(`/api/tasks/files?id=${taskId}&block=${block}&raw=1`, { dest: 'document' });
      expect(/^attachment/.test(alone.headers['content-disposition'] ?? '') && !/text\/html/.test(alone.headers['content-type'] ?? ''), 'Opened as an address of its own, the page runs in a whole window, which it could leave for any site.');
      expect(/^sandbox;/.test(alone.headers['content-security-policy'] ?? ''), 'Opened on its own, the file is not held to run nothing.');
    },
    async 'what the page asks of the Journal is refused'(d) {
      const { taskId, block } = await examTask(d);
      await fillsIn(d, taskId, block, { answers: { q1: 'mine' } });
      const tries = [
        ['read his workspace', await d.asBrowser(`/api/tasks/workspace?id=${taskId}`, { from: 'page' })],
        ['change his Work tab', await d.asBrowser('/api/tasks/workspace', { method: 'POST', from: 'page', body: { taskId, action: 'block', block: { kind: 'doc', id: 'x', body: 'written by the page' } } })],
        ['read his answers', await d.asBrowser(`/api/tasks/files/state?id=${taskId}&block=${block}`, { from: 'page' })],
        ['overwrite his answers', await d.asBrowser(`/api/tasks/files/state?id=${taskId}&block=${block}`, { method: 'PUT', from: 'page', body: { value: null } })],
        ['read the file behind it', await d.asBrowser(`/api/tasks/files?id=${taskId}&block=${block}&raw=1&dl=1`, { from: 'page' })],
      ] as const;
      for (const [what, seen] of tries) expect(seen.status === 403, `A page in a tab can ${what} (the Journal answered ${seen.status}).`);
      const kept = (await d.get(`/api/tasks/workspace?id=${taskId}`)).data;
      expect(!kept.work.blocks.some((b: { id: string }) => b.id === 'x') && JSON.stringify(kept.pages[0]?.state) === '{"answers":{"q1":"mine"}}', 'What the page asked for changed his workspace.');
    },
  },
} satisfies AppCheck;

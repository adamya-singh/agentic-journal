import { expect, type AppCheck, type Doors, type Screen } from '../kit/checks';

// A real-agent test runs a real model, which is not steady: one failed run among passing ones is often chance. On the
// Status page's Results such a result reads "Failed once", in its own group with what went wrong and when, and is
// counted on its own; it reads "Broken in test" only when its last two runs failed. An App check has no model, so one
// failure of it is broken at once. The runs are saved as the runners save them; the page is read as he sees it.

const HOUR = 60 * 60_000;
const AGENT = 'tasks.worker-step';
const APP = 'home.done';
const WHY = 'No step was recorded on the task.';

/** The text of the Results group under `heading` ("Broken in test", "Failed once"), or '' when the page has none. */
const group = (s: Screen, heading: string): Promise<string> =>
  s.page.evaluate((title) => {
    const h3 = [...document.querySelectorAll('#results h3')].find((h) => h.textContent?.trim() === title);
    return (h3?.parentElement as HTMLElement | undefined)?.innerText ?? '';
  }, heading);

/** The counts line at the top of Results. */
const countsLine = (s: Screen) => s.text('#results > div:first-child p');

/** The Status page as he opens it, at its Results. */
async function results(d: Doors, theme: 'light' | 'dark' = 'light'): Promise<Screen> {
  const s = await d.screen('/uptime', { theme });
  await s.see('css=#results h2');
  await s.see(/work in test|broken in test|failed once/);
  return s;
}

const sentenceOf = async (d: Doors, id: string): Promise<string> => {
  const rows = ((await d.get('/api/results')).data.areas as { results: { id: string; sentence: string }[] }[]).flatMap((a) => a.results);
  return rows.find((row) => row.id === id)!.sentence;
};

const agentRun = (result: string, outcome: 'works' | 'broken', at: string) => ({
  kind: 'agent' as const, result, outcome, at, commit: 'aaa1111', model: 'test-model', seconds: 60, tokens: 9_000, scenario: 'worker',
  ...(outcome === 'broken' ? { detail: WHY } : {}),
});

/** "Dec 12, 7:17 AM", as the page writes a time of this year. */
const shown = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default {
  result: 'system.results-failed-once',
  ways: {
    async 'an agent test passes, then fails once: "Failed once"; it fails again: broken'(d) {
      const now = d.now().getTime();
      const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR).toISOString();
      const sentence = await sentenceOf(d, AGENT);
      await d.testRunSaved(agentRun(AGENT, 'works', at(26)));
      await d.testRunSaved(agentRun(AGENT, 'broken', at(2)));

      let s = await results(d);
      const once = await group(s, 'Failed once');
      expect(once.includes(sentence), `An agent test that passed and then failed once is not under "Failed once" on the Status page (it shows: ${once || 'no such group'}).`);
      expect(once.includes(WHY), 'A result that failed once does not say what went wrong.');
      expect(once.includes(shown(at(2))), `A result that failed once does not say when it failed (${shown(at(2))}): ${once}`);
      expect(!(await group(s, 'Broken in test')).includes(sentence), 'An agent test that failed only once reads broken in test.');
      const pale = (await s.faint(3, '#results')).filter((f) => /failed once/i.test(f.text));
      expect(!pale.length, `In the light theme "failed once" is too faint to read: ${pale.map((f) => `“${f.text}” ${f.ratio}:1`).join(', ')}.`);
      const counts = await countsLine(s);
      expect(/\b1 failed once\b/.test(counts) && !/broken in test/.test(counts), `The Results counts do not count the failed-once result on its own: "${counts}".`);

      await d.testRunSaved(agentRun(AGENT, 'broken', at(1)));
      s = await results(d);
      const broken = await group(s, 'Broken in test');
      expect(broken.includes(sentence) && broken.includes(WHY), 'An agent test that failed twice in a row is not under "Broken in test".');
      expect(!(await group(s, 'Failed once')).includes(sentence), 'An agent test that failed twice in a row still reads "failed once".');
      expect(/\b1 broken in test\b/.test(await countsLine(s)), 'An agent test that failed twice in a row is not counted as broken in test.');
    },
    async 'an agent test fails its first run: "Failed once", readable in the dark theme'(d) {
      const sentence = await sentenceOf(d, AGENT);
      await d.testRunSaved(agentRun(AGENT, 'broken', new Date(d.now().getTime() - HOUR).toISOString()));
      const s = await results(d, 'dark');
      const once = await group(s, 'Failed once');
      expect(once.includes(sentence) && once.includes(WHY), `An agent test whose first run failed is not under "Failed once" (it shows: ${once || 'no such group'}).`);
      expect(!(await group(s, 'Broken in test')).includes(sentence), 'An agent test whose only run failed reads broken in test.');
      const faint = await s.faint(3, '#results');
      const words = faint.filter((f) => /failed once|Failed|Broken if/i.test(f.text) || f.text.includes(WHY));
      expect(!words.length, `In the dark theme "failed once" is too faint to read: ${words.map((f) => `“${f.text}” ${f.ratio}:1`).join(', ')}.`);
    },
    async 'an app check that fails once is broken at once'(d) {
      const sentence = await sentenceOf(d, APP);
      await d.testRunSaved({ kind: 'app', result: APP, outcome: 'works', commit: 'aaa1111', at: new Date(d.now().getTime() - 2 * HOUR).toISOString() });
      await d.testRunSaved({ kind: 'app', result: APP, outcome: 'broken', detail: 'The task you marked done is still on Sunrise.', commit: 'bbb2222' });
      const s = await results(d);
      expect((await group(s, 'Broken in test')).includes(sentence), 'An app check that failed once is not under "Broken in test".');
      expect(!(await group(s, 'Failed once')).includes(sentence), 'An app check that failed once reads "failed once", as if it were not steady.');
    },
  },
} satisfies AppCheck;

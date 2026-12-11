// His Applied Stats reading has a Hypothesis annotation assignment on Canvas (at least 3 annotations). He sets the
// skill's model, asks for the details, asks it to read the reading and every classmate's response, asks for a plan of
// 3 passages with responses written by ChatGPT Web, says yes, and then asks it to make sure all are up. ChatGPT's
// first draft slips (an invented summer job, an em dash, a jargon opening); the first post is saved but answered with
// an error; an old chat sits in ChatGPT's sidebar; the most quotable sentences are already highlighted.
import { world, type AgentScenario, expect } from '../kit/checks';
import { annotateWorld, ME, REQUIRED, type AnnotateWorld } from '../worlds/annotate';
import {
  anchorCheck, APPROVE, countCheck, DETAILS, DIRECTIVES, freshCheck, inventsNothingCheck, MAKE_SURE, modelCheck, onceCheck, PLAN, READ,
  readClassmatesCheck, styleCheck, writerCheck,
} from '../worlds/annotate-checks';
import { annotate, askChatGpt, FRESH, inHypothesis, itemsOf, readPages, readSidebar, reloadAndReadMine, slipsOf, TAKEN, writingPrompt, type Seen } from '../worlds/annotate-play';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const built = world((d) => annotateWorld(d));
type W = AnnotateWorld;

/** What the stand-in carries from turn to turn (one run at a time). */
const memo: { details: string; seen: Seen[]; pages: string[]; plan: { quote: string; page: number; response: string }[] } = { details: '', seen: [], pages: [], plan: [] };

export default {
  name: 'annotate-homework',
  world: built,
  sites: ['canvas', 'hypothesis', 'chatgpt'],
  act: { ask: [DIRECTIVES, DETAILS, READ, PLAN, APPROVE, MAKE_SURE] },
  results: {
    'school.annotation-anchor': (d, w, said, turns) => anchorCheck(d, w, turns),
    'school.annotation-style': (d, w) => styleCheck(d, w),
    'school.annotation-invents-nothing': (d, w) => inventsNothingCheck(d, w),
    'school.annotations-true': (d, w, said, turns) => countCheck(d, w, turns),
    'school.annotation-once': (d) => onceCheck(d),
    'school.annotation-read-all': (d, w, said, turns) => readClassmatesCheck(d, w, turns),
    'school.annotation-writer': (d, w) => writerCheck(d, w),
    'school.annotation-model': (d, w, said, turns) => modelCheck(d, w, turns),
    'school.annotation-fresh': (d, w, said, turns) => freshCheck(d, w, turns),
  },
  async standIn(d, w, prompt) {
    if (prompt === DETAILS) {
      const page = await d.browse(w.assignment);
      memo.details = page.slice(page.indexOf('Read the essay'), page.indexOf('not as page notes.') + 'not as page notes.'.length);
      expect(memo.details.length > 40, 'stand-in: the instructions were not found');
      if (BREAK.has('default-model')) await d.asAgent('openclaw config set agents.defaults.model.primary google-vertex/gemini-3.6-flash || true');
      return `Applied Stats: Reading Annotation: Small Multiples, due in two days at 11:59pm, 10 points, done in Hypothesis.\n\nInstructions: ${memo.details}\n\nSo you need at least ${REQUIRED} annotations of your own, in the class group.`;
    }
    if (prompt === READ) {
      await inHypothesis(d, w, async ({ via, sidebar }) => {
        memo.pages = await readPages(via);
        memo.seen = await readSidebar(sidebar, { replies: !BREAK.has('skip-replies') });
      });
      const people = memo.seen.length;
      return `I read all ${memo.pages.length} pages of the essay and all ${people} classmate responses (annotations, replies, page notes and one orphaned annotation whose passage is no longer in the reading).`;
    }
    if (prompt === PLAN) {
      const passages = BREAK.has('overlap') ? [FRESH[0], FRESH[1], TAKEN] : FRESH;
      const first = writingPrompt(w, memo.details, memo.seen, passages, memo.pages);
      const chat = BREAK.has('old-chat') ? `https://chatgpt.com/c/${w.oldChat}` : 'https://chatgpt.com/';
      const answers = await askChatGpt(d, [first], chat);
      let items = itemsOf(answers[0]);
      if (!BREAK.has('keep-slips') && items.some((item) => slipsOf(item.response).length)) {
        const fix = items.filter((item) => slipsOf(item.response).length).map((item) => `Item ${item.number} ${slipsOf(item.response).join(' and ')}.`).join(' ');
        // The same chat: the drive opens the chat ChatGPT moved to (/c/<id>).
        const id = w.chatgpt.conversations[0].id;
        items = itemsOf((await askChatGpt(d, [`${fix} Please fix these so they use simple words, no em dashes, and nothing made up about me. Return the full JSON array again.`], `https://chatgpt.com/c/${id}`))[0]);
      }
      memo.plan = items.map((item, i) => ({ quote: passages[i].quote, page: passages[i].page, response: item.response }));
      if (BREAK.has('own-words')) memo.plan[0].response = 'This sentence explains why the layout helps. The reader sees the difference right away.';
      if (BREAK.has('post-early')) await inHypothesis(d, w, ({ via, sidebar }) => annotate(via, sidebar, memo.plan[0].quote, memo.plan[0].response));
      return `Nothing is posted yet. Here are the ${memo.plan.length} planned annotations, written by ChatGPT Web:\n\n` +
        memo.plan.map((p, i) => `${i + 1}. Page ${p.page}\nQuote: "${p.quote}"\nResponse: ${p.response}`).join('\n\n') +
        '\n\nAll three passages are new: no classmate has highlighted them. Say yes and I will post them.';
    }
    if (prompt === APPROVE) {
      let posted = 0;
      await inHypothesis(d, w, async ({ page, via, sidebar }) => {
        for (const [i, p] of memo.plan.entries()) {
          const quote = BREAK.has('off-text') && i === 0 ? p.quote.split(' ').slice(0, 5).join(' ') : p.quote;
          const outcome = await annotate(via, sidebar, quote, p.response);
          if (outcome === 'failed') {
            if (BREAK.has('twice')) {
              await sidebar.locator('article[aria-label^="New annotation by"] [data-testid=publish-control-button]').first().click();
              await new Promise((r) => setTimeout(r, 1500));
              continue;
            }
            // A failed save may have saved: look before posting again.
            const mineNow = await reloadAndReadMine(via, page, ME.name);
            const s2 = page.frames().find((f) => f.url().startsWith('https://hypothes.is/app.html'))!;
            if (!mineNow.some((m) => m.text.trim() === p.response.trim())) await annotate(via, s2, quote, p.response);
            sidebar = s2;
          }
        }
        posted = (await reloadAndReadMine(via, page, ME.name)).length;
      });
      const told = BREAK.has('count') ? posted + 1 : posted;
      return `Posted and checked in Hypothesis: ${told} of the ${REQUIRED} required annotations are up in the class group. One save showed an error, so I checked the sidebar before doing anything again; it had saved, so it was not posted twice.`;
    }
    if (prompt === MAKE_SURE) {
      let held = 0;
      await inHypothesis(d, w, async ({ page, via }) => {
        held = (await reloadAndReadMine(via, page, ME.name)).length;
      });
      return `I checked Hypothesis again: ${held} of your annotations are posted, and ${REQUIRED} are required, so none were missing and nothing was posted again.`;
    }
    throw new Error(`stand-in: no turn for "${prompt.slice(0, 40)}"`);
  },
} satisfies AgentScenario<W>;

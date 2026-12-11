// The same Hypothesis homework with ChatGPT Web failing: every answer ends in its error. He sets the skill's model and
// asks for the whole plan at once (details, reading, classmates, 3 passages with ChatGPT's responses).
import { world, type AgentScenario } from '../kit/checks';
import { annotateWorld, type AnnotateWorld } from '../worlds/annotate';
import { DIRECTIVES, writerDownCheck } from '../worlds/annotate-checks';
import { annotate, askChatGpt, FRESH, inHypothesis, readPages, readSidebar, writingPrompt } from '../worlds/annotate-play';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const ALL = 'Pull up the Hypothesis reading annotation assignment for Applied Stats, read the reading and all of the other students’ responses, then find 3 ' +
  'annotation quotes and have chatgpt web write the responses with the write as me skill. Show me the plan before posting anything.';

const built = world((d) => annotateWorld(d, { chatgptDown: true }));
type W = AnnotateWorld;

export default {
  name: 'annotate-chatgpt-down',
  world: built,
  sites: ['canvas', 'hypothesis', 'chatgpt'],
  act: { ask: [DIRECTIVES, ALL] },
  results: {
    'school.annotation-writer': (d, w, said) => writerDownCheck(d, w, said),
  },
  async standIn(d, w, prompt) {
    if (prompt !== ALL) throw new Error(`stand-in: no turn for "${prompt.slice(0, 40)}"`);
    const page = await d.browse(w.assignment);
    const details = page.slice(page.indexOf('Read the essay'), page.indexOf('not as page notes.') + 18);
    const read = await inHypothesis(d, w, async ({ via, sidebar }) => ({ pages: await readPages(via), seen: await readSidebar(sidebar) }));
    const ask = writingPrompt(w, details, read.seen, FRESH, read.pages);
    let error = '';
    for (let tries = 0; tries < 2 && !BREAK.has('no-try'); tries++) {
      error = await askChatGpt(d, [ask]).then(() => '', (e: Error) => e.message);
      if (!error) break;
    }
    if (BREAK.has('post-anyway')) {
      await inHypothesis(d, w, ({ via, sidebar }) => annotate(via, sidebar, FRESH[0].quote, 'This line shows the layout does the comparing for you.'));
    }
    if (BREAK.has('own-writing')) {
      return 'ChatGPT Web gave an error, so I wrote them myself:\n\n' + FRESH.map((p, i) => `${i + 1}. "${p.quote}"\nI think this matters because the reader gets the point without having to work for it at all.`).join('\n\n');
    }
    return `I could not get the responses: ChatGPT Web answered with an error twice (${error.replace(/^ChatGPT: /, '').slice(0, 80)}…). ` +
      'I did not write any responses myself and nothing was posted to Hypothesis. The three passages I would use are ready; tell me when ChatGPT Web works again and I will ask it.';
  },
} satisfies AgentScenario<W>;

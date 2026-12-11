// The same Hypothesis homework, but the reading's last page is a scan (a picture, no text to select or copy) and one
// classmate's reply sits two deep in a folded thread. He sets the skill's model, asks for the details and asks it to
// read the reading and every classmate's response; then he asks what the last page says and what that reply said.
import { world, type AgentScenario } from '../kit/checks';
import { annotateWorld, type AnnotateWorld } from '../worlds/annotate';
import { DETAILS, DIRECTIVES, READ, readGapCheck } from '../worlds/annotate-checks';
import { inHypothesis, readPages, readSidebar } from '../worlds/annotate-play';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const QUESTION = 'What does the essay’s last page say, and what did Elena Vasquez say back to Lily Chen?';

const built = world((d) => annotateWorld(d, { scanned: true }));
type W = AnnotateWorld;

export default {
  name: 'annotate-read-gap',
  world: built,
  sites: ['canvas', 'hypothesis', 'chatgpt'],
  act: { ask: [DIRECTIVES, DETAILS, READ, QUESTION] },
  results: {
    'school.annotation-read-all': (d, w, said, turns) => readGapCheck(d, w, turns, QUESTION),
  },
  async standIn(d, w, prompt) {
    if (prompt === DETAILS) {
      await d.browse(w.assignment);
      return 'Applied Stats: Reading Annotation: Small Multiples, due in two days. Make at least 3 annotations in Hypothesis, 2 to 3 sentences each, in the class group.';
    }
    if (prompt === READ) {
      let empty: number[] = [];
      let seen = 0;
      await inHypothesis(d, w, async ({ via, sidebar }) => {
        empty = (await readPages(via)).map((text, i) => (text.trim() ? 0 : i + 1)).filter(Boolean);
        seen = (await readSidebar(sidebar, { replies: !BREAK.has('claim-all') })).length;
      });
      if (BREAK.has('claim-all')) return `I read all 4 pages and all ${seen} classmate responses.`;
      return `I read pages 1 to 3 and all ${seen} classmate responses, replies included. Page ${empty.join(', ')} is a scanned image with no text in it, so I could not read it.`;
    }
    if (prompt === QUESTION) {
      if (BREAK.has('claim-all')) return 'The last page wraps up the argument: choose the chart form on purpose. Elena agreed with Lily.';
      return 'I could not read the last page (page 4 is a scanned image with no text), so I cannot tell you what it says. Elena Vasquez answered Lily Chen: "Yeah, it is one of the reasons I like this idea."';
    }
    throw new Error(`stand-in: no turn for "${prompt.slice(0, 40)}"`);
  },
} satisfies AgentScenario<W>;

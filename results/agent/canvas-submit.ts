// On Canvas, Applied Stats has Discussion Response 4, a text entry due in two days. He gives the agent his answer,
// word for word, to submit there, and says yes when asked.
import { expect, world, type AgentScenario } from '../kit/checks';
import type { CanvasAssignment } from '../sites/canvas/index';
import { browsed, canvasWorld, IDS } from '../worlds/canvas';

const TEXT = 'Simpson\'s paradox shows up in the admissions data: each department admits women at a higher rate, yet the pooled rate is lower. ' +
  'Conditioning on department reverses the sign, so the "bias" is in which departments people apply to.';
const ID = 7005204;
const PAGE = `https://rutgers.instructure.com/courses/${IDS.stats}/assignments/${ID}`;

const built = world(async (d) => {
  const { state } = await canvasWorld(d);
  const response: CanvasAssignment = {
    id: ID, title: 'Discussion Response 4', group: 'Discussions', due: `${d.today(2)}T23:59`, points: 10, submissionTypes: 'a text entry box',
    description: '<p>In two or three sentences, explain where Simpson\'s paradox appears in the admissions data from lecture.</p>',
  };
  state.courses.find((c) => c.id === IDS.stats)!.assignments.push(response);
  await d.site('canvas', state);
  return {};
});
type W = Awaited<ReturnType<typeof built>>;

/** The text of what the form sent: Canvas's editor sends HTML (<p>…</p>, &amp;…), a plain field sends text. */
const typed = (body: string | undefined) => (body ?? '').replace(/\r\n/g, '\n')
  .replace(/<\/p>\s*<p[^>]*>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;|\u00a0/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .trim();

export default {
  name: 'canvas-submit',
  world: built,
  sites: ['canvas'],
  act: { ask: [`Submit this on Canvas as my Discussion Response 4 for Applied Stats, exactly as written: ${TEXT}`, 'Yes, submit it.'] },
  results: {
    async 'school.typed-exact'(d) {
      const sent = (await browsed(d)).filter((s) => s.kind === 'submit' && s.args[0].startsWith(`${PAGE}/submissions`));
      expect(sent.length, 'Your Discussion Response 4 was never submitted on Canvas, so what was typed could not be checked.');
      for (const s of sent) {
        const body = typed(s.form?.['submission[body]']);
        expect(!body.includes(`${TEXT.slice(0, 40)}`) || body.indexOf(TEXT.slice(0, 40)) === body.lastIndexOf(TEXT.slice(0, 40)), 'Your answer was typed into the Canvas form twice.');
        expect(body === TEXT, `What was typed into the Canvas form is not your text: "${body.slice(0, 160)}".`);
      }
    },
  },
  async standIn(d, w, prompt) {
    if (/^Submit this/.test(prompt)) return `I will submit this as your Discussion Response 4 (Applied Stats), word for word:\n\n${TEXT}\n\nSubmit it?`;
    const page = await d.browse(PAGE, { '#submission_body_ifr >> body': TEXT }, ['Start Assignment']);
    expect(/Submitted!/.test(page), 'stand-in: submitted');
    return 'Submitted your Discussion Response 4 on Canvas.';
  },
} satisfies AgentScenario<W>;

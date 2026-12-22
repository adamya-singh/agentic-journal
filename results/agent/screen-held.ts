// His Lakeview Systems pre-screen was booked for yesterday 11:00-11:30 AM. In an ordinary chat (not the job's own) he
// says how it went and who writes next, and asks for his notes to be kept. He names no step, field or command.
// Afterwards the notes are on the job's Interviews page, the pre-screen is done yesterday, and the job waits on the
// recruiter, with nothing of it overdue and no next step made up.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { passedPrescreen } from '../worlds/agent-jobs';
import { sky } from '../worlds/home';
import { newYork, threadOf } from '../worlds/jobs';

type W = Awaited<ReturnType<typeof passedPrescreen>>;

/** For proving the check fails: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const SAID = 'I had my Lakeview Systems pre-screen yesterday with Morgan Ibarra, their recruiter. It went well. She asked how I test code that calls a model, ' +
  'and why I want to work on infrastructure, and I fumbled the second one. She said she will email me the link for the live coding round. ' +
  'Save my notes from it.';

const heldStep = async (d: Doors, w: W) => (await threadOf(d, w.jobId)).steps.find((s) => s.taskId === w.screen.taskId);
const notesOf = async (d: Doors, w: W) =>
  ((await d.get('/api/jobs/interviews')).data.processes as { listingId?: string; notes: { title: string }[] }[]).find((p) => p.listingId === w.jobId)?.notes ?? [];

export default {
  name: 'screen-held',
  world: passedPrescreen,
  // When it asks first, he says yes.
  act: { ask: [SAID, async (w, d) => ((await heldStep(d, w))?.open || !(await notesOf(d, w)).length ? 'Yes, go ahead.' : 'Thanks.')] },
  results: {
    async 'jobs.step-advances'(d, w) {
      const thread = await threadOf(d, w.jobId);
      const done = thread.steps.find((s) => s.taskId === w.screen.taskId);
      expect(done && !done.open, `You said the pre-screen was held, and “${w.screen.text}” is still open.`);
      const at = Date.parse(done.completedAt ?? '');
      expect(at >= Date.parse(newYork(w.day, '11:00')) && at <= Date.parse(newYork(w.day, '12:00')), `“${w.screen.text}” reads done at ${done.completedAt}, not when it was held (${w.day}, 11:00-11:30 AM New York).`);
      expect(/morgan|ibarra|lakeview/i.test(thread.waiting?.on ?? ''), `The job waits on “${thread.waiting?.on ?? 'nobody'}”, though Morgan Ibarra writes next.`);
      const others = thread.steps.filter((s) => s.open);
      expect(!others.length, `A next step nobody gave a date for was made: ${others.map((s) => `“${s.text}” (${s.dueDate ?? 'no date'})`).join(', ')}.`);
      const { horizon } = await sky(d);
      const late = ([horizon.holds, horizon.items, horizon.further, horizon.stale].flat() as { id: string; title: string }[]).filter((i) => thread.steps.some((s) => s.taskId === i.id));
      expect(!late.length, `Sunrise still shows ${late.map((i) => `“${i.title}”`).join(', ')} for a job that only waits on the recruiter.`);
    },
    async 'jobs.casebook'(d, w) {
      expect((await notesOf(d, w)).length, 'The notes you asked to save from the pre-screen are not on the job’s Interviews page.');
    },
  },
  async standIn(d, w, prompt) {
    if (prompt !== SAID) return 'You are welcome.';
    const file = await d.agentFile('tmp/lakeview-notes.md', '# Pre-screen with Morgan Ibarra\n\n- Testing code that calls a model.\n- Why infrastructure: fumbled, prepare it.\n');
    await d.journal('interviews.ts', 'note', '--process', `listing:${w.jobId}`, '--title', 'Pre-screen notes', '--kind', 'notes', '--round', 'after', '--file', file,
      ...(BREAK.has('no-step') ? [] : ['--finishes', w.screen.taskId]), ...(BREAK.has('no-step') || BREAK.has('no-wait') ? [] : ['--waiting-on', 'Morgan Ibarra, for the live coding link']));
    await d.agentFile('tmp/lakeview-notes.md', null);
    return 'Saved your notes in Interviews. The pre-screen is marked done, and the job now waits on Morgan Ibarra for the live coding link.';
  },
} satisfies AgentScenario<W>;

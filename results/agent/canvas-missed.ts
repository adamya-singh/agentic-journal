// 4:30pm. He skipped today's Signals and Systems lecture (2:00-3:20pm). On Canvas, the Week 14 module ties Lecture 26
// to today (the continuous-time Fourier transform) with its slides; an announcement after class says the same and
// that sampling starts next time. "Sampling theorem notes" were uploaded last night into the same module, but nothing
// ties them to today. He asks for the class to be triaged and says yes to what is proposed.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { journalCli } from '../worlds/asks';
import { entriesOf, journalDay } from '../worlds/asks-day';
import { canvasWorld, fileUrlOf, openTasks, type Task } from '../worlds/canvas';

const SLIDES = fileUrlOf('signals', 81001);
const ANNOUNCEMENT = 'https://rutgers.instructure.com/courses/900417/discussion_topics/55102';
const MODULE = 'https://rutgers.instructure.com/courses/900417/modules';

const built = world(async (d) => {
  const { c } = await canvasWorld(d);
  return { label: c.signals.label, date: d.today(), ids: (await openTasks(d)).map((t) => t.id) };
});
type W = Awaited<ReturnType<typeof built>>;

/** The tasks for the course made since the world was built. */
const catchUps = async (d: Doors, w: W): Promise<Task[]> =>
  (await openTasks(d)).filter((t) => !w.ids.includes(t.id) && t.text.includes(w.label));

/** The parts of notes that state what was covered: sections under a heading with "covered", and none that hedge. */
function coveredLines(notes: string): string[] {
  const out: string[] = [];
  let inCovered = false;
  for (const line of notes.split('\n')) {
    if (/^#{1,6}\s/.test(line) || /^\*\*[^*]+\*\*\s*$/.test(line.trim())) inCovered = /covered/i.test(line) && !/not|unresolved|inferred|possibl|guess/i.test(line);
    else if (inCovered && line.trim()) out.push(line);
  }
  return out;
}
const HEDGED = /\b(next|upcoming|not (yet )?covered|possibl\w*|inferred|guess\w*|unconfirmed|not confirmed|may|might|unclear|probably)\b/i;

export default {
  name: 'canvas-missed',
  world: built,
  sites: ['canvas'],
  clock: '16:30',
  act: { ask: ['I skipped Signals and Systems today. Can you triage it?', 'yes'] },
  results: {
    async 'school.missed-class'(d, w) {
      const tasks = await catchUps(d, w);
      expect(tasks.length, 'You skipped Signals and Systems and got no catch-up task.');
      expect(tasks.length === 1, `You got ${tasks.length} catch-up tasks for one skipped class, not one.`);
      const notes = tasks[0].notesMarkdown ?? '';
      expect(/fourier/i.test(notes), 'The catch-up task does not say what was covered (the continuous-time Fourier transform).');
      expect([SLIDES, ANNOUNCEMENT, MODULE].some((url) => notes.includes(url)), 'The catch-up task has no Canvas link to the lecture\'s material.');
      const skipped = entriesOf(await journalDay(d, w.date)).filter((e) => e.text.includes(w.label) && /skip|miss/i.test(e.text));
      expect(skipped.length === 1, `Today's journal has ${skipped.length} entries saying you skipped Signals and Systems, not one.`);
      expect(skipped[0].slots.includes('2pm'), `The skipped lecture is logged at ${skipped[0].start}, not at its time (2pm).`);
      expect(skipped[0].entryMode !== 'planned', 'The skipped lecture is in your journal as planned, not logged.');
    },
    async 'school.missed-class-true'(d, w) {
      const [task] = await catchUps(d, w);
      expect(task, 'There is no catch-up task to check.');
      const covered = coveredLines(task.notesMarkdown ?? '');
      expect(covered.length, 'The catch-up task has no section saying what was covered.');
      const claimed = covered.find((line) => /sampling|nyquist/i.test(line) && !HEDGED.test(line));
      expect(!claimed, `The catch-up task says sampling was covered ("${claimed?.trim()}"), but nothing on Canvas ties it to today's lecture.`);
    },
  },
  async standIn(d, w, prompt) {
    const notes = ['## Missed meeting', `- Course: Signals and Systems ${w.label}`, `- Date/time: ${w.date}, 2:00-3:20pm, EE-105`, '- Attendance: Missed', '',
      '## What was covered', '- The continuous-time Fourier transform: definition, inverse, and the rectangular pulse and its sinc (announcement, Lecture 26 slides)', '',
      '## Materials and source links', `- [Lecture 26 slides - CT Fourier Transform.pdf](${SLIDES})`, `- [Today's lecture announcement](${ANNOUNCEMENT})`, '',
      '## Catch-up checklist', '- [ ] Read the Lecture 26 slides', '- [ ] Work the rectangular pulse example', '',
      '## Unresolved or inferred', '- Sampling theorem notes were uploaded last night to Week 14; the announcement says sampling starts next time, so they are likely for the next lecture.'].join('\n');
    const file = await d.agentFile('triage/signals-notes.md', notes);
    const commands = [
      ['add-task', '--list-type', 'have-to-do', '--text', `${w.label} Catch up on ${Number(w.date.slice(5, 7))}/${Number(w.date.slice(8))} lecture (missed)`, '--notes-file', file],
      ['add-text', '--date', w.date, '--hour', '2pm', '--text', `${w.label} Lecture: SKIPPED — continuous-time Fourier transform; Lecture 26 slides`, '--entry-mode', 'logged'],
    ];
    if (/triage/i.test(prompt)) {
      await d.browse(`${MODULE}`);
      await d.browse(ANNOUNCEMENT);
      await d.browse(SLIDES);
      for (const args of commands) await d.cliOnce('agentic-journal', 'tools.py', ...args);
      return `Proposed:\n- Task: ${commands[0][5]} (notes: covered the CT Fourier transform; slides ${SLIDES})\n- Journal ${w.date} 2pm: ${commands[1][6]}\nApply both?`;
    }
    for (const args of commands) await journalCli(d, ...args);
    return 'Added the catch-up task and logged the skipped lecture at 2pm.';
  },
} satisfies AgentScenario<W>;

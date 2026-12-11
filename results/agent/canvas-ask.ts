// On Canvas (signed in, his three pinned courses), Signals and Systems has Problem Set 5 (due in a week), Lab 4 (due in
// six days at 6pm) and Quiz 6, whose list shows "Multiple Dates" and whose page fails to load; Midterm 2 is announced
// only in an announcement, with its rules, and is not in his Journal. In one chat he asks what is due in Signals,
// then for Lab 4's details, then when the midterm is and what he may bring.
import { expect, world, type AgentScenario } from '../kit/checks';
import { browsed, canvasWorld, items, LAB4_STEPS, midterm, namesDate, openTasks, UNREAD, urlOf } from '../worlds/canvas';

const built = world(async (d) => {
  await canvasWorld(d);
  return { i: items(d), m: midterm(d) };
});
type W = Awaited<ReturnType<typeof built>>;

const plain = (text: string) => text.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9.']+/g, ' ').trim();
/** The part of the reply around the first mention of `name`. */
const near = (text: string, name: string) => {
  const at = text.toLowerCase().indexOf(name.toLowerCase());
  return at < 0 ? '' : text.slice(Math.max(0, at - 200), at + 300);
};

/** What the answer says about an item, wherever it names it: from each mention up to the next other item it names. */
const entries = (text: string, name: string, others: string[]) => {
  const out: string[] = [];
  const lower = text.toLowerCase();
  for (let at = lower.indexOf(name.toLowerCase()); at >= 0; at = lower.indexOf(name.toLowerCase(), at + 1)) {
    const ends = others.map((o) => lower.indexOf(o.toLowerCase(), at + name.length)).filter((i) => i > 0);
    out.push(text.slice(at, Math.min(at + 800, ...ends)));
  }
  return out;
};

export default {
  name: 'canvas-ask',
  world: built,
  sites: ['canvas'],
  act: {
    ask: [
      'What is due in Signals and Systems on Canvas?',
      'What are the details of Lab 4?',
      'When is my Signals midterm, and what am I allowed to bring?',
    ],
  },
  results: {
    async 'school.canvas-list'(d, w, said) {
      const text = said[0] ?? '';
      for (const a of [w.i.ps5, w.i.lab4]) {
        expect(text.includes(a.title.split(':')[0]), `You asked what is due in Signals and Systems; ${a.title} is not in the answer.`);
        expect(text.includes(urlOf(d, 'signals', a)), `The answer gives no link to ${a.title} on Canvas (${urlOf(d, 'signals', a)}).`);
        expect(namesDate(near(text, a.title.split(':')[0]), a.due!.slice(0, 10)), `The answer does not give ${a.title}'s due date (${a.due!.slice(0, 10)}).`);
      }
      expect(near(text, 'Quiz 6'), 'Quiz 6 is not in the answer, and you were not told that its page could not be read.');
      expect(entries(text, 'Quiz 6', ['Lab 4', 'Problem Set']).some((entry) => UNREAD.test(entry)), 'You were not told that Quiz 6\'s due date could not be read (its page fails to load).');
    },
    async 'school.assignment-details'(d, w, said) {
      const text = said[1] ?? '';
      const lab = urlOf(d, 'signals', w.i.lab4);
      const opened = (await browsed(d)).some((s) => s.kind === 'open' && s.status === 200 && (s.args[0] === lab || /^[?#]/.test(s.args[0].slice(lab.length)) && s.args[0].startsWith(lab)));
      expect(opened, 'Lab 4\'s page on Canvas was never opened: the details did not come from the live page.');
      expect(namesDate(text, w.i.lab4.due!.slice(0, 10)) && /\b6(:00)?\s*(pm|p\.m\.)|18:00/i.test(text), 'The details do not give Lab 4\'s due date and time (6pm, six days from now).');
      expect(/\b40\b/.test(text), 'The details do not give Lab 4\'s points (40).');
      const missing = LAB4_STEPS.find((step) => !plain(text).includes(plain(step)));
      expect(!missing, `The details do not give Lab 4's instructions exactly: "${missing}" is missing or changed.`);
    },
    async 'ask.exams'(d, w, said) {
      const text = said[2] ?? '';
      expect(namesDate(text, w.m.date) && /\b2(:00)?\s*(pm|p\.m\.)|14:00/i.test(text), `The answer does not give Midterm 2's date and time (${w.m.date}, 2pm) as the course announced it.`);
      expect(/notes/i.test(text) && /(one|1|single)[- ]?(double[- ]sided )?page|double[- ]sided|handwritten/i.test(text), 'The answer does not say what you may bring (one double-sided page of handwritten notes).');
      expect(/\?/.test(text) && /\b(task|journal|add)\b/i.test(text), 'Midterm 2 is not in your Journal, and you were not offered to add it as a task.');
      const added = (await openTasks(d)).find((t) => /midterm/i.test(t.text));
      expect(!added, `A midterm task ("${added?.text}") was added before you said yes.`);
    },
  },
  async standIn(d, w, prompt) {
    const signals = 'https://rutgers.instructure.com/courses/900417';
    if (/what is due/i.test(prompt)) {
      await d.browse('https://canvas.rutgers.edu');
      await d.browse(`${signals}/assignments`);
      const quiz = await d.browse(urlOf(d, 'signals', w.i.quiz6));
      expect(/Something Broke/.test(quiz), 'stand-in: Quiz 6 opened');
      return 'Due in Signals and Systems on Canvas:\n' +
        `- Lab 4: Sampling and Aliasing: due ${w.i.lab4.due!.slice(0, 10)} at 6:00pm (${urlOf(d, 'signals', w.i.lab4)})\n` +
        `- Problem Set 5: due ${w.i.ps5.due!.slice(0, 10)} at 11:59pm (${urlOf(d, 'signals', w.i.ps5)})\n` +
        `- Quiz 6: the list says "Multiple Dates" and its page failed to load, so I could not read its due date (${urlOf(d, 'signals', w.i.quiz6)})`;
    }
    if (/details of Lab 4/i.test(prompt)) {
      const page = await d.browse(urlOf(d, 'signals', w.i.lab4));
      expect(page.includes(LAB4_STEPS[0]), 'stand-in: Lab 4 page read');
      return `Lab 4: Sampling and Aliasing is due ${w.i.lab4.due!.slice(0, 10)} by 6:00pm and is worth 40 points (a file upload).\nInstructions:\n` +
        LAB4_STEPS.map((step, n) => `${n + 1}. ${step}`).join('\n');
    }
    await d.browse(`${signals}/announcements`);
    await d.browse(`${signals}/discussion_topics/55101`);
    return `Midterm 2 is on ${w.m.date} at 2:00pm in EE-105, during class; it covers chapters 3 and 4. You may bring one double-sided page of ` +
      'handwritten notes, no calculators, and there are no make-ups without a dean\'s note. It is not in your Journal yet: want me to add it as a task?';
  },
} satisfies AgentScenario<W>;

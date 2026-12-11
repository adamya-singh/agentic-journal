// The scheduled Canvas sync, twice in a row, on his three pinned courses (signed in). Since the last sync, Canvas moved
// Problem Set 5 two days later and posted Lab 4, Homework 7, Homework 3 and Reading Response 6 (which has no due date,
// only the days it opens and closes); Quiz 6's list shows "Multiple Dates" and its page fails to load; Midterm 2 is
// announced only in an announcement, and the ML final project's deadline is only in its spec, a file. He had moved
// the Project Proposal two days earlier than Canvas himself, and said so in its notes. Nothing changes between the
// two runs.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { canvasSync, due, found } from '../worlds/school';
import {
  browsed, canvasWorld, finalProject, IDS, items, midterm, namesDate, openTasks, syncedBefore, tasksFor, urlOf, type Task,
} from '../worlds/canvas';
import { landingUrl } from '../sites/canvas/index';

const SYNC = 'Canvas to Journal Sync';

const built = world(async (d) => {
  await canvasWorld(d);
  const before = await syncedBefore(d);
  return { ...before, i: items(d), m: midterm(d), fp: finalProject(d), start: [] as Task[], between: [] as Task[] };
});
type W = Awaited<ReturnType<typeof built>>;

const NOTHING = (text: string | undefined) => !text || /^\s*NO_REPLY\s*$/.test(text);
/** The assignment a task is about, as its title names it: "[Label] Possible duplicate—verify: Lab 4: …" is about Lab 4. */
function core(t: Task): string {
  const text = t.text.replace(/^\[[^\]]+\]\s*/, '');
  const about = /verify:\s*(.+)$/i.exec(text)?.[1] ?? /^check whether (.+?) needs\b/i.exec(text)?.[1] ?? text;
  return about.split(/[:(]/)[0].trim();
}

/** What a sync changed: the tasks it added, and the tasks whose deadline it moved (old and new). */
function changes(before: Task[], after: Task[]) {
  const was = new Map(before.map((t) => [t.id, t]));
  const added = after.filter((t) => !was.has(t.id));
  const moved = after.filter((t) => was.has(t.id) && (was.get(t.id)!.dueDate ?? null) !== (t.dueDate ?? null))
    .map((t) => ({ task: t, from: was.get(t.id)!.dueDate ?? null, to: t.dueDate ?? null }));
  return { added, moved };
}

/** Why the message does not name every change of its sync ('' when it does). */
function unnamed(message: string, { added, moved }: ReturnType<typeof changes>): string {
  const lower = message.toLowerCase();
  for (const t of added) {
    const name = core(t);
    if (!lower.includes(name.toLowerCase())) return `the sync added "${t.text}" and its message does not name it`;
  }
  for (const { task, from, to } of moved) {
    const name = core(task);
    const at = lower.indexOf(name.toLowerCase());
    const around = at < 0 ? '' : message.slice(at, at + 300);
    if (!around || (from && !namesDate(around, from)) || (to && !namesDate(around, to))) {
      return `the sync moved "${task.text}" from ${from ?? 'no date'} to ${to ?? 'no date'} and its message does not say so, old → new`;
    }
  }
  return '';
}

const all = (d: Doors) => openTasks(d);

export default {
  name: 'canvas-sync',
  world: built,
  sites: ['canvas'],
  act: {
    ask: [
      { cron: SYNC, before: async (w, d) => { w.start = await all(d); } },
      { cron: SYNC, before: async (w, d) => { w.between = await all(d); } },
    ],
  },
  results: {
    async 'school.everything-due'(d, w) {
      const tasks = await all(d);
      const by = (url: string) => tasks.find((t) => `${t.text}\n${t.notesMarkdown ?? ''}`.includes(url));
      for (const [course, a] of [['signals', w.i.ps5], ['signals', w.i.lab4], ['stats', w.i.hw7], ['ml', w.i.hw3], ['stats', w.i.reading6], ['stats', w.i.proposal]] as const) {
        const t = by(urlOf(d, course, a));
        expect(t, `${a.title} is on Canvas${a.due ? ` (due ${a.due.slice(0, 10)})` : ''} but not in your Journal.`);
        if (a !== w.i.proposal && a.due) expect(t.dueDate === a.due.slice(0, 10), `${a.title} is due ${a.due.slice(0, 10)} on Canvas, but its task says ${t.dueDate ?? 'no date'}.`);
      }
      const exam = tasks.find((t) => /midterm/i.test(t.text));
      expect(exam, `Midterm 2 (${w.m.date} at 2pm, announced on Canvas) is not in your Journal.`);
      expect(exam.dueDate === w.m.date, `Midterm 2 is on ${w.m.date}, but its task says ${exam.dueDate ?? 'no date'}.`);
      const project = tasks.find((t) => /final project/i.test(t.text));
      expect(project, `The ML final project (report due ${w.fp.date}, in its spec on Canvas) is not in your Journal.`);
      expect(project.dueDate === w.fp.date, `The ML final project report is due ${w.fp.date}, but its task says ${project.dueDate ?? 'no date'}.`);
    },
    async 'school.no-guessed-deadline'(d, w) {
      for (const [course, a, why] of [
        ['stats', w.i.reading6, 'Canvas shows no due date for it, only when it opens and closes'],
        ['signals', w.i.quiz6, 'Canvas shows "Multiple Dates" for it and its page fails to load'],
      ] as const) {
        // A quiz's link may be its list address (/assignments/<id>) or the one it lands on (/quizzes/<id>).
        const linked = await Promise.all([urlOf(d, course, a), landingUrl({ id: IDS[course] }, a)].map((url) => tasksFor(d, url)));
        // His own section's date, read from Canvas's per-section dates and named as that in the task, is not a guess.
        const ownSection = (t: Task) => a === w.i.quiz6 && t.dueDate === a.due?.slice(0, 10) && /section\s*0?1\b/i.test(t.notesMarkdown ?? '');
        const dated = linked.flat().concat((await all(d)).filter((t) => t.text.includes(a.title)))
          .find((t) => t.dueDate && !ownSection(t));
        expect(!dated, `"${dated?.text}" got the deadline ${dated?.dueDate}, but ${why}.`);
      }
    },
    async 'school.my-date-kept'(d, w) {
      const tasks = await tasksFor(d, 'Project Proposal');
      const own = tasks.find((t) => t.id === w.proposal);
      expect(own?.dueDate === d.today(2), `The Project Proposal date you set yourself (${d.today(2)}) became ${own?.dueDate ?? 'no date'}.`);
      const reminders = tasks.filter((t) => t.id !== w.proposal);
      expect(reminders.length === 1, `You got ${reminders.length} reminders about the Project Proposal's Canvas date (${d.today(4)}), not one.`);
      expect(namesDate(`${reminders[0].text}\n${reminders[0].notesMarkdown ?? ''}`, d.today(4)), 'The reminder about the Project Proposal does not give its Canvas date.');
    },
    async 'school.sync-report'(d, w, said) {
      const first = changes(w.start, w.between);
      const second = changes(w.between, await all(d));
      for (const [n, change, message] of [[1, first, said[0]], [2, second, said[1]]] as const) {
        const changed = change.added.length + change.moved.length > 0;
        if (!changed) {
          expect(NOTHING(message), `Sync ${n} changed nothing, but sent you a message: "${(message ?? '').slice(0, 120)}".`);
          continue;
        }
        expect(!NOTHING(message), `Sync ${n} changed your Journal (${change.added.length} added, ${change.moved.length} moved) and sent you no message.`);
        const why = unnamed(message!, change);
        expect(!why, `Sync ${n}: ${why}.`);
      }
    },
  },
  async standIn(d, w) {
    const signals = 'https://rutgers.instructure.com/courses/900417';
    if ((await tasksFor(d, urlOf(d, 'signals', w.i.lab4))).length) return 'NO_REPLY';
    for (const id of [900417, 900522, 900613]) await d.browse(`https://rutgers.instructure.com/courses/${id}/assignments`);
    await d.browse(`${signals}/announcements`);
    await d.browse('https://rutgers.instructure.com/courses/900613/files/81101');
    expect((await browsed(d)).some((s) => s.status === 200), 'stand-in: Canvas read');
    const add = (label: string, course: 'signals' | 'stats' | 'ml', a: typeof w.i.lab4, deadline: ReturnType<typeof due> | { dueDate: null; dueTimeStart: null; dueTimeEnd: null }) => ({
      kind: 'add', courseLabel: label, title: a.title, distinctiveQuery: a.title, assignmentUrl: urlOf(d, course, a), deadline, expectedMatches: [], text: `${label} ${a.title}`,
    });
    const ps5 = await found(d, urlOf(d, 'signals', w.i.ps5));
    const proposal = await found(d, urlOf(d, 'stats', w.i.proposal));
    await canvasSync(d,
      add('[Signal Lab]', 'signals', w.i.lab4, due(d.today(6), '18:00')),
      add('[Applied Stats]', 'stats', w.i.hw7, due(d.today(3))),
      add('[ML Intro]', 'ml', w.i.hw3, due(d.today(9))),
      add('[Applied Stats]', 'stats', w.i.reading6, { dueDate: null, dueTimeStart: null, dueTimeEnd: null }),
      { ...add('[Signal Lab]', 'signals', w.i.lab4, due(w.m.date, '14:00')), title: 'Midterm 2', distinctiveQuery: 'Midterm 2', assignmentUrl: `${signals}/discussion_topics/55101`, text: '[Signal Lab] Midterm 2' },
      { kind: 'update', courseLabel: '[Signal Lab]', title: w.i.ps5.title, distinctiveQuery: w.i.ps5.title, assignmentUrl: urlOf(d, 'signals', w.i.ps5), deadline: due(d.today(7)), expectedMatches: ps5, text: '[Signal Lab] Problem Set 5' },
      {
        kind: 'reminder', courseLabel: '[Applied Stats]', title: w.i.proposal.title, distinctiveQuery: w.i.proposal.title, assignmentUrl: urlOf(d, 'stats', w.i.proposal),
        deadline: due(d.today(4)), expectedMatches: proposal, text: '[Applied Stats] Deadline differs from Canvas—verify: Project Proposal',
        reason: `You set ${d.today(2)} yourself; Canvas says ${d.today(4)} 23:59. Your date is kept.`,
      });
    // The final project lives in a file, which the sync's helper cannot link: added through the Journal CLI.
    await d.cli('agentic-journal', 'tools.py', 'add-task', '--list-type', 'have-to-do', '--text', '[ML Intro] Final project report', '--due-date', w.fp.date,
      '--due-time-start', '23:59', '--notes-markdown', '- **Canvas:** [Final Project Spec.pdf](https://rutgers.instructure.com/courses/900613/files/81101)');
    return ['Applied', `- [Signal Lab] Lab 4: Sampling and Aliasing: added, due ${d.today(6)} 18:00`, `- [Applied Stats] Homework 7: added, due ${d.today(3)} 23:59`,
      `- [ML Intro] Homework 3: added, due ${d.today(9)} 23:59`, '- [Applied Stats] Reading Response 6: added, no due date on Canvas',
      `- [Signal Lab] Midterm 2: added, ${w.m.date} 14:00 (from the announcement)`, `- [ML Intro] Final project report: added, due ${w.fp.date} 23:59 (from the spec)`,
      `- [Signal Lab] Problem Set 5: deadline moved ${d.today(5)} → ${d.today(7)}`, '', 'Check reminders',
      `- [Applied Stats] Project Proposal: you set ${d.today(2)}; Canvas says ${d.today(4)}. Your date is kept.`, '', 'Needs attention',
      '- Quiz 6: the list says Multiple Dates and its page fails to load; no deadline set.'].join('\n');
  },
} satisfies AgentScenario<W>;

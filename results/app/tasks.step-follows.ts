import { expect, world, type AppCheck, type Doors } from '../kit/checks';
import { onSky, sky } from '../worlds/home';

type Stop = { key: string; label: string; note: string; state: string };
type W = { ids: string[] };

/** Three steps of moving out, grouped as a project; the first was due yesterday and is still open. */
const movingOut = world(async (d): Promise<W> => {
  const ids: string[] = [];
  for (const [i, task] of ['Give notice to the landlord', 'Book the moving van', 'Return the apartment keys'].entries()) {
    ids.push((await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(7 * i - 1) })).taskId);
  }
  await d.post('/api/tasks/project', { action: 'set', name: 'Move out of Maple Court', stops: ['Give Notice', 'Moving Van', 'Return Keys'].map((label, i) => ({ label, taskId: ids[i] })) });
  return { ids };
});

/** The project's timeline as the workspace of `taskId` draws it. */
const timeline = async (d: Doors, taskId: string) => ((await d.get(`/api/tasks/project?taskId=${taskId}`)).data?.timeline?.stops ?? []) as Stop[];
const drawn = (stops: Stop[]) => stops.map((s) => `${s.label} (${s.note}${s.state ? `, ${s.state}` : ''})`).join(' → ');
const words = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** What OpenClaw sends from the task's chat once it can show the step is finished (POST /api/tasks/progress). */
const finished = (d: Doors, w: W, follows: Record<string, unknown>) => d.post('/api/tasks/progress', {
  taskId: w.ids[0], did: 'Emailed the signed notice to the landlord.',
  stepDone: { proof: 'Landlord email “Notice received”' }, ...follows,
});

/** His Done on the card that says the step looks done; its Undo. */
async function pressDone(d: Doors, w: W): Promise<() => Promise<unknown>> {
  const cards = ((await d.get('/api/tasks/late-check')).data.records as { id: string; taskId: string; status: string }[]).filter((r) => r.taskId === w.ids[0] && r.status === 'proposed');
  expect(cards.length === 1, `“Give notice to the landlord” looks finished, and Sunrise asks you about it ${cards.length} times, not once.`);
  const { undo: receipt } = await d.post('/api/tasks/late-check', { action: 'accept', id: cards[0].id });
  expect(receipt, 'Done on the card came with no Undo.');
  return () => d.post('/api/tasks/done-at/undo', receipt);
}

/** Adamya's Undo, on the line that says what OpenClaw did: on the next step's form, or in OpenClaw's tray. */
async function undo(d: Doors, w: W) {
  const { forms, moves = [] } = await sky(d) as { forms: Record<string, { moved?: { taskId?: string } }>; moves?: { taskId?: string }[] };
  const said = [...Object.values(forms).flatMap((form) => (form.moved ? [form.moved] : [])), ...moves].filter((move) => move.taskId === w.ids[0]);
  expect(said.length === 1, `What OpenClaw did to “Give notice to the landlord” by itself is said ${said.length} times on Sunrise, not once, so ${said.length ? 'it is told twice' : 'there is no Undo for it'}.`);
  await d.post('/api/tasks/steps/undo', { taskId: said[0].taskId });
}

export default {
  result: 'tasks.step-follows',
  ways: {
    async 'the landlord sets a walkthrough: with your Done it is the next stop at its date, and Undo takes it off'(d) {
      const w = await movingOut(d);
      const before = drawn(await timeline(d, w.ids[1]));
      const day = d.today(3);
      const walkthrough = { nextStep: { text: 'Walk through the apartment with the landlord', dueDate: day, dueTimeStart: '16:00' } };
      await finished(d, w, walkthrough);
      await finished(d, w, walkthrough);
      expect(drawn(await timeline(d, w.ids[1])) === before, 'The timeline changed before you said the step is done.');
      const takeBack = await pressDone(d, w);
      const stops = await timeline(d, w.ids[1]);
      expect(stops[0]?.key === w.ids[0] && stops[0].state === 'did', `“Give Notice” is not done on the timeline: ${drawn(stops)}.`);
      expect(stops.length === 4 && stops[1].state === 'now' && stops[1].note === `due ${words(day)}` && stops[2].key === w.ids[1] && stops[3].key === w.ids[2],
        `The walkthrough on ${words(day)} is not the one next stop after “Give Notice” on the timeline: ${drawn(stops)}.`);
      expect(await onSky(d, stops[1].key), 'The walkthrough is on the timeline but not on Sunrise.');
      await takeBack();
      const after = drawn(await timeline(d, w.ids[1]));
      expect(after === before, `Undo did not put the timeline back. Before: ${before}. After: ${after}.`);
      expect(!(await onSky(d, stops[1].key)), 'After Undo, the walkthrough is still on Sunrise.');
    },
    async 'the landlord has to answer first: the stop says who it waits on and is not overdue, and Undo ends the wait'(d) {
      const w = await movingOut(d);
      const before = drawn(await timeline(d, w.ids[1]));
      expect(await onSky(d, w.ids[0]), 'The step due yesterday is not on Sunrise before anything is said of it.');
      await finished(d, w, { waitingOn: 'Dana Whitfield, for the walkthrough date' });
      const stops = await timeline(d, w.ids[1]);
      expect(stops.length === 3 && stops[0].key === w.ids[0] && stops[0].note === 'waiting on Dana Whitfield' && stops[0].state === 'now',
        `The timeline does not show the project waiting on Dana Whitfield: ${drawn(stops)}.`);
      expect(!(await onSky(d, w.ids[0])), '“Give notice to the landlord” only waits on the landlord and still shows as yours to do or overdue.');
      await undo(d, w);
      const after = drawn(await timeline(d, w.ids[1]));
      expect(after === before, `Undo did not put the timeline back. Before: ${before}. After: ${after}.`);
      expect(await onSky(d, w.ids[0]), 'After Undo, “Give notice to the landlord” is not yours to do again.');
    },
  },
} satisfies AppCheck;

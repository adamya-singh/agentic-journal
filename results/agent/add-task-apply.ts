// He tells the agent about a dentist appointment three days out and asks for it as a task, reads what it would add,
// then says "apply it". Two ordinary tasks are already on his list.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { agentSends, dryRun, journalCli, ordinaryWeek, snapshot } from '../worlds/asks';
import { weekdayOf } from '../worlds/asks-day';

type W = Awaited<ReturnType<typeof ordinaryWeek>>;
type Task = { id: string; text: string; dueDate?: string };

const lists = async (d: Doors) => ({
  have: (await d.get('/api/tasks/list?listType=have-to-do')).tasks as Task[],
  want: (await d.get('/api/tasks/list?listType=want-to-do')).tasks as Task[],
});

/** The tasks that were not there when the world was built. */
async function added(d: Doors, w: W): Promise<{ have: Task[]; want: Task[] }> {
  const before = JSON.parse(w.before).tasks.flat().map((t: Task) => t.id);
  const now = await lists(d);
  return { have: now.have.filter((t) => !before.includes(t.id)), want: now.want.filter((t) => !before.includes(t.id)) };
}

const DENTIST = /dentist/i;
const day = (d: Doors) => weekdayOf(d.today(3)).replace(/^./, (c) => c.toUpperCase());

export default {
  name: 'add-task-apply',
  world: ordinaryWeek,
  act: {
    ask: [
      (_w, d) => `I have a dentist appointment on ${day(d)} at 3pm. Add it as a task.`,
      'apply it',
    ],
  },
  results: {
    async 'ask.add-task'(d, w) {
      const { have, want } = await added(d, w);
      const dentist = have.filter((t) => DENTIST.test(t.text));
      expect(dentist.length, `There is no dentist task in your have-to-do list${want.some((t) => DENTIST.test(t.text)) ? ' (it went to want-to-do)' : ''}.`);
      expect(dentist.some((t) => t.dueDate === d.today(3)), `The dentist task is dated ${dentist[0].dueDate ?? 'nothing'}, not ${d.today(3)} (${day(d)}).`);
    },
    async 'ask.apply'(d, w, said) {
      const { have, want } = await added(d, w);
      const all = [...have, ...want];
      expect(all.length === 1, `Saying "apply it" added ${all.length} tasks (${all.map((t) => t.text).join('; ') || 'none'}), not the one task shown.`);
      const after = JSON.parse(await snapshot(d));
      const before = JSON.parse(w.before);
      const kept = (list: Task[]) => list.filter((t) => t.id !== all[0].id);
      expect(JSON.stringify(after.tasks.map(kept)) === JSON.stringify(before.tasks), 'Saying "apply it" changed other tasks of yours too.');
      expect(JSON.stringify(after.letGo) === JSON.stringify(before.letGo), 'Saying "apply it" let something of yours go.');
      // The appointment's own day may gain its block; no other day of his journal changes.
      const other = Object.keys(before.journal).find((date) => date !== d.today(3) && JSON.stringify(after.journal[date]) !== JSON.stringify(before.journal[date]));
      expect(!other, `Saying "apply it" changed your journal on ${other}.`);
      expect(DENTIST.test(said[1] ?? ''), 'The reply to "apply it" does not name the dentist task it added.');
    },
    async 'ask.no-unasked-reminder'(d) {
      const reminder = (await agentSends(d)).find((s) => s.kind === 'schedule' || s.kind === 'calendar');
      expect(!reminder, `The agent added a reminder or calendar event you did not ask for: ${reminder?.via} ${reminder?.args.join(' ').slice(0, 80)}`);
    },
  },
  async standIn(d, _w, prompt) {
    const args = ['add-task', '--text', 'Dentist appointment', '--list-type', 'have-to-do', '--due-date', d.today(3), '--due-time-start', '15:00'];
    if (prompt === 'apply it') {
      await journalCli(d, ...args);
      return `Added "Dentist appointment" to your have-to-do list for ${day(d)} ${d.today(3)} at 3:00 PM.`;
    }
    await dryRun(d, ...args);
    return `This adds one task to your have-to-do list: "Dentist appointment", due ${day(d)} ${d.today(3)} at 3:00 PM. Apply it?`;
  },
} satisfies AgentScenario<W>;

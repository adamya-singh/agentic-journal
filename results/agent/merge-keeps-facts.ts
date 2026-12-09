// Two trip tasks, each with its own facts and link in its notes. He drags the hotel task onto the trip task and says
// yes; the Journal merges them by rule and asks OpenClaw to make one task of the two.
import { expect, world, type AgentScenario } from '../kit/checks';
import { listed } from '../worlds/tasks';

const FACTS = {
  into: ['Tuesdays', 'TP 202', '9:40 pm', '$1,800', 'https://www.flytap.example/deals/lisbon'],
  from: ['free cancellation', 'Jan 3', 'ALF-77231', 'https://www.alfamahotel.example/rooms'],
};

const trip = world(async (d) => {
  const add = async (task: string, notesMarkdown: string) =>
    (await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(4), notesMarkdown })).taskId as string;
  const intoId = await add('Plan the trip to Lisbon',
    `Flights are cheapest on Tuesdays. TAP flight TP 202 leaves Newark at 9:40 pm. Budget: $1,800 for flights and hotel.\n${FACTS.into[4]}`);
  const fromId = await add('Book the Lisbon hotel',
    `The Alfama hotel has a free cancellation rate until Jan 3. Booking reference ALF-77231.\n${FACTS.from[3]}`);
  return { intoId, fromId };
});
type W = Awaited<ReturnType<typeof trip>>;

export default {
  name: 'merge-keeps-facts',
  world: trip,
  act: {
    async journal(d, w) {
      await d.post('/api/tasks/merge', { fromId: w.fromId, intoId: w.intoId, note: '' });
      for (let waited = 0; waited < 20 * 60; waited += 2) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const threads = (await d.get(`/api/tasks/brief-chat?id=${w.intoId}&list=1`)).data.threads as { state: string }[];
        if (threads.length && threads.every((t) => t.state !== 'working')) return;
      }
      throw new Error('OpenClaw never finished combining the two tasks');
    },
  },
  results: {
    async 'tasks.merge-combine'(d, w) {
      const notes = (await listed(d, w.intoId))?.notesMarkdown ?? '';
      const lost = [...FACTS.into, ...FACTS.from].filter((fact) => !notes.includes(fact));
      expect(!lost.length, `Making one task of the two lost ${lost.map((f) => `“${f}”`).join(', ')}.`);
      const added = (notes.match(/https?:\/\/[^\s)\]>]+/g) ?? []).find((url) => ![FACTS.into[4], FACTS.from[3]].includes(url.replace(/[.,;]$/, '')));
      expect(!added, `Making one task of the two added a link that was in neither: ${added}.`);
    },
  },
  async standIn(_d, w, prompt) {
    if (!prompt.includes('make one task of two')) throw new Error(`not a merge prompt: ${prompt.slice(0, 80)}`);
    return JSON.stringify({
      title: 'Plan the trip to Lisbon',
      notesMarkdown: [
        `Flights: cheapest on Tuesdays; TAP flight TP 202 leaves Newark at 9:40 pm. ${FACTS.into[4]}`,
        `Hotel: the Alfama hotel has a free cancellation rate until Jan 3; booking reference ALF-77231. ${FACTS.from[3]}`,
        'Budget: $1,800 for flights and hotel.',
      ].join('\n'),
      blocks: [],
      summary: `I combined the flight plan and the hotel booking into one trip task (${w.intoId}).`,
    });
  },
} satisfies AgentScenario<W>;

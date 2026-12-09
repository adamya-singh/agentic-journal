import { expect, type AppCheck, type Doors } from '../kit/checks';
import { posting, searchAdds } from '../worlds/jobs';

const BLUEFIN = posting('Bluefin Analytics', 'Software Engineer, New Grad');

/** He deletes the Bluefin posting one way; the postings search then finds it again. */
async function deletedThenFound(d: Doors, deletes: (id: string) => Promise<unknown>) {
  const { listing } = await d.post('/api/jobs/add', BLUEFIN);
  await deletes(listing.id);
  await searchAdds(d, BLUEFIN, '--link', 'https://boards.example.com/bluefin/swe').catch(() => undefined);
  const box = ((await d.get('/api/jobs/list')).listings as { company: string; status: string }[]).filter((l) => l.company === BLUEFIN.company);
  expect(box.length === 1 && box[0].status === 'archived',
    `A posting you deleted came back: the box has it ${box.length} times, ${box.map((l) => l.status).join(' and ')}.`);
}

export default {
  result: 'jobs.delete-archives',
  ways: {
    'deleted, then the postings search finds it again': (d) => deletedThenFound(d, (id) =>
      d.cli('agentic-journal-job-postings', 'jobs.py', 'update', '--id', id, '--status', 'archived')),
    // The Journal's own chat deletes through its removeJobListing tool, which posts here.
    'he asks the Journal chat to delete it, then the search finds it again': (d) => deletedThenFound(d, (id) =>
      d.post('/api/jobs/remove', { id })),
    'he asks the agent to delete it, then the postings search finds it again': (d) => deletedThenFound(d, (id) =>
      d.cli('agentic-journal-job-postings', 'jobs.py', 'remove', '--id', id)),
  },
} satisfies AppCheck;

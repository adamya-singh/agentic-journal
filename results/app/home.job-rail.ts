import { expect, type AppCheck } from '../kit/checks';
import { appliedJobWithOa, employerEmails } from '../worlds/jobs';

// A job whose online assessment and interview he finished, now waiting on the employer, recorded in the long form
// a chat writes it ("who (their address) and who else for what"). In the job's workspace (/?task=job-<id>) the rounds rail's
// last stop says who it waits on in a few words: the first person named, no address, no errand, at most five words,
// and all of it shown (nothing cut off by the stop's three lines).

type Step = { taskId: string; kind: string; open: boolean };
type Process = { listingId?: string; rounds: { id: string; kind: string }[] };

const WAITING_ON = 'Francesca Tommolini (francesca.tommolini@northwind.example) and the HUD engineering team for their review of the take-home';

export default {
  result: 'home.job-rail',
  ways: {
    async 'his OA and interview are done and the job waits on the recruiter and her team'(d) {
      const { jobId, taskId } = await appliedJobWithOa(d);
      const done = (id: string) => d.post('/api/tasks/today/complete', { taskId: id, listType: 'have-to-do', date: d.today(), completed: true });
      await done(taskId);
      await employerEmails(d, { listingId: jobId, stage: 'interview', subject: 'Schedule your Northwind interview' });
      const steps = (await d.get(`/api/jobs/thread?id=job-${jobId}`)).data.steps as Step[];
      const interview = steps.find((step) => step.kind === 'interview' && step.open);
      expect(interview, 'GET /api/jobs/thread: the job has no interview step');
      // He booked it for yesterday afternoon, held it and marked it done.
      const rounds = ((await d.get('/api/jobs/interviews')).data.processes as Process[]).find((p) => p.listingId === jobId)?.rounds ?? [];
      const round = rounds.find((r) => r.kind !== 'oa');
      expect(round, 'GET /api/jobs/interviews: the job has no interview round');
      await d.post('/api/jobs/interviews', { action: 'set-round', process: `listing:${jobId}`, id: round.id, at: new Date(`${d.today(-1)}T15:00:00`).toISOString() });
      await done(interview.taskId);
      // What the job's chat records once he says the interview went well and they will get back to him.
      await d.post('/api/tasks/progress', { taskId: `job-${jobId}`, did: 'Had the interview.', waitingOn: WAITING_ON, partDone: true });
      const s = await d.screen(`/?task=job-${jobId}`);
      await s.see('css=.srw-rail');
      const stop = await s.page.evaluate(() => {
        const now = [...document.querySelectorAll('.srw-rail li')].pop();
        const small = now?.querySelector('small');
        return small ? { text: (small as HTMLElement).innerText.trim(), cut: small.scrollHeight > small.clientHeight + 1 } : null;
      });
      expect(stop, 'The job’s rail has no stop saying what it waits on.');
      const who = stop.text.replace(/^waiting on\s+/i, '');
      expect(/^waiting on /i.test(stop.text) && who.includes('Francesca Tommolini'), `The job’s rail says “${stop.text}”, not who it waits on.`);
      expect(who.split(/\s+/).length <= 5 && !/[@(]|review|take-home/.test(who),
        `The job’s rail says who it waits on in too many words: “${stop.text}”.`);
      expect(!stop.cut, `The job’s rail cuts off who it waits on: “${stop.text}”.`);
    },
  },
} satisfies AppCheck;

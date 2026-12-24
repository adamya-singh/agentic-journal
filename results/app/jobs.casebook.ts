import { expect, type AppCheck } from '../kit/checks';
import { appliedJob, employerEmails, newYork, threadOf } from '../worlds/jobs';
import { haveToDo } from '../worlds/tasks';

type Process = { listingId?: string; notes: { title: string }[]; events: { subject?: string; notes?: string }[] };

export default {
  result: 'jobs.casebook',
  ways: {
    async 'two processes, one with a note'(d) {
      const bluefin = await appliedJob(d, 'Bluefin Analytics');
      const copperline = await appliedJob(d, 'Copperline Systems');
      await employerEmails(d, { listingId: bluefin, stage: 'interview' }, { listingId: copperline, stage: 'assessment' });
      await d.post('/api/jobs/interviews', {
        action: 'save-note', process: `listing:${bluefin}`, title: 'Recruiter call', kind: 'prep', body: 'They use Rust and Postgres.',
      });
      const processes = (await d.get('/api/jobs/interviews')).data.processes as Process[];
      const shown = (id: string) => processes.find((p) => p.listingId === id);
      expect(shown(bluefin) && shown(copperline), 'Interviews does not list every process that heard back.');
      expect(shown(bluefin)!.notes.some((n) => n.title === 'Recruiter call'), 'Interviews does not show the note you saved on its process.');
    },
    async 'the agent writes a post-mortem'(d) {
      const bluefin = await appliedJob(d, 'Bluefin Analytics');
      await employerEmails(d, { listingId: bluefin, stage: 'interview' });
      const file = await d.agentFile('interviews/bluefin-post-mortem.md', '# Round 1\n\nThe SQL question took too long; practise window functions.\n');
      await d.journal('interviews.ts', 'note', '--process', `listing:${bluefin}`, '--title', 'Round 1 post-mortem', '--kind', 'post-mortem', '--file', file);
      const process = ((await d.get('/api/jobs/interviews')).data.processes as Process[]).find((p) => p.listingId === bluefin);
      expect(process?.notes.some((n) => n.title === 'Round 1 post-mortem'), 'Interviews does not show the post-mortem the agent wrote on its process.');
    },
    // The recruiter names the interviewer and sends the links to join: he has them in the task, not only in Gmail.
    async 'an interview email with the interviewer and the links to join'(d) {
      const bluefin = await appliedJob(d, 'Bluefin Analytics');
      const pad = 'https://app.coderpad.example/QX7KD?key=9f21&role=candidate', teams = 'https://teams.example/l/meetup-join/19%3ameeting_Zq@thread.v2/0?p=Rk4';
      const booked = {
        gmailMessageId: 'm-bluefin-booked', listingId: bluefin, stage: 'interview', interviewRound: 'Hiring manager interview', subject: 'Your Bluefin Analytics interview is confirmed',
        interviewAt: newYork(d.today(3), '13:00'), interviewEndsAt: newYork(d.today(3), '13:30'),
      };
      await employerEmails(d, { ...booked, notes: `With Edda Marsh (hiring manager), edda.marsh@bluefin.example.\n\n- [Join on Teams](${teams})\n- CoderPad: ${pad}` });
      const holds = async (words: string[], when: string) => {
        const step = (await threadOf(d, bluefin)).steps.find((s) => s.open);
        const task = (await haveToDo(d)).find((t) => t.id === step?.taskId);
        const process = ((await d.get('/api/jobs/interviews')).data.processes as Process[]).find((p) => p.listingId === bluefin);
        const event = process?.events.find((e) => e.subject === booked.subject);
        for (const word of words) {
          expect(task?.notesMarkdown?.includes(word), `${when}, the interview’s task does not have “${word}” from the employer’s email.`);
          expect(event?.notes?.includes(word), `${when}, the job’s Interviews timeline does not have “${word}” from the employer’s email.`);
        }
      };
      await holds(['Edda Marsh', 'edda.marsh@bluefin.example', teams, pad], 'After the email was read');
      // Read once more later (the agent's `enrich`): the open task says what is new.
      await d.post('/api/jobs/applications/email-updates', { action: 'enrich', emails: [{ gmailMessageId: booked.gmailMessageId, notes: `With Edda Marsh.\n\n- CoderPad: ${pad}\n- Read the case study first` }] });
      await holds(['Edda Marsh', pad, 'Read the case study first'], 'After the email was read again');
    },
  },
} satisfies AppCheck;

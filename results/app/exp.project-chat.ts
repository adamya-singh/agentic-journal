import { expect, type AppCheck } from '../kit/checks';
import { askProject, wholeProject } from '../worlds/experiments';

export default {
  result: 'exp.project-chat',
  ways: {
    async 'a new project with a result, a planned experiment and a note, then he asks its chat what to run next'(d) {
      const { project, direction, ran, planned, note } = await wholeProject(d);
      const told = await askProject(d, project, 'What should I run next?');
      expect(told !== '', 'Asking OpenClaw about the project sent OpenClaw nothing.');
      expect(told.includes('Pendulum Swing-Up') && told.includes(`${direction} (id `), 'The project chat was not told which project it is about, nor its directions.');
      expect(told.includes(`00 · `) && told.includes(ran.question) && told.includes(ran.answer), 'The project chat was not told the experiment that ran, by its number, with its question and answer.');
      expect(told.includes(`P1: ${planned.question}`) && told.includes('key 9001'), 'The project chat was not told the planned experiment by its planned number and key.');
      expect(/\n- GPU: /.test(told), 'The project chat was not told the GPU line.');
      expect(told.includes(note), 'The project chat was not told his notes on the project.');
    },
    async 'SO-ARM-101, the first project: its chat is told its own record and his note'(d) {
      const record = (await d.get('/api/experiments?project=so-arm-101')).data as { experiments: { id: string; number?: string; status: string; question: string }[] };
      const started = record.experiments.filter((e) => e.status !== 'planned' && e.status !== 'ready');
      const newest = started.reduce((a, b) => (Number(b.number ?? b.id) > Number(a.number ?? a.id) ? b : a));
      const note = 'Before any more real-arm runs, recalibrate the wrist: it drifted 4 degrees this week.';
      await d.post('/api/experiments/notes', { project: 'so-arm-101', text: note });
      const told = await askProject(d, 'so-arm-101', 'Where does the project stand?');
      expect(told.includes('SO-ARM-101'), 'The SO-ARM-101 chat was not told which project it is about.');
      expect(told.includes(`${newest.number ?? newest.id} · `) && told.includes(newest.question.slice(0, 60)), 'The SO-ARM-101 chat was not told its newest experiment.');
      expect(told.includes(note), 'The SO-ARM-101 chat was not told his notes on the project.');
    },
  },
} satisfies AppCheck;

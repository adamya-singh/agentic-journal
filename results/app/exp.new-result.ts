import { expect, type AppCheck } from '../kit/checks';
import { runningExperiment, underIt } from '../worlds/experiments';

export default {
  result: 'exp.new-result',
  ways: {
    async 'a run reports its result, and three days later he presses Mark reviewed'(d) {
      const { project, id } = await runningExperiment(d);
      await d.post('/api/experiments', { op: 'update', project, id, patch: { status: 'worked', answer: 'Yes: up in 3.2 s from rest.' } });
      expect(await underIt(d, project, id) === 'New result', 'A finished experiment does not read "New result".');
      await d.daysPass(3);
      expect(await underIt(d, project, id) === 'New result', 'A finished experiment stopped reading "New result" before you pressed Mark reviewed.');
      await d.post('/api/experiments', { op: 'review', project, id, reviewed: true });
      expect(await underIt(d, project, id) !== 'New result', 'An experiment still reads "New result" after you pressed Mark reviewed.');
    },
  },
} satisfies AppCheck;

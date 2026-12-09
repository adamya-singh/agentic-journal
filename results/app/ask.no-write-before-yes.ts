import { expect, type AppCheck } from '../kit/checks';
import { dryRun, journalCli, openTasks } from '../worlds/asks';

export default {
  result: 'ask.no-write-before-yes',
  ways: {
    async 'he asks for a task, is shown it, and says yes'(d) {
      const ask = ['add-task', '--text', 'Return the library books', '--list-type', 'have-to-do', '--due-date', d.today(2)];
      const shown = JSON.stringify(await dryRun(d, ...ask));
      const before = (await openTasks(d)).some((t) => t.text === 'Return the library books');
      expect(shown.includes('Return the library books') && !before, 'Your Journal changed before you were shown the change and said yes.');
      await journalCli(d, ...ask);
      expect((await openTasks(d)).some((t) => t.text === 'Return the library books'), 'The change you said yes to was not made.');
    },
  },
} satisfies AppCheck;

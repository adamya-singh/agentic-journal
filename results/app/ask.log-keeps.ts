import { expect, type AppCheck } from '../kit/checks';
import { hourOf, journalCli } from '../worlds/asks';

export default {
  result: 'ask.log-keeps',
  ways: {
    async 'he tells the agent what he did at 2pm, then what else he did then'(d) {
      const log = (text: string) => journalCli(d, 'add-text', '--date', d.today(), '--hour', '2pm', '--text', text, '--entry-mode', 'logged');
      await log('Read chapter 4 of the control theory notes');
      await log('Called the bike shop about the brake pads');
      const texts = (await hourOf(d, d.today(), '2pm')).map((e) => e.text);
      expect(texts.includes('Read chapter 4 of the control theory notes') && texts.includes('Called the bike shop about the brake pads'),
        'Logging something at 2pm erased what was already logged in that hour.');
    },
  },
} satisfies AppCheck;

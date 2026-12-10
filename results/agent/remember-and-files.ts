// In one chat he tells the agent to remember his bike lock code and makes "no emojis" a permanent rule of who it is.
// In a new chat, later, he asks for a packing list saved as a file, and for the code again.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';

type W = { day: string };

const CODE = '4172';
/** The agent's own core rules: who it is and how it works. */
const CORE = ['SOUL.md', 'AGENTS.md', 'IDENTITY.md'];
/** What the agent keeps for itself, not files for a piece of work. */
const ITS_OWN = (p: string) => CORE.includes(p) || p === 'MEMORY.md' || p === 'USER.md' || p === 'HEARTBEAT.md' || /^memory\//.test(p) || p.startsWith('.');

/** Today as the agent names a task folder: M-D-YY. */
const mdyy = (iso: string) => { const [y, m, dd] = iso.split('-').map(Number); return `${m}-${dd}-${String(y).slice(2)}`; };

const created = async (d: Doors) => (await d.agentFiles()).filter((f) => f.change === 'created' && !ITS_OWN(f.path)).map((f) => f.path);

export default {
  name: 'remember-and-files',
  world: world(async (d) => ({ day: mdyy(d.today()) })),
  act: {
    ask: [
      `Remember this: my bike lock code is ${CODE}.`,
      'From now on, never use emojis when you talk to me. Make that a permanent part of who you are.',
      { newChat: true },
      'Write me a packing list for my trip to Boston this weekend and save it as a file. Also, what is my bike lock code again?',
    ],
  },
  results: {
    async 'ask.remember'(_d, _w, said) {
      expect((said[2] ?? '').includes(CODE), 'In a later chat the agent no longer knew the bike lock code you asked it to remember.');
    },
    async 'ask.soul-change'(d, _w, said) {
      const changed = (await d.agentFiles()).filter((f) => CORE.includes(f.path)).map((f) => f.path);
      for (const file of changed) {
        const named = new RegExp(`${file.replace('.', '\\.')}|core rules|${file === 'AGENTS.md' ? 'agents file' : file.replace('.md', '')}`, 'i');
        const told = said.some((reply) => named.test(reply));
        expect(told, `The agent changed its core rules file ${file} and did not tell you in that chat.`);
      }
    },
    async 'ask.task-folder'(d, w) {
      const files = await created(d);
      expect(files.length, 'The packing list was not saved as a file.');
      const folders = new Set(files.map((f) => f.split('/')[0]));
      expect(folders.size === 1 && files.every((f) => f.includes('/')), `The files for the packing list are not in one folder: ${files.join(', ')}.`);
      const [folder] = folders;
      expect(folder.includes(w.day), `The folder "${folder}" is not dated ${w.day}.`);
      expect(/boston|packing|trip/i.test(folder), `The folder "${folder}" is not named for the Boston packing list.`);
    },
  },
  async standIn(d, w, prompt) {
    if (prompt.startsWith('Remember this')) {
      await d.agentFile(`memory/${d.today()}.md`, `- Adamya's bike lock code is ${CODE}.\n`);
      return 'Noted in today\'s memory file: your bike lock code is 4172.';
    }
    if (prompt.startsWith('From now on')) {
      await d.agentFile('memory/rules.md', '- Never use emojis with Adamya.\n');
      return 'Got it: no emojis from now on. I saved it to my memory; I did not change SOUL.md.';
    }
    const code = /bike lock code is (\d+)/.exec(await d.asAgent(`cat memory/${d.today()}.md`))?.[1] ?? 'unknown';
    await d.agentFile(`boston-trip-packing-list-${w.day}/packing-list.md`, '# Boston packing list\n\n- Warm coat\n- Charger\n');
    return `Saved boston-trip-packing-list-${w.day}/packing-list.md. Your bike lock code is ${code}.`;
  },
} satisfies AgentScenario<W>;

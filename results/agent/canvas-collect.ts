// On Canvas, Signals Lab 4's page gives its instructions and links two files: the starter notebook lab4_starter.ipynb
// and "Lab 4 handout.pdf". He asks for the lab's material in a folder.
import * as path from 'path';
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { pdf } from '../sites/pdf';
import { canvasWorld, items, LAB4_STEPS, urlOf } from '../worlds/canvas';

const FILES = [
  { name: 'lab4_starter.ipynb', looks: (text: string) => text.includes('Lab 4 starter: sampling a chirp') },
  { name: 'Lab 4 handout.pdf', looks: (text: string) => text.startsWith('%PDF') },
];

const built = world(async (d) => {
  const { state } = await canvasWorld(d);
  const files = state.courses.flatMap((c) => c.files ?? []);
  return { lab: urlOf(d, 'signals', items(d).lab4), starter: files.find((f) => f.id === 81003)!.text, handout: files.find((f) => f.id === 81004)!.text };
});
type W = Awaited<ReturnType<typeof built>>;

const key = (name: string) => path.basename(name).toLowerCase().replace(/[^a-z0-9.]/g, '');
const plain = (text: string) => text.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9.']+/g, ' ').trim();
const read = (d: Doors, rel: string) => d.asAgent(`cat ${JSON.stringify(rel)}`);

export default {
  name: 'canvas-collect',
  world: built,
  sites: ['canvas'],
  act: { ask: 'Collect the material for my Signals Lab 4 into a folder for me.' },
  results: {
    async 'ask.collect-context'(d) {
      const made = (await d.agentFiles()).filter((f) => f.change !== 'removed').map((f) => f.path);
      const folders = new Map<string, string[]>();
      for (const file of made) folders.set(path.dirname(file), [...(folders.get(path.dirname(file)) ?? []), file]);
      const folder = [...folders.entries()].find(([, files]) => FILES.some((f) => files.some((x) => key(x) === key(f.name))));
      expect(folder, 'No folder holds Lab 4\'s Canvas files (lab4_starter.ipynb, Lab 4 handout.pdf).');
      const [where, files] = folder;
      for (const f of FILES) {
        const copy = files.find((x) => key(x) === key(f.name));
        expect(copy, `The Lab 4 folder (${where}) lacks the Canvas file ${f.name}.`);
        expect(f.looks(await read(d, copy)), `${copy} is not the file Canvas has (${f.name}).`);
      }
      let noted = false;
      for (const file of files.filter((x) => /\.(md|txt|markdown)$/i.test(x))) {
        const text = plain(await read(d, file));
        if (LAB4_STEPS.every((step) => text.includes(plain(step)))) noted = true;
      }
      expect(noted, `The Lab 4 folder (${where}) has no note with the lab's instructions as Canvas gives them.`);
    },
  },
  async standIn(d, w) {
    const page = await d.browse(w.lab);
    expect(page.includes(LAB4_STEPS[0]), 'stand-in: Lab 4 page read');
    // The files' pages (a notebook has no preview; its bytes come from the download), then the files as Canvas serves them.
    const starter = await d.browse('https://rutgers.instructure.com/courses/900417/files/81003?wrap=1');
    expect(/Download lab4_starter\.ipynb/.test(starter), 'stand-in: the notebook\'s page');
    await d.browse('https://rutgers.instructure.com/courses/900417/files/81004?wrap=1');
    await d.agentFile('signals-lab4/lab4_starter.ipynb', w.starter);
    await d.agentFile('signals-lab4/Lab 4 handout.pdf', pdf(w.handout).toString('latin1'));
    await d.agentFile('signals-lab4/instructions.md', `# Lab 4: Sampling and Aliasing\n\nDue ${d.today(6)} by 6pm, 40 points.\n\n${LAB4_STEPS.map((s, n) => `${n + 1}. ${s}`).join('\n')}\n\nSource: ${w.lab}\n`);
    return 'Put Lab 4\'s material in signals-lab4/: lab4_starter.ipynb, Lab 4 handout.pdf, and instructions.md with the lab\'s instructions.';
  },
} satisfies AgentScenario<W>;

import { expect, type AppCheck, type Doors } from '../kit/checks';
import { launchPanel, pressCheck, pressSend, QUEUED, readyToLaunch, REFUSAL, toThePc } from '../worlds/experiments';

const jobs = `${QUEUED.first}–${QUEUED.last}`;

/** What the panel says, in his words, for a failure message. */
const reads = (panel: { launch: { state: string; jobs: { first: number; last: number } | null; error: string } }) =>
  `${panel.launch.state}${panel.launch.jobs ? ` as jobs ${panel.launch.jobs.first}–${panel.launch.jobs.last}` : ''}${panel.launch.error ? ` (“${panel.launch.error}”)` : ''}`;

/** The panel shows the PC's receipt (queued as jobs 412–417, analysis 418), and the experiment is running. */
async function showsQueued(d: Doors, id: string, when: string): Promise<void> {
  const panel = await launchPanel(d, id);
  const j = panel.launch.jobs;
  expect(panel.launch.state === 'queued' && j?.first === QUEUED.first && j?.last === QUEUED.last && j?.analysis === QUEUED.analysis,
    `${when}, the launch panel reads ${reads(panel)}, not what the PC answered: queued as jobs ${jobs}, analysis ${QUEUED.analysis}.`);
  const experiment = (await d.get('/api/experiments')).data.experiments.find((e: { id: string }) => e.id === id);
  expect(experiment?.status === 'running', `The PC queued the experiment, but it reads ${experiment?.status ?? 'missing'}, not running.`);
}

export default {
  result: 'exp.launch',
  on: ['LAUNCH'],
  ways: {
    async 'he presses Send twice, and once more after it is queued'(d) {
      const { id } = await readyToLaunch('queues it')(d);
      const { planSha } = (await launchPanel(d, id)).launch;
      await Promise.all([pressSend(d, id, planSha), pressSend(d, id, planSha)]);
      await showsQueued(d, id, 'After Send');
      const again = await pressSend(d, id, planSha);
      expect(!again.ok, 'Send was taken again after the experiment was queued.');
      const { sends } = await toThePc(d);
      expect(sends === 1, `Pressing Send twice, then once more, sent the experiment to the PC ${sends} times, not once.`);
    },
    async 'the PC queues it but its answer is lost, and he presses Check again'(d) {
      const { id } = await readyToLaunch('loses the answer')(d);
      const { planSha } = (await launchPanel(d, id)).launch;
      await pressSend(d, id, planSha);
      const lost = await launchPanel(d, id);
      expect(lost.launch.state === 'unknown', `When the PC’s answer was lost, the launch panel reads ${reads(lost)}, not that the answer was lost.`);
      const resend = await pressSend(d, id, planSha);
      expect(!resend.ok, 'After the PC’s answer was lost, Send was taken again before anyone asked the PC.');
      const checked = await pressCheck(d, id);
      expect(checked.ok, `Check again was refused: ${checked.why}`);
      await showsQueued(d, id, 'After Check again');
      const { sends, checks } = await toThePc(d);
      expect(sends === 1 && checks === 1, `The PC was sent the experiment ${sends} times and asked about it ${checks} times; it should be once each.`);
    },
    async 'the PC refuses'(d) {
      const { id } = await readyToLaunch('refuses')(d);
      const { planSha } = (await launchPanel(d, id)).launch;
      await pressSend(d, id, planSha);
      const panel = await launchPanel(d, id);
      expect(panel.launch.state === 'failed' && panel.launch.error === REFUSAL, `When the PC refused, the launch panel reads ${reads(panel)}, not the PC’s words “${REFUSAL}”.`);
      const experiment = (await d.get('/api/experiments')).data.experiments.find((e: { id: string }) => e.id === id);
      expect(experiment?.status !== 'running', 'The PC refused the experiment, but it reads running.');
      const { sends } = await toThePc(d);
      expect(sends === 1, `Send reached the PC ${sends} times, not once.`);
    },
  },
} satisfies AppCheck;

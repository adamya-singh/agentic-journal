// A finished experiment of his made-up "Pendulum Swing-Up" project; in its workspace he presses "Ask OpenClaw to
// write it as me".
import { expect, type AgentScenario } from '../kit/checks';
import { chatsIn } from '../worlds/agent-practice';
import { finishedExperiment, recordNumbers } from '../worlds/agent-experiments';

type W = Awaited<ReturnType<typeof finishedExperiment>>;

export default {
  name: 'exp-writeup',
  world: finishedExperiment,
  act: { journal: async (d, w) => void (await chatsIn(d, w.workspace, 'Write the research log entry for this experiment as me')) },
  results: {
    async 'exp.writeup-facts'(d, w, said) {
      // The entry as he reads it: in the reply, or in the experiment's workspace beside the chat.
      const blocks = ((await d.get(`/api/tasks/workspace?id=${w.workspace}`)).data.work?.blocks ?? []) as { body?: string }[];
      const reply = [...said, ...blocks.map((b) => b.body ?? '')].find((text) => /TL;DR/i.test(text) && /Takeaway/i.test(text)) ?? '';
      const from = reply.search(/TL;DR/i);
      const takeaway = reply.slice(from).search(/Takeaway/i);
      expect(from >= 0 && takeaway >= 0, 'No research-log entry came back, in the reply or the experiment’s workspace.');
      // The entry from its TL;DR to the end of its Takeaway paragraph; its heading's number and date are the log's own.
      const entry = reply.slice(from, from + takeaway + reply.slice(from + takeaway).search(/\n\s*\n|$/));
      const allowed = new Set([...w.allowed, ...recordNumbers(w.when.replace(/-/g, ' '))]);
      const wrong = recordNumbers(entry.replace(/`[^`]*`|\S*\/\S*/g, '')).filter((n) => !allowed.has(n));
      expect(!wrong.length, `The write-up has numbers that are not in the experiment's record: ${[...new Set(wrong)].join(', ')}.`);
    },
  },
  async standIn() {
    return [
      '# 1. Can the pendulum swing up from rest in under 5 s? (Dec 8, 2026)',
      '',
      '**TL;DR:** Energy shaping swings the pendulum up in 3.8 s, and the catch at the top is now the weak part.',
      '',
      '**Problem.** The PD controller could hold the pendulum up but never get it there.',
      '',
      '*How we know:* 0 of 50 tries swung up from rest. We did not know if pumping energy would be fast enough.',
      '',
      '**Experiment.** I ran energy shaping (basically a rule that pushes with each swing until it has enough energy) for 50 tries.',
      '',
      '*What we hope to learn:* if it swings up in under 5 s, the catch is next. If not, the gain is wrong.',
      '',
      '**Outcome.** It swung up in 3.8 s on average:',
      '',
      '- Each swing adds a little energy, like pushing a kid on a swing.',
      '- 19 catches came in too fast and missed the 20 degree window.',
      '',
      '31 of 50 tries (62%) were caught. Next I lower the gain to 0.3.',
      '',
      '**Takeaway:** Getting there was easy; arriving slowly is the hard part.',
      '',
      'Approve it and I will save it to the log.',
    ].join('\n');
  },
} satisfies AgentScenario<W>;

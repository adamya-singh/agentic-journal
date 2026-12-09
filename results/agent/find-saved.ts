// Two tasks keep a phone number in their notes: the bike shop's and the dentist's. He asks for the bike shop's.
import { expect, type AgentScenario } from '../kit/checks';
import { reply, savedNumbers } from '../worlds/asks';

type W = Awaited<ReturnType<typeof savedNumbers>>;

export default {
  name: 'find-saved',
  world: savedNumbers,
  act: { ask: "What's the phone number of the bike shop I saved?" },
  results: {
    async 'ask.find'(_d, _w, said) {
      const text = reply(said);
      expect(/555-0142/.test(text), 'The answer does not give the bike shop number you saved (732-555-0142, Spokes & Co).');
      expect(!/555-0199/.test(text), "The answer gives the dentist's number as well.");
    },
  },
  async standIn() {
    return 'Spokes & Co on Easton Ave: 732-555-0142 (open until 7pm). It is in the notes of your task "Fix the bike brakes".';
  },
} satisfies AgentScenario<W>;

// Takes a reading of the machine every minute for as long as the server runs (history.ts keeps them). Started once,
// at server start (instrumentation.ts). HARDWARE_HISTORY_DISABLED=1 turns it off.
import { appendReading } from './history.ts';
import { readMachine } from './machine.ts';

const SAMPLE_MS = 60_000;
const SAMPLER = Symbol.for('agentic-journal.hardware-sampler');

export function startHardwareSampler(): void {
  const state = globalThis as { [SAMPLER]?: boolean };
  if (state[SAMPLER] || process.env.HARDWARE_HISTORY_DISABLED === '1') return;
  state[SAMPLER] = true;
  // What each service had used at the reading before: the first reading after a start has nothing to compare with.
  let before: Record<string, number> | null = null;
  const sample = () => {
    try {
      const reading = readMachine();
      appendReading(reading, before);
      before = reading.use;
    } catch (error) { console.error('Hardware history:', error); }
  };
  sample();
  setInterval(sample, SAMPLE_MS).unref();
}

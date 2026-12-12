// What the Status page's Hardware section shows: what the machine is, how it is now, and its history over the stretch
// asked for (history.ts), with the names of the scheduled jobs that ran in it.
import { cronJobNames } from '../uptime/monitor.ts';
import { RANGES, hardwareHistory, machineMarks, peakSince, type HardwareHistory, type Mark, type RangeId } from './history.ts';
import { machineFacts, readMachine, type MachineFacts } from './machine.ts';

/** Without marks of its own, a processor at this heat reads as running hot. */
const HOT = 90;

export interface HardwareView {
  facts: MachineFacts;
  readAt: number;                      // ms
  upSeconds: number;
  now: { cpu: number | null; gpu: number | null; disk: number | null; load: number; mem: number; turbo: boolean | null; peakToday: number | null };
  status: 'operational' | 'degraded';
  range: RangeId;
  ranges: { id: RangeId; label: string }[];
  marks: Mark[];
  history: HardwareHistory;
}

export const isRange = (value: string | null): value is RangeId => value !== null && value in RANGES;

export function hardwareView(range: RangeId, now = Date.now()): HardwareView {
  const reading = readMachine(now), marks = machineMarks();
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  const peak = peakSince(Math.round(midnight.getTime() / 1000), now);
  const hot = marks[0]?.y ?? HOT;
  return {
    facts: machineFacts(), readAt: now, upSeconds: reading.up,
    now: {
      cpu: reading.cpu, gpu: reading.gpu, disk: reading.disk, load: reading.load, mem: reading.mem, turbo: reading.turbo,
      peakToday: reading.cpu === null ? peak : Math.max(peak ?? -Infinity, reading.cpu),
    },
    status: reading.cpu !== null && reading.cpu >= hot ? 'degraded' : 'operational',
    range, ranges: (Object.keys(RANGES) as RangeId[]).map((id) => ({ id, label: RANGES[id].label })),
    marks, history: hardwareHistory(range, cronJobNames(), now),
  };
}

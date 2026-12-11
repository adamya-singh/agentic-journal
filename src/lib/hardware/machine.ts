// A reading of the machine the Journal runs on, whichever machine that is: how hot it is, how loaded, and how much
// processor time each service has used. Everything is read from Linux's own files (/sys, /proc and the cgroup tree),
// so nothing here names a model of computer; a machine that lacks a sensor leaves that number null.
// history.ts keeps the readings; sampler.ts takes one a minute.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** One reading. Heat in °C; `use` is the processor seconds each service has used since it started (a running total). */
export interface MachineReading {
  t: number;                           // s
  up: number;                          // seconds since the machine started
  cpu: number | null;
  gpu: number | null;
  disk: number | null;
  load: number;                        // the one-minute load average
  mem: number;                         // MiB in use
  turbo: boolean | null;               // the processor's turbo boost; null when the machine does not say
  use: Record<string, number>;
}
/** What the machine is, for the head of the Status page's Hardware section. */
export interface MachineFacts {
  host: string;
  model: string;                       // '' when the machine does not name itself
  processor: string;
  threads: number;
  memTotal: number;                    // MiB
  battery: { percent: number; onAc: boolean } | null;
}

const text = (file: string): string | null => { try { return fs.readFileSync(file, 'utf8').trim(); } catch { return null; } };
const list = (dir: string): string[] => { try { return fs.readdirSync(dir); } catch { return []; } };

// Which sensor is which, by the name its driver gives it. The first driver found wins, in this order.
const CPU_SENSORS = ['k10temp', 'zenpower', 'coretemp', 'cpu_thermal', 'soc_thermal', 'acpitz'];
const GPU_SENSORS = ['amdgpu', 'radeon', 'nouveau', 'nvidia'];
const DISK_SENSORS = ['nvme', 'drivetemp'];

/** The machine's heat sensors as hwmon lists them: driver name to °C, the driver's first reading. `sys` is /sys. */
export function readHeat(sys = '/sys'): { cpu: number | null; gpu: number | null; disk: number | null } {
  const byDriver = new Map<string, number>();
  const root = path.join(sys, 'class', 'hwmon');
  for (const entry of list(root)) {
    const dir = path.join(root, entry), name = text(path.join(dir, 'name'));
    if (!name || byDriver.has(name)) continue;
    const raw = Number(text(path.join(dir, 'temp1_input')));
    if (Number.isFinite(raw) && raw > 0) byDriver.set(name, Math.round(raw / 100) / 10);
  }
  const first = (names: string[]) => { for (const n of names) { const v = byDriver.get(n); if (v !== undefined) return v; } return null; };
  return { cpu: first(CPU_SENSORS), gpu: first(GPU_SENSORS), disk: first(DISK_SENSORS) };
}

/** Whether turbo boost is on: the kernel's own switch (acpi-cpufreq and amd-pstate), or Intel's, which is its opposite. */
export function readTurbo(sys = '/sys'): boolean | null {
  const boost = text(path.join(sys, 'devices/system/cpu/cpufreq/boost'));
  if (boost === '0' || boost === '1') return boost === '1';
  const none = text(path.join(sys, 'devices/system/cpu/intel_pstate/no_turbo'));
  if (none === '0' || none === '1') return none === '0';
  return null;
}

const usage = (dir: string): number | null => {
  const stat = text(path.join(dir, 'cpu.stat')), found = stat?.match(/^usage_usec (\d+)/m);
  return found ? Number(found[1]) / 1e6 : null;
};

/**
 * The processor seconds every service has used since it started, by its name without ".service": the system's
 * services, each signed-in person's, and every container as one line ("containers"). `cgroup` is /sys/fs/cgroup.
 */
export function readUse(cgroup = '/sys/fs/cgroup'): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (name: string, seconds: number | null) => { if (seconds !== null) out[name] = (out[name] ?? 0) + seconds; };
  const services = (dir: string) => {
    for (const entry of list(dir)) {
      if (entry.endsWith('.service')) add(entry.slice(0, -'.service'.length), usage(path.join(dir, entry)));
      else if (/^docker-.*\.scope$/.test(entry)) add('containers', usage(path.join(dir, entry)));
    }
  };
  services(path.join(cgroup, 'system.slice'));
  const users = path.join(cgroup, 'user.slice');
  for (const slice of list(users)) {
    for (const manager of list(path.join(users, slice))) {
      if (/^user@\d+\.service$/.test(manager)) services(path.join(users, slice, manager, 'app.slice'));
    }
  }
  return out;
}

function memory(proc: string): { total: number; used: number } {
  const info = text(path.join(proc, 'meminfo')) ?? '';
  const kb = (key: string) => Number(info.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'))?.[1] ?? NaN);
  const total = kb('MemTotal'), free = kb('MemAvailable');
  if (!Number.isFinite(total) || !Number.isFinite(free)) return { total: Math.round(os.totalmem() / 1048576), used: Math.round((os.totalmem() - os.freemem()) / 1048576) };
  return { total: Math.round(total / 1024), used: Math.round((total - free) / 1024) };
}

/** A reading of the machine now. */
export function readMachine(now = Date.now()): MachineReading {
  return {
    t: Math.round(now / 1000), up: Math.round(os.uptime()), ...readHeat(), load: Math.round(os.loadavg()[0] * 100) / 100,
    mem: memory('/proc').used, turbo: readTurbo(), use: readUse(),
  };
}

/** What the machine is. */
export function machineFacts(sys = '/sys'): MachineFacts {
  const dmi = (name: string) => text(path.join(sys, 'class/dmi/id', name)) ?? '';
  // Lenovo puts the name people know in product_version; most others put it in product_name.
  const named = [dmi('product_version'), dmi('product_name')].find((v) => v !== '' && !/^(none|default string|to be filled.*|system product name|\d[\d.]*)$/i.test(v)) ?? '';
  const processor = (os.cpus()[0]?.model ?? '').replace(/\((R|TM)\)/gi, '').replace(/\s+with\s.*$/i, '').replace(/\s+(CPU\s+)?@.*$/i, '').replace(/^(AMD|Intel)\s+/i, '').replace(/\s+/g, ' ').trim();
  const supplies = path.join(sys, 'class/power_supply');
  let battery: MachineFacts['battery'] = null, onAc = false, percent: number | null = null;
  for (const entry of list(supplies)) {
    const dir = path.join(supplies, entry), type = text(path.join(dir, 'type'));
    if (type === 'Mains' && text(path.join(dir, 'online')) === '1') onAc = true;
    if (type === 'Battery' && percent === null) { const c = Number(text(path.join(dir, 'capacity'))); if (Number.isFinite(c)) percent = c; }
  }
  if (percent !== null) battery = { percent, onAc };
  return { host: os.hostname(), model: named, processor, threads: os.cpus().length, memTotal: memory('/proc').total, battery };
}

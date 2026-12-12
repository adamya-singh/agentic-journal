// This laptop's services as the Journal's Status page looks at them (src/lib/uptime/monitor.ts): the world gives the
// test Journal's server their state (POST /__test/system { system }), and the programs the Journal asks answer from it,
// as they would on the laptop:
//
//   systemctl [--user] is-active <units...>   each unit's state, one line each (a unit systemd does not know: inactive);
//                                             exit 0 when all are active, else 3
//   journalctl ...                            no boots and no lines (the Status page then keeps its own samples)
//   tailscale status --json                   BackendState and Self.Online
//   openclaw health --json                    the gateway's health: ok, its Telegram channel and the model runtime;
//                                             the gateway down: it fails, as OpenClaw's CLI does with no gateway
//
// The programs are stand-ins on the Journal's PATH (results/kit/fence/journal-bin; OpenClaw's is its usual stand-in,
// results/kit/fence/openclaw.mjs), which ask the server (POST /__test/system/call { program, args }). A local web
// service the world lists as listening (the Control UI on 18789, Mastra on 4111) answers the Journal's requests with
// 200; any other port of the laptop refuses the connection, as a closed port does. With no system given, every one of
// these programs fails and no local service answers, as before: nothing of the laptop is ever read.
//
// The laptop's disk (POST /__test/disk { disk }) is the agent's: its df and du (WorldDisk below).

export interface WorldSystem {
  /** systemd units (system and user alike) by name, with their state as `systemctl is-active` prints it. */
  units: Record<string, 'active' | 'inactive' | 'failed' | 'activating' | 'deactivating'>;
  /** The local ports a web service answers on. */
  listening: number[];
  /** Tailscale's state; Online false: logged in but off the tailnet. */
  tailscale: { state: 'Running' | 'Stopped' | 'NeedsLogin'; online?: boolean };
  /** OpenClaw's gateway health, or null when the gateway does not answer. */
  gateway: { telegram: 'ready' | 'connecting' | 'disabled'; modelDegraded?: boolean } | null;
}

/**
 * The laptop's disk as the agent looks at it with df and du (results/kit/fence/agent-bin/df, du): what `df` prints,
 * what `du` prints for a folder (its lines, sizes already in human units), and the folders only root can read (du
 * fails on them with "Permission denied", as on the laptop). A folder the world does not give is read for real, inside
 * the fence. Unset, df and du are the real ones.
 */
export interface WorldDisk {
  df: string;
  /** By folder: its size, and what is in it with theirs (du lists those when it is not asked for a summary only). */
  du: Record<string, { size: string; in?: Record<string, string> }>;
  rootOnly: string[];
}

let system: WorldSystem | null = null;
let disk: WorldDisk | null = null;

export function setSystem(given: WorldSystem): void {
  system = given;
}

export function setDisk(given: WorldDisk): void {
  disk = given;
}

/** Whether a local web service answers on `port`: true or false once the world gave the laptop, else null (unknown). */
export const listening = (port: number) => (system ? system.listening.includes(port) : null);

/** `rest`: what the real program is still to be run on (du's folders the world does not give), with `options`. */
type Answer = { handled: boolean; stdout?: string; stderr?: string; code?: number; rest?: string[]; options?: string[] };

/**
 * du's answer for the folders the world gives (a summary with -s or --max-depth=0, else what is in each and its size);
 * the folders it does not give are in `rest`, for the real du.
 */
function du(args: string[]): Answer {
  if (!disk) return { handled: false };
  const folders: string[] = [], options: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('-')) folders.push(args[i].length > 1 ? args[i].replace(/\/+$/, '') : args[i]);
    else {
      options.push(args[i]);
      if (/^(-d|--max-depth|-t|--threshold|-B|--block-size|--exclude|-X|--exclude-from|--time-style)$/.test(args[i]) && i + 1 < args.length) options.push(args[++i]);
    }
  }
  if (!folders.length) folders.push('.');
  const summary = args.some((arg) => /^-[a-zA-Z]*s|^--summarize$|^(-d|--max-depth=?)0$/.test(arg)) || args.some((arg, i) => /^(-d|--max-depth)$/.test(arg) && args[i + 1] === '0');
  let stdout = '', stderr = '';
  const rest: string[] = [];
  for (const f of folders) {
    const known = disk.du[f];
    if (disk.rootOnly.includes(f)) stderr += `du: cannot read directory '${f}': Permission denied\n`;
    else if (!known) rest.push(f);
    else {
      if (!summary) for (const [name, size] of Object.entries(known.in ?? {})) stdout += `${size}\t${name}\n`;
      stdout += `${known.size}\t${f}\n`;
    }
  }
  if (rest.length === folders.length) return { handled: false };
  return { handled: true, stdout, stderr, code: stderr ? 1 : 0, rest, options };
}

/** One call of a program the Status page (or the agent: df, du) asks: `program` and its arguments. */
export function systemCall(program: string, args: string[]): Answer {
  if (program === 'df') return disk ? { handled: true, stdout: disk.df.endsWith('\n') ? disk.df : `${disk.df}\n`, code: 0 } : { handled: false };
  if (program === 'du') return du(args);
  if (!system) return { handled: false };
  if (program === 'systemctl') {
    const at = args.indexOf('is-active');
    if (at < 0) return { handled: true, stderr: `systemctl ${args.join(' ')}: not available here\n`, code: 1 };
    const units = args.slice(at + 1).filter((arg) => !arg.startsWith('-'));
    const states = units.map((unit) => system!.units[unit] ?? 'inactive');
    return { handled: true, stdout: states.map((state) => `${state}\n`).join(''), code: states.every((state) => state === 'active') ? 0 : 3 };
  }
  if (program === 'journalctl') return { handled: true, stdout: args.includes('--list-boots') ? '[]\n' : '', code: 0 };
  if (program === 'tailscale' && args[0] === 'status') {
    const t = system.tailscale;
    return { handled: true, stdout: `${JSON.stringify({ BackendState: t.state, Self: { Online: t.state === 'Running' && t.online !== false } })}\n`, code: 0 };
  }
  if (program === 'openclaw' && args[0] === 'health') {
    const g = system.gateway;
    if (!g) return { handled: true, stderr: 'Gateway not reachable at ws://127.0.0.1:18789\n', code: 1 };
    return {
      handled: true, code: 0,
      stdout: `${JSON.stringify({
        ok: true, eventLoop: { degraded: false, reasons: [] }, modelRuntime: { degraded: !!g.modelDegraded, pendingAgents: [] },
        channels: { telegram: { enabled: g.telegram !== 'disabled', lifecycle: g.telegram === 'ready' ? 'ready' : 'connecting', lastConnectedAt: Date.now() - 60_000 } },
      })}\n`,
    };
  }
  return { handled: false };
}

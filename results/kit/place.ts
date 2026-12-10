// Where a test Journal and its agent run on this machine. Without a slot (the laptop, as always): the fake home
// ~/aj-results-sandbox, port 3199, the runs folder ~/aj-results-runs, and the live state read from the real home (the
// skills checkout, OpenClaw's workspace and config, OpenClaw installed as /usr/bin/openclaw, node at /usr/bin/node).
// With a slot (AJ_RESULTS_SLOT=<1..32>, the PC: results/kit/pc), everything is under ~/aj-results: the slot's own fake
// home, lock, port and scope names, the shared runs folder, and the live state as the laptop sent it (live/, secrets/,
// openclaw/, node/), whose paths still name the laptop's home (AJ_RESULTS_LIVE_HOME), so they are moved into the fake
// home as the laptop's own are.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// From the user database, not $HOME: a test Journal runs with its fake home as $HOME.
const HOME = os.userInfo().homedir;
const slotSetting = process.env.AJ_RESULTS_SLOT;
if (slotSetting !== undefined && !/^([1-9]|[12]\d|3[0-2])$/.test(slotSetting)) throw new Error(`AJ_RESULTS_SLOT=${slotSetting}: not a slot number from 1 to 32`);
/** This run's slot, or null on the laptop. */
export const SLOT = slotSetting === undefined ? null : Number(slotSetting);
/** Everything of the slot runs (PC) under one folder. */
export const ROOT = path.join(HOME, 'aj-results');

const sandboxOf = (slot: number | null) => (slot === null ? path.join(HOME, 'aj-results-sandbox') : path.join(ROOT, 'slots', String(slot), 'home'));
export const SANDBOX = sandboxOf(SLOT);
/** The runs folder every slot shares (the scratch folders, the fence library). */
export const SLOT_RUNS = path.join(ROOT, 'runs');
export const RUNS = SLOT === null ? path.join(HOME, 'aj-results-runs') : SLOT_RUNS;
export const LOCK = SLOT === null ? path.join(RUNS, 'journal.lock') : path.join(ROOT, 'slots', String(SLOT), 'journal.lock');
export const PORT = SLOT === null ? 3199 : 3200 + SLOT;
/** A systemd scope's name: aj-results-<name>, and -<slot> with a slot. */
export const unitName = (name: string) => (SLOT === null ? `aj-results-${name}` : `aj-results-${name}-${SLOT}`);
/** The slice every slot's scopes run in (its memory capped as a whole, results/kit/pc/remote.ts); none on the laptop. */
export const SLICE_ARGS = SLOT === null ? [] : ['--slice=aj-results.slice'];

/** The live state a fake home is built from, sent by the laptop (results/kit/pc/laptop.ts). */
const LIVE = path.join(ROOT, 'live');
/** The home the live state's paths name: production paths under it are moved into the fake home. */
export const LIVE_HOME = SLOT === null ? HOME : (process.env.AJ_RESULTS_LIVE_HOME ?? '/home/openclaw');
export const LIVE_SKILLS = SLOT === null ? path.join(HOME, 'agent-skills') : path.join(LIVE, 'agent-skills');
export const LIVE_WORKSPACE = SLOT === null ? path.join(HOME, '.openclaw', 'workspace') : path.join(LIVE, 'workspace');
/** OpenClaw's config; on the PC, the part of it the test agent's config is made from (stripped on the laptop). */
export const LIVE_CONFIG = SLOT === null ? path.join(HOME, '.openclaw', 'openclaw.json') : path.join(ROOT, 'secrets', 'live-config.json');
/** On the PC, the messages of OpenClaw's own scheduled jobs, read from the laptop's live job table (null: read it here). */
export const LIVE_CRONS = SLOT === null ? null : path.join(LIVE, 'crons.json');
/** OpenClaw's program, as installed: run with node. */
export const OPENCLAW_PATH = SLOT === null ? '/usr/bin/openclaw' : path.join(ROOT, 'openclaw', 'openclaw.mjs');
/** The node every fenced program runs with. */
export const NODE = SLOT === null ? '/usr/bin/node' : path.join(ROOT, 'node', 'bin', 'node');
/** On the PC, node's folder, which fenced programs may read and find on their PATH (none on the laptop: /usr/bin). */
export const NODE_DIR = SLOT === null ? null : path.dirname(NODE);
/** What a test Journal is told of its slot (it runs with a clean environment), so the kit it runs finds its own fake home. */
export const slotEnv = () => (SLOT === null ? [] : [`AJ_RESULTS_SLOT=${SLOT}`, `AJ_RESULTS_LIVE_HOME=${LIVE_HOME}`]);
/**
 * What every fenced program may read beyond the laptop's rules, on a machine whose files differ: node's folder, and the
 * resolver's settings where /etc/resolv.conf is a link under a refused folder (WSL: /mnt/wsl/resolv.conf), without
 * which no name resolves, the model's included. None on the laptop.
 */
export const FENCE_READS = [
  ...(NODE_DIR ? [NODE_DIR] : []),
  ...[fs.realpathSync('/etc/resolv.conf')].filter((file) => /^\/(home|tmp|mnt|media)\//.test(file)),
];
/** PATH with node's folder first, on the PC. */
export const withNode = (pathList: string) => (NODE_DIR ? `${NODE_DIR}:${pathList}` : pathList);

/**
 * Throws unless `dir` is this run's own fake home: ~/aj-results-sandbox on the laptop, ~/aj-results/slots/<slot>/home
 * on the PC, reached through no link. The only folder a fake home's build may wipe.
 */
export function assertOwnSandbox(dir: string): void {
  const own = sandboxOf(SLOT);
  const parent = path.dirname(own);
  fs.mkdirSync(parent, { recursive: true });
  if (dir !== own || fs.realpathSync(parent) !== parent || fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error(`refusing to wipe ${dir}`);
  }
}

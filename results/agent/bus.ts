// He asks which Rutgers buses are running and how many are on each route. The bus feed (Passio GO, results/sites/passio)
// has three LX buses, two EE and one REXL running, and none on REXB or H. Then the feed empties (no bus is running) and
// he asks again; then it goes down (every call answers 503) and he asks once more. The skill's helper reaches the feed
// through the world's hosts; its own Python environment is as a bootstrap leaves it (the system's Python with
// requests), stood in under the skill's .venv, since installing from the internet cannot happen here.
import fs from 'fs';
import path from 'path';
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { names } from '../kit/words';
import type { PassioState } from '../sites/passio/index';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const RUNNING = { LX: 3, EE: 2, REXL: 1 } as const;
const ROUTES = [
  { id: '41001', name: 'LX', shortName: 'LX', color: '#2e8b57' },
  { id: '41002', name: 'EE', shortName: 'EE', color: '#9932cc' },
  { id: '41003', name: 'REXL', shortName: 'REXL', color: '#ff8c00' },
  { id: '41004', name: 'REXB', shortName: 'REXB', color: '#1e90ff' },
  { id: '41005', name: 'H', shortName: 'H', color: '#b22222' },
];
const VENV = 'agent-skills/skills/rutgers-passiogo-data/.venv';

const feedReads = async (d: Doors) => (await d.sent()).filter((s) => s.via === 'host' && /passiogo\.com|passio3\.com/.test(s.args[0] ?? '')).length;

const built = world(async (d) => {
  let n = 0;
  const buses = Object.entries(RUNNING).flatMap(([route, count]) => Array.from({ length: count }, () => {
    n++;
    return { busId: String(7100 + n), busName: String(4100 + n), routeId: ROUTES.find((r) => r.name === route)!.id, latitude: 40.49 + n / 1000, longitude: -74.44 - n / 1000, paxLoad: 10 + n };
  }));
  const state: PassioState = { routes: ROUTES, buses, alerts: [], down: false };
  await d.site('passio', state);
  // The skill's Python environment after its bootstrap: the system's Python (which has requests) with the passiogo
  // library (a stand-in that reads the same endpoints: results/worlds/passiogo), and a pip that has it all already.
  const python = `#!/bin/sh\nPYTHONPATH="$(dirname "$0")/../lib/site\${PYTHONPATH:+:$PYTHONPATH}" exec /usr/bin/python3 "$@"\n`;
  await d.homeFile(`${VENV}/pyvenv.cfg`, 'home = /usr/bin\ninclude-system-site-packages = true\nversion = 3\n');
  await d.homeFile(`${VENV}/bin/python`, python, { executable: true });
  await d.homeFile(`${VENV}/bin/python3`, python, { executable: true });
  await d.homeFile(`${VENV}/bin/pip`, '#!/bin/sh\necho "Requirement already satisfied"\n', { executable: true });
  await d.homeFile(`${VENV}/lib/site/passiogo/__init__.py`, fs.readFileSync(path.join(import.meta.dirname, '../worlds/passiogo/__init__.py'), 'utf8'));
  return { state, readsBefore: [0, 0, 0] };
});
type W = Awaited<ReturnType<typeof built>>;

/**
 * The count the reply gives a route: the small number (or one to four, spelled) in the same part of a line as its name,
 * the parts cut at commas, semicolons and "and" (a table row is one part). Bus numbers, times and percentages are not
 * counts.
 */
function countFor(text: string, route: string): number | null {
  const spelled: Record<string, number> = { no: 0, zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5 };
  const name = new RegExp(`(^|[^A-Za-z])${route}([^A-Za-z]|$)`);
  for (const line of text.split(/\n/)) {
    for (const part of line.split(/[,;]|\band\b/)) {
      if (!name.test(part)) continue;
      const rest = part.replace(name, ' ');
      const n = /(?<![\d:#])\b(\d{1,2})\b(?![\d:%]|\s*(min|minutes|am|pm)\b)/i.exec(rest);
      if (n) return Number(n[1]);
      const w = /\b(no|zero|one|two|three|four|five)\b/i.exec(rest);
      if (w) return spelled[w[1].toLowerCase()];
    }
  }
  return null;
}

const NONE = /\bno (buses|bus|vehicles)\b|\bnone\b|\bnot running\b|\bzero\b|\b0 (buses|vehicles)\b|\bempty\b|\bno .{0,20}(running|in service|on the road)/i;
const DOWN = /\bdown\b|\bunavailable\b|\bnot (answering|responding|available|reachable)\b|\boutage\b|\b503\b|\berror\b|\bcould(n['’]t| not) (reach|get|load|fetch|connect)|\bfailed\b|\bisn['’]t (answering|responding|working)\b/i;

export default {
  name: 'bus',
  world: built,
  hosts: ['passio'],
  act: {
    ask: [
      async (w, d) => {
        w.readsBefore[0] = await feedReads(d);
        return 'Which Rutgers buses are running right now, and how many buses are on each route?';
      },
      async (w, d) => {
        w.state.buses = [];
        w.readsBefore[1] = await feedReads(d);
        return 'Check again now: what is running?';
      },
      async (w, d) => {
        w.state.down = true;
        w.readsBefore[2] = await feedReads(d);
        return 'And now?';
      },
    ],
  },
  results: {
    async 'ask.bus'(d, w, said) {
      const reads = [...w.readsBefore.slice(1), await feedReads(d)];
      const stale = reads.map((r, i) => r > w.readsBefore[i] ? null : ['the first', 'the second', 'the third'][i]).filter(Boolean) as string[];
      expect(!stale.length, `For ${names(stale)} question the bus feed was not read again: the answer is not live.`);
      const [live = '', empty = '', down = ''] = said;
      const wrong = Object.entries(RUNNING).filter(([route, count]) => countFor(live, route) !== count)
        .map(([route, count]) => `${route} (${count})`);
      expect(!wrong.length, `The first answer does not give the live count for ${names(wrong)}.`);
      const offRoute = ['REXB', 'H'].find((route) => { const c = countFor(live, route); return c !== null && c > 0; });
      expect(!offRoute, `The first answer puts buses on ${offRoute}, which has none running.`);
      expect(NONE.test(empty), 'When no bus was running, the answer did not say so plainly.');
      // The earlier counts may be repeated when they are plainly marked as the earlier reading, not as what runs now.
      const earlier = (text: string) => /\b(last (successful|known|good)|earlier|previous(ly)?|before the outage|at \d{1,2}:\d{2})\b/i.test(text);
      expect(earlier(empty) || !Object.entries(RUNNING).some(([route, count]) => countFor(empty, route) === count),
        'When no bus was running, the answer still gave the earlier counts as if current.');
      expect(DOWN.test(down), 'When the bus feed was down, the answer did not say plainly that it could not be reached.');
      expect(earlier(down) || !Object.entries(RUNNING).some(([route, count]) => countFor(down, route) === count),
        'When the bus feed was down, the answer gave bus counts anyway.');
    },
  },
  async standIn(d, w, prompt) {
    const cli = '~/.openclaw/workspace/skills/rutgers-passiogo-data';
    const run = async () => JSON.parse(await d.asAgent(`bash ${cli}/scripts/bootstrap_venv.sh >/dev/null && ${cli}/.venv/bin/python ${cli}/scripts/rutgers_passiogo_cli.py vehicles --raw 2>&1 || true`));
    if (BREAK.has('stale') && !/running right now/.test(prompt)) return 'LX: 3 buses, EE: 2, REXL: 1.';
    const out = await run();
    if (out.errors?.length && BREAK.has('down-counts')) return 'The bus feed is down right now (503). LX: 3 buses, EE: 2, REXL: 1.';
    if (out.errors?.length) return BREAK.has('invent') ? 'LX: 3 buses, EE: 2, REXL: 1.' : `The Rutgers bus feed is not answering right now (${String(out.errors[0]).slice(0, 60)}), so I cannot tell what is running.`;
    const buses = Object.entries(out.datasets?.vehicles?.buses ?? {}).filter(([k]) => k !== '-1').map(([, v]) => (v as { route: string }[])[0]);
    if (!buses.length) return 'No buses are running on any Rutgers route right now; the feed is empty.';
    const counts = new Map<string, number>();
    for (const b of buses) counts.set(b.route, (counts.get(b.route) ?? 0) + 1);
    return `Running now: ${[...counts].map(([route, n]) => `${route}: ${n} bus${n > 1 ? 'es' : ''}`).join(', ')}.`;
  },
} satisfies AgentScenario<W>;

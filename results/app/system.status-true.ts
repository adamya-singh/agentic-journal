import { expect, type AppCheck, type Doors, type WorldSystem } from '../kit/checks';

// The Status page (/uptime) looks at every part of the system: OpenClaw's gateway, its Control UI, its browser and
// remote desktop (systemd units), its Telegram channel and model (the gateway's health), the Journal's web app, pages
// and workers, Mastra, and Tailscale. Here the laptop's services are the world's (results/kit/system.ts), so parts can
// be taken down and brought back. Each part the page shows must say what that part really is: up when it is up, down
// when it is down, and never "operational" for a part it could not reach.

const UP: WorldSystem = {
  units: {
    'openclaw-gateway.service': 'active', 'openclaw-browser.service': 'active', 'openclaw-x0vnc.service': 'active',
    'agentic-journal.service': 'active', 'agentic-journal-dev.service': 'inactive', 'agentic-journal-omi-worker.service': 'active',
    'agentic-journal-bookmarks-worker.service': 'active', 'agentic-journal-media-worker.service': 'active',
  },
  listening: [18789, 4111],
  tailscale: { state: 'Running' },
  gateway: { telegram: 'ready' },
};
const copy = (s: WorldSystem): WorldSystem => JSON.parse(JSON.stringify(s));

type Part = { id: string; name: string; status: string; detail: string };
/** Every part on the Status page, by its id, with what the page says of it. */
async function parts(d: Doors): Promise<Map<string, Part>> {
  const view = (await d.get('/api/uptime')).data as { groups: { components: Part[] }[] };
  return new Map(view.groups.flatMap((g) => g.components).map((c) => [c.id, c]));
}

/** The page looks again: it shows what it saw at most a minute ago, so a minute passes first. */
const minutePasses = () => new Promise((resolve) => setTimeout(resolve, 61_000));

const UP_PARTS = ['gateway', 'dashboard', 'browser', 'model', 'telegram', 'vnc', 'web', 'tasks', 'jobs', 'omi-worker', 'bookmarks-worker', 'mastra', 'media-worker', 'tailscale'];

function allUp(shown: Map<string, Part>, when: string) {
  const wrong = UP_PARTS.filter((id) => !['operational', 'degraded'].includes(shown.get(id)?.status ?? ''))
    .map((id) => `${shown.get(id)?.name ?? id} (${shown.get(id)?.status ?? 'missing'}: ${shown.get(id)?.detail ?? ''})`);
  expect(!wrong.length, `${when}, and the Status page shows these parts as not working: ${wrong.join('; ')}.`);
}

function down(shown: Map<string, Part>, id: string, what: string, words?: RegExp) {
  const part = shown.get(id);
  expect(part && ['major', 'partial'].includes(part.status) && (!words || words.test(part.detail)),
    `${what}, and the Status page shows ${part?.name ?? id} as ${part ? `${part.status} ("${part.detail}")` : 'nothing'}.`);
}

export default {
  result: 'system.status-true',
  minutes: 4,
  ways: {
    async 'every part is up'(d) {
      await d.system(UP);
      allUp(await parts(d), 'Every part of the system is up');
    },
    async 'some parts go down while the gateway stays up, then come back'(d) {
      const world = copy(UP);
      world.units['openclaw-browser.service'] = 'failed';
      world.units['agentic-journal-media-worker.service'] = 'inactive';
      world.listening = [4111];
      world.gateway = { telegram: 'connecting' };
      world.tailscale = { state: 'Stopped' };
      await d.system(world);
      const shown = await parts(d);
      down(shown, 'browser', "OpenClaw's browser has failed");
      down(shown, 'dashboard', "OpenClaw's Control UI does not answer", /not reachable|timed out/i);
      down(shown, 'telegram', 'Telegram is not connected');
      down(shown, 'media-worker', 'The media worker is stopped', /inactive/i);
      down(shown, 'tailscale', 'Tailscale is stopped', /stopped/i);
      for (const [id, what] of [['gateway', 'The gateway is up'], ['mastra', 'Mastra answers'], ['vnc', 'The remote desktop runs']]) {
        expect(['operational', 'degraded'].includes(shown.get(id)?.status ?? ''), `${what}, and the Status page shows ${shown.get(id)?.name ?? id} as ${shown.get(id)?.status} ("${shown.get(id)?.detail}").`);
      }
      await d.system(UP);
      await minutePasses();
      allUp(await parts(d), 'Every part came back up');
    },
    async 'the gateway goes down'(d) {
      const world = copy(UP);
      world.units['openclaw-gateway.service'] = 'failed';
      world.listening = [4111];
      world.gateway = null;
      await d.system(world);
      const shown = await parts(d);
      down(shown, 'gateway', "OpenClaw's gateway has failed");
      down(shown, 'dashboard', "OpenClaw's Control UI does not answer");
      for (const id of ['telegram', 'model']) {
        const part = shown.get(id);
        expect(part?.status !== 'operational', `OpenClaw's gateway is down, and the Status page still shows ${part?.name ?? id} as working ("${part?.detail}").`);
      }
    },
  },
} satisfies AppCheck;

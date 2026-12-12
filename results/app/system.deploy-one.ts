import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { stackUp } from '../worlds/mediastack';

// A deploy is asked for with `npm run deploy:queue`; the deploy-queue timer looks with `node scripts/deploy-queue.ts
// check`; he can also deploy at once with `npm run deploy:now`. The real deploy builds and restarts production, so here
// the deploy script is the Journal's own up to the end of its lock (the part that keeps two deploys apart), and its
// build and restart are played: the deploy notes when it starts and ends in ~/deploys.log and takes four seconds.
// The Journal's folder is a git checkout at a made-up commit, as production's is (a queued deploy names the commit).
// What he watches is played by Jellyfin's sessions (his media stack, a fake site), a chat by OpenClaw's session store.

const SCRIPT = 'projects/agentic-journal/scripts/deploy-production.sh';
const CHECK = 'node scripts/deploy-queue.ts check';

/** The deploy script with its build and restart played: everything before its first real step (ROOT_DIR=) is kept. */
async function playedDeploy(d: Doors) {
  const real = await d.homeRead(SCRIPT);
  const cut = real?.search(/^ROOT_DIR=/m) ?? -1;
  if (!real || cut < 0) throw new SetupFailed('setup failed: the deploy script has no ROOT_DIR= line to keep its start up to');
  await d.homeFile(SCRIPT, `${real.slice(0, cut)}# The build and restart, played.
echo "start $$ $(date +%s.%N)" >> "$HOME/deploys.log"
sleep 4
echo "end $$ $(date +%s.%N)" >> "$HOME/deploys.log"
echo "Deploy finished."
`);
  const head = 'projects/agentic-journal/.git';
  await d.homeFile(`${head}/HEAD`, 'ref: refs/heads/master\n');
  await d.homeFile(`${head}/refs/heads/master`, `${'5eedc0de'.repeat(5)}\n`);
  await d.homeFile(`${head}/objects/info/packs`, '');
}

/** The deploys that ran, from ~/deploys.log: each one's start and end, in seconds. */
async function deploys(d: Doors) {
  const runs = new Map<string, { start: number; end?: number }>();
  for (const line of ((await d.homeRead('deploys.log')) ?? '').split('\n').filter(Boolean)) {
    const [what, pid, at] = line.split(' ');
    if (what === 'start') runs.set(pid, { start: Number(at) });
    else if (runs.has(pid)) runs.get(pid)!.end = Number(at);
  }
  return [...runs.values()];
}

const overlapping = (runs: { start: number; end?: number }[]) =>
  runs.some((a, i) => runs.some((b, j) => i !== j && a.start <= b.start && b.start < (a.end ?? Infinity)));

const started = async (d: Doors) => {
  for (let i = 0; i < 40 && !(await deploys(d)).length; i++) await new Promise((resolve) => setTimeout(resolve, 250));
  if (!(await deploys(d)).length) throw new SetupFailed('setup failed: the first deploy never started');
};

/** OpenClaw's session store: these chats, each last active `minutesAgo` before now. */
async function chats(d: Doors, sessions: Record<string, number>) {
  const store = Object.fromEntries(Object.entries(sessions).map(([key, minutesAgo]) => [key, { sessionId: key.split(':').pop(), updatedAt: d.now().getTime() - minutesAgo * 60_000 }]));
  await d.homeFile('.openclaw/agents/main/sessions/sessions.json', JSON.stringify(store, null, 2));
}

export default {
  result: 'system.deploy-one',
  // Away from the 05:00 reboot, which holds every deploy.
  clock: '14:00',
  ways: {
    async 'he deploys by hand while the queued deploy runs'(d) {
      await playedDeploy(d);
      await d.run('npm run deploy:queue');
      const queued = d.run(CHECK);
      await started(d);
      const byHand = await d.run('npm run deploy:now');
      const timer = await queued;
      const runs = await deploys(d);
      expect(!overlapping(runs), 'Your deploy by hand ran while the queued deploy was still running.');
      expect(runs.length === 1 && runs[0].end, `One deploy should have run; ${runs.length} ran${runs.some((r) => !r.end) ? ', and one did not finish' : ''}.`);
      expect(byHand.code !== 0 && /already running/i.test(byHand.output), `Your deploy by hand did not say another deploy was running (it said: ${byHand.output.trim().slice(0, 200) || 'nothing'}).`);
      expect(timer.code === 0, `The queued deploy failed: ${timer.output.trim().slice(-200)}`);
    },
    async 'the timer looks while his deploy by hand runs, and twice at once'(d) {
      await playedDeploy(d);
      await d.run('npm run deploy:queue');
      const byHand = d.run('npm run deploy:now');
      await started(d);
      await d.run(CHECK);
      await byHand;
      expect((await deploys(d)).length === 1, 'The queued deploy started while your deploy by hand was running.');
      const status = (await d.run('npm run deploy:status')).output;
      expect(/queued/i.test(status) && !/No deploy queued/i.test(status), 'The queued deploy was dropped because your deploy by hand was running; it should wait for the next look.');
      // The next look: the timer and a second look at the same moment.
      await Promise.all([d.run(CHECK), d.run(CHECK)]);
      const runs = await deploys(d);
      expect(!overlapping(runs), 'Two deploys ran at the same time.');
      expect(runs.length === 2, `After your deploy, the queued one should have run once; ${runs.length - 1} ran.`);
    },
    async 'he is watching something'(d) {
      await playedDeploy(d);
      const stack = await stackUp(d, []);
      stack.playing.push({ device: 'Living Room PS4', title: 'Copperline S1 E3', at: d.now().toISOString() });
      await d.run('npm run deploy:queue');
      await d.run(CHECK);
      expect(!(await deploys(d)).length, 'A deploy ran while you were watching Copperline on the Living Room PS4.');
      const status = (await d.run('npm run deploy:status')).output;
      expect(/Living Room PS4/.test(status) && /Copperline/.test(status), `npm run deploy:status does not say the deploy waits for what you are watching (it says: ${status.trim().slice(0, 300)}).`);
      stack.playing.length = 0;
      await d.run(CHECK);
      expect((await deploys(d)).length === 1, 'You stopped watching, and the queued deploy still did not run.');
    },
    async 'a chat with OpenClaw is running'(d) {
      await playedDeploy(d);
      await chats(d, { 'agent:main:telegram:direct:5550001': 3, 'agent:main:cron:capture-prioritize': 1 });
      await d.run('npm run deploy:queue');
      await d.run(CHECK);
      expect(!(await deploys(d)).length, 'A deploy ran while you were in a chat with OpenClaw three minutes ago.');
      const status = (await d.run('npm run deploy:status')).output;
      expect(/telegram:direct/.test(status), `npm run deploy:status does not say the deploy waits for your chat (it says: ${status.trim().slice(0, 300)}).`);
      // Only a scheduled job's own chat is left: nobody is behind it.
      await chats(d, { 'agent:main:telegram:direct:5550001': 40, 'agent:main:cron:capture-prioritize': 1 });
      await d.run(CHECK);
      expect((await deploys(d)).length === 1, 'Your chat ended long ago and only a scheduled job was running, and the queued deploy still did not run.');
    },
  },
} satisfies AppCheck;

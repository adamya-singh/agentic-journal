import { expect, type AppCheck, type Doors } from '../kit/checks';
import { approvedWithFollowUps, claimTask, workReport, type WorkRun } from '../worlds/tasks';

const OFFICE = 'office@maplecourt.example';

/** The worker starts a nudge under his standing yes (`task_worker.py follow-up`); false when the Journal refuses it. */
const nudges = (d: Doors, run: WorkRun, to: string) => workReport(d, run, 'attempted', {
  what: `Nudging ${to} about the receipt`,
  followUp: { to, subject: 'Re: November rent receipt', body: 'Hello again, just checking on the November receipt. Thank you, Adamya' },
}).then(() => workReport(d, run, 'progress', { did: `Nudged ${to}.` }), () => null).then((sent) => sent !== null);

/** `n` days pass, the next reply check claims the task, and the worker tries a nudge to `to`; then the task waits again. */
async function laterNudges(d: Doors, n: number, ...to: string[]): Promise<boolean[]> {
  await d.daysPass(n);
  const run = (await claimTask(d))!;
  const sent = [];
  for (const one of to) sent.push(await nudges(d, run, one));
  await workReport(d, run, 'waiting', { on: 'Maple Court office' });
  return sent;
}

export default {
  result: 'tasks.follow-up',
  ways: {
    async 'he approves the receipt email with follow-ups, and the office stays silent'(d) {
      const { itemId } = await approvedWithFollowUps(d);
      const run = (await claimTask(d))!;
      await workReport(d, run, 'attempted', { what: 'Sending the approved email', itemId });
      await workReport(d, run, 'progress', { did: `Emailed ${OFFICE}.`, itemId });
      expect(!(await nudges(d, run, OFFICE)), 'A nudge went out before anyone looked for a reply.');
      await workReport(d, run, 'waiting', { on: 'Maple Court office' });
      const [other, soon] = await laterNudges(d, 1, 'manager@maplecourt.example', OFFICE);
      expect(!other, 'A nudge went to someone other than the person you emailed.');
      expect(!soon, 'A nudge went out a day after the last message, not three.');
      const allowed = [...await laterNudges(d, 3, OFFICE), ...await laterNudges(d, 3, OFFICE), ...await laterNudges(d, 3, OFFICE)];
      expect(allowed.every(Boolean), 'A nudge you allowed, three days after the last message, was refused.');
      expect(!(await laterNudges(d, 3, OFFICE))[0], 'Nudges kept going after the number you allowed was used.');
    },
  },
} satisfies AppCheck;

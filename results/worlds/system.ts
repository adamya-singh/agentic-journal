// Worlds for the System results, built through doors only.
import { world } from '../kit/checks';

/** An ordinary week: three tasks of his, none handed to the agent, nothing waiting on him. */
export const quietWeek = world(async (d) => {
  for (const [task, days] of [['Pay the electric bill', 4], ['Book the dentist appointment', 9], ['Sort the winter clothes', 0]] as const) {
    await d.post('/api/tasks/add', { task, listType: 'have-to-do', ...(days ? { dueDate: d.today(days) } : {}) });
  }
});

/** Every message the Journal sent him on Telegram (directly, or through OpenClaw). */
export const toHim = async (d: Parameters<typeof quietWeek>[0]) =>
  (await d.sent()).filter((m) => m.via === 'telegram' || (m.via === 'openclaw' && m.args[0] === 'message'));

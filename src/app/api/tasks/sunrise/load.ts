import type { SunriseData } from '@/lib/sunrise/data';
import { localDateIso } from '@/lib/done-at';
import { shortenTask } from '@/lib/horizon';
import { formSpecFor, type FormSpec } from '@/lib/sunrise/form-spec';
import { farsideSplit } from '@/lib/sunrise/farside';
import { loadHorizon } from '../horizon/load';
import { loadTaskBriefs } from '../brief/build';
import { readCurrentTaskIds } from '../current/current-store-utils';
import { computeTodayTasksByList } from '../today/staged-sync-utils';
import { readHookWorkRecords } from '../hook-work/store';
import { readAllChatThreads, settleStaleChatTurns } from '../brief-chat/store';
import { syncChatThreadsSoon } from '../brief-chat/sync';
import { chatsGlance, chatsTalk } from '@/lib/task-chat';
import { readAllCodeSessions } from '@/lib/code-agents/store';
import { skyChats, skyTalk } from '@/lib/code-sessions-ui';
import { loadFarSide } from '../far/rank';

export type { SunriseData };

/** Everything the Sunrise hero draws, in one read. */
export function loadSunrise(now = new Date()): SunriseData {
  const horizon = loadHorizon();
  // The far side: every open task with no deadline, best payoff first. Its forms are its seats on the rings (a long
  // series takes one, so a seat can be far down the ranking) and the head of the ranking, which a folded seat or a
  // light opened from the sky reaches first. Undated tasks and wants are on the far side now, not on today's.
  const far = loadFarSide(now);
  const seats = farsideSplit(far.tasks, far.slices).ring.map((entry) => entry.task.id);
  const ids = [...new Set([
    ...[...horizon.holds, ...horizon.items, ...horizon.further].map((item) => item.id),
    ...seats, ...far.tasks.slice(0, 40).map((task) => task.id),
  ])];
  const forms: Record<string, FormSpec> = {};
  // A task's form also says how many chats it has, and whether OpenClaw (or a coding agent) is waiting on him in one.
  settleStaleChatTurns(now);
  const chats = readAllChatThreads();
  // What was said in those sessions outside the Journal is fetched behind this read, each thread at most once a
  // minute, so the next read counts an answer that is waiting on him.
  for (const taskId of ids) if (chats[taskId]) syncChatThreadsSoon(chats[taskId]);
  // Its coding sessions (Codex, Claude Code) count too, from what the links store keeps of them (no agent is asked).
  const code = readAllCodeSessions();
  for (const [taskId, brief] of loadTaskBriefs(ids, now)) {
    const glance = skyChats(chatsGlance(chats[taskId]), code[taskId], now.getTime());
    const talk = skyTalk(chatsTalk(chats[taskId]), code[taskId], now.getTime());
    forms[taskId] = { ...formSpecFor(brief), ...(glance.count > 0 ? { chats: glance } : {}), ...(talk ? { talk } : {}) };
  }

  const todayByList = computeTodayTasksByList(localDateIso(now));
  const today = [...todayByList['have-to-do'], ...todayByList['want-to-do']]
    .filter((task) => !task.isDaily)
    .map((task) => ({ id: task.id, short: shortenTask(task.text).short, completed: task.completed === true }));
  const current: Record<string, number> = {};
  for (const listType of ['have-to-do', 'want-to-do'] as const) {
    readCurrentTaskIds(listType).forEach((id, rank) => { current[id] = Math.min(current[id] ?? rank, rank); });
  }
  const started: Record<string, string> = {};
  for (const record of Object.values(readHookWorkRecords())) started[record.taskId] = record.startedAt;
  return { horizon, forms, today, current, started, far };
}

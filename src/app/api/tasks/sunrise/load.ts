import type { SunriseData } from '@/lib/sunrise/data';
import { localDateIso } from '@/lib/done-at';
import { shortenTask } from '@/lib/horizon';
import { formSpecFor, type FormSpec } from '@/lib/sunrise/form-spec';
import { farsideHalves } from '@/lib/sunrise/farside';
import { loadHorizon } from '../horizon/load';
import { loadTaskBriefs } from '../brief/build';
import { readCurrentTaskIds } from '../current/current-store-utils';
import { computeTodayTasksByList } from '../today/staged-sync-utils';
import { readHookWorkRecords } from '../hook-work/store';
import { readBlocks } from '@/lib/hook-work';
import { readAllChatThreads, settleStaleChatTurns } from '../brief-chat/store';
import { syncChatThreadsSoon } from '../brief-chat/sync';
import { chatsGlance, chatsTalk } from '@/lib/task-chat';
import { readAllCodeSessions } from '@/lib/code-agents/store';
import { skyChats, skyTalk } from '@/lib/code-sessions-ui';
import { loadFarSide } from '../far/rank';
import { jobThreadId } from '@/lib/interviews/thread';
import { readThreads } from '../../jobs/thread/store';
import { cachedThread } from '../../jobs/thread/load';
import { formMoved, showsMoved } from '@/lib/sunrise/step-advance-view';

export type { SunriseData };

/** Everything the Sunrise hero draws, in one read. */
export function loadSunrise(now = new Date()): SunriseData {
  const horizon = loadHorizon();
  // The far side: every open task with no deadline, best payoff first. Its forms are its seats on the rings, above
  // the horizon and under the sun (a long series takes one, so a seat can be far down the ranking), and the head of
  // the ranking, which a folded seat or a light opened from the sky reaches first. Undated tasks and wants are on the far side now, not on today's.
  const far = loadFarSide(now);
  const halves = farsideHalves(far.tasks, far.slices);
  const seats = [...halves.above.ring, ...halves.under.ring].map((entry) => entry.task.id);
  const ids = [...new Set([
    ...[...horizon.holds, ...horizon.items, ...horizon.further].map((item) => item.id),
    ...seats, ...far.tasks.slice(0, 40).map((task) => task.id),
  ])];
  const forms: Record<string, FormSpec> = {};
  // The steps of adopted job threads: their chats and coding sessions are kept under the job's workspace id.
  const threadRecords = readThreads();
  const adopted = Object.entries(threadRecords).filter(([, record]) => !!record.adoptedAt);
  const threads: Record<string, string> = {};
  for (const [listingId, record] of adopted) for (const step of record.steps ?? []) threads[step] = jobThreadId(listingId);
  const chatsOf = (taskId: string) => threads[taskId] ?? taskId;
  // A task's form also says how many chats it has, and whether OpenClaw (or a coding agent) is waiting on him in one.
  settleStaleChatTurns(now);
  const chats = readAllChatThreads();
  // What was said in those sessions outside the Journal is fetched behind this read, each thread at most once a
  // minute, so the next read counts an answer that is waiting on him.
  for (const id of new Set(ids.map(chatsOf))) if (chats[id]) syncChatThreadsSoon(chats[id]);
  // Its coding sessions (Codex, Claude Code) count too, from what the links store keeps of them (no agent is asked).
  const code = readAllCodeSessions();
  // A job's chats are shown under one of its open steps only, the first on the sky, not under every step.
  const bubbled = new Set<string>();
  // The work in each task's workspace, as he and OpenClaw left it: the steps behind a form come from its checklist.
  const works = readHookWorkRecords();
  for (const [taskId, brief] of loadTaskBriefs(ids, now)) {
    const id = chatsOf(taskId);
    const shows = id === taskId || !bubbled.has(id);
    if (id !== taskId) bubbled.add(id);
    const glance = skyChats(chatsGlance(shows ? chats[id] : undefined), shows ? code[id] : undefined, now.getTime());
    const talk = shows ? skyTalk(chatsTalk(chats[id]), code[id], now.getTime()) : null;
    forms[taskId] = { ...formSpecFor(brief, readBlocks(works[taskId]?.body)), ...(glance.count > 0 ? { chats: glance } : {}), ...(talk ? { talk } : {}) };
  }
  // A step OpenClaw or an employer's email just made, moving its job on, says so on its form, with its Undo, until
  // it starts (lib/sunrise/step-advance-view.ts). It is on the sky, so it is still open and the move can be taken back.
  for (const [listingId, record] of Object.entries(threadRecords)) {
    const last = record.lastAdvance;
    if (!last?.nextTaskId || !forms[last.nextTaskId]) continue;
    const start = last.next?.dueTimeStart;
    const move = {
      at: last.at, by: last.by, proof: last.proof, doneTaskId: last.doneTaskId, doneText: last.doneText, doneAt: last.doneAt,
      nextTaskId: last.nextTaskId, ...(last.nextDueDate ? { nextDueDate: last.nextDueDate } : {}),
      ...(start ? { nextDueTime: last.next?.dueTimeEnd ? `${start}–${last.next.dueTimeEnd}` : start } : {}), undoable: true,
    };
    const moved = showsMoved(move, now.getTime()) ? formMoved(listingId, move) : null;
    if (moved) forms[last.nextTaskId] = { ...forms[last.nextTaskId], moved };
  }
  // A job with no open step on the sky has no form to carry its chats: one waiting on him is listed in OpenClaw's tray.
  const threadChats: NonNullable<SunriseData['threadChats']> = [];
  for (const [listingId, record] of adopted) {
    const id = jobThreadId(listingId);
    if ((record.steps ?? []).some((step) => forms[step])) continue;
    const glance = skyChats(chatsGlance(chats[id]), code[id], now.getTime());
    if (glance.waiting === 0) continue;
    let title = '';
    try { const thread = cachedThread(id); if (thread) title = `${thread.company}: ${thread.role}`; } catch { /* named by its id */ }
    threadChats.push({ id, title: title || 'A job', waiting: glance.asks === true, unread: glance.waiting });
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
  for (const record of Object.values(works)) started[record.taskId] = record.startedAt;
  return { horizon, forms, today, current, started, far, threads, ...(threadChats.length > 0 ? { threadChats } : {}) };
}

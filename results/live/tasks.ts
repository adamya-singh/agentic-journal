import type { LateChecksFile } from '@/app/api/tasks/late-check/store';
import type { TaskWorkFile } from '@/app/api/tasks/work/store';
import type { BookmarkFolderStore, BookmarkSource, BookmarkState } from '@/lib/bookmarks/types';
import { assignedSliceKeys, farDomain } from '@/lib/far-side/build';
import type { FarSideFile } from '@/lib/far-side/types';
import { impliedOaDue, parseDue } from '@/lib/horizon';
import type { TaskChatThread } from '@/lib/task-chat';
import type { Task, TasksData } from '@/lib/types';
import { jobOff, ranOkWithin } from '../kit/jobs';
import { labelCheck } from '../kit/labels';
import { rateReading } from '../kit/rate';
import type { CronJob, LiveCheck, LiveContext, LiveReading } from '../kit/types';
import { after, clock, DAY_MS, day, HOUR_MS, latest, num, oldest, plural } from '../kit/words';

/** Late checks (src/lib/late-check.ts): 3 days overdue makes a task due one; a settled check is redone after 7 days. */
const LATE_AFTER_MS = 3 * DAY_MS;
const LATE_RECHECK_MS = 7 * DAY_MS;
/** A thinking check older than this has died (LATE_THINKING_TIMEOUT_MS in late-check/store.ts). */
const LATE_THINKING_MS = 12 * 60_000;
/** A chat turn gives up after 10 minutes and the Journal settles it a minute later (src/lib/task-chat.ts). */
const CHAT_SETTLED_MS = 11 * 60_000;
/** The Openclaw folder is asked for from X every 3 days; a day more allows one missed pass. */
const X_REFRESH_WITHIN_MS = 4 * DAY_MS;

/** tasks/brief-chats.json (src/lib/task-chat.ts): each task's chat threads. */
interface BriefChatsFile { threads: Record<string, TaskChatThread[]> }

/** tasks/{have,want}-to-do.json (src/app/api/tasks/today/today-store-utils.ts): his open tasks, nested ones too. */
export function openTasks(ctx: LiveContext): { task: Task; listType: 'have-to-do' | 'want-to-do' }[] {
  const out: { task: Task; listType: 'have-to-do' | 'want-to-do' }[] = [];
  for (const listType of ['have-to-do', 'want-to-do'] as const) {
    const walk = (list: Task[]) => list.forEach((task) => {
      if (!task.completed) out.push({ task, listType });
      walk(task.childTasks ?? []);
    });
    walk(ctx.json<TasksData>(`tasks/${listType}.json`)?.tasks ?? []);
  }
  return out;
}

/** tasks/task-work.json (src/app/api/tasks/work/store.ts): the tasks handed to OpenClaw and what each waits on. */
const taskWork = (ctx: LiveContext) => ctx.json<TaskWorkFile>('tasks/task-work.json');

/** A scheduled OpenClaw job that must have had an ok run within `withinMs`. */
function jobRan(job: CronJob | null, what: string, withinMs: number, now: Date): LiveReading {
  if (!job?.enabled) return jobOff(job, `The ${what} job`);
  const last = job.lastOkAt;
  const skipped = job.consecutiveSkipped;
  const skips = skipped === 1 ? 'last run was skipped' : `last ${plural(skipped, 'run')} were skipped`;
  if (ranOkWithin(job, withinMs, now)) {
    return { state: 'arriving', detail: `The ${what} last ran ${day(last!)} at ${clock(last!)}${skipped ? `; its ${skips}` : ''}.`, lastArrivedAt: last };
  }
  const none = last ? `The ${what} has not run since ${day(last)}.` : `The ${what} has never run.`;
  const why = skipped ? ` Its ${skips}.` : job.lastError ? ` ${job.lastError}` : '';
  return { state: 'not-arriving', detail: `${none}${why}`, since: last && after(last, withinMs), lastArrivedAt: last };
}

export const checks: LiveCheck[] = [
  {
    // The Task Worker job runs every 6 hours (agent-skills agentic-journal-task-worker): two runs may be missed.
    result: 'tasks.worker-step',
    check(ctx) {
      return jobRan(ctx.cron('agentic-journal.task-worker.v1'), 'Task Worker', 12 * HOUR_MS, ctx.now);
    },
  },
  {
    // A waiting task is claimed for a reply check at its checkAfter, by the next Task Worker run (src/lib/task-work.ts).
    result: 'tasks.reply-check',
    check(ctx) {
      const waiting = Object.values(taskWork(ctx)?.records ?? {}).filter((r) => r.status === 'waiting' && r.waiting);
      const late = waiting.filter((r) => ctx.now.getTime() - Date.parse(r.waiting!.checkAfter) > DAY_MS);
      const checked = latest(waiting.flatMap((r) => r.history.filter((h) => h.why === 'claimed (reply-check)').map((h) => h.at)));
      if (late.length) {
        const due = oldest(late.map((r) => r.waiting!.checkAfter));
        return { state: 'not-arriving', detail: `${plural(late.length, 'reply check')} overdue; the oldest was due ${day(due)}.`, since: due, lastArrivedAt: checked };
      }
      if (!waiting.length) return { state: 'arriving', detail: 'No task is waiting on a reply.', lastArrivedAt: checked };
      const next = oldest(waiting.map((r) => r.waiting!.checkAfter));
      return { state: 'arriving', detail: `${plural(waiting.length, 'task')} waiting on a reply; the next check is ${day(next)}.`, lastArrivedAt: checked };
    },
  },
  {
    // A Progress line "- **Waiting on:** …" (src/lib/task-progress.ts) should come with a task-work record that checks
    // for the reply. A task with no record, or a resting one, is never looked at again.
    result: 'tasks.waiting-tracked',
    check(ctx) {
      const records = taskWork(ctx)?.records ?? {};
      const says = openTasks(ctx).filter(({ task }) => /^- \*\*Waiting on:\*\*\s*\S/im.test(task.notesMarkdown ?? ''));
      const lost = says.filter(({ task }) => !records[task.id] || records[task.id].status === 'resting');
      if (lost.length) {
        return { state: 'not-arriving', detail: `${plural(lost.length, 'task')} waiting on someone with no check scheduled: ${lost[0].task.text}` };
      }
      return { state: 'arriving', detail: `All ${plural(says.length, 'task')} that wait on someone have a check scheduled.` };
    },
  },
  {
    // The far side's writer makes a task for each post in his Openclaw folder on X, and asks for the folder from X again
    // every 3 days (src/lib/action-cards/digest.ts); the passes run at 07:30 and 17:30.
    result: 'tasks.far-x',
    check(ctx) {
      const folders = ctx.json<BookmarkFolderStore>('bookmarks/folders.json');
      const folder = folders?.folders.find((f) => f.name.trim().toLowerCase() === 'openclaw');
      if (!folders || !folder) return { state: 'unknown', detail: 'There is no Openclaw folder among your X bookmarks.' };
      const far = ctx.json<FarSideFile>('tasks/far-side.json');
      const made = new Set(Object.values(far?.origin ?? {}).flatMap((o) => [o.key, o.post?.url]));
      const sources = ctx.json<Record<string, BookmarkSource>>('bookmarks/sources.json') ?? {};
      const inFolder = new Set([
        ...Object.entries(folders.membership).filter(([, ids]) => ids.includes(folder.id)).map(([post]) => post),
        ...(folders.web?.[folder.id]?.ids ?? []),
      ]);
      // Posts the Journal has the text of: the writer sees only these (readOpenclawFolder).
      const posts = Object.entries(sources).filter(([, s]) => inFolder.has(s.id));
      const missing = posts.filter(([key, s]) => !made.has(`x:${key}`) && !made.has(s.url) && !far?.withdrawn[`x:${key}`]);
      const lastRefresh = folders.folderSyncedAt?.[folder.id] ?? folders.syncedAt;
      // A folder never read from X is as stale as one read too long ago.
      const stale = !lastRefresh || ctx.now.getTime() - Date.parse(lastRefresh) > X_REFRESH_WITHIN_MS;
      const newest = latest(Object.values(far?.origin ?? {}).filter((o) => o.source === 'x').map((o) => o.createdAt));
      if (missing.length) {
        return { state: 'not-arriving', detail: `${plural(missing.length, 'saved post has', 'saved posts have')} no far-side task.`, lastArrivedAt: newest };
      }
      if (stale) {
        const since = lastRefresh && after(lastRefresh, X_REFRESH_WITHIN_MS);
        const read = lastRefresh ? `last read from X ${day(lastRefresh)}` : 'never read from X';
        if (ctx.json<BookmarkState>('bookmarks/state.json')?.job?.status === 'paused') {
          return { state: 'waiting-on-you', detail: `The folder was ${read}: resume or cancel the paused bookmark import.`, since, lastArrivedAt: newest };
        }
        return { state: 'not-arriving', detail: `The Openclaw folder was ${read}.`, since, lastArrivedAt: newest };
      }
      return { state: 'arriving', detail: `All ${plural(posts.length, 'saved post')} have a task; the folder was read from X ${day(lastRefresh!)}.`, lastArrivedAt: newest };
    },
  },
  {
    // OpenClaw places 30 tasks a turn, a turn every 10 minutes and 12 a day, never 23:00-08:00 (src/app/api/tasks/far/rank.ts).
    result: 'tasks.far-ranked',
    check(ctx) {
      if (process.env.FAR_RANK_DISABLED === '1') return { state: 'switched-off', detail: 'Far-side ranking is switched off (FAR_RANK_DISABLED).' };
      const far = ctx.json<FarSideFile>('tasks/far-side.json');
      if (!far) return { state: 'unknown', detail: 'The far side has no file yet.' };
      const list = (name: string) => ctx.json<TasksData>(`tasks/${name}.json`)?.tasks ?? [];
      const keys = assignedSliceKeys(far);
      const domain = farDomain(list('have-to-do'), list('want-to-do'));
      const unplaced = domain.filter(({ task }) => !keys.has(far.places[task.id]?.slice ?? ''));
      const lastTurn = far.meta.rankRuns?.lastAt;
      if (!unplaced.length) {
        return { state: 'arriving', detail: `All ${plural(domain.length, 'task')} with no deadline are ranked.`, lastArrivedAt: lastTurn };
      }
      if (!lastTurn || ctx.now.getTime() - Date.parse(lastTurn) > DAY_MS) {
        const none = lastTurn ? `no ranking turn since ${day(lastTurn)}` : 'no ranking turn has ever run';
        return { state: 'not-arriving', detail: `${plural(unplaced.length, 'task')} with no deadline unranked; ${none}.`, lastArrivedAt: lastTurn };
      }
      return { state: 'arriving', detail: `${plural(unplaced.length, 'new task waits', 'new tasks wait')} for the next ranking turn; the last ran ${day(lastTurn)} at ${clock(lastTurn)}.`, lastArrivedAt: lastTurn };
    },
  },
  {
    // A task 3 days overdue is checked by OpenClaw (4 a day, src/app/api/tasks/late-check/run.ts); he accepts or
    // declines its verdict. A day is allowed for the queue. Tasks whose own part is done and only wait are left out.
    result: 'tasks.overdue-verdict',
    check(ctx) {
      if (process.env.LATE_CHECK_DISABLED === '1') return { state: 'switched-off', detail: 'Overdue checks are switched off (LATE_CHECK_DISABLED).' };
      const now = ctx.now.getTime();
      const waitingOnly = new Set(Object.entries(taskWork(ctx)?.records ?? {})
        .filter(([, r]) => r.status === 'waiting' && r.waiting?.partDone).map(([id]) => id));
      const records = ctx.json<LateChecksFile>('tasks/late-checks.json')?.records ?? [];
      const overdue = openTasks(ctx).flatMap(({ task, listType }) => {
        if (task.isDaily || waitingOnly.has(task.id)) return [];
        const due = parseDue(task) ?? (listType === 'have-to-do' ? impliedOaDue(task) : null);
        return due && now - due.getTime() > LATE_AFTER_MS + DAY_MS ? [{ task, due: due.toISOString() }] : [];
      });
      // An answered "looks done" card (late-check/card.ts) is no check.
      const lastOf = (taskId: string) => records.filter((r) => r.taskId === taskId && (r.from !== 'chat' || r.status === 'proposed')).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).pop();
      const asking: Task[] = [], missing: Task[] = [];
      for (const { task, due } of overdue) {
        const r = lastOf(task.id);
        const age = r ? now - Date.parse(r.updatedAt) : Infinity;
        if (r?.status === 'proposed') asking.push(task);
        else if (r?.status === 'thinking' && age < LATE_THINKING_MS) continue;
        else if (!r || r.due !== due || r.status === 'failed' || r.status === 'thinking' || age > LATE_RECHECK_MS + DAY_MS) missing.push(task);
      }
      const last = latest(records.map((r) => r.updatedAt));
      if (missing.length) {
        const more = asking.length ? `; ${num(asking.length)} more await your answer` : '';
        return { state: 'not-arriving', detail: `${plural(missing.length, 'overdue task')} with no verdict or check${more}: ${missing[0].text}`, lastArrivedAt: last };
      }
      if (asking.length) {
        return { state: 'waiting-on-you', detail: `${plural(asking.length, 'overdue verdict waits', 'overdue verdicts wait')} for you to accept or decline: ${asking[0].text}`, lastArrivedAt: last };
      }
      return { state: 'arriving', detail: `All ${plural(overdue.length, 'task')} overdue 3 days or more have a verdict.`, lastArrivedAt: last };
    },
  },
  {
    // A settled check stays in tasks/late-checks.json for 30 days (KEEP_CLOSED_MS in late-check/store.ts). The "looks
    // done" cards in there come from chats and are no overdue verdicts.
    result: 'tasks.verdict-agreed',
    check(ctx) {
      const records = ctx.json<LateChecksFile>('tasks/late-checks.json')?.records ?? [];
      const answered = records.flatMap((r) => (!r.card && (r.status === 'accepted' || r.status === 'declined') ? [{ good: r.status === 'accepted', at: r.updatedAt }] : []));
      return rateReading(answered, {
        last: 20,
        floor: 0.8,
        min: 10,
        words: (good, of) => `You accepted ${num(good)} of the last ${num(of)} overdue verdicts`,
      });
    },
  },
  {
    // The heartbeat runs hourly and is skipped while a cron job or a request is in flight.
    result: 'tasks.heartbeat',
    check(ctx) {
      return jobRan(ctx.cron('heartbeat:main'), 'heartbeat', DAY_MS, ctx.now);
    },
  },
  {
    // A turn ends with OpenClaw's reply or with `error` set, which the chat shows (src/lib/task-chat.ts).
    result: 'tasks.chat-answers',
    check(ctx) {
      const now = ctx.now.getTime();
      const threads = Object.values(ctx.json<BriefChatsFile>('tasks/brief-chats.json')?.threads ?? {}).flat();
      const asked = threads.flatMap((t) => t.messages.filter((m) => m.role === 'you' && now - Date.parse(m.at) < DAY_MS));
      const silent = threads.filter((t) => {
        const last = t.messages[t.messages.length - 1];
        return last?.role === 'you' && !t.pendingSince && !t.error && now - Date.parse(last.at) < DAY_MS && now - Date.parse(last.at) > CHAT_SETTLED_MS;
      });
      const replied = latest(threads.flatMap((t) => t.messages.filter((m) => m.role === 'openclaw').map((m) => m.at)));
      if (silent.length) {
        return { state: 'not-arriving', detail: `${plural(silent.length, 'task chat')} got no reply and no failure message: ${silent[0].title}`, lastArrivedAt: replied };
      }
      return { state: 'arriving', detail: `${plural(asked.length, 'message')} in task chats in the last day; none went unanswered.`, lastArrivedAt: replied };
    },
  },
  {
    // One Telegram message a day from 09:00 tells him of new items (src/app/api/tasks/work/notify.ts): an item raised
    // just after it waits a day.
    result: 'tasks.needs-me-notice',
    check(ctx) {
      if (process.env.TASK_WORKER_NOTIFY_DISABLED === '1' || process.env.TASK_WORKER_DISABLED === '1') {
        return { state: 'switched-off', detail: 'Task worker Telegram messages are switched off.' };
      }
      const file = taskWork(ctx);
      const told = file?.meta.lastNotifiedAt;
      const pending = Object.values(file?.records ?? {}).filter((r) => r.status === 'needs-you').flatMap((r) => r.items.filter((i) => i.status === 'pending'));
      const untold = pending.filter((i) => !i.notifiedAt && ctx.now.getTime() - Date.parse(i.createdAt) > DAY_MS + HOUR_MS);
      if (untold.length) {
        const since = oldest(untold.map((i) => i.createdAt));
        return { state: 'not-arriving', detail: `${plural(untold.length, 'thing')} waiting on you since ${day(since)} never reached Telegram.`, since, lastArrivedAt: told };
      }
      const last = told ? ` The last message was ${day(told)}.` : '';
      return { state: 'arriving', detail: `${pending.length ? `${plural(pending.length, 'thing needs', 'things need')} you; you were told.` : 'Nothing needs you now.'}${last}`, lastArrivedAt: told };
    },
  },
  labelCheck('tasks.far-noticed', 0.8),
  labelCheck('tasks.chat-concise', 0.8),
];

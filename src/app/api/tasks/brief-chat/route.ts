import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isOpenClawCliAvailable } from '@/lib/openclaw-cron';
import { listOpenClawModels, OpenClawTurnTimeout, runOpenClawAgentTurn, setOpenClawSessionPicks } from '@/lib/openclaw-agent';
import { canThinkAt, hasModel, isModelKey, isThinkingLevel, modelInUse } from '@/lib/openclaw-models';
import { fromThisApp } from '@/lib/same-origin';
import {
  buildChatTurnMessage,
  chatTitleOf,
  liveChat,
  CHAT_DELETE_UNDO_MS,
  chatState,
  chatSummary,
  chatTitle,
  latestChat,
  listChats,
  markChatSeen,
  markChatUnread,
  newChatThread,
  parseSurfaceRef,
  recordChatReply,
  settleStalePending,
  CHAT_MODEL_TIMED_OUT,
  CHAT_TIMED_OUT,
  CHAT_TURN_TIMEOUT_MS,
  MAX_CHAT_MESSAGE,
  type TaskChatThread,
} from '@/lib/task-chat';
import { workspaceApiHelp, workspaceBrief, workspaceSignature, type PageNews } from '@/lib/task-workspace';
import { eventsAfter, PAGE_EVENTS_TOLD } from '@/lib/task-page-live';
import { readPageEvents } from '../files/events/store';
import { withImagesNote } from '@/lib/chat-images';
import { chatImages, ImageError, readChatPost, saveChatImages } from '@/lib/chat-images-store';
import { loadTaskBrief, workspaceRef } from '../brief/build';
import { adoptedThreadOf } from '../../jobs/thread/load';
import { loadWorkspace } from '../workspace/load';
import { projectChatOf } from '@/lib/experiments/types';
import { readTaskPicks, setTaskPicks, type TaskChatPicks } from './models';
import { mutateChatThreads, readChatThreads, settleStaleChatTurns } from './store';
import { chatSummaryWithWork, chatViewWithWork, removeChatRuns } from './runs';
import { forgetRewinds, rewindChat, rewindPlan, RewindError, undoRewind } from './rewind';
import { dropThreadSnaps, takeSnapshot } from './rewind-store';
import { abortChatRun, chatSyncFailed, syncChatThread, syncChatThreadsSoon } from './sync';

// How often an open thread is brought up to date with its OpenClaw session, and how long Dawn's chat waits for that.
const OPEN_THREAD_SYNC_MS = 4000;
const DAWN_SYNC_WAIT_MS = 2500;
// While a turn is out its steps are read as often as the history can be: the chat shows them as they happen.
const WORKING_SYNC_MS = 1200;
const syncEvery = (thread: TaskChatThread) => (chatState(thread) === 'working' ? WORKING_SYNC_MS : OPEN_THREAD_SYNC_MS);
// Turns he stopped: the turn that comes back empty-handed is not a failure.
const sharedStops = globalThis as typeof globalThis & { __briefChatStops?: Set<string> };
const stopped: Set<string> = (sharedStops.__briefChatStops ??= new Set());
/** A thread as the page gets it; `outside` says its session's history could not be read just now. */
const viewOf = (thread: TaskChatThread) => ({ ...chatViewWithWork(thread), ...(chatSyncFailed(thread.sessionKey) ? { outside: 'unreachable' as const } : {}) });

const BodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('send'), taskId: z.string().min(1), text: z.string().trim().max(MAX_CHAT_MESSAGE).default(''),
    threadId: z.string().min(1).optional(), fresh: z.boolean().optional(), about: z.unknown().optional(),
  }),
  z.object({ action: z.literal('new'), taskId: z.string().min(1), about: z.unknown().optional() }),
  z.object({ action: z.literal('seen'), taskId: z.string().min(1), threadId: z.string().min(1) }),
  z.object({ action: z.literal('unread'), taskId: z.string().min(1), threadId: z.string().min(1) }),
  z.object({ action: z.literal('stop'), taskId: z.string().min(1), threadId: z.string().min(1).optional() }),
  z.object({ action: z.literal('model'), taskId: z.string().min(1), model: z.string().max(120).nullable(), threadId: z.string().min(1).optional() }),
  z.object({ action: z.literal('thinking'), taskId: z.string().min(1), thinking: z.string().max(20).nullable(), threadId: z.string().min(1).optional() }),
  // Rewinding a chat to before one of his messages (rewind.ts), and managing the list of chats.
  z.object({ action: z.literal('rewind-plan'), taskId: z.string().min(1), threadId: z.string().min(1), index: z.number().int().min(0).max(100_000) }),
  z.object({
    action: z.literal('rewind'), taskId: z.string().min(1), threadId: z.string().min(1), index: z.number().int().min(0).max(100_000),
    choice: z.enum(['both', 'chat', 'work']), putBack: z.array(z.string().min(1).max(4200)).max(500).default([]),
  }),
  z.object({ action: z.literal('rewind-undo'), taskId: z.string().min(1), threadId: z.string().min(1), id: z.string().regex(/^[a-z0-9]{4,40}$/) }),
  z.object({ action: z.literal('rename'), taskId: z.string().min(1), threadId: z.string().min(1), title: z.string().max(400) }),
  z.object({ action: z.literal('pin'), taskId: z.string().min(1), threadId: z.string().min(1), pinned: z.boolean() }),
  z.object({ action: z.literal('delete'), taskId: z.string().min(1), threadId: z.string().min(1) }),
  z.object({ action: z.literal('undelete'), taskId: z.string().min(1), threadId: z.string().min(1) }),
]);
const MANAGING = new Set(['rewind-plan', 'rewind', 'rewind-undo', 'rename', 'pin', 'delete', 'undelete']);

/**
 * Chats he deleted whose Undo has passed: their record, their turns' steps and their rewind snapshots are removed.
 * The OpenClaw session itself stays, in OpenClaw's own app.
 */
export function purgeDeletedChats(taskId: string, now = Date.now()): void {
  const gone = readChatThreads(taskId).filter((t) => t.deletedAt && now - Date.parse(t.deletedAt) > CHAT_DELETE_UNDO_MS);
  if (gone.length === 0) return;
  const ids = new Set(gone.map((t) => t.id));
  mutateChatThreads((all) => {
    const left = (all[taskId] ?? []).filter((t) => !ids.has(t.id));
    if (left.length) all[taskId] = left; else delete all[taskId];
  });
  for (const t of gone) {
    removeChatRuns(t.sessionKey);
    forgetRewinds(taskId, t.id);
    void dropThreadSnaps(taskId, t.id).catch((error) => console.warn(`brief chat ${taskId}: could not drop a deleted chat’s snapshots:`, error instanceof Error ? error.message : error));
  }
}

/**
 * Puts what is picked for the task (its model, how hard it thinks) on one chat's OpenClaw session, where that is
 * not what is already there, so the chat runs on it wherever it is continued and OpenClaw's own app shows it
 * picked. If OpenClaw does not take it, the chat keeps what it had and the next turn tries again.
 */
async function pickOnSession(taskId: string, threadId: string, sessionKey: string, wanted: TaskChatPicks): Promise<void> {
  const thread = readChatThreads(taskId).find((t) => t.id === threadId);
  if (!thread || thread.sessionKey !== sessionKey) return;
  const model = (thread.modelSet ?? null) !== wanted.model;
  const thinking = (thread.thinkingSet ?? null) !== wanted.thinking;
  if (!model && !thinking) return;
  if (!(await setOpenClawSessionPicks(sessionKey, { ...(model ? { model: wanted.model } : {}), ...(thinking ? { thinkingLevel: wanted.thinking } : {}) }))) return;
  mutateChatThreads((all) => {
    const t = (all[taskId] ?? []).find((candidate) => candidate.id === threadId);
    if (!t || t.sessionKey !== sessionKey) return;
    if (model) { if (wanted.model) t.modelSet = wanted.model; else delete t.modelSet; }
    if (thinking) { if (wanted.thinking) t.thinkingSet = wanted.thinking; else delete t.thinkingSet; }
  });
}

/**
 * GET /api/tasks/brief-chat?id=<taskId>
 *   The task's most recent chat with OpenClaw, or null before the first message.
 * GET /api/tasks/brief-chat?id=<taskId>&list=1[&thread=<threadId>]
 *   { threads, thread, model, thinking }: every chat of the task that has something in it, most recent first, each
 *   with its title, last line and state (working, waiting on him, idle); the one asked for, in full, or null; and
 *   the OpenClaw model and thinking effort picked for the task's chats, each null for OpenClaw's default.
 * Reading never marks a chat as seen.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const asked = params.get('id');
  if (!asked) return NextResponse.json({ success: false, error: 'Missing id' }, { status: 400 });
  // A step of a job's thread keeps its chats in the thread's workspace (one small file is read to know).
  const taskId = adoptedThreadOf(asked) ?? asked;
  settleStaleChatTurns(new Date(), taskId);
  purgeDeletedChats(taskId);
  const threads = readChatThreads(taskId).filter((t) => !t.deletedAt);
  if (!params.has('list')) {
    // Dawn's chat reads once when it opens: give the session's history a moment to arrive, then answer either way.
    let latest = latestChat(threads);
    if (latest && latest.messages.length > 0) {
      const synced = syncChatThread(latest, syncEvery(latest));
      const changed = await Promise.race([synced, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), DAWN_SYNC_WAIT_MS))]);
      if (changed) latest = latestChat(readChatThreads(taskId));
    }
    return NextResponse.json({ success: true, data: latest ? viewOf(latest) : null });
  }
  const wanted = params.get('thread');
  const thread = wanted ? threads.find((t) => t.id === wanted) : undefined;
  // What was said in these sessions outside the Journal is fetched behind this answer; the next read has it.
  if (thread) void syncChatThread(thread, syncEvery(thread));
  // A chat that is working says what it is doing in the list too.
  for (const t of threads) if (t !== thread && t.messages.length > 0 && chatState(t) === 'working') void syncChatThread(t, OPEN_THREAD_SYNC_MS);
  syncChatThreadsSoon(threads);
  return NextResponse.json({ success: true, data: { threads: listChats(threads).map((t) => chatSummaryWithWork(t)), thread: thread ? viewOf(thread) : null, ...readTaskPicks(taskId) } });
}

/**
 * POST /api/tasks/brief-chat
 * { action: 'send', taskId, text, threadId?, fresh?, about? }
 *     Send a message; OpenClaw's answer lands in the thread (poll GET). With threadId it goes to that chat; with
 *     fresh it starts a new one; with neither it goes to the task's most recent chat, or starts the first.
 *     With images it is multipart: this JSON in the `body` field and the images as `images` files (at most 8, PNG,
 *     JPEG, WebP or GIF, each under 15 MB; lib/images/rules.ts). Then `text` may be empty. A refused image answers
 *     400 with the words the composer shows.
 *     `about` is the surface he was on ({ kind: 'work' | 'web', label, url? }). OpenClaw is told of the task's
 *     workspace with the turn: how it works the first time, how it stands whenever it changed, and the tab he is on.
 * { action: 'new', taskId, about? }      a new, empty chat in a fresh OpenClaw session; the others are kept
 * { action: 'seen', taskId, threadId }   he has this chat open: it no longer waits on him
 * { action: 'unread', taskId, threadId } he marks it unread: it waits on him again until he opens it
 * { action: 'stop', taskId, threadId? }   stop the turn that is out in that chat (or the task's most recent one)
 * { action: 'model', taskId, model, threadId? }
 *     Pick the OpenClaw model for this task's chats ("provider/model", one of GET /api/openclaw/models), or null
 *     for OpenClaw's default. Every later message from the task's workspace runs on it. With threadId, that
 *     chat's OpenClaw session is given the pick straight away. A thinking effort picked before that the new
 *     model cannot think at is taken off. → { model, thinking }
 * { action: 'thinking', taskId, thinking, threadId? }
 *     Pick how hard the model thinks in this task's chats (one of the model's own levels: "off", "low", "high"
 *     and so on), or null for the model's default. → { model, thinking }
 */
export async function POST(request: NextRequest) {
  try {
    let posted: Awaited<ReturnType<typeof readChatPost>>;
    try { posted = await readChatPost(request); } catch (error) {
      if (error instanceof ImageError) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      throw error;
    }
    const parsed = BodySchema.safeParse(posted.body);
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Invalid message' }, { status: 400 });
    // What changes a chat's record or OpenClaw's session beyond a message is asked only from the Journal's own pages.
    if (MANAGING.has(parsed.data.action) && !fromThisApp(request.headers)) return NextResponse.json({ success: false, error: 'Only the Journal’s own pages may change a chat this way.' }, { status: 403 });
    // Images go with a message and nothing else; a message is words, images, or both.
    if (posted.images.length && parsed.data.action !== 'send') return NextResponse.json({ success: false, error: 'Invalid message' }, { status: 400 });
    if (parsed.data.action === 'send' && !parsed.data.text && !posted.images.length) return NextResponse.json({ success: false, error: 'Invalid message' }, { status: 400 });
    // A step of a job's thread keeps its chats in the thread's workspace.
    const body = { ...parsed.data, taskId: adoptedThreadOf(parsed.data.taskId) ?? parsed.data.taskId };
    const now = new Date();

    if (body.action === 'seen' || body.action === 'unread') {
      const thread = mutateChatThreads((all) => {
        const t = (all[body.taskId] ?? []).find((candidate) => candidate.id === body.threadId);
        if (t && body.action === 'seen') markChatSeen(t, now);
        else if (t) markChatUnread(t);
        return t;
      });
      if (!thread) return NextResponse.json({ success: false, error: 'That chat is gone.' }, { status: 404 });
      return NextResponse.json({ success: true, data: viewOf(thread) });
    }

    if (body.action === 'rewind-plan' || body.action === 'rewind' || body.action === 'rewind-undo') {
      try {
        if (body.action === 'rewind-plan') return NextResponse.json({ success: true, data: await rewindPlan(body.taskId, body.threadId, body.index) });
        if (body.action === 'rewind') {
          if (body.choice !== 'work' && !isOpenClawCliAvailable()) return NextResponse.json({ success: false, error: 'OpenClaw isn’t available here.' }, { status: 503 });
          const done = await rewindChat(body.taskId, { threadId: body.threadId, index: body.index, choice: body.choice, putBack: body.putBack });
          const thread = liveChat(readChatThreads(body.taskId), body.threadId);
          return NextResponse.json({ success: true, data: { done, thread: thread ? viewOf(thread) : null } });
        }
        await undoRewind(body.taskId, { threadId: body.threadId, id: body.id });
        const thread = liveChat(readChatThreads(body.taskId), body.threadId);
        return NextResponse.json({ success: true, data: thread ? viewOf(thread) : null });
      } catch (error) {
        if (error instanceof RewindError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
        throw error;
      }
    }

    if (body.action === 'rename' || body.action === 'pin' || body.action === 'delete' || body.action === 'undelete') {
      const result = mutateChatThreads((all) => {
        const t = (all[body.taskId] ?? []).find((candidate) => candidate.id === body.threadId);
        if (!t) return 'gone' as const;
        if (body.action === 'undelete') {
          if (!t.deletedAt || Date.now() - Date.parse(t.deletedAt) > CHAT_DELETE_UNDO_MS) return 'late' as const;
          delete t.deletedAt;
          return structuredClone(t);
        }
        if (t.deletedAt) return 'gone' as const;
        if (body.action === 'rename') {
          const title = chatTitleOf(body.title);
          if (!title) return 'empty' as const;
          t.title = title;
          t.titleSet = true;
        } else if (body.action === 'pin') {
          if (body.pinned) t.pinnedAt ??= now.toISOString(); else delete t.pinnedAt;
        } else {
          if (chatState(t) === 'working') return 'working' as const;
          t.deletedAt = now.toISOString();
        }
        return structuredClone(t);
      });
      if (result === 'gone') return NextResponse.json({ success: false, error: 'That chat is gone.' }, { status: 404 });
      if (result === 'late') return NextResponse.json({ success: false, error: 'That chat was already deleted.' }, { status: 409 });
      if (result === 'empty') return NextResponse.json({ success: false, error: 'A chat’s name cannot be empty.' }, { status: 400 });
      if (result === 'working') return NextResponse.json({ success: false, error: 'This chat is working. Stop it, or wait for its answer, before you delete it.' }, { status: 409 });
      return NextResponse.json({ success: true, data: { ...chatSummary(result), ...(result.deletedAt ? { deletedAt: result.deletedAt, undoMs: CHAT_DELETE_UNDO_MS } : {}) } });
    }

    if (body.action === 'stop') {
      const threads = readChatThreads(body.taskId);
      const thread = body.threadId ? threads.find((t) => t.id === body.threadId) : latestChat(threads);
      if (!thread) return NextResponse.json({ success: false, error: 'That chat is gone.' }, { status: 404 });
      if (!isOpenClawCliAvailable()) return NextResponse.json({ success: false, error: 'OpenClaw isn’t available here.' }, { status: 503 });
      stopped.add(thread.sessionKey);
      let aborted = false;
      try { aborted = await abortChatRun(thread.sessionKey); } catch (error) { console.error(`brief chat ${body.taskId}: could not stop the turn:`, error); }
      if (!aborted) {
        stopped.delete(thread.sessionKey);
        return NextResponse.json({ success: false, error: 'There was nothing to stop, or OpenClaw could not stop it.' }, { status: 409 });
      }
      await syncChatThread(thread, 0);
      const now2 = readChatThreads(body.taskId).find((t) => t.id === thread.id) ?? thread;
      return NextResponse.json({ success: true, data: viewOf(now2) });
    }

    if (body.action === 'model' || body.action === 'thinking') {
      const had = readTaskPicks(body.taskId);
      const change: Partial<TaskChatPicks> = {};
      const setting = body.action === 'model' ? body.model : body.thinking;
      const list = setting !== null || had.thinking !== null ? await listOpenClawModels() : null;
      if (body.action === 'model') {
        if (body.model !== null) {
          if (!isModelKey(body.model)) return NextResponse.json({ success: false, error: 'That is not a model.' }, { status: 400 });
          if (!list) return NextResponse.json({ success: false, error: 'OpenClaw’s models could not be read. Try again in a moment.' }, { status: 503 });
          if (!hasModel(list, body.model)) return NextResponse.json({ success: false, error: 'OpenClaw is not set up with that model.' }, { status: 400 });
        }
        change.model = body.model;
        // An effort the new model cannot think at would be refused by it: the pick goes back to the model's own.
        if (had.thinking !== null && list && !canThinkAt(modelInUse(list, body.model), had.thinking)) change.thinking = null;
      } else {
        if (body.thinking !== null) {
          if (!isThinkingLevel(body.thinking)) return NextResponse.json({ success: false, error: 'That is not a thinking level.' }, { status: 400 });
          if (!list) return NextResponse.json({ success: false, error: 'OpenClaw’s models could not be read. Try again in a moment.' }, { status: 503 });
          if (!canThinkAt(modelInUse(list, had.model), body.thinking)) return NextResponse.json({ success: false, error: 'This model cannot think at that level.' }, { status: 400 });
        }
        change.thinking = body.thinking;
      }
      const picks = setTaskPicks(body.taskId, change);
      // The chat he has open is given the picks now, so "Continue in OpenClaw" finds them there. A chat with a
      // turn out is left alone: its next turn brings them.
      const open = body.threadId ? readChatThreads(body.taskId).find((t) => t.id === body.threadId) : undefined;
      if (open && open.messages.length > 0 && !open.pendingSince) void pickOnSession(body.taskId, open.id, open.sessionKey, picks);
      return NextResponse.json({ success: true, data: picks });
    }

    const about = parseSurfaceRef(body.about);
    if (body.action === 'new') {
      const thread = mutateChatThreads((all) => {
        const list = (all[body.taskId] ??= []);
        // A chat he opened and never wrote in is the new chat: empty ones do not pile up.
        const empty = list.find((t) => t.messages.length === 0 && !t.pendingSince);
        if (empty) { empty.updatedAt = empty.touchedAt = now.toISOString(); empty.about = about; return structuredClone(empty); }
        const made = newChatThread(body.taskId, now, about);
        list.push(made);
        return structuredClone(made);
      });
      return NextResponse.json({ success: true, data: viewOf(thread) });
    }

    if (!isOpenClawCliAvailable()) {
      return NextResponse.json({ success: false, error: 'OpenClaw isn’t available here.' }, { status: 503 });
    }
    // The images are kept beside the chats and handed to OpenClaw before the message is: a refused one sends nothing.
    let images: { names: string[]; paths: string[] } = { names: [], paths: [] };
    try { images = saveChatImages(posted.images); } catch (error) {
      if (error instanceof ImageError) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      console.error('brief chat: the images could not be kept or handed to OpenClaw:', error);
      return NextResponse.json({ success: false, error: 'The images could not be handed to OpenClaw. Try again.' }, { status: 500 });
    }
    const turn = mutateChatThreads((all) => {
      const list = (all[body.taskId] ??= []);
      let thread: TaskChatThread | undefined;
      if (body.threadId) {
        thread = liveChat(list, body.threadId);
        if (!thread) return 'gone' as const;
      } else if (!body.fresh) {
        thread = latestChat(list);
      }
      if (thread) settleStalePending(thread, now);
      if (thread?.pendingSince) return 'busy' as const;
      if (!thread) {
        thread = newChatThread(body.taskId, now, about);
        list.push(thread);
      }
      const first = thread.messages.length === 0;
      if (first) { if (!thread.titleSet) thread.title = chatTitle(body.text, images.names.length); thread.about = about ?? thread.about; }
      // A rewind can be undone until he writes in the chat again.
      const rewound = !!thread.rewound;
      delete thread.rewound;
      thread.messages.push({ role: 'you', text: body.text, at: now.toISOString(), ...(about ? { about } : {}), ...(images.names.length ? { images: images.names } : {}) });
      thread.pendingSince = now.toISOString();
      thread.updatedAt = now.toISOString();
      thread.seenAt = now.toISOString();
      delete thread.unread;
      thread.touchedAt = now.toISOString();
      thread.error = null;
      return { thread: structuredClone(thread), first, rewound };
    });
    if (turn === 'gone' || turn === 'busy') chatImages.remove(images.names);
    if (turn === 'gone') return NextResponse.json({ success: false, error: 'That chat is gone.' }, { status: 404 });
    if (turn === 'busy') return NextResponse.json({ success: false, error: 'OpenClaw is still answering.' }, { status: 409 });
    if (turn.rewound) forgetRewinds(body.taskId, turn.thread.id);

    let brief = null;
    if (turn.first) {
      try { brief = loadTaskBrief(body.taskId); } catch (error) { console.error('brief chat: could not load the brief:', error); }
    }
    // The workspace as it stands goes with the turn: in full the first time this chat hears of it (a chat begun
    // before chats knew the workspace is told on its next turn), and again whenever it changed since.
    let workspace: string | null = null;
    // On a page: what he did on it since this chat last looked, and where its cursor goes once the turn is told.
    let pageSeen: { block: string; seq: number } | null = null;
    // A project's own chats (exp-project, exp-qwen-project) are a pane of chats alone, with no Work or tabs beside
    // them: the chat is told the whole project in its brief and nothing about a workspace it has no page for.
    const paneless = projectChatOf(body.taskId) !== null;
    // Sent from the tab of an open step of a job's thread: for this turn OpenClaw is told that step's workspace, so
    // the prep it writes lands in the step. What the chat was told of the job's own workspace is left as it was.
    const step = about?.step && about.step !== body.taskId && workspaceRef(about.step) ? about.step : null;
    if (!paneless) {
      try {
        const loaded = loadWorkspace(step ?? body.taskId);
        if (loaded && step) workspace = stepWorkspace(step, about?.label ?? 'this step', loaded.view, turn.thread.workSeen === undefined, about);
        else if (loaded) {
          const told = turn.thread.workSeen;
          const page = about?.kind === 'file' && about.block ? loaded.view.pages.find((each) => each.block === about.block) : undefined;
          let news: PageNews | undefined;
          if (page) {
            const log = readPageEvents(body.taskId, page.block);
            news = { ...eventsAfter(log, turn.thread.pageSeen?.[page.block] ?? 0, PAGE_EVENTS_TOLD), now };
            if (log.length) pageSeen = { block: page.block, seq: log[log.length - 1]!.seq };
          }
          workspace = workspaceBrief(loaded.view, told === undefined ? 'rules' : told !== workspaceSignature(loaded.view) ? 'state' : 'where', about, news);
        }
      } catch (error) { console.error('brief chat: could not load the workspace:', error); }
    }
    // The workspace is kept as it is before OpenClaw's turn can change it, so the chat can be rewound with it.
    const snapAt = paneless ? null : step ?? body.taskId;
    void answer(body.taskId, turn.thread.id, turn.thread.sessionKey, turn.thread.pendingSince, buildChatTurnMessage({ brief, text: withImagesNote(body.text, images.paths), first: turn.first, about, workspace }), workspace !== null && step === null, pageSeen, snapAt);
    return NextResponse.json({ success: true, data: viewOf(turn.thread) });
  } catch (error) {
    console.error('Error handling brief-chat request:', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * What a turn sent from a step's tab says about the workspace: that the message is about that step, which has a
 * workspace of its own, how it stands, and how to read and change it. `rules` when the chat has not been told how
 * a workspace works yet.
 */
function stepWorkspace(stepId: string, label: string, view: Parameters<typeof workspaceBrief>[0], rules: boolean, about: ReturnType<typeof parseSurfaceRef>): string {
  return [
    `[He wrote this from the tab of one step of the job: "${label}", a journal task with a workspace of its own. For this turn the workspace below is that step's, not the job's: prep or work for the step goes into it. Its progress is still the job's.]`,
    workspaceBrief(view, rules ? 'rules' : 'state', about),
    ...(rules ? [] : [`[Read and change the step's workspace with these, not the job's:\n${workspaceApiHelp(stepId).join('\n')}]`]),
  ].join('\n');
}

/** Runs the turn after the response is sent; the reply (or the failure) lands in the thread. */
/** A snapshot of the workspace for rewinding (rewind-store.ts); a failure leaves that message without one, nothing more. */
async function snapshotTurn(workspaceId: string, taskId: string, threadId: string, kind: 'send' | 'after', turn: string): Promise<void> {
  const started = Date.now();
  try {
    // A step's workspace is kept for the job's chats and the step's own: only the task's own store drops the
    // snapshots of chats that are gone; any other is left to age out.
    const liveThreads = workspaceId === taskId ? readChatThreads(taskId).filter((t) => !t.deletedAt).map((t) => t.id) : undefined;
    await takeSnapshot(workspaceId, { threadId, kind, turn, liveThreads });
    const took = Date.now() - started;
    if (took > 2000) console.warn(`brief chat ${taskId}: the workspace snapshot (${kind}) took ${took} ms`);
  } catch (error) {
    console.warn(`brief chat ${taskId}: could not keep the workspace for rewinding (${kind}):`, error instanceof Error ? error.message : error);
  }
}

async function answer(taskId: string, threadId: string, sessionKey: string, sentAt: string | null, message: string, toldWorkspace = false, pageSeen: { block: string; seq: number } | null = null, snapAt: string | null = null): Promise<void> {
  let reply: string | null = null;
  let error: string | null = null;
  // Before OpenClaw can write: the workspace as it was when he sent the message.
  if (snapAt && sentAt) await snapshotTurn(snapAt, taskId, threadId, 'send', sentAt);
  try {
    // What he picked for this task's chats (the model, how hard it thinks): on the session (so it holds wherever
    // the chat goes on) and on the turn itself (so it holds even if the session could not be told).
    const picks = readTaskPicks(taskId);
    await pickOnSession(taskId, threadId, sessionKey, picks);
    reply = await runOpenClawAgentTurn({ message, sessionKey, timeoutMs: CHAT_TURN_TIMEOUT_MS, ...(picks.model ? { model: picks.model } : {}), ...(picks.thinking ? { thinking: picks.thinking } : {}) });
  } catch (err) {
    if (stopped.has(sessionKey)) error = 'You stopped this turn.';
    else if (err instanceof OpenClawTurnTimeout) {
      // Not a failure: the turn was still working when its time ran out, and its session keeps what it found. One
      // model call over OpenClaw's own limit (its "provider" phase) stops the turn long before the Journal's limit.
      console.warn(`brief chat ${taskId}: OpenClaw turn ran out of time${err.phase ? ` (${err.phase})` : ''} (${sessionKey})`);
      error = err.phase === 'provider' ? CHAT_MODEL_TIMED_OUT : CHAT_TIMED_OUT;
    } else {
      console.error(`brief chat ${taskId}: OpenClaw turn failed:`, err);
      error = 'OpenClaw couldn’t answer. Try again, or continue in OpenClaw.';
    }
  }
  stopped.delete(sessionKey);
  // And as the turn left it: what changed in between is this chat's doing.
  if (snapAt && sentAt) await snapshotTurn(snapAt, taskId, threadId, 'after', sentAt);
  // What the workspace holds now that the turn is over is what this chat knows: its own changes are not news to it.
  let workSeen: string | null = null;
  if (toldWorkspace && !error) {
    try { const loaded = loadWorkspace(taskId); if (loaded) workSeen = workspaceSignature(loaded.view); } catch { /* it is told again next turn */ }
  }
  mutateChatThreads((all) => {
    const t = (all[taskId] ?? []).find((candidate) => candidate.id === threadId);
    if (!t || t.sessionKey !== sessionKey) return;
    const at = new Date().toISOString();
    if (workSeen) t.workSeen = workSeen;
    // What he did on the page up to this turn is now known to the chat: next time it hears only what is newer.
    if (pageSeen && !error) t.pageSeen = { ...t.pageSeen, [pageSeen.block]: pageSeen.seq };
    // `pendingSince` names the turn that is out. If it is no longer this one, the turn was given
    // up on or a newer one is out: its answer is still recorded, but it settles nothing.
    if (t.pendingSince === sentAt) {
      t.pendingSince = null;
      t.error = error;
    } else if (reply && !t.pendingSince) {
      t.error = null;
    }
    t.updatedAt = at;
    if (reply) recordChatReply(t, reply, at);
  });
  // The turn has settled: pick up anything said in the session meanwhile, from the Journal or not.
  void syncChatThread({ taskId, id: threadId, sessionKey }, 0);
}

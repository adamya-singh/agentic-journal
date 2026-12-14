import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  adoptSession, agentLogin, agentModels, agentOwnSettings, agentStatus, answerApproval, answerQuestion, archiveSession, cancelLogin, HubError, interruptSession, markSessionSeen,
  nativeSessions, refreshTask, renameSession, replyToQuestion, sendLoginCode, sendToSession, sessionDetail, sessionSummaries, setSessionPicks, startLogin, startSession, steerSession,
} from '@/lib/code-agents/hub';
import { defaultPlace, isKnownDevice, listDevices, placesFor, thisHost, validatePlace } from '@/lib/code-agents/places';
import { isRemote, probeDevice, publicStatus } from '@/lib/code-agents/ssh';
import {
  AGENT_KINDS, APPROVAL_DECISIONS, DEFAULT_PICKS, PERMISSION_MODES,
  type AgentKind, type AgentStatus, type DeviceStatus, type ModelEntry, type OwnSettings, type QuestionAnswers, type SessionPicks,
} from '@/lib/code-agents/protocol';
import { changeCodeSession, dropRemovedCodeSessions, readCodeSessions, readTaskPlace, setTaskPlace } from '@/lib/code-agents/store';
import { CHAT_DELETE_UNDO_MS } from '@/lib/task-chat';
import { fromThisAppStrict } from '@/lib/same-origin';
import { loadTaskBrief } from '../brief/build';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Coding-agent sessions (Codex now, Claude Code next) started from a task's workspace or attached to it. The Journal
// keeps only the link (lib/code-agents/store.ts); the session itself runs in the agent's own server, through the hub
// (lib/code-agents/hub.ts), so it is a real session the agent's apps list too. Live events come from
// ./stream. Only this app's own pages may reach these routes, since they run code on his machine. The shapes they
// carry are in lib/code-agents/protocol.ts; each handler below says what it takes and answers.

const STATUS_WAIT_MS = 4000;
/** Another device answers over ssh: a first look there (a login, its login shell, the agent) takes a few seconds. */
const REMOTE_STATUS_WAIT_MS = 15_000;
const TEXT_MAX = 20_000;

const fail = (status: number, error: string) => NextResponse.json({ success: false, error }, { status, headers: { 'Cache-Control': 'no-store' } });
const ok = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
const refused = () => fail(403, 'Only the Journal’s own pages may reach coding sessions.');

const taskId = z.string().min(1).max(200);
const session = z.string().min(1).max(80);
const agent = z.enum(AGENT_KINDS as [AgentKind, ...AgentKind[]]);
const text = z.string().trim().min(1).max(TEXT_MAX);
const PicksSchema = z.object({
  model: z.string().trim().min(1).max(120).nullable(),
  effort: z.string().trim().min(1).max(40).nullable(),
  mode: z.enum(PERMISSION_MODES as [string, ...string[]]),
}) as z.ZodType<SessionPicks>;
const PlaceSchema = z.object({ host: z.string().min(1).max(40), cwd: z.string().min(1).max(1000) });
/** Sent only when he confirmed "Full access" in the pane. A request that moves a session into it without this fails. */
const confirmFull = z.literal(true).optional();
const host = z.string().min(1).max(40).optional();
const loginId = z.string().min(1).max(200);
/** The code the sign-in page shows him, pasted. Never logged, stored or sent back. */
const loginCode = z.string().trim().min(1).max(2000);

/** His answers to the questions of one ask, by question id: the options he chose, and what he wrote. */
const AnswersSchema = z.record(z.string().min(1).max(200), z.object({
  picked: z.array(z.string().min(1).max(500)).max(20),
  other: z.string().max(TEXT_MAX).optional(),
})).refine((a) => Object.keys(a).length <= 20) as unknown as z.ZodType<QuestionAnswers>;
/** His answer to a question asked without waiting: each question's id in the item, its words, and his answer. */
const ReplySchema = z.array(z.object({
  questionId: z.string().min(1).max(40),
  question: z.string().max(TEXT_MAX),
  answer: z.string().trim().min(1).max(TEXT_MAX),
})).min(1).max(20);

const BodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), taskId, agent, text, place: PlaceSchema.optional(), picks: PicksSchema.optional(), confirmFull }),
  z.object({ action: z.literal('send'), taskId, session, text, picks: PicksSchema.optional(), confirmFull }),
  z.object({ action: z.literal('steer'), taskId, session, text }),
  z.object({ action: z.literal('interrupt'), taskId, session }),
  z.object({ action: z.literal('approve'), taskId, session, approvalId: z.string().min(1).max(80), decision: z.enum(APPROVAL_DECISIONS as [string, ...string[]]) }),
  z.object({ action: z.literal('answer'), taskId, session, approvalId: z.string().min(1).max(80), answers: AnswersSchema }),
  z.object({ action: z.literal('reply'), taskId, session, itemId: z.string().min(1).max(200), answers: ReplySchema }),
  z.object({ action: z.literal('adopt'), taskId, agent, sessionId: z.string().min(1).max(200), host: z.string().min(1).max(40).optional(), picks: PicksSchema.optional(), confirmFull }),
  z.object({ action: z.literal('rename'), taskId, session, title: z.string().trim().min(1).max(120) }),
  z.object({ action: z.literal('archive'), taskId, session }),
  // The task's list of chats: pinned on top, or taken off the task (the Journal's link only; Undo while it lasts).
  z.object({ action: z.literal('pin'), taskId, session, pinned: z.boolean() }),
  z.object({ action: z.literal('remove'), taskId, session }),
  z.object({ action: z.literal('restore'), taskId, session }),
  z.object({ action: z.literal('picks'), taskId, session, picks: PicksSchema, confirmFull }),
  z.object({ action: z.literal('seen'), taskId, session }),
  z.object({ action: z.literal('place'), taskId, place: PlaceSchema }),
  z.object({ action: z.literal('login'), taskId, agent, host }),
  z.object({ action: z.literal('login-code'), taskId, agent, host, loginId, code: loginCode }),
  z.object({ action: z.literal('login-cancel'), taskId, agent, host, loginId }),
]);

/** The device asked for (this machine when none is named), or why it cannot be one. */
function deviceOf(wanted: string | null | undefined): { ok: true; host: string } | { ok: false; error: string } {
  if (!wanted) return { ok: true, host: thisHost() };
  return isKnownDevice(wanted) ? { ok: true, host: wanted } : { ok: false, error: `No device is called ${wanted}.` };
}

/** What a look at the device found (another device: over ssh, read-only, kept a minute). */
async function deviceStatus(host: string): Promise<DeviceStatus> {
  if (!isRemote(host)) return { host, reachable: true };
  return publicStatus(await probeDevice(host));
}

/** Each agent's status on one device, without waiting long on one that does not answer. */
async function statuses(host: string): Promise<Record<AgentKind, AgentStatus>> {
  const wait = isRemote(host) ? REMOTE_STATUS_WAIT_MS : STATUS_WAIT_MS;
  const one = (kind: AgentKind) => Promise.race([
    agentStatus(kind, host).catch((error): AgentStatus => ({ agent: kind, host, state: 'offline', reason: error instanceof Error ? error.message : String(error) })),
    new Promise<AgentStatus>((resolve) => setTimeout(() => resolve({ agent: kind, host, state: 'offline', reason: 'It did not answer in time.' }), wait)),
  ]);
  const list = await Promise.all(AGENT_KINDS.map(one));
  return Object.fromEntries(list.map((s) => [s.agent, s])) as Record<AgentKind, AgentStatus>;
}

/** A model and effort the agent offers, or why not. Null model and effort (the agent's default) always do. */
async function checkPicks(kind: AgentKind, host: string, picks: SessionPicks): Promise<string | null> {
  if (picks.model === null && picks.effort === null) return null;
  let list: ModelEntry[];
  try { list = await agentModels(kind, host); } catch { return 'The agent’s models could not be read. Try again in a moment.'; }
  const model = picks.model === null ? list.find((m) => m.isDefault) : list.find((m) => m.id === picks.model);
  if (picks.model !== null && !model) return 'The agent does not offer that model.';
  if (picks.effort !== null && model && model.efforts.length > 0 && !model.efforts.includes(picks.effort)) return 'This model cannot think at that effort.';
  return null;
}

const FULL_UNCONFIRMED = 'Full access lets the agent do anything on this machine without asking. Confirm it in the pane first.';

/** Full access is refused unless he confirmed it, when it is new: a session starting in it, or moving into it. */
const fullRefused = (picks: SessionPicks | undefined, confirmed: boolean | undefined, had: SessionPicks | null) =>
  picks?.mode === 'full' && !confirmed && had?.mode !== 'full';

const linkOf = (task: string, id: string) => readCodeSessions(task).find((l) => l.id === id) ?? null;

/**
 * GET /api/tasks/sessions?id=<taskId>
 *   { sessions, place, places }: the task's sessions (most recent first, each with its live state, unread and
 *   approvals waiting), where its sessions run, and every place on offer. It does not wait on the agents.
 * GET /api/tasks/sessions?id=<taskId>&agents
 *   { agents }: each agent's status (each waits at most 4 s).
 * GET /api/tasks/sessions?id=<taskId>&session=<linkId>[&cursor=<older>]
 *   { link, turns, older, seq, state, turnId, approvals, tokens, models }: one session's history, newest page
 *   first (older: the cursor for the page before), the stream's seq to follow it from, and the agent's models.
 * GET /api/tasks/sessions?id=<taskId>&native=<agent>&cwd=<folder>
 *   { sessions }: the agent's own sessions in that folder, to attach one (each says the task it is on, if any).
 * GET /api/tasks/sessions?id=<taskId>&models=<agent>
 *   { models }: the models the agent offers on this machine, to pick before a session starts.
 * GET /api/tasks/sessions?id=<taskId>&own=<agent>&cwd=<folder>[&host=]
 *   { own }: what the agent's own settings come to for sessions in that folder (the `own` mode, in words in the pane).
 * GET /api/tasks/sessions?id=<taskId>&login=<agent>[&host=]
 *   { login }: the sign-in running on that device (or one just ended), else null. Polled while he signs in.
 */
export async function GET(request: NextRequest) {
  if (!fromThisAppStrict(request.headers)) return refused();
  const params = request.nextUrl.searchParams;
  const id = params.get('id');
  if (!id) return fail(400, 'Missing id');
  try {
    const native = params.get('native');
    if (native !== null) {
      const kind = agent.safeParse(native);
      if (!kind.success) return fail(400, 'That is not an agent.');
      const place = validatePlace({ host: params.get('host') ?? thisHost(), cwd: params.get('cwd') ?? '' });
      if (!place.ok) return fail(400, place.error);
      return ok({ sessions: await nativeSessions(kind.data, place.place.host, place.place.cwd) });
    }
    const modelsOf = params.get('models');
    if (modelsOf !== null) {
      // The models an agent offers, for picking them before a session is started.
      const kind = agent.safeParse(modelsOf);
      if (!kind.success) return fail(400, 'That is not an agent.');
      const device = deviceOf(params.get('host'));
      if (!device.ok) return fail(400, device.error);
      return ok({ models: await agentModels(kind.data, device.host) });
    }
    const ownOf = params.get('own');
    if (ownOf !== null) {
      const kind = agent.safeParse(ownOf);
      if (!kind.success) return fail(400, 'That is not an agent.');
      const place = validatePlace({ host: params.get('host') ?? thisHost(), cwd: params.get('cwd') ?? '' });
      if (!place.ok) return fail(400, place.error);
      return ok({ own: await agentOwnSettings(kind.data, place.place.host, place.place.cwd) });
    }
    const loginOf = params.get('login');
    if (loginOf !== null) {
      const kind = agent.safeParse(loginOf);
      if (!kind.success) return fail(400, 'That is not an agent.');
      const device = deviceOf(params.get('host'));
      if (!device.ok) return fail(400, device.error);
      return ok({ login: agentLogin(kind.data, device.host) });
    }
    const wanted = params.get('session');
    if (wanted !== null) {
      const link = linkOf(id, wanted);
      if (!link) return fail(404, 'That session is gone.');
      const detail = await sessionDetail(link.id, params.get('cursor'));
      const [models, own] = await Promise.all([
        agentModels(link.agent, link.host).catch(() => [] as ModelEntry[]),
        agentOwnSettings(link.agent, link.host, link.cwd).catch((): OwnSettings | null => null),
      ]);
      return ok({ ...detail, models, own });
    }
    if (params.get('agents') !== null) {
      // One device at a time: a device that does not answer never holds up this machine's.
      const device = deviceOf(params.get('host'));
      if (!device.ok) return fail(400, device.error);
      const [agents, status] = await Promise.all([statuses(device.host), deviceStatus(device.host)]);
      return ok({ agents, device: status });
    }
    // The list answers at once; each agent's status (which can take seconds) is read on its own, with &agents.
    dropRemovedCodeSessions(id, CHAT_DELETE_UNDO_MS);
    refreshTask(id);
    const place = readTaskPlace(id);
    return ok({ sessions: sessionSummaries(id), place: place ?? defaultPlace(), places: placesFor(place), devices: listDevices() });
  } catch (error) {
    if (error instanceof HubError) return fail(error.status, error.message);
    console.error('Error reading coding sessions:', error);
    return fail(500, 'Internal server error');
  }
}

/**
 * POST /api/tasks/sessions
 * Picks with mode 'full' need confirmFull: true when the session starts in it or moves into it (start, adopt, send, picks).
 * { action: 'start', taskId, agent, text, place?, picks? }   a new session in the place (else the task's place), its
 *     first turn sent behind the answer with the task's brief in front of his text. → the link
 * { action: 'send', taskId, session, text, picks? }          a new turn; 409 while one runs (steer it) → { turnId }
 * { action: 'steer', taskId, session, text }                 add to the turn that runs → { turnId }
 * { action: 'interrupt', taskId, session }                   stop the turn that runs
 * { action: 'approve', taskId, session, approvalId, decision }   decision: allow | allow-session | deny | cancel
 * { action: 'answer', taskId, session, approvalId, answers }    a question it waits on: { [questionId]: { picked, other? } }
 * { action: 'reply', taskId, session, itemId, answers }         a question it asked without waiting: [{ questionId, question,
 *     answer }], sent as the message its own app sends (a new turn, or into the turn that runs) → { turnId }
 * { action: 'adopt', taskId, agent, sessionId, host?, picks? }   attach one of the agent's own sessions → the link
 * { action: 'rename', taskId, session, title }               renamed in the agent too → the link
 * { action: 'archive', taskId, session }                     archived in the agent, off the task's list
 * { action: 'pin', taskId, session, pinned }                 pinned to the top of the task's chats, or not → the link
 * { action: 'remove', taskId, session }                      off the task's chats (409 while it works); the session
 *                                                            stays with its agent; the link goes once Undo has passed
 * { action: 'restore', taskId, session }                     Undo of remove, while it lasts → the link
 * { action: 'picks', taskId, session, picks }                model, effort, permission mode for its next turns → the link
 * { action: 'seen', taskId, session }                        he has it open → the link
 * { action: 'place', taskId, place }                         where the task's new sessions run → the place
 * { action: 'login', taskId, agent, host? }                  start signing in on that device (409 when signed in) → the login
 * { action: 'login-code', taskId, agent, host?, loginId, code }   the code from the sign-in page (Claude Code) → the login
 * { action: 'login-cancel', taskId, agent, host?, loginId }  stop signing in → the login
 * Mode 'own' (the agent's own settings) needs no confirming, even where those settings are full access: they are
 * his standing choice, made in the agent's own config.
 */
export async function POST(request: NextRequest) {
  if (!fromThisAppStrict(request.headers)) return refused();
  try {
    const parsed = BodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(400, 'Invalid request');
    const body = parsed.data;

    if (body.action === 'place') {
      const place = validatePlace(body.place);
      if (!place.ok) return fail(400, place.error);
      setTaskPlace(body.taskId, place.place);
      return ok(place.place);
    }

    if (body.action === 'login' || body.action === 'login-code' || body.action === 'login-cancel') {
      // On any device: that device's agent signs in there (its own `codex` or `claude auth login`).
      const device = deviceOf(body.host);
      if (!device.ok) return fail(400, device.error);
      if (body.action === 'login') return ok(await startLogin(body.agent, device.host));
      if (body.action === 'login-code') return ok(await sendLoginCode(body.agent, device.host, body.loginId, body.code));
      return ok(await cancelLogin(body.agent, device.host, body.loginId));
    }

    if (body.action === 'start') {
      const place = validatePlace(body.place ?? readTaskPlace(body.taskId) ?? defaultPlace());
      if (!place.ok) return fail(400, place.error);
      const brief = loadTaskBrief(body.taskId);
      if (!brief) return fail(404, `No open task has the id ${body.taskId}.`);
      const picks = body.picks ?? DEFAULT_PICKS;
      if (fullRefused(picks, body.confirmFull, null)) return fail(400, FULL_UNCONFIRMED);
      const wrong = await checkPicks(body.agent, place.place.host, picks);
      if (wrong) return fail(400, wrong);
      if (body.place) setTaskPlace(body.taskId, place.place);
      return ok(await startSession({ taskId: body.taskId, agent: body.agent, place: place.place, text: body.text, picks, brief }));
    }

    if (body.action === 'adopt') {
      // A device the Journal does not know is refused before anything is asked of an agent.
      const device = deviceOf(body.host);
      if (!device.ok) return fail(400, device.error);
      const host = device.host;
      if (fullRefused(body.picks, body.confirmFull, null)) return fail(400, FULL_UNCONFIRMED);
      // Its turns run in its own folder, which must be one of the places on offer like any other session's. Another
      // device's agent names the folder in full: its home there (from the look over ssh) makes it `~/…` again.
      const home = isRemote(host) ? (await probeDevice(host)).home : undefined;
      const allow = (cwd: string) => { const place = validatePlace({ host, cwd }, home); return place.ok ? null : place.error; };
      const placeCwd = (cwd: string) => { const place = validatePlace({ host, cwd }, home); return place.ok ? place.place.cwd : cwd; };
      const link = await adoptSession({ taskId: body.taskId, agent: body.agent, host, sessionId: body.sessionId, picks: body.picks ?? DEFAULT_PICKS, allow, placeCwd });
      return ok(link);
    }

    const link = linkOf(body.taskId, body.session);
    if (!link) return fail(404, 'That session is gone.');
    switch (body.action) {
      case 'send': {
        if (fullRefused(body.picks, body.confirmFull, link.picks)) return fail(400, FULL_UNCONFIRMED);
        if (body.picks) {
          const wrong = await checkPicks(link.agent, link.host, body.picks);
          if (wrong) return fail(400, wrong);
        }
        return ok(await sendToSession(link.id, body.text, body.picks));
      }
      case 'steer':
        return ok(await steerSession(link.id, body.text));
      case 'interrupt':
        await interruptSession(link.id);
        return ok(null);
      case 'approve':
        await answerApproval(link.id, body.approvalId, body.decision as (typeof APPROVAL_DECISIONS)[number]);
        return ok(null);
      case 'answer':
        await answerQuestion(link.id, body.approvalId, body.answers);
        return ok(null);
      case 'reply':
        return ok(await replyToQuestion(link.id, body.itemId, body.answers));
      case 'rename':
        return ok(await renameSession(link.id, body.title));
      case 'archive':
        await archiveSession(link.id);
        return ok(null);
      case 'pin':
      case 'remove':
      case 'restore': {
        const working = sessionSummaries(body.taskId).find((s) => s.id === link.id)?.state === 'working';
        if (body.action === 'remove' && working) return fail(409, 'This session is working. Stop it, or wait for it, before you delete it.');
        if (body.action === 'restore' && (!link.removedAt || Date.now() - Date.parse(link.removedAt) > CHAT_DELETE_UNDO_MS)) return fail(409, 'That session was already taken off this task.');
        if (body.action !== 'restore' && link.removedAt) return fail(404, 'That session is gone.');
        const at = new Date().toISOString();
        changeCodeSession(link.id, (l) => {
          if (body.action === 'pin') { if (body.pinned) l.pinnedAt ??= at; else delete l.pinnedAt; }
          else if (body.action === 'remove') l.removedAt = at;
          else delete l.removedAt;
        });
        return ok(linkOf(body.taskId, link.id));
      }
      case 'picks': {
        if (fullRefused(body.picks, body.confirmFull, link.picks)) return fail(400, FULL_UNCONFIRMED);
        const wrong = await checkPicks(link.agent, link.host, body.picks);
        if (wrong) return fail(400, wrong);
        return ok(setSessionPicks(link.id, body.picks));
      }
      case 'seen':
        return ok(markSessionSeen(link.id));
    }
  } catch (error) {
    if (error instanceof HubError) return fail(error.status, error.message);
    console.error('Error handling a coding-session request:', error);
    return fail(500, 'Internal server error');
  }
}

import { emailMarkdown } from '@/lib/employer-email-notes';
import type { Milestone } from '@/lib/job-overview';
import type { JobApplicationRecord, JobEmployerUpdate, JobListing } from '@/lib/types';
import { seasonFor } from './store';
import { linksToJob, relatedTasks, type TaskLike } from './tasks';
import { CAPTURE_WINDOW_MS, newYorkWhen, writtenAfter } from './round-state';
import { isMeeting, storedSteps } from './thread';
import type {
  CasebookView, InterviewProcess, InterviewsIndex, NoteView, ProcessApplication, ProcessView, RoundKind, RoundView,
  StoredRound, TimelineEvent, TimelineKind,
} from './types';

/** The Journal's tasks, for tying them to jobs: every open one, and the finished ones by id. */
export interface CasebookTasks { open: TaskLike[]; done: Record<string, TaskLike> }
/** Where an employer email opens. The route passes the one that knows which inbox the agent reads. */
export type MailLink = (update: Pick<JobEmployerUpdate, 'gmailMessageId' | 'gmailThreadId'>) => string | undefined;
const defaultMail: MailLink = (u) => {
  const id = u.gmailThreadId ?? u.gmailMessageId;
  return id ? `https://mail.google.com/mail/u/0/#all/${id}` : undefined;
};
const NO_TASKS: CasebookTasks = { open: [], done: {} };
/** Milestones recorded by hand that the timeline names; a booked interview is its own event. */
const MILESTONE_EVENT: Partial<Record<Milestone['kind'], string>> = {
  'assessment-completed': 'Assessment completed', 'assessment-passed': 'Assessment passed', 'assessment-failed': 'Assessment failed',
  'interview-completed': 'Interview completed', withdrawn: 'Withdrawn',
};
const dueDay = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

// Pure: builds what the Interviews page shows from the casebook index plus live
// Jobs data. Rounds for a Jobs process are derived from employer emails and
// overview milestones; anything stored under the same round id overrides them.

const HEARD_BACK = new Set(['assessment', 'interview', 'offer', 'rejected']);
const NOT_A_PERSON = /\b(team|hiring|recruit(ing|ment)?|careers?|talent|no-?reply|notifications?|jobs|people ops|university)\b/i;
const OUTCOME_LABEL = { offer: 'Offer', rejected: 'Rejected', 'no-reply': 'No reply', withdrawn: 'Withdrawn' } as const;

const epoch = (iso?: string) => {
  if (!iso) return NaN;
  return Date.parse(iso.length === 10 ? `${iso}T12:00:00-05:00` : iso);
};

export function kindFromName(name: string): RoundKind {
  if (/recruit|intro|screen|chat|phone|hr\b/i.test(name)) return 'screen';
  if (/assessment|\boa\b|hackerrank|codesignal|coderpad oa|challenge/i.test(name)) return 'oa';
  if (/\bml\b|machine learning|breadth/i.test(name)) return 'ml';
  if (/behaviou?ral/i.test(name)) return 'behav';
  if (/onsite|on-site|final|super ?day/i.test(name)) return 'onsite';
  if (/cod|leet|technical|system design|tech/i.test(name)) return 'tech';
  return 'other';
}

/** A round label to compare by: "Pre-Screen", "pre-screen" and "prescreen" are one. */
const roundKey = (name: string | undefined) => (name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Whether an email's round label names a different round from the labels the emails of one round carry. Employers
 * (and the email reader) name one round several ways: Roadrunner's "Recruiter Phone Screen" was booked as "Intro Chat
 * (Recruiter)", Pragmatike's "intro call" became "Interview w/ Francesca (TAM)". So labels alone that differ in words
 * are not another round; another round is one whose label is of another known kind ("pre-screen", a screen, then
 * "Technical interview", a tech round). A side with no label, or only labels of no known kind, says nothing: the same
 * round is assumed. Two rounds of the same kind ("Technical interview 1", "… 2") are not told apart by this.
 */
export function namesAnotherRound(labels: readonly (string | undefined)[], label: string | undefined): boolean {
  const key = roundKey(label);
  const known = labels.filter((one): one is string => !!roundKey(one));
  if (!key || !known.length || known.some((one) => roundKey(one) === key)) return false;
  const kind = kindFromName(label!);
  const kinds = new Set(known.map(kindFromName).filter((one) => one !== 'other'));
  return kind !== 'other' && kinds.size > 0 && !kinds.has(kind);
}

/**
 * What a round is called, from the labels its emails carry, oldest first: the latest one, except that a label of no
 * known kind ("Virtual Interview") never takes the place of one that says what the round is ("Recruiter Screen").
 */
export function roundName(labels: readonly (string | undefined)[]): string | undefined {
  let name: string | undefined;
  for (const label of labels) {
    if (label && (!name || kindFromName(label) !== 'other' || kindFromName(name) === 'other')) name = label;
  }
  return name;
}

/** "Michelle Galan <michelle@roadrunner.ai>" → a person; "Roadrunner Hiring Team <no-reply@…>" → nobody. */
export function senderPerson(from?: string): { name: string; email?: string } | undefined {
  if (!from) return undefined;
  const match = from.match(/^\s*"?([^"<]+?)"?\s*<([^>]+)>/);
  const name = match?.[1]?.trim();
  const email = match?.[2]?.trim();
  if (!name || NOT_A_PERSON.test(name) || /no-?reply|notifications?@/i.test(email ?? '')) return undefined;
  if (!/^[A-Z][\p{L}'’.-]+(\s+[A-Z][\p{L}'’.-]+)+$/u.test(name)) return undefined;
  return { name, email };
}

function timelineEvent(update: JobEmployerUpdate, mail: MailLink): TimelineEvent {
  const detail = [update.provider, update.deadline && Number.isFinite(Date.parse(update.deadline)) ? `due ${dueDay(update.deadline)}` : ''].filter(Boolean).join(' · ');
  const mailUrl = update.source === 'email' ? mail(update) : undefined;
  const emails = update.emailMessageIds?.length ?? 0;
  const base: Omit<TimelineEvent, 'kind' | 'label'> = {
    at: update.receivedAt, summary: update.summary, from: update.from,
    ...(update.subject ? { subject: update.subject } : {}),
    ...(detail ? { detail } : {}),
    ...(update.supportingParaphrase ? { quote: update.supportingParaphrase } : {}),
    ...(update.notes ? { notes: emailMarkdown(update.notes) } : {}),
    ...(mailUrl ? { mailUrl } : {}),
    ...(emails > 1 ? { emails } : {}),
    ...(update.source === 'manual' ? { byYou: true } : {}),
  };
  if (update.eventKind === 'assessment-reminder') return { ...base, kind: 'note', label: 'Assessment reminder' };
  if (update.eventKind === 'still-reviewing') return { ...base, kind: 'note', label: 'Still reviewing' };
  if (update.eventKind === 'verification-needed') return { ...base, kind: 'note', label: 'Asked to verify the email address' };
  switch (update.stage) {
    case 'received': return { ...base, kind: 'received', label: 'Application received' };
    case 'assessment': return { ...base, kind: 'oa', label: update.assessmentType || 'Online assessment invite' };
    case 'interview': return { ...base, kind: 'invite', label: update.interviewRound || 'Interview invite' };
    case 'offer': return { ...base, kind: 'offer', label: 'Offer' };
    case 'rejected': return { ...base, kind: 'rejected', label: update.outcomeReason ? `Rejected · ${update.outcomeReason}` : 'Rejected' };
    default: return { ...base, kind: 'note', label: update.source === 'manual' ? 'Set back to applied' : update.subject || 'Email' };
  }
}

interface DerivedRound extends RoundView {
  lastEventAt?: number;
  /** When the round is known to have been over (epoch ms), from any time known for it. An email after that is the next round's. */
  overAt?: number;
}
/** An email this long after a meeting began is no longer about it, when its end is not known. */
const MEETING_MS = 3600e3;

/** When a meeting is over for the emails about it; NaN when its time is not known. */
function overBy(at: string | undefined, endsAt?: string): number {
  if (!at) return NaN;
  // A day alone: any time that day.
  if (at.length === 10) return epoch(at) + 12 * 3600e3;
  const start = epoch(at), end = epoch(endsAt);
  return end > start && end - start < 864e5 ? Math.max(start + MEETING_MS, end) : start + MEETING_MS;
}
const sameDay = (a: string | undefined, b: string | undefined) => !!a && !!b && newYorkWhen(a)?.day === newYorkWhen(b)?.day;

/** The email each step task was made for (task id → Gmail id), as deriveRounds takes it. */
export const stepTies = (app: Pick<JobApplicationRecord, 'stepTasks' | 'assessmentTask' | 'interviewTask'> | undefined): Record<string, string> =>
  Object.fromEntries((app ? storedSteps(app) : []).flatMap((step) => (step.gmailMessageId ? [[step.taskId, step.gmailMessageId]] : [])));

/**
 * OA and interview rounds a Jobs process has been through, from its emails and milestones. `ties`: the email each
 * step task was made for (task id → Gmail id), so a step's "scheduled" milestone lands on that email's round. `stored`:
 * what the casebook keeps about the rounds, whose times say when one was over as well as an email's or a milestone's.
 */
export function deriveRounds(updates: JobEmployerUpdate[], milestones: Milestone[], ties: Record<string, string> = {}, stored: StoredRound[] = []): DerivedRound[] {
  const sorted = [...updates].sort((a, b) => epoch(a.receivedAt) - epoch(b.receivedAt));
  const rounds: DerivedRound[] = [];
  for (const u of sorted) {
    if (u.stage !== 'assessment' || u.eventKind === 'assessment-reminder') continue;
    const done = milestones.some((m) => m.kind.startsWith('assessment-') && epoch(m.occurredAt) >= epoch(u.receivedAt));
    rounds.push({
      id: `oa-${u.id}`, name: u.assessmentType || 'Online assessment', kind: 'oa', at: u.receivedAt,
      people: [], state: done ? 'done' : 'unrecorded', noteIds: [], updateIds: [u.id],
      note: u.deadline ? `Due ${new Date(u.deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })}` : undefined,
    });
  }
  // Interview emails and milestones in time order. Emails before a round is over belong to it; the first one after
  // starts the next round, and so does one that names another round (a technical interview after a pre-screen).
  type Item = { t: number; u?: JobEmployerUpdate; m?: Milestone };
  const interviews = sorted.filter((u) => u.stage === 'interview');
  const tiedEmail = (m: Milestone) => {
    const gmailId = m.taskId ? ties[m.taskId] : undefined;
    return gmailId ? interviews.find((u) => u.gmailMessageId === gmailId || u.emailMessageIds?.includes(gmailId)) : undefined;
  };
  /** When a milestone says something: a meeting held, then; a time, when it was recorded, or for a step already over by then, at that time. */
  const saidAt = (m: Milestone) => {
    if (m.kind === 'interview-completed') return epoch(m.occurredAt);
    const email = tiedEmail(m);
    return email ? Math.min(epoch(m.createdAt), Math.max(epoch(m.occurredAt), epoch(email.receivedAt))) : epoch(m.createdAt);
  };
  const items: Item[] = [
    ...interviews.map((u) => ({ t: epoch(u.receivedAt), u })),
    ...milestones.filter((m) => m.kind === 'interview-scheduled' || m.kind === 'interview-completed').map((m) => ({ t: saidAt(m), m })),
  ].sort((a, b) => a.t - b.t);
  const labels = new Map<DerivedRound, string[]>();
  /** Rounds whose time a milestone gave: the next one tied to nothing is another round's. */
  const scheduled = new Set<DerivedRound>();
  const ends = new Map<DerivedRound, string>();
  const storedAt = (r: DerivedRound) => stored.find((s) => s.id === r.id)?.at;
  const startOf = (r: DerivedRound) => storedAt(r) ?? r.at;
  /** A time given for a round: with the one the casebook keeps, the later of the two says when it is over. */
  const setTime = (r: DerivedRound, at: string | undefined, endsAt?: string) => {
    if (at && epoch(at) !== epoch(r.at)) ends.delete(r);
    if (at) r.at = at;
    if (endsAt) ends.set(r, endsAt);
    const known = [overBy(storedAt(r)), overBy(r.at, ends.get(r))].filter(Number.isFinite);
    if (known.length) r.overAt = Math.max(...known);
  };
  const begin = (round: Pick<DerivedRound, 'id' | 'name'> & Partial<DerivedRound>): DerivedRound => {
    const made: DerivedRound = { kind: 'other', people: [], state: 'unscheduled', noteIds: [], ...round };
    rounds.push(made);
    labels.set(made, []);
    setTime(made, undefined);
    return made;
  };
  let current: DerivedRound | undefined;
  for (const item of items) {
    const past = current?.overAt !== undefined && item.t > current.overAt;
    if (item.u) {
      const u = item.u;
      // An email that states the time the round already has is about that round, also after it (its recording, a thank-you).
      const itsTime = !!current && !!u.interviewAt && epoch(u.interviewAt) === epoch(startOf(current));
      if (!current || (past && !itsTime) || namesAnotherRound(labels.get(current) ?? [], u.interviewRound)) {
        current = begin({ id: `int-${u.id}`, name: 'Interview', invitedAt: u.receivedAt, updateIds: [] });
      }
      if (u.interviewRound) labels.get(current)?.push(u.interviewRound);
      current.name = roundName(labels.get(current) ?? []) ?? current.name;
      if (u.interviewAt) setTime(current, u.interviewAt, u.interviewEndsAt);
      current.updateIds?.push(u.id);
      const person = senderPerson(u.from);
      if (person && !current.people.includes(person.name)) current.people.push(person.name);
      current.lastEventAt = item.t;
    } else if (item.m) {
      const m = item.m;
      const email = tiedEmail(m);
      const tied = email && rounds.find((r) => r.updateIds?.includes(email.id) && r.id.startsWith('int-'));
      const meetings = rounds.filter((r) => !r.id.startsWith('oa-'));
      if (m.kind === 'interview-completed') {
        const round = tied ?? meetings.findLast((r) => sameDay(startOf(r), m.occurredAt)) ?? (current && !startOf(current) ? current : undefined);
        if (round) round.overAt = Math.min(round.overAt ?? Infinity, item.t + MEETING_MS);
        continue;
      }
      // The round whose email states this very time, whatever its step is tied to; else the step's; else the one that
      // day; else the current one, unless it has its time already or was over before this meeting.
      const round = interviews.filter((u) => epoch(u.interviewAt) === epoch(m.occurredAt)).map((u) => meetings.find((r) => r.updateIds?.includes(u.id))).findLast(Boolean)
        ?? tied
        ?? meetings.findLast((r) => !scheduled.has(r) && sameDay(startOf(r), m.occurredAt))
        ?? (current && !scheduled.has(current) && !(past && epoch(m.occurredAt) > epoch(startOf(current))) ? current : undefined)
        ?? (current = begin({ id: `ms-${m.id}`, name: m.note || 'Interview' }));
      setTime(round, m.occurredAt);
      scheduled.add(round);
    }
  }
  for (const r of rounds) if (r.kind === 'other') r.kind = kindFromName(r.name);
  return rounds;
}

function overlay(rounds: RoundView[], stored: StoredRound[]): RoundView[] {
  const byId = new Map(stored.map((s) => [s.id, s]));
  const merged = rounds.map((r) => {
    const s = byId.get(r.id);
    return s ? { ...r, ...dropUndefined(s), people: s.people ?? r.people, kind: s.kind ?? (s.name ? kindFromName(s.name) : r.kind) } : r;
  });
  for (const s of stored) {
    if (!rounds.some((r) => r.id === s.id)) {
      merged.push({ id: s.id, name: s.name ?? 'Round', kind: s.kind ?? kindFromName(s.name ?? ''), at: s.at, time: s.time, duration: s.duration, people: s.people ?? [], format: s.format, note: s.note, cancelled: s.cancelled, state: 'done', noteIds: [] } as RoundView);
    }
  }
  return merged;
}

const dropUndefined = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;

/**
 * The rounds that a record shows were held: a finished meeting step of the job at the round's day and time, also one the
 * application does not store and whose notes link the job (isMeeting says which is a meeting); a step made
 * from the round's invite with no time of its own, finished once the round had begun (before that it is only booked);
 * and an "interview completed" milestone, which belongs to the last round begun by then.
 */
function heldRounds(
  rounds: RoundView[], milestones: Milestone[], app: JobApplicationRecord | undefined, done: Record<string, TaskLike>, processKey: string,
): Set<string> {
  const held = new Set<string>();
  const booked = rounds.filter((r) => r.kind !== 'oa' && r.at).sort((a, b) => epoch(a.at) - epoch(b.at));
  const steps = app ? storedSteps(app) : [];
  const stored = new Set(steps.map((step) => step.taskId));
  const finished = (task: TaskLike, meeting: boolean, gmailId?: string) => ({ id: task.id, meeting, day: task.dueDate, time: task.dueTimeStart, gmailId, doneAt: task.completedAt });
  const meetings = [
    ...steps.flatMap((step) => {
      const task = done[step.taskId];
      return task && step.kind === 'interview' ? [finished(task, isMeeting(step, task), step.gmailMessageId)] : [];
    }),
    ...Object.values(done).filter((task) => !stored.has(task.id) && isMeeting(undefined, task) && linksToJob(task.notesMarkdown, app?.listingId, processKey))
      .map((task) => finished(task, true)),
  ];
  const placed = new Set<string>();
  for (const { id, meeting, day, time, gmailId, doneAt } of meetings) {
    const that = meeting ? booked.filter((r) => newYorkWhen(r.at)?.day === day) : [];
    const email = gmailId ? app?.employerUpdates?.find((u) => u.gmailMessageId === gmailId || u.emailMessageIds?.includes(gmailId)) : undefined;
    const round = that.find((r) => newYorkWhen(r.at)?.time === time) ?? (that.length === 1 ? that[0] : undefined)
      ?? (email && booked.find((r) => r.updateIds?.includes(email.id) && (meeting || epoch(doneAt) >= epoch(r.at))));
    if (!round) continue;
    held.add(round.id);
    placed.add(id);
  }
  for (const m of milestones) {
    if (m.kind !== 'interview-completed' || (m.taskId && placed.has(m.taskId))) continue;
    const round = booked.findLast((r) => epoch(r.at) <= epoch(m.occurredAt)) ?? booked.find((r) => newYorkWhen(r.at)?.day === newYorkWhen(m.occurredAt)?.day);
    if (round) held.add(round.id);
  }
  return held;
}

function settleStates(rounds: RoundView[], notes: NoteView[], now: number, held: ReadonlySet<string> = new Set()): RoundView[] {
  return rounds
    .map((r) => {
      const noteIds = notes.filter((n) => n.round === r.id && !n.draft).map((n) => n.id);
      let state = r.state;
      if ((r as RoundView & { cancelled?: boolean }).cancelled) state = 'cancelled';
      else if (r.kind === 'oa') state = r.state === 'unrecorded' && !noteIds.length ? 'unrecorded' : 'done';
      else if (r.at) {
        const t = epoch(r.at);
        if (t > now) state = 'upcoming';
        else if (notes.some((n) => noteIds.includes(n.id) && writtenAfter(n, r.at!))) state = 'done';
        // Its time passing is no sign that it was held.
        else if (!held.has(r.id)) state = 'unconfirmed';
        else state = now - t < CAPTURE_WINDOW_MS ? 'capture' : 'done';
      } else if (r.state === 'unscheduled') state = 'unscheduled';
      return { ...r, state, noteIds };
    })
    .sort((a, b) => (epoch(a.at ?? a.invitedAt) || 0) - (epoch(b.at ?? b.invitedAt) || 0));
}

export function reachOf(view: Pick<ProcessView, 'outcome' | 'rounds'>): number {
  if (view.outcome.kind === 'offer') return 1;
  const live = view.rounds.filter((r) => !['cancelled', 'unscheduled', 'upcoming', 'unconfirmed'].includes(r.state));
  const oa = live.some((r) => r.kind === 'oa') ? 1 : 0;
  const calls = live.filter((r) => r.kind !== 'oa').length;
  return Math.min(0.92, 0.12 + oa * 0.12 + calls * 0.17);
}

function noteViews(stored: InterviewProcess | undefined): NoteView[] {
  return (stored?.notes ?? []).map(({ importedFrom, ...n }) => {
    const { file, ...rest } = n;
    const ext = n.kind === 'file' ? file.split('.').pop()?.toLowerCase() : undefined;
    return { ...rest, ...(importedFrom ? { path: importedFrom } : {}), ...(ext ? { ext } : {}) };
  });
}

function mergePeople(...lists: { name: string; role?: string; email?: string }[][]) {
  const out: { name: string; role?: string; email?: string }[] = [];
  for (const list of lists) for (const p of list) {
    const found = out.find((o) => o.name.toLowerCase() === p.name.toLowerCase());
    if (found) Object.assign(found, { ...dropUndefined(p), ...dropUndefined(found) });
    else out.push({ ...p });
  }
  return out;
}

export function jobsProcess(
  listing: JobListing,
  app: JobApplicationRecord | undefined,
  milestones: Milestone[],
  stored: InterviewProcess | undefined,
  index: InterviewsIndex,
  now: number,
  tasks: CasebookTasks = NO_TASKS,
  mail: MailLink = defaultMail,
): ProcessView {
  const updates = [...(app?.employerUpdates ?? [])].sort((a, b) => epoch(a.receivedAt) - epoch(b.receivedAt));
  const appliedAt = app?.submittedAt ?? app?.submissionAttemptedAt;
  const events: ProcessView['events'] = [
    ...(appliedAt ? [{ at: appliedAt, kind: 'applied' as TimelineKind, label: 'Applied' }] : []),
    ...updates.map((u) => timelineEvent(u, mail)),
    ...milestones.filter((m) => m.kind === 'interview-scheduled').map((m) => ({ at: m.occurredAt, kind: 'screen' as TimelineKind, label: m.note || 'Interview' })),
    ...milestones.filter((m) => MILESTONE_EVENT[m.kind]).map((m) => ({
      at: m.occurredAt, kind: 'note' as TimelineKind, label: MILESTONE_EVENT[m.kind]!, byYou: true, ...(m.note ? { summary: m.note } : {}),
    })),
  ].sort((a, b) => epoch(a.at) - epoch(b.at));
  const notes = noteViews(stored);
  const rejected = updates.findLast((u) => u.stage === 'rejected');
  const stage = app?.employerStage;
  const outcome: ProcessView['outcome'] = stored?.outcome
    ? { kind: stored.outcome.kind, label: OUTCOME_LABEL[stored.outcome.kind], at: stored.outcome.at, note: stored.outcome.note }
    : stage === 'offer'
      ? { kind: 'offer', label: 'Offer', at: updates.findLast((u) => u.stage === 'offer')?.receivedAt }
      : stage === 'rejected'
        ? { kind: 'rejected', label: 'Rejected', at: rejected?.receivedAt, note: rejected?.outcomeReason }
        : { kind: 'open', label: stage === 'interview' ? 'Interviewing' : stage === 'assessment' ? 'Assessment' : 'Applied' };
  const key = stored?.id ?? `listing:${listing.id}`;
  const about = relatedTasks({
    company: listing.company, listingId: listing.id, processKey: key, application: app,
    from: appliedAt ?? updates[0]?.receivedAt, ...(outcome.kind !== 'open' ? { until: outcome.at } : {}), now, ...tasks,
  });
  const named = overlay(deriveRounds(updates, milestones, stepTies(app), stored?.rounds), stored?.rounds ?? []);
  const rounds = settleStates(named, notes, now, heldRounds(named, milestones, app, tasks.done, key));
  const senders = updates.map((u) => senderPerson(u.from)).filter((p): p is { name: string; email?: string } => !!p);
  const view: ProcessView = {
    key,
    season: stored?.season ?? seasonFor(appliedAt ?? updates[0]?.receivedAt ?? listing.savedAt),
    source: 'jobs',
    listingId: listing.id,
    company: listing.company,
    role: listing.positionTitle,
    location: stored?.location ?? listing.location,
    term: stored?.term,
    comp: stored?.comp ?? (listing.salary && !/not listed|unknown/i.test(listing.salary) ? listing.salary : undefined),
    domain: index.domains[listing.company.toLowerCase()],
    appliedAt,
    outcome,
    events,
    rounds,
    notes,
    people: mergePeople(stored?.people ?? [], senders),
    flags: stored?.flags ?? [],
    reach: 0,
    postingUrl: listing.link,
    ...(app ? { application: applicationOf(listing, app) } : {}),
    tasks: about,
  };
  view.reach = reachOf(view);
  return view;
}

/** What was sent: the submission snapshot where there is one, the live record otherwise. */
function applicationOf(listing: JobListing, app: JobApplicationRecord): ProcessApplication {
  const snap = app.submissionSnapshot;
  const resumeMatch = snap?.resumeMatch ?? app.resumeMatch;
  const evidence = app.submissionEvidence;
  return {
    status: app.status,
    ...(app.submittedAt ? { submittedAt: app.submittedAt } : {}),
    ...(snap ? { timestampSource: snap.timestampSource } : {}),
    resume: snap?.resumeVariant ?? app.resumeOverride ?? app.resumeVariant ?? 'Unknown',
    ...(resumeMatch ? { resumeMatch } : {}),
    ...(listing.source?.name ? { source: listing.source.name } : {}),
    ...(app.canonicalApplicationUrl ?? listing.link ? { url: app.canonicalApplicationUrl ?? listing.link } : {}),
    ...(evidence?.message || evidence?.url ? { evidence } : {}),
    answers: (snap?.answers ?? app.questions ?? []).length,
    screenshots: (snap?.screenshots ?? app.screenshotCapture)?.screenshots.length ?? 0,
  };
}

export function importedProcess(p: InterviewProcess, index: InterviewsIndex, now: number, tasks: CasebookTasks = NO_TASKS): ProcessView {
  const notes = noteViews(p);
  const resolved = new Map<string, string>();
  for (const f of p.flags ?? []) {
    const option = f.options.find((o) => o.label === f.resolved);
    if (option) resolved.set(option.roundId, option.at);
  }
  const rounds = p.rounds.map((r) => ({
    id: r.id, name: r.name ?? 'Round', kind: r.kind ?? kindFromName(r.name ?? ''), at: resolved.get(r.id) ?? r.at, time: r.time,
    duration: r.duration, people: r.people ?? [], format: r.format, note: r.note,
    state: (r.cancelled ? 'cancelled' : 'done') as RoundView['state'],
    noteIds: notes.filter((n) => n.round === r.id).map((n) => n.id),
  })).sort((a, b) => (epoch(a.at) || 0) - (epoch(b.at) || 0));
  const outcome: ProcessView['outcome'] = p.outcome
    ? { kind: p.outcome.kind, label: OUTCOME_LABEL[p.outcome.kind], at: p.outcome.at, note: p.outcome.note }
    : { kind: 'open', label: 'In progress' };
  const view: ProcessView = {
    key: p.id, season: p.season, source: 'imported', company: p.company, role: p.role, location: p.location, term: p.term, comp: p.comp,
    domain: index.domains[p.company.toLowerCase()],
    appliedAt: p.events?.find((e) => e.kind === 'applied')?.at,
    outcome, events: [...(p.events ?? [])].sort((a, b) => epoch(a.at) - epoch(b.at)), rounds, notes,
    people: p.people, flags: p.flags ?? [], reach: 0, tasks: [],
  };
  view.tasks = relatedTasks({ company: p.company, processKey: p.id, from: view.appliedAt ?? view.events[0]?.at, ...(p.outcome ? { until: p.outcome.at } : {}), now, ...tasks });
  view.reach = reachOf(view);
  return view;
}

const seasonLabel = (id: string) => id.replace('-', '–');
const seasonRange = (id: string) => `May ${id.slice(0, 4)} – Apr ${Number(id.slice(0, 4)) + 1}`;

export function buildCasebook(input: {
  index: InterviewsIndex;
  listings: JobListing[];
  applications: Record<string, JobApplicationRecord>;
  milestones: Record<string, Milestone[]>;
  now?: number;
  tasks?: CasebookTasks;
  mail?: MailLink;
}): CasebookView {
  const now = input.now ?? Date.now();
  const { index, listings, applications, milestones } = input;
  const byListing = new Map(index.processes.filter((p) => p.listingId).map((p) => [p.listingId!, p]));
  const tasks = input.tasks ?? NO_TASKS;
  const processes: ProcessView[] = index.processes.filter((p) => !p.listingId).map((p) => importedProcess(p, index, now, tasks));
  for (const listing of listings) {
    const app = applications[listing.id];
    const stored = byListing.get(listing.id);
    if (!stored && !(app?.employerStage && HEARD_BACK.has(app.employerStage))) continue;
    const ms = (milestones[listing.id] ?? []).filter((m, _, all) => !all.some((n) => n.supersedes === m.id));
    processes.push(jobsProcess(listing, app, ms, stored, index, now, tasks, input.mail));
  }
  const current = seasonFor(new Date(now).toISOString(), new Date(now));
  const submitted = (season: string) =>
    listings.filter((l) => {
      const a = applications[l.id];
      return a?.submittedAt && seasonFor(a.submittedAt) === season;
    }).length;
  const ids = [...new Set([current, ...processes.map((p) => p.season)])].sort().reverse();
  return {
    now: new Date(now).toISOString(),
    seasons: ids.map((id) => ({
      id, label: seasonLabel(id), range: seasonRange(id),
      source: processes.some((p) => p.season === id && p.source === 'jobs') || id === current ? 'Live from Jobs' : 'Imported from OpenClaw',
      count: processes.filter((p) => p.season === id).length,
      ...(id === current ? { submitted: submitted(id) } : {}),
    })),
    processes,
    questions: index.questions,
    lessons: index.lessons,
  };
}

export const __test = { epoch, settleStates, overlay };

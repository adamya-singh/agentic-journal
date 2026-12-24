// The Interviews casebook: one record per hiring process, by recruiting season.
// Notes live as Markdown files beside index.json; Jobs data (emails, milestones)
// is read live and never copied in here.

export type RoundKind = 'screen' | 'oa' | 'tech' | 'ml' | 'behav' | 'fit' | 'onsite' | 'other';
export type NoteKind =
  | 'job-description' | 'prep' | 'research' | 'notes' | 'transcript' | 'oa'
  | 'post-mortem' | 'outcome' | 'offer' | 'emails' | 'file';
export type NoteAuthor = 'you' | 'openclaw' | 'claude' | 'import';
export type OutcomeKind = 'offer' | 'rejected' | 'no-reply' | 'withdrawn';

export interface TalkSummary {
  /** [start second, length in seconds, who] from transcript timestamps. */
  segs: [number, number, 'you' | 'them'][];
  total: number;
  youShare: number;
  turns: number;
}

export interface StoredRound {
  /** For a Jobs process, the id of the derived round this overrides, or a new id for one added by hand. */
  id: string;
  name?: string;
  kind?: RoundKind;
  /** ISO time the round happened or is booked for (a date alone for imported rounds). */
  at?: string;
  time?: string;
  duration?: string;
  people?: string[];
  format?: string;
  note?: string;
  cancelled?: boolean;
}

export interface StoredNote {
  id: string;
  title: string;
  kind: NoteKind;
  /** 'before', 'after', or a round id. */
  round: string;
  date: string;
  author: NoteAuthor;
  /** File name inside the process folder. */
  file: string;
  bytes: number;
  importedFrom?: string;
  omiTranscriptId?: string;
  talk?: TalkSummary;
}

export interface StoredFlag {
  id: string;
  text: string;
  options: { label: string; roundId: string; at: string }[];
  resolved?: string;
}

export interface InterviewProcess {
  id: string;
  season: string;
  listingId?: string;
  company: string;
  role: string;
  location?: string;
  term?: string;
  comp?: string;
  outcome?: { kind: OutcomeKind; at?: string; note?: string };
  people: { name: string; role?: string; email?: string }[];
  rounds: StoredRound[];
  /** Only for processes Jobs never saw (the imported season). */
  events?: { at: string; kind: TimelineKind; label: string }[];
  notes: StoredNote[];
  flags?: StoredFlag[];
  createdAt: string;
  updatedAt: string;
}

export type TimelineKind =
  | 'applied' | 'received' | 'oa' | 'invite' | 'screen' | 'interview' | 'offer' | 'rejected' | 'note';

export interface InterviewQuestion {
  id: string;
  processId: string;
  /** Round id within the process. */
  round: string;
  type: 'behavioral' | 'coding' | 'system' | 'ml' | 'recruiter' | 'fit';
  text: string;
  answer?: string;
}

export interface InterviewLesson {
  id: string;
  processId: string;
  text: string;
  source: string;
  date: string;
}

export interface InterviewsIndex {
  version: 1;
  processes: InterviewProcess[];
  questions: InterviewQuestion[];
  lessons: InterviewLesson[];
  /** Company name (lowercase) → web domain, for logos. */
  domains: Record<string, string>;
}

// ---------- what the page gets ----------

/**
 * 'done': written up, or its meeting step is finished. 'capture': its step finished lately, with nothing written yet.
 * 'unconfirmed': its time passed and nothing shows it was held. 'unrecorded': an assessment nobody recorded as done.
 */
export type RoundState = 'done' | 'upcoming' | 'capture' | 'unconfirmed' | 'unscheduled' | 'unrecorded' | 'cancelled';

export interface RoundView {
  id: string;
  name: string;
  kind: RoundKind;
  at?: string;
  time?: string;
  duration?: string;
  people: string[];
  format?: string;
  note?: string;
  state: RoundState;
  invitedAt?: string;
  noteIds: string[];
  /** The employer emails folded into this round, by their update id: what ties a step task to its round. */
  updateIds?: string[];
}

export interface NoteView extends Omit<StoredNote, 'file' | 'importedFrom'> {
  path?: string;
  /** For attached files: the extension, so the page can show an image inline. */
  ext?: string;
  draft?: boolean;
}

export interface ProcessView {
  /** Stable key for writes: the stored id, or `listing:<id>` before anything is stored. */
  key: string;
  season: string;
  source: 'imported' | 'jobs';
  listingId?: string;
  company: string;
  role: string;
  location?: string;
  term?: string;
  comp?: string;
  domain?: string;
  appliedAt?: string;
  outcome: { kind: 'open' | OutcomeKind; label: string; at?: string; note?: string };
  events: TimelineEvent[];
  rounds: RoundView[];
  notes: NoteView[];
  people: { name: string; role?: string; email?: string }[];
  flags: StoredFlag[];
  /** How far it got, 0 (applied) to 1 (offer). */
  reach: number;
  postingUrl?: string;
  /** What was sent for this job (Jobs processes only). */
  application?: ProcessApplication;
  /** Journal tasks about this job, open ones first. */
  tasks: ProcessTask[];
  /** The job's workspace on the home page, once its thread is adopted (its steps open there). */
  threadHref?: string;
}

export interface TimelineEvent {
  at: string;
  kind: TimelineKind;
  label: string;
  summary?: string;
  from?: string;
  /** The email's subject line. */
  subject?: string;
  /** Platform, round, deadline and reason, as the email gave them. */
  detail?: string;
  /** A paraphrase of the sentence the stage was read from. */
  quote?: string;
  /** What he would want at hand from the email (Markdown, links and all). */
  notes?: string;
  /** Opens the email in Gmail. */
  mailUrl?: string;
  /** How many emails were folded into this one event, when more than one. */
  emails?: number;
  /** Set or recorded by hand rather than read from an email. */
  byYou?: boolean;
}

/** The application as it was sent: what the Overview record shows, without the long parts. */
export interface ProcessApplication {
  status: import('@/lib/types').JobApplicationStatus;
  submittedAt?: string;
  /** How the submission time is known. */
  timestampSource?: 'automated' | 'manual-confirmation' | 'historical';
  resume: string;
  resumeMatch?: import('@/lib/job-resume-match').JobApplicationResumeMatch;
  source?: string;
  /** The employer's application page, or the posting. */
  url?: string;
  evidence?: { url?: string; message?: string };
  /** Counts only; the answers and screenshots are fetched when the tab opens. */
  answers: number;
  screenshots: number;
}

export interface ProcessTask {
  id: string;
  text: string;
  done: boolean;
  dueDate?: string;
  /** "13:00" or "13:00–13:15". */
  dueTime?: string;
  completedAt?: string;
  /** How it was tied to this job: the Journal made it for the OA or the interview, its notes link here, or it names the company. */
  via: 'assessment' | 'interview' | 'link' | 'name';
  /** Opens the task's workspace on the home page; open tasks only. */
  href?: string;
}

export interface CasebookView {
  now: string;
  seasons: { id: string; label: string; range: string; source: string; count: number; submitted?: number }[];
  processes: ProcessView[];
  questions: InterviewQuestion[];
  lessons: InterviewLesson[];
}

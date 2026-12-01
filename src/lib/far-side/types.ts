// The far side of Sunrise: every open task with no deadline, at a distance that is a pure ranking by payoff, placed
// by OpenClaw. What OpenClaw decided lives beside the task lists in tasks/far-side.json (the Task type has no spare
// fields, and the add route and the completion snapshot would drop extra ones), the way task-work.json does.
// Pure: types and constants only.

/** An area of his life the far side is cut into. Fluid slices are OpenClaw's to name; the rest are his. */
export interface FarSlice {
  key: string;
  name: string;            // "" on a fluid slice nobody has claimed yet: it is not drawn and takes no task
  about: string;           // what belongs here, in plain words; the ranking prompt reads it
  fluid: boolean;
  since: string;           // ISO time the slice got its current name
}

/** Where OpenClaw put one task. */
export interface FarPlace {
  score: number;           // 0-100, payoff of doing it now
  slice: string;           // a slice key
  why: string;             // ≤140 characters, plain words
  fingerprint: string;     // taskFingerprint (src/lib/brief-agent.ts) when it was ranked; '' after a compass change
  at: string;              // ISO time it was ranked
}

/** A task OpenClaw wrote itself (Part 3). He approves it in the task's workspace. */
export interface FarOrigin {
  by: 'openclaw';
  key: string;             // OpenClaw's own stable key, for dedupe
  source: string;
  link?: string;
  post?: { author: string; handle: string; text: string; url: string };
  cardId?: string;         // the action card it was converted from
  createdAt: string;
  approvedAt?: string;
}

/** OpenClaw asking to repurpose one of his slices. At most one is open at a time. */
export interface FarSliceRequest {
  id: string;
  sliceKey: string;
  name: string;
  about: string;
  why: string;
  at: string;
  status: 'open' | 'accepted' | 'declined';
  notifiedAt?: string;     // when the one Telegram message about it went
  notifyTries?: number;    // sends that failed; it stops trying after three
}

export interface FarSideFile {
  version: 1;
  slices: FarSlice[];
  places: Record<string, FarPlace>;
  head: string[];                                       // the strict order of the top of the ranking
  origin: Record<string, FarOrigin>;
  withdrawn: Record<string, { at: string; why: string; title?: string }>; // by origin key, so a removed task is not written again
  requests: FarSliceRequest[];
  rankFailures: Record<string, number>;                // consecutive turns a task was sent and not placed
  meta: {
    rankRuns: { day: string; count: number; lastAt: string } | null;
    lastCompassPeriod: string | null;
    headKey: string | null;                             // headKey() of the top that `head` ordered
  };
}

/** One far-side task as the page draws it. */
export interface FarTask {
  id: string;
  listType: 'have-to-do' | 'want-to-do';
  title: string;
  short: string;
  slice: string;           // a slice key
  project?: string;
  placed: boolean;         // OpenClaw placed it; false = the slice comes from a rule and it has no score yet
  theirs: boolean;         // OpenClaw added it and he has not approved it
  score: number | null;
  why: string;
}

export interface FarSideView {
  slices: FarSlice[];      // in stored order, without unclaimed fluid slices
  tasks: FarTask[];        // in ranking order, best payoff now first
  request: FarSliceRequest | null;   // OpenClaw's open slice request, waiting on his Accept or Decline
}

/** Only for a task with no place whose rule slice cannot be found among the slices (a damaged file). */
export const UNPLACED_SLICE = 'unplaced';

const SINCE = '2026-11-30T00:00:00.000Z';

export const DEFAULT_SLICES: readonly FarSlice[] = [
  { key: 'career', name: 'Career', about: 'Stuck applications, follow-ups, networking, interview prep.', fluid: false, since: SINCE },
  { key: 'build', name: 'Build', about: 'Agentic Journal, OpenClaw, his own products.', fluid: false, since: SINCE },
  {
    key: 'level-up', name: 'Level Up',
    about: 'Courses, projects and study that level him up as a machine learning engineer.', fluid: false, since: SINCE,
  },
  { key: 'fluidA', name: 'School · Fall 2026', about: 'Closing out the Fall 2026 term and graduating.', fluid: true, since: SINCE },
  { key: 'fluidB', name: '', about: '', fluid: true, since: SINCE },
  { key: 'recharge', name: 'Recharge', about: 'What he does because he enjoys it.', fluid: false, since: SINCE },
  { key: 'life', name: 'Life', about: 'Errands, home, money, family, health, admin.', fluid: false, since: SINCE },
];

/** A slice that can hold tasks: every fixed slice, and a fluid one once it has a name. */
export const sliceAssigned = (slice: FarSlice) => !slice.fluid || slice.name.trim() !== '';

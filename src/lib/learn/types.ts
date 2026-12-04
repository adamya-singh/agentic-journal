// Learning cards: the LeetCode / TensorTonic way of practising, for anything he asks for (an exam, a subject, a
// skill). A card is a practice track made from data instead of code: OpenClaw reads his material, writes the map
// (topics, how much each matters, what each needs) and the items to practise on, each with its question and worked
// answer; the shared engine (lib/practice) then ranks where practice pays most and moves his scores as he reports.
// Shapes only. The card is written through the CLI (scripts/learn.ts), which validates it; the page reads
// LearnCardSummary (the grid) and LearnView (a card's workspace).
import type { PostBlock, RunPost } from '../experiments/types.ts';
import type { Difficulty, PracticeView, Tier, Topic } from '../practice/types.ts';

export const CARD_STATUSES = ['requested', 'building', 'ready', 'failed'] as const;
/** requested: asked for, OpenClaw has not started. building: OpenClaw is making it. ready: can be practised. failed: the build stopped; `error` says why. */
export type CardStatus = typeof CARD_STATUSES[number];

/** A file of his material, copied beside the card: `path` is relative to the card's folder in OpenClaw's workspace (learn/<id>/). */
export interface LearnSource { path: string; label: string }
/** Where an item comes from: "Practice exam, PC2(a)", "Lecture 7, slide 12". `path` as LearnSource.path when it is one of the card's files. */
export interface ItemSource { label: string; path?: string; page?: number }

export const ITEM_ORIGINS = ['source', 'variation', 'new'] as const;
/** source: a question taken from his material as it stands. variation: one of those with the numbers or setting changed. new: written for the card. */
export type ItemOrigin = typeof ITEM_ORIGINS[number];

/** One thing to practise: a question he can do without leaving the Journal. */
export interface LearnItem {
  slug: string;                        // 'pc2a-mlp-backprop', unique within the card
  title: string;
  difficulty: Difficulty;
  topics: string[];                    // topic ids of the card, the main one first
  kind: string;                        // 'Multiple choice', 'Fill in the blank', 'Hand calculation', 'Concept': shown as a chip
  origin: ItemOrigin;
  minutes: number | null;              // minutes it should take once he is good at it (an exam's time budget); null when time does not matter
  question: PostBlock[];               // the question exactly as it would be asked, with everything needed to answer it; always shown whole
  post: RunPost;                       // the way into it, read by zooming (why this one, nudges, how it is marked); never gives the answer away
  answer: PostBlock[];                 // the worked answer, shown only when he asks to see it
  sources: ItemSource[];
  carries?: string;                    // the id of the question of his material it takes ("q7", from the reading ledger); see `learn check`
  varies?: string;                     // origin "variation": the model question (LearnModels) it is a variation of ("q125")
  solved?: ItemSolve;                  // its blind solve (solve.ts): written by `learn solved`, never by `items`; holds only while `sig` is its question and answer
  disagreements?: number;              // blind solves that disagreed with it, over its rewrites (solve.ts DISAGREE_ROUNDS): written by `learn solved`, kept by `items`
}

export const SOLVE_VERDICTS = ['agree', 'disagree', 'not-checkable', 'item-right'] as const;
/** agree: a blind solve got the item's answer. disagree: it did not (blocks ready). not-checkable: no result to check. item-right: the fix step says why the item stands against a disagreement. */
export type SolveVerdict = typeof SOLVE_VERDICTS[number];
/**
 * A run solved the item from its question alone: its own final answer recorded first (`answer`), then, having seen
 * the item's, its verdict. `sig` is the item's question and answer it solved; when either changes it is unsolved.
 */
export interface ItemSolve {
  sig: string;
  answer?: string;                     // the solver's own final answer, recorded before it saw the item's
  verdict?: SolveVerdict;              // missing: the answer is recorded, the verdict not yet
  why?: string;                        // disagree: where the item's answer goes wrong; not-checkable: why; item-right: why the item stands
  disagreed?: { answer?: string; why: string };   // item-right: the disagreement it answers
  run?: string;
  at: string;
}

/**
 * The questions the real test is said to be drawn from (a practice exam, past papers, sample questions): ids of
 * confirmed questions of the reading ledger, recorded by `learn models`. `questions` empty: there are none (a card
 * from a prompt alone, a skill with no test), and `why` says so. Each gets variation items (models.ts).
 */
export interface LearnModels {
  questions: { id: string; points?: number }[];   // points: what the material says the question is worth, when it says
  why: string;                         // one line: why these are the models, or why there are none
  override?: string;                   // with none: why each test-like file with confirmed questions is not what the test is drawn from
  unvaried?: { id: string; why: string }[];        // model questions that cannot be varied (`learn waive-variations`)
  pointsWhy?: string;                  // how the points were last added to recorded models (`learn models --points` without --q): where they come from
  at: string;
}
/** The test's pace, from the material: `minutes` for `points` (60 minutes for 100 points). `points` is the test's total. */
export interface LearnPace { minutes: number; points: number }

/**
 * What the first run of a new card decides from his request (`learn intake`): what the card is for, by when, and where
 * its material comes from. `material`: where his material is (a host and path he named, files he attached); null when
 * there is none. `research`: what to look up on the web (public pages only), one unit of the parallel research step
 * each; empty when the web is not needed. A card made before intake existed has no intake (undefined) and is built as
 * it always was; a new one is made with `intake: null` (due).
 */
export interface LearnIntake {
  goal: string;
  deadline: string | null;             // YYYY-MM-DD, or null when there is none
  purpose: string;                     // what the card is for, in a few words: "exam", "interview", "a skill"
  material: string | null;
  plan: string;                        // the source plan in a sentence or two: what comes from where, and why
  research: LearnResearch[];
  assumptions: string[];               // what the build assumes where his request says nothing
  at: string;
}
/** One thing to look up on the web; `done` once a run has searched it and saved what it found under sources/web/<id>/. */
export interface LearnResearch { id: string; ask: string; done?: { at: string; note: string; saved: number; run?: string } }
/** A public page a research run saved (sources/web/<unit>/<file>), as its sidecar (<file>.source.json) records it. */
export interface WebSource { url: string; title: string; fetched: string; unit: string }

/**
 * A question a run asks him (`learn ask`). A blocking one stops the build (the step is `wait-answer`) until he
 * answers; a non-blocking one goes on with `assume`, which later runs read beside his answer when it comes.
 */
export interface LearnAsk {
  id: string;                          // 'a1'
  text: string;
  why: string;
  options?: string[];                  // answers he can press; he may still write his own
  blocking: boolean;
  assume?: string;                     // non-blocking: what the build assumes until he answers
  answer?: string;
  answeredAt?: string;
  askedAt: string;
  run?: string;
}
/** An ask as the page shows it. */
export type LearnAskView = Pick<LearnAsk, 'id' | 'text' | 'why' | 'options' | 'blocking' | 'assume' | 'askedAt'>;

/** A card as it is stored: learn/<id>/card.json under the backend data dir. His scores and attempts are beside it in record.json (a PracticeStore). */
export interface LearnCard {
  version: 1;
  id: string;                          // 'deep-learning-final': the folder, the address, and the workspace id `learn-<id>`
  name: string;                        // 'Deep learning final'
  goal: string;                        // what he is preparing for and what good looks like, in a sentence or two
  deadline: string | null;             // YYYY-MM-DD it has to be ready by (the exam's day); null when there is none
  request: { prompt: string; at: string };   // what he asked for, as he typed it
  status: CardStatus;
  progress: { at: string; note: string }[];  // what OpenClaw says it is doing, newest last
  error: string | null;
  archived: boolean;                   // off the page, kept on disk
  tend?: { count: number; at: string; sig: string };   // the watchdog's relaunches in a row with no progress between (watchdog.ts)
  handoffs?: number;                   // build runs handed on to a fresh run (`learn handoff`) since the last request or continue; missing reads as 0
  basis: string;                       // how the map was weighted, in a few sentences ("the cover page gives the points of each part…")
  tiers: Tier[];
  topics: Topic[];                     // `companies` holds where the topic shows up ("Part C3, 16 of 100 points")
  items: LearnItem[];                  // grouped by main topic in study order
  sources: LearnSource[];
  models?: LearnModels;                // missing: not recorded yet (the build's models step records it)
  pace?: LearnPace;                    // missing: unknown
  reopened?: { at: string; why: string };   // a ready card sent back to building (`learn reopen`), until a run begins or he continues it
  intake?: LearnIntake | null;         // null: due (a new card's first step); missing: a card made before intake, built as before
  asks?: LearnAsk[];                   // questions runs asked him, answered or not, oldest first
  createdAt: string;
  updatedAt: string;
}

/** A card on the page's grid. */
export interface LearnCardSummary {
  id: string;
  name: string;                        // the request's first words until OpenClaw has named it
  goal: string;
  deadline: string | null;
  daysLeft: number | null;             // whole days to the deadline (0 on the day, negative after); null with no deadline
  status: CardStatus;
  stale: boolean;                      // requested or building, and nothing heard from the build for too long: offer to continue it
  progress: { at: string; note: string }[];  // the last few notes, newest last
  error: string | null;
  prompt: string;
  requestedAt: string;
  topics: number;
  items: number;
  tried: number;                       // items he has tried at least once
  alone: number;                       // items solved alone
  readiness: number | null;            // 0-100: how far his scores are to their targets, weighted by importance; null until ready
  today: number;                       // tries today
  streak: number;                      // days in a row with a try, ending today or yesterday
  next: { title: string; topic: string; kind: string } | null;   // what the rule would give him now
  weakest: { name: string; score: number; target: number }[];    // up to three topics where practice pays most
  asks: LearnAskView[];                // questions he has not answered, oldest first
  needsYou: boolean;                   // a blocking one among them: the build waits for him
}

/** Everything a card's workspace shows: the practice view, and what a card adds to it. */
export interface LearnView extends PracticeView {
  card: {
    id: string; name: string; goal: string; deadline: string | null; daysLeft: number | null;
    basis: string; status: CardStatus; sources: LearnSource[]; readiness: number | null;
    asks: LearnAskView[];              // questions he has not answered
  };
  /** What the current pick's item adds to the pick; null when there is no pick. */
  item: { kind: string; origin: ItemOrigin; minutes: number | null; question: PostBlock[]; answer: PostBlock[]; sources: ItemSource[] } | null;
  today: number;                       // tries today
  left: number;                        // items not yet solved alone
}

// The topics of the map: what the coding rounds at Google, Amazon, Meta, Anthropic and OpenAI are made of.
// `importance` is how much those rounds lean on a topic (10: nearly every interview touches it), `needs` is what
// has to be solid before practice on it pays. Core topics are needed by many others, which is what makes them
// come first (roi.ts). The weights are a judgment, written down once here so that it can be argued with.
import type { Tier, Topic } from '../practice/types.ts';

export const START_SCORE = 3;

export const TIERS: readonly Tier[] = [
  { id: 'core', name: 'Core' },
  { id: 'pattern', name: 'Patterns' },
  { id: 'advanced', name: 'Advanced' },
];

export const TOPICS: readonly Topic[] = [
  // Core: everything else is built out of these.
  { id: 'arrays', name: 'Arrays & strings', tier: 'core', importance: 10, needs: [],
    about: 'Loops, indexing, in-place edits, prefix sums: walking a sequence without off-by-one errors.',
    companies: 'Everyone. Meta asks it fastest.' },
  { id: 'hashing', name: 'Hash maps & sets', tier: 'core', importance: 10, needs: ['arrays'],
    about: 'Trading memory for time: counting, grouping, seen-before checks, lookups in O(1).',
    companies: 'Everyone: the most common first step of any solution.' },
  { id: 'two-pointers', name: 'Two pointers', tier: 'core', importance: 8, needs: ['arrays'],
    about: 'Two indexes moving through sorted or mirrored data in place of a nested loop.',
    companies: 'Meta, Amazon.' },
  { id: 'sliding-window', name: 'Sliding window', tier: 'core', importance: 8, needs: ['two-pointers', 'hashing'],
    about: 'A window that grows and shrinks over a sequence while a count or a map keeps it valid.',
    companies: 'Meta, Amazon, Google.' },
  { id: 'stack', name: 'Stacks & queues', tier: 'core', importance: 7, needs: ['arrays'],
    about: 'Last-in first-out for nesting and undo; the monotonic stack for "next greater" questions.',
    companies: 'Amazon, Google.' },
  { id: 'binary-search', name: 'Binary search', tier: 'core', importance: 8, needs: ['arrays'],
    about: 'Halving a sorted range, and searching over the answer itself when the check is monotonic.',
    companies: 'Google, Meta.' },
  { id: 'linked-list', name: 'Linked lists', tier: 'core', importance: 7, needs: [],
    about: 'Pointer surgery: reverse, merge, find the middle, detect a cycle, without losing a node.',
    companies: 'Amazon, Meta.' },
  { id: 'trees', name: 'Trees', tier: 'core', importance: 10, needs: ['linked-list', 'stack'],
    about: 'Recursion over binary trees and BSTs, depth-first and level by level.',
    companies: 'Everyone. Amazon and Meta ask a tree in most loops.' },

  // Patterns: the shapes most medium and hard problems reduce to.
  { id: 'heap', name: 'Heaps & priority queues', tier: 'pattern', importance: 7, needs: ['arrays'],
    about: 'Top-k, merging sorted streams, always taking the smallest or largest next.',
    companies: 'Amazon (top-k everything), Google.' },
  { id: 'backtracking', name: 'Backtracking', tier: 'pattern', importance: 7, needs: ['trees'],
    about: 'Trying choices one at a time and undoing them: subsets, permutations, board searches.',
    companies: 'Google, Meta.' },
  { id: 'graphs', name: 'Graphs', tier: 'pattern', importance: 10, needs: ['trees', 'hashing'],
    about: 'BFS and DFS over grids and adjacency lists, union-find, topological sort.',
    companies: 'Google and Amazon above all: islands, course schedules, word ladders.' },
  { id: 'intervals', name: 'Intervals', tier: 'pattern', importance: 7, needs: ['arrays'],
    about: 'Sort by start, then merge, insert or count overlaps: calendars and meeting rooms.',
    companies: 'Meta, Google.' },
  { id: 'greedy', name: 'Greedy', tier: 'pattern', importance: 6, needs: ['arrays'],
    about: 'Taking the locally best step and knowing why it is safe to.',
    companies: 'Amazon, Google.' },
  { id: 'dp-1d', name: 'Dynamic programming, 1-D', tier: 'pattern', importance: 8, needs: ['backtracking'],
    about: 'Turning a recursion with repeated subproblems into a table over one index.',
    companies: 'Google, Amazon.' },
  { id: 'design', name: 'Designing a data structure', tier: 'pattern', importance: 8, needs: ['hashing', 'linked-list'],
    about: 'A class with state and a clean API under time bounds: LRU cache, time-based store, rate limiter.',
    companies: 'Anthropic and OpenAI favour these practical builds; Amazon asks LRU cache.' },

  // Advanced: worth less per day, still asked, so they come round now and then.
  { id: 'tries', name: 'Tries', tier: 'advanced', importance: 5, needs: ['trees', 'hashing'],
    about: 'A tree of prefixes for word search and autocomplete.',
    companies: 'Google, Amazon.' },
  { id: 'advanced-graphs', name: 'Shortest paths & spanning trees', tier: 'advanced', importance: 5, needs: ['graphs', 'heap'],
    about: 'Dijkstra, Bellman-Ford, Prim and Kruskal on weighted graphs.',
    companies: 'Google.' },
  { id: 'dp-2d', name: 'Dynamic programming, 2-D', tier: 'advanced', importance: 6, needs: ['dp-1d'],
    about: 'Tables over two indexes: grids, two strings, knapsacks.',
    companies: 'Google.' },
  { id: 'math-geometry', name: 'Math & matrices', tier: 'advanced', importance: 4, needs: ['arrays'],
    about: 'Rotating and walking matrices, number tricks, overflow care.',
    companies: '' },
  { id: 'bit-manipulation', name: 'Bit manipulation', tier: 'advanced', importance: 3, needs: [],
    about: 'XOR, masks and shifts: the handful of tricks that keep coming back.',
    companies: '' },
];

export const TOPIC_IDS: readonly string[] = TOPICS.map((topic) => topic.id);
export const topicOf = (id: string): Topic | undefined => TOPICS.find((topic) => topic.id === id);

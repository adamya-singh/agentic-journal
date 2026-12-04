// The pool the daily LeetCode practice picks from: the union of NeetCode 150, Blind 75 and Grind 75, plus a few
// well-known free problems from outside them (`lists: []`) where a topic had too few to pick from. One problem per
// line, grouped by main topic (topics[0]) in study order (`order`). Number, title, difficulty and paid (Premium only,
// never picked) were read from LeetCode's GraphQL API on 2026-12-03; list membership from NeetCode's
// .problemSiteData.json and the Grind 75 site's data (its default 75) the same day. Blind 75 follows the original
// list, which has Combination Sum IV where NeetCode marks Combination Sum. Topics are a judgment (topics.ts).
import type { Problem } from '../practice/types.ts';

export const POOL: readonly Problem[] = [
  // Arrays & strings: walking and rewriting a sequence
  { slug: 'product-of-array-except-self', number: 238, title: 'Product of Array Except Self', difficulty: 'medium', topics: ['arrays'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'majority-element', number: 169, title: 'Majority Element', difficulty: 'easy', topics: ['arrays', 'hashing'], lists: ['grind75'], order: 1, paid: false },
  { slug: 'add-binary', number: 67, title: 'Add Binary', difficulty: 'medium', topics: ['arrays', 'math-geometry', 'bit-manipulation'], lists: ['grind75'], order: 2, paid: false },
  { slug: 'valid-sudoku', number: 36, title: 'Valid Sudoku', difficulty: 'medium', topics: ['arrays', 'hashing'], lists: ['neetcode150'], order: 3, paid: false },
  { slug: 'sort-colors', number: 75, title: 'Sort Colors', difficulty: 'medium', topics: ['arrays', 'two-pointers'], lists: ['grind75'], order: 4, paid: false },
  { slug: 'encode-and-decode-strings', number: 271, title: 'Encode and Decode Strings', difficulty: 'medium', topics: ['arrays', 'design'], lists: ['neetcode150', 'blind75'], order: 5, paid: true },
  { slug: 'string-to-integer-atoi', number: 8, title: 'String to Integer (atoi)', difficulty: 'medium', topics: ['arrays'], lists: ['grind75'], order: 6, paid: false },

  // Hash maps & sets: counting, grouping, seen-before
  { slug: 'contains-duplicate', number: 217, title: 'Contains Duplicate', difficulty: 'easy', topics: ['hashing'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'valid-anagram', number: 242, title: 'Valid Anagram', difficulty: 'easy', topics: ['hashing'], lists: ['neetcode150', 'blind75', 'grind75'], order: 1, paid: false },
  { slug: 'two-sum', number: 1, title: 'Two Sum', difficulty: 'easy', topics: ['hashing', 'arrays'], lists: ['neetcode150', 'blind75', 'grind75'], order: 2, paid: false },
  { slug: 'ransom-note', number: 383, title: 'Ransom Note', difficulty: 'easy', topics: ['hashing'], lists: ['grind75'], order: 3, paid: false },
  { slug: 'longest-palindrome', number: 409, title: 'Longest Palindrome', difficulty: 'easy', topics: ['hashing', 'greedy'], lists: ['grind75'], order: 4, paid: false },
  { slug: 'group-anagrams', number: 49, title: 'Group Anagrams', difficulty: 'medium', topics: ['hashing'], lists: ['neetcode150', 'blind75'], order: 5, paid: false },
  { slug: 'top-k-frequent-elements', number: 347, title: 'Top K Frequent Elements', difficulty: 'medium', topics: ['hashing', 'heap'], lists: ['neetcode150', 'blind75'], order: 6, paid: false },
  { slug: 'longest-consecutive-sequence', number: 128, title: 'Longest Consecutive Sequence', difficulty: 'medium', topics: ['hashing', 'arrays'], lists: ['neetcode150', 'blind75'], order: 7, paid: false },

  // Two pointers: two indexes in place of a nested loop
  { slug: 'valid-palindrome', number: 125, title: 'Valid Palindrome', difficulty: 'easy', topics: ['two-pointers'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'two-sum-ii-input-array-is-sorted', number: 167, title: 'Two Sum II - Input Array Is Sorted', difficulty: 'medium', topics: ['two-pointers'], lists: ['neetcode150'], order: 1, paid: false },
  { slug: '3sum', number: 15, title: '3Sum', difficulty: 'medium', topics: ['two-pointers', 'arrays'], lists: ['neetcode150', 'blind75', 'grind75'], order: 2, paid: false },
  { slug: 'container-with-most-water', number: 11, title: 'Container With Most Water', difficulty: 'medium', topics: ['two-pointers', 'greedy'], lists: ['neetcode150', 'blind75', 'grind75'], order: 3, paid: false },
  { slug: 'trapping-rain-water', number: 42, title: 'Trapping Rain Water', difficulty: 'hard', topics: ['two-pointers', 'stack'], lists: ['neetcode150', 'grind75'], order: 4, paid: false },

  // Sliding window: a window kept valid by a count or a map
  { slug: 'best-time-to-buy-and-sell-stock', number: 121, title: 'Best Time to Buy and Sell Stock', difficulty: 'easy', topics: ['sliding-window', 'arrays'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'longest-substring-without-repeating-characters', number: 3, title: 'Longest Substring Without Repeating Characters', difficulty: 'medium', topics: ['sliding-window', 'hashing'], lists: ['neetcode150', 'blind75', 'grind75'], order: 1, paid: false },
  { slug: 'longest-repeating-character-replacement', number: 424, title: 'Longest Repeating Character Replacement', difficulty: 'medium', topics: ['sliding-window', 'hashing'], lists: ['neetcode150', 'blind75'], order: 2, paid: false },
  { slug: 'permutation-in-string', number: 567, title: 'Permutation in String', difficulty: 'medium', topics: ['sliding-window', 'hashing'], lists: ['neetcode150'], order: 3, paid: false },
  { slug: 'find-all-anagrams-in-a-string', number: 438, title: 'Find All Anagrams in a String', difficulty: 'medium', topics: ['sliding-window', 'hashing'], lists: ['grind75'], order: 4, paid: false },
  { slug: 'minimum-window-substring', number: 76, title: 'Minimum Window Substring', difficulty: 'hard', topics: ['sliding-window', 'hashing'], lists: ['neetcode150', 'blind75', 'grind75'], order: 5, paid: false },
  { slug: 'sliding-window-maximum', number: 239, title: 'Sliding Window Maximum', difficulty: 'hard', topics: ['sliding-window', 'stack'], lists: ['neetcode150'], order: 6, paid: false },

  // Stacks & queues: nesting, evaluation, the monotonic stack
  { slug: 'valid-parentheses', number: 20, title: 'Valid Parentheses', difficulty: 'easy', topics: ['stack'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'evaluate-reverse-polish-notation', number: 150, title: 'Evaluate Reverse Polish Notation', difficulty: 'medium', topics: ['stack'], lists: ['neetcode150', 'grind75'], order: 1, paid: false },
  { slug: 'generate-parentheses', number: 22, title: 'Generate Parentheses', difficulty: 'medium', topics: ['stack', 'backtracking'], lists: ['neetcode150'], order: 2, paid: false },
  { slug: 'daily-temperatures', number: 739, title: 'Daily Temperatures', difficulty: 'medium', topics: ['stack'], lists: ['neetcode150'], order: 3, paid: false },
  { slug: 'car-fleet', number: 853, title: 'Car Fleet', difficulty: 'medium', topics: ['stack', 'arrays'], lists: ['neetcode150'], order: 4, paid: false },
  { slug: 'basic-calculator', number: 224, title: 'Basic Calculator', difficulty: 'hard', topics: ['stack'], lists: ['grind75'], order: 5, paid: false },
  { slug: 'largest-rectangle-in-histogram', number: 84, title: 'Largest Rectangle in Histogram', difficulty: 'hard', topics: ['stack'], lists: ['neetcode150', 'grind75'], order: 6, paid: false },

  // Binary search: halving a range, or searching over the answer
  { slug: 'binary-search', number: 704, title: 'Binary Search', difficulty: 'easy', topics: ['binary-search'], lists: ['neetcode150', 'grind75'], order: 0, paid: false },
  { slug: 'first-bad-version', number: 278, title: 'First Bad Version', difficulty: 'easy', topics: ['binary-search'], lists: ['grind75'], order: 1, paid: false },
  { slug: 'search-a-2d-matrix', number: 74, title: 'Search a 2D Matrix', difficulty: 'medium', topics: ['binary-search'], lists: ['neetcode150'], order: 2, paid: false },
  { slug: 'koko-eating-bananas', number: 875, title: 'Koko Eating Bananas', difficulty: 'medium', topics: ['binary-search'], lists: ['neetcode150'], order: 3, paid: false },
  { slug: 'find-minimum-in-rotated-sorted-array', number: 153, title: 'Find Minimum in Rotated Sorted Array', difficulty: 'medium', topics: ['binary-search'], lists: ['neetcode150', 'blind75'], order: 4, paid: false },
  { slug: 'search-in-rotated-sorted-array', number: 33, title: 'Search in Rotated Sorted Array', difficulty: 'medium', topics: ['binary-search'], lists: ['neetcode150', 'blind75', 'grind75'], order: 5, paid: false },
  { slug: 'median-of-two-sorted-arrays', number: 4, title: 'Median of Two Sorted Arrays', difficulty: 'hard', topics: ['binary-search'], lists: ['neetcode150'], order: 6, paid: false },

  // Linked lists: pointer surgery without losing a node
  { slug: 'reverse-linked-list', number: 206, title: 'Reverse Linked List', difficulty: 'easy', topics: ['linked-list'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'merge-two-sorted-lists', number: 21, title: 'Merge Two Sorted Lists', difficulty: 'easy', topics: ['linked-list'], lists: ['neetcode150', 'blind75', 'grind75'], order: 1, paid: false },
  { slug: 'linked-list-cycle', number: 141, title: 'Linked List Cycle', difficulty: 'easy', topics: ['linked-list', 'two-pointers'], lists: ['neetcode150', 'blind75', 'grind75'], order: 2, paid: false },
  { slug: 'middle-of-the-linked-list', number: 876, title: 'Middle of the Linked List', difficulty: 'easy', topics: ['linked-list', 'two-pointers'], lists: ['grind75'], order: 3, paid: false },
  { slug: 'reorder-list', number: 143, title: 'Reorder List', difficulty: 'medium', topics: ['linked-list', 'two-pointers'], lists: ['neetcode150', 'blind75'], order: 4, paid: false },
  { slug: 'remove-nth-node-from-end-of-list', number: 19, title: 'Remove Nth Node From End of List', difficulty: 'medium', topics: ['linked-list', 'two-pointers'], lists: ['neetcode150', 'blind75'], order: 5, paid: false },
  { slug: 'copy-list-with-random-pointer', number: 138, title: 'Copy List with Random Pointer', difficulty: 'medium', topics: ['linked-list', 'hashing'], lists: ['neetcode150'], order: 6, paid: false },
  { slug: 'add-two-numbers', number: 2, title: 'Add Two Numbers', difficulty: 'medium', topics: ['linked-list', 'math-geometry'], lists: ['neetcode150'], order: 7, paid: false },
  { slug: 'find-the-duplicate-number', number: 287, title: 'Find the Duplicate Number', difficulty: 'medium', topics: ['linked-list', 'two-pointers', 'binary-search'], lists: ['neetcode150'], order: 8, paid: false },
  { slug: 'merge-k-sorted-lists', number: 23, title: 'Merge k Sorted Lists', difficulty: 'hard', topics: ['linked-list', 'heap'], lists: ['neetcode150', 'blind75', 'grind75'], order: 9, paid: false },
  { slug: 'reverse-nodes-in-k-group', number: 25, title: 'Reverse Nodes in k-Group', difficulty: 'hard', topics: ['linked-list'], lists: ['neetcode150'], order: 10, paid: false },

  // Trees: recursion over binary trees and BSTs, depth-first and by level
  { slug: 'invert-binary-tree', number: 226, title: 'Invert Binary Tree', difficulty: 'easy', topics: ['trees'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'maximum-depth-of-binary-tree', number: 104, title: 'Maximum Depth of Binary Tree', difficulty: 'easy', topics: ['trees'], lists: ['neetcode150', 'blind75', 'grind75'], order: 1, paid: false },
  { slug: 'diameter-of-binary-tree', number: 543, title: 'Diameter of Binary Tree', difficulty: 'easy', topics: ['trees'], lists: ['neetcode150', 'grind75'], order: 2, paid: false },
  { slug: 'balanced-binary-tree', number: 110, title: 'Balanced Binary Tree', difficulty: 'easy', topics: ['trees'], lists: ['neetcode150', 'grind75'], order: 3, paid: false },
  { slug: 'same-tree', number: 100, title: 'Same Tree', difficulty: 'easy', topics: ['trees'], lists: ['neetcode150', 'blind75'], order: 4, paid: false },
  { slug: 'subtree-of-another-tree', number: 572, title: 'Subtree of Another Tree', difficulty: 'easy', topics: ['trees'], lists: ['neetcode150', 'blind75'], order: 5, paid: false },
  { slug: 'lowest-common-ancestor-of-a-binary-search-tree', number: 235, title: 'Lowest Common Ancestor of a Binary Search Tree', difficulty: 'medium', topics: ['trees'], lists: ['neetcode150', 'blind75', 'grind75'], order: 6, paid: false },
  { slug: 'binary-tree-level-order-traversal', number: 102, title: 'Binary Tree Level Order Traversal', difficulty: 'medium', topics: ['trees', 'graphs'], lists: ['neetcode150', 'blind75', 'grind75'], order: 7, paid: false },
  { slug: 'binary-tree-right-side-view', number: 199, title: 'Binary Tree Right Side View', difficulty: 'medium', topics: ['trees', 'graphs'], lists: ['neetcode150', 'grind75'], order: 8, paid: false },
  { slug: 'count-good-nodes-in-binary-tree', number: 1448, title: 'Count Good Nodes in Binary Tree', difficulty: 'medium', topics: ['trees'], lists: ['neetcode150'], order: 9, paid: false },
  { slug: 'validate-binary-search-tree', number: 98, title: 'Validate Binary Search Tree', difficulty: 'medium', topics: ['trees'], lists: ['neetcode150', 'blind75', 'grind75'], order: 10, paid: false },
  { slug: 'kth-smallest-element-in-a-bst', number: 230, title: 'Kth Smallest Element in a BST', difficulty: 'medium', topics: ['trees', 'stack'], lists: ['neetcode150', 'blind75', 'grind75'], order: 11, paid: false },
  { slug: 'lowest-common-ancestor-of-a-binary-tree', number: 236, title: 'Lowest Common Ancestor of a Binary Tree', difficulty: 'medium', topics: ['trees'], lists: ['grind75'], order: 12, paid: false },
  { slug: 'construct-binary-tree-from-preorder-and-inorder-traversal', number: 105, title: 'Construct Binary Tree from Preorder and Inorder Traversal', difficulty: 'medium', topics: ['trees', 'hashing'], lists: ['neetcode150', 'blind75', 'grind75'], order: 13, paid: false },
  { slug: 'binary-tree-maximum-path-sum', number: 124, title: 'Binary Tree Maximum Path Sum', difficulty: 'hard', topics: ['trees'], lists: ['neetcode150', 'blind75'], order: 14, paid: false },
  { slug: 'serialize-and-deserialize-binary-tree', number: 297, title: 'Serialize and Deserialize Binary Tree', difficulty: 'hard', topics: ['trees', 'design'], lists: ['neetcode150', 'blind75', 'grind75'], order: 15, paid: false },

  // Heaps & priority queues: top-k and always taking the next smallest
  { slug: 'kth-largest-element-in-a-stream', number: 703, title: 'Kth Largest Element in a Stream', difficulty: 'easy', topics: ['heap', 'design'], lists: ['neetcode150'], order: 0, paid: false },
  { slug: 'last-stone-weight', number: 1046, title: 'Last Stone Weight', difficulty: 'easy', topics: ['heap'], lists: ['neetcode150'], order: 1, paid: false },
  { slug: 'k-closest-points-to-origin', number: 973, title: 'K Closest Points to Origin', difficulty: 'medium', topics: ['heap'], lists: ['neetcode150', 'grind75'], order: 2, paid: false },
  { slug: 'kth-largest-element-in-an-array', number: 215, title: 'Kth Largest Element in an Array', difficulty: 'medium', topics: ['heap'], lists: ['neetcode150'], order: 3, paid: false },
  { slug: 'task-scheduler', number: 621, title: 'Task Scheduler', difficulty: 'medium', topics: ['heap', 'greedy'], lists: ['neetcode150', 'grind75'], order: 4, paid: false },

  // Backtracking: try a choice, recurse, undo it
  { slug: 'subsets', number: 78, title: 'Subsets', difficulty: 'medium', topics: ['backtracking'], lists: ['neetcode150', 'grind75'], order: 0, paid: false },
  { slug: 'combination-sum', number: 39, title: 'Combination Sum', difficulty: 'medium', topics: ['backtracking'], lists: ['neetcode150', 'grind75'], order: 1, paid: false },
  { slug: 'permutations', number: 46, title: 'Permutations', difficulty: 'medium', topics: ['backtracking'], lists: ['neetcode150', 'grind75'], order: 2, paid: false },
  { slug: 'subsets-ii', number: 90, title: 'Subsets II', difficulty: 'medium', topics: ['backtracking'], lists: ['neetcode150'], order: 3, paid: false },
  { slug: 'combination-sum-ii', number: 40, title: 'Combination Sum II', difficulty: 'medium', topics: ['backtracking'], lists: ['neetcode150'], order: 4, paid: false },
  { slug: 'word-search', number: 79, title: 'Word Search', difficulty: 'medium', topics: ['backtracking', 'graphs'], lists: ['neetcode150', 'blind75', 'grind75'], order: 5, paid: false },
  { slug: 'palindrome-partitioning', number: 131, title: 'Palindrome Partitioning', difficulty: 'medium', topics: ['backtracking'], lists: ['neetcode150'], order: 6, paid: false },
  { slug: 'letter-combinations-of-a-phone-number', number: 17, title: 'Letter Combinations of a Phone Number', difficulty: 'medium', topics: ['backtracking'], lists: ['neetcode150', 'grind75'], order: 7, paid: false },
  { slug: 'n-queens', number: 51, title: 'N-Queens', difficulty: 'hard', topics: ['backtracking'], lists: ['neetcode150'], order: 8, paid: false },

  // Graphs: BFS and DFS over grids and adjacency lists, union-find, topological sort
  { slug: 'flood-fill', number: 733, title: 'Flood Fill', difficulty: 'easy', topics: ['graphs'], lists: ['grind75'], order: 0, paid: false },
  { slug: 'number-of-islands', number: 200, title: 'Number of Islands', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150', 'blind75', 'grind75'], order: 1, paid: false },
  { slug: 'max-area-of-island', number: 695, title: 'Max Area of Island', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150'], order: 2, paid: false },
  { slug: 'clone-graph', number: 133, title: 'Clone Graph', difficulty: 'medium', topics: ['graphs', 'hashing'], lists: ['neetcode150', 'blind75', 'grind75'], order: 3, paid: false },
  { slug: 'walls-and-gates', number: 286, title: 'Walls and Gates', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150'], order: 4, paid: true },
  { slug: 'rotting-oranges', number: 994, title: 'Rotting Oranges', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150', 'grind75'], order: 5, paid: false },
  { slug: '01-matrix', number: 542, title: '01 Matrix', difficulty: 'medium', topics: ['graphs', 'dp-2d'], lists: ['grind75'], order: 6, paid: false },
  { slug: 'pacific-atlantic-water-flow', number: 417, title: 'Pacific Atlantic Water Flow', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150', 'blind75'], order: 7, paid: false },
  { slug: 'surrounded-regions', number: 130, title: 'Surrounded Regions', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150'], order: 8, paid: false },
  { slug: 'course-schedule', number: 207, title: 'Course Schedule', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150', 'blind75', 'grind75'], order: 9, paid: false },
  { slug: 'course-schedule-ii', number: 210, title: 'Course Schedule II', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150'], order: 10, paid: false },
  { slug: 'graph-valid-tree', number: 261, title: 'Graph Valid Tree', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150', 'blind75'], order: 11, paid: true },
  { slug: 'number-of-connected-components-in-an-undirected-graph', number: 323, title: 'Number of Connected Components in an Undirected Graph', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150', 'blind75'], order: 12, paid: true },
  { slug: 'redundant-connection', number: 684, title: 'Redundant Connection', difficulty: 'medium', topics: ['graphs'], lists: ['neetcode150'], order: 13, paid: false },
  { slug: 'accounts-merge', number: 721, title: 'Accounts Merge', difficulty: 'medium', topics: ['graphs', 'hashing'], lists: ['grind75'], order: 14, paid: false },
  { slug: 'minimum-height-trees', number: 310, title: 'Minimum Height Trees', difficulty: 'medium', topics: ['graphs'], lists: ['grind75'], order: 15, paid: false },
  { slug: 'word-ladder', number: 127, title: 'Word Ladder', difficulty: 'hard', topics: ['graphs', 'hashing'], lists: ['neetcode150', 'grind75'], order: 16, paid: false },

  // Intervals: sort by start, then merge, insert or count overlaps
  { slug: 'meeting-rooms', number: 252, title: 'Meeting Rooms', difficulty: 'easy', topics: ['intervals'], lists: ['neetcode150', 'blind75'], order: 0, paid: true },
  { slug: 'merge-intervals', number: 56, title: 'Merge Intervals', difficulty: 'medium', topics: ['intervals'], lists: ['neetcode150', 'blind75', 'grind75'], order: 1, paid: false },
  { slug: 'insert-interval', number: 57, title: 'Insert Interval', difficulty: 'medium', topics: ['intervals'], lists: ['neetcode150', 'blind75', 'grind75'], order: 2, paid: false },
  { slug: 'non-overlapping-intervals', number: 435, title: 'Non-overlapping Intervals', difficulty: 'medium', topics: ['intervals', 'greedy'], lists: ['neetcode150', 'blind75'], order: 3, paid: false },
  { slug: 'meeting-rooms-ii', number: 253, title: 'Meeting Rooms II', difficulty: 'medium', topics: ['intervals', 'heap'], lists: ['neetcode150', 'blind75'], order: 4, paid: true },
  { slug: 'minimum-interval-to-include-each-query', number: 1851, title: 'Minimum Interval to Include Each Query', difficulty: 'hard', topics: ['intervals', 'heap'], lists: ['neetcode150'], order: 5, paid: false },

  // Greedy: the locally best step, and why it is safe
  { slug: 'maximum-subarray', number: 53, title: 'Maximum Subarray', difficulty: 'medium', topics: ['greedy', 'dp-1d'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'jump-game', number: 55, title: 'Jump Game', difficulty: 'medium', topics: ['greedy'], lists: ['neetcode150', 'blind75'], order: 1, paid: false },
  { slug: 'jump-game-ii', number: 45, title: 'Jump Game II', difficulty: 'medium', topics: ['greedy'], lists: ['neetcode150'], order: 2, paid: false },
  { slug: 'gas-station', number: 134, title: 'Gas Station', difficulty: 'medium', topics: ['greedy'], lists: ['neetcode150'], order: 3, paid: false },
  { slug: 'hand-of-straights', number: 846, title: 'Hand of Straights', difficulty: 'medium', topics: ['greedy', 'hashing'], lists: ['neetcode150'], order: 4, paid: false },
  { slug: 'merge-triplets-to-form-target-triplet', number: 1899, title: 'Merge Triplets to Form Target Triplet', difficulty: 'medium', topics: ['greedy'], lists: ['neetcode150'], order: 5, paid: false },
  { slug: 'partition-labels', number: 763, title: 'Partition Labels', difficulty: 'medium', topics: ['greedy', 'two-pointers'], lists: ['neetcode150'], order: 6, paid: false },
  { slug: 'valid-parenthesis-string', number: 678, title: 'Valid Parenthesis String', difficulty: 'medium', topics: ['greedy'], lists: ['neetcode150'], order: 7, paid: false },

  // Dynamic programming over one index
  { slug: 'climbing-stairs', number: 70, title: 'Climbing Stairs', difficulty: 'easy', topics: ['dp-1d'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'min-cost-climbing-stairs', number: 746, title: 'Min Cost Climbing Stairs', difficulty: 'easy', topics: ['dp-1d'], lists: ['neetcode150'], order: 1, paid: false },
  { slug: 'house-robber', number: 198, title: 'House Robber', difficulty: 'medium', topics: ['dp-1d'], lists: ['neetcode150', 'blind75'], order: 2, paid: false },
  { slug: 'house-robber-ii', number: 213, title: 'House Robber II', difficulty: 'medium', topics: ['dp-1d'], lists: ['neetcode150', 'blind75'], order: 3, paid: false },
  { slug: 'longest-palindromic-substring', number: 5, title: 'Longest Palindromic Substring', difficulty: 'medium', topics: ['dp-1d', 'two-pointers'], lists: ['neetcode150', 'blind75', 'grind75'], order: 4, paid: false },
  { slug: 'palindromic-substrings', number: 647, title: 'Palindromic Substrings', difficulty: 'medium', topics: ['dp-1d', 'two-pointers'], lists: ['neetcode150', 'blind75'], order: 5, paid: false },
  { slug: 'decode-ways', number: 91, title: 'Decode Ways', difficulty: 'medium', topics: ['dp-1d'], lists: ['neetcode150', 'blind75'], order: 6, paid: false },
  { slug: 'coin-change', number: 322, title: 'Coin Change', difficulty: 'medium', topics: ['dp-1d'], lists: ['neetcode150', 'blind75', 'grind75'], order: 7, paid: false },
  { slug: 'maximum-product-subarray', number: 152, title: 'Maximum Product Subarray', difficulty: 'medium', topics: ['dp-1d'], lists: ['neetcode150', 'blind75'], order: 8, paid: false },
  { slug: 'word-break', number: 139, title: 'Word Break', difficulty: 'medium', topics: ['dp-1d', 'hashing'], lists: ['neetcode150', 'blind75', 'grind75'], order: 9, paid: false },
  { slug: 'combination-sum-iv', number: 377, title: 'Combination Sum IV', difficulty: 'medium', topics: ['dp-1d'], lists: ['blind75'], order: 10, paid: false },
  { slug: 'longest-increasing-subsequence', number: 300, title: 'Longest Increasing Subsequence', difficulty: 'medium', topics: ['dp-1d', 'binary-search'], lists: ['neetcode150', 'blind75'], order: 11, paid: false },
  { slug: 'partition-equal-subset-sum', number: 416, title: 'Partition Equal Subset Sum', difficulty: 'medium', topics: ['dp-1d'], lists: ['neetcode150', 'grind75'], order: 12, paid: false },
  { slug: 'maximum-profit-in-job-scheduling', number: 1235, title: 'Maximum Profit in Job Scheduling', difficulty: 'hard', topics: ['dp-1d', 'binary-search'], lists: ['grind75'], order: 13, paid: false },

  // Designing a data structure: a class with state and an API under time bounds
  { slug: 'implement-queue-using-stacks', number: 232, title: 'Implement Queue using Stacks', difficulty: 'easy', topics: ['design', 'stack'], lists: ['grind75'], order: 0, paid: false },
  { slug: 'min-stack', number: 155, title: 'Min Stack', difficulty: 'medium', topics: ['design', 'stack'], lists: ['neetcode150', 'grind75'], order: 1, paid: false },
  { slug: 'insert-delete-getrandom-o1', number: 380, title: 'Insert Delete GetRandom O(1)', difficulty: 'medium', topics: ['design', 'hashing'], lists: [], order: 2, paid: false },
  { slug: 'time-based-key-value-store', number: 981, title: 'Time Based Key-Value Store', difficulty: 'medium', topics: ['design', 'binary-search', 'hashing'], lists: ['neetcode150', 'grind75'], order: 3, paid: false },
  { slug: 'lru-cache', number: 146, title: 'LRU Cache', difficulty: 'medium', topics: ['design', 'linked-list', 'hashing'], lists: ['neetcode150', 'grind75'], order: 4, paid: false },
  { slug: 'design-twitter', number: 355, title: 'Design Twitter', difficulty: 'medium', topics: ['design', 'heap', 'hashing'], lists: ['neetcode150'], order: 5, paid: false },
  { slug: 'find-median-from-data-stream', number: 295, title: 'Find Median from Data Stream', difficulty: 'hard', topics: ['design', 'heap'], lists: ['neetcode150', 'blind75', 'grind75'], order: 6, paid: false },

  // Tries: a tree of prefixes
  { slug: 'implement-trie-prefix-tree', number: 208, title: 'Implement Trie (Prefix Tree)', difficulty: 'medium', topics: ['tries', 'design'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'design-add-and-search-words-data-structure', number: 211, title: 'Design Add and Search Words Data Structure', difficulty: 'medium', topics: ['tries', 'design', 'backtracking'], lists: ['neetcode150', 'blind75'], order: 1, paid: false },
  { slug: 'replace-words', number: 648, title: 'Replace Words', difficulty: 'medium', topics: ['tries', 'hashing'], lists: [], order: 2, paid: false },
  { slug: 'search-suggestions-system', number: 1268, title: 'Search Suggestions System', difficulty: 'medium', topics: ['tries', 'binary-search'], lists: [], order: 3, paid: false },
  { slug: 'word-search-ii', number: 212, title: 'Word Search II', difficulty: 'hard', topics: ['tries', 'backtracking'], lists: ['neetcode150', 'blind75'], order: 4, paid: false },

  // Shortest paths & spanning trees on weighted graphs
  { slug: 'network-delay-time', number: 743, title: 'Network Delay Time', difficulty: 'medium', topics: ['advanced-graphs', 'heap'], lists: ['neetcode150'], order: 0, paid: false },
  { slug: 'min-cost-to-connect-all-points', number: 1584, title: 'Min Cost to Connect All Points', difficulty: 'medium', topics: ['advanced-graphs', 'heap'], lists: ['neetcode150'], order: 1, paid: false },
  { slug: 'cheapest-flights-within-k-stops', number: 787, title: 'Cheapest Flights Within K Stops', difficulty: 'medium', topics: ['advanced-graphs'], lists: ['neetcode150'], order: 2, paid: false },
  { slug: 'swim-in-rising-water', number: 778, title: 'Swim in Rising Water', difficulty: 'hard', topics: ['advanced-graphs', 'heap', 'binary-search'], lists: ['neetcode150'], order: 3, paid: false },
  { slug: 'reconstruct-itinerary', number: 332, title: 'Reconstruct Itinerary', difficulty: 'hard', topics: ['advanced-graphs', 'graphs'], lists: ['neetcode150'], order: 4, paid: false },
  { slug: 'alien-dictionary', number: 269, title: 'Alien Dictionary', difficulty: 'hard', topics: ['advanced-graphs', 'graphs'], lists: ['neetcode150', 'blind75'], order: 5, paid: true },

  // Dynamic programming over two indexes: grids, two strings, knapsacks
  { slug: 'unique-paths', number: 62, title: 'Unique Paths', difficulty: 'medium', topics: ['dp-2d'], lists: ['neetcode150', 'blind75', 'grind75'], order: 0, paid: false },
  { slug: 'longest-common-subsequence', number: 1143, title: 'Longest Common Subsequence', difficulty: 'medium', topics: ['dp-2d'], lists: ['neetcode150', 'blind75'], order: 1, paid: false },
  { slug: 'best-time-to-buy-and-sell-stock-with-cooldown', number: 309, title: 'Best Time to Buy and Sell Stock with Cooldown', difficulty: 'medium', topics: ['dp-2d'], lists: ['neetcode150'], order: 2, paid: false },
  { slug: 'coin-change-ii', number: 518, title: 'Coin Change II', difficulty: 'medium', topics: ['dp-2d'], lists: ['neetcode150'], order: 3, paid: false },
  { slug: 'target-sum', number: 494, title: 'Target Sum', difficulty: 'medium', topics: ['dp-2d', 'backtracking'], lists: ['neetcode150'], order: 4, paid: false },
  { slug: 'interleaving-string', number: 97, title: 'Interleaving String', difficulty: 'medium', topics: ['dp-2d'], lists: ['neetcode150'], order: 5, paid: false },
  { slug: 'longest-increasing-path-in-a-matrix', number: 329, title: 'Longest Increasing Path in a Matrix', difficulty: 'hard', topics: ['dp-2d', 'graphs'], lists: ['neetcode150'], order: 6, paid: false },
  { slug: 'distinct-subsequences', number: 115, title: 'Distinct Subsequences', difficulty: 'hard', topics: ['dp-2d'], lists: ['neetcode150'], order: 7, paid: false },
  { slug: 'edit-distance', number: 72, title: 'Edit Distance', difficulty: 'medium', topics: ['dp-2d'], lists: ['neetcode150'], order: 8, paid: false },
  { slug: 'burst-balloons', number: 312, title: 'Burst Balloons', difficulty: 'hard', topics: ['dp-2d'], lists: ['neetcode150'], order: 9, paid: false },
  { slug: 'regular-expression-matching', number: 10, title: 'Regular Expression Matching', difficulty: 'hard', topics: ['dp-2d'], lists: ['neetcode150'], order: 10, paid: false },

  // Math & matrices: walking and rotating grids, number tricks
  { slug: 'plus-one', number: 66, title: 'Plus One', difficulty: 'easy', topics: ['math-geometry', 'arrays'], lists: ['neetcode150'], order: 0, paid: false },
  { slug: 'happy-number', number: 202, title: 'Happy Number', difficulty: 'easy', topics: ['math-geometry', 'hashing'], lists: ['neetcode150'], order: 1, paid: false },
  { slug: 'rotate-image', number: 48, title: 'Rotate Image', difficulty: 'medium', topics: ['math-geometry', 'arrays'], lists: ['neetcode150', 'blind75'], order: 2, paid: false },
  { slug: 'spiral-matrix', number: 54, title: 'Spiral Matrix', difficulty: 'medium', topics: ['math-geometry', 'arrays'], lists: ['neetcode150', 'blind75', 'grind75'], order: 3, paid: false },
  { slug: 'set-matrix-zeroes', number: 73, title: 'Set Matrix Zeroes', difficulty: 'medium', topics: ['math-geometry', 'arrays'], lists: ['neetcode150', 'blind75'], order: 4, paid: false },
  { slug: 'powx-n', number: 50, title: 'Pow(x, n)', difficulty: 'medium', topics: ['math-geometry'], lists: ['neetcode150'], order: 5, paid: false },
  { slug: 'multiply-strings', number: 43, title: 'Multiply Strings', difficulty: 'medium', topics: ['math-geometry', 'arrays'], lists: ['neetcode150'], order: 6, paid: false },
  { slug: 'detect-squares', number: 2013, title: 'Detect Squares', difficulty: 'medium', topics: ['math-geometry', 'design', 'hashing'], lists: ['neetcode150'], order: 7, paid: false },

  // Bit manipulation: XOR, masks and shifts
  { slug: 'single-number', number: 136, title: 'Single Number', difficulty: 'easy', topics: ['bit-manipulation'], lists: ['neetcode150'], order: 0, paid: false },
  { slug: 'number-of-1-bits', number: 191, title: 'Number of 1 Bits', difficulty: 'easy', topics: ['bit-manipulation'], lists: ['neetcode150', 'blind75'], order: 1, paid: false },
  { slug: 'counting-bits', number: 338, title: 'Counting Bits', difficulty: 'easy', topics: ['bit-manipulation', 'dp-1d'], lists: ['neetcode150', 'blind75'], order: 2, paid: false },
  { slug: 'reverse-bits', number: 190, title: 'Reverse Bits', difficulty: 'easy', topics: ['bit-manipulation'], lists: ['neetcode150', 'blind75'], order: 3, paid: false },
  { slug: 'missing-number', number: 268, title: 'Missing Number', difficulty: 'easy', topics: ['bit-manipulation'], lists: ['neetcode150', 'blind75'], order: 4, paid: false },
  { slug: 'sum-of-two-integers', number: 371, title: 'Sum of Two Integers', difficulty: 'medium', topics: ['bit-manipulation'], lists: ['neetcode150', 'blind75'], order: 5, paid: false },
  { slug: 'reverse-integer', number: 7, title: 'Reverse Integer', difficulty: 'medium', topics: ['bit-manipulation', 'math-geometry'], lists: ['neetcode150'], order: 6, paid: false },
];

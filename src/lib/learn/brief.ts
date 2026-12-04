// A learning card as the task workspace reads it. A card opens to the same workspace a task gets (its chats with
// OpenClaw, its tabs, its files) under the id "learn-<card id>", as an experiment does under "exp-<id>"
// (lib/experiments/brief.ts). Cards are not tasks: they are on no list, are never due and are never done.
import type { BriefTaskRef, TaskBrief } from '../task-brief.ts';
import { LEARN_SKILL } from './requests.ts';
import { readCard } from './store.ts';
import { cardIdOf, daysLeft } from './track.ts';
import type { LearnCard } from './types.ts';

const clip = (text: string, limit: number) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}…`;
};

/** The card a workspace id names, when it is a card's and the card is there (archived ones too: a chat may outlive the grid). */
function find(taskId: string): LearnCard | null {
  const id = cardIdOf(taskId);
  if (id === null) return null;
  try { return readCard(id); } catch { return null; }
}

/** What the workspace's stores need to know a card is there: an id and its words. */
export function learnRef(taskId: string): BriefTaskRef | null {
  const card = find(taskId);
  return card ? { task: { id: taskId, text: card.name }, listType: 'want-to-do' } : null;
}

/** What a chat in the card's workspace is told: which card, how to see the item he is on, and how to help. */
export function learnNotes(card: LearnCard): string {
  const deadline = card.deadline ? `, deadline ${card.deadline}` : '';
  return [
    `This is learning card ${card.id}: "${card.name}"${deadline}. ${card.goal}`.trim(),
    `\`npm run -s learn -- view --id ${card.id}\` (in the Journal's repository) shows the item he is on now, with its question, its worked answer and his scores.`,
    'When he asks for help on an item, give the smallest nudge that unblocks him, not the answer, unless he asks for the answer.',
    `More items, or better ones, go through the ${LEARN_SKILL} skill (\`learn items --id ${card.id} --file items.json\`), never by hand-editing the card. His material and your working files are in your workspace at learn/${card.id}/.`,
  ].join('\n');
}

/** The brief of a card: what it is for, its deadline, and the notes above. */
export function learnBrief(taskId: string, now = new Date()): TaskBrief | null {
  const card = find(taskId);
  if (!card) return null;
  const left = daysLeft(card, now);
  return {
    id: taskId, listType: 'want-to-do', kind: 'build', title: card.name, short: clip(card.name, 44), group: 'Learning cards', course: null,
    when: {
      due: null, day: card.deadline ?? '', left: left === null ? null : left > 1 ? `${left} days` : left === 1 ? '1 day' : left === 0 ? 'today' : `${-left} days ago`,
      zone: 'undated', implied: false, where: null, note: null,
    },
    stakes: card.goal || null,
    next: null,
    steps: [],
    facts: [
      { k: 'Card', v: `${card.id}, ${card.status}`, src: 'rule' },
      { k: 'Items', v: `${card.items.length} on ${card.topics.length} topics`, src: 'rule' },
    ],
    links: [], flags: [], related: [], runway: false, sections: [],
    history: [], notesMarkdown: learnNotes(card), images: [], generatedAt: now.toISOString(), hook: null, agent: null,
  };
}

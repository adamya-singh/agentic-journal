// A task's workspace as OpenClaw reads and changes it from a chat in that workspace: the Work tab's blocks as they
// stand (his edits included), the web tabs, and the tab he is on. The chat is told all of it (workspaceBrief) and
// writes through POST /api/tasks/workspace (applyWorkspaceOp), so work done in a chat lands where he is working
// and not only in the chat or in a file of OpenClaw's own.
// Pure: no filesystem. Server only (it hashes), so the page never imports it.
import { workHash, type ResolvedWork, type WorkWriter } from '@/lib/hook-work';
import { fileLimits, parseBlocks, workLimits, type WorkBlock } from '@/lib/shapes/work';
import { fileKind, fileName } from '@/lib/task-files';
import { pageStateLines, type PageStateRecord, type WorkspacePage } from '@/lib/task-page';
import { pageEventLines, type PageEvent } from '@/lib/task-page-live';
import type { Surface } from '@/lib/task-surfaces';
import type { ChatSurfaceRef } from '@/lib/task-chat';

export type { WorkspacePage };

export interface WorkspaceTab { label: string; url: string; tag: string; pasted: boolean }

export interface WorkspaceView {
  taskId: string;
  title: string;                       // the task's own title
  work: {
    title: string;
    href: string | null;               // where the work gets finished or submitted
    blocks: WorkBlock[];               // what the Work tab shows now
    rev: number;
    by: WorkWriter | null;             // who wrote the workspace's version last; null while it is still the brief's start
    briefBlocks: WorkBlock[] | null;   // the brief's own newer blocks, when they differ from what the tab shows
  } | null;                            // null: nothing has been started in the Work tab
  tabs: WorkspaceTab[];                // the web pages of the workspace
  pages: WorkspacePage[];              // the pages OpenClaw made (file blocks of .html files), with what he filled in on each
}

export function workspaceView(input: { taskId: string; title: string; work: ResolvedWork | null; surfaces: Surface[]; pageStates?: Record<string, PageStateRecord> }): WorkspaceView {
  const { work } = input;
  const pages = (work?.blocks ?? []).flatMap((block): WorkspacePage[] => {
    if (block.kind !== 'file' || fileKind(block.path) !== 'page') return [];
    const state = input.pageStates?.[block.id] ?? null;
    return [{ block: block.id, path: block.path, label: block.label || fileName(block.path), state: state?.value ?? null, savedAt: state?.at ?? null, by: state?.by ?? null }];
  });
  return {
    taskId: input.taskId,
    title: input.title,
    work: work && work.blocks.length > 0
      ? { title: work.title, href: work.href, blocks: work.blocks, rev: work.rev, by: work.by, briefBlocks: work.newer }
      : null,
    tabs: input.surfaces.flatMap((s) => (s.kind === 'web' ? [{ label: s.label, url: s.url, tag: s.tag, pasted: s.pasted === true }] : [])),
    pages,
  };
}

/**
 * One value that changes whenever what the workspace holds changes: the blocks on show and the tabs. Not what he
 * fills in on a page: each answer he ticks would tell the chat the whole workspace again. A chat hears of a page's
 * state when he is on that page (workspaceState).
 */
export function workspaceSignature(view: WorkspaceView): string {
  return workHash(JSON.stringify([view.work?.blocks ?? null, view.tabs.map((tab) => tab.url)]));
}

/** What the page checks every few seconds to know the workspace was written elsewhere: small on purpose. */
export interface WorkspacePeek { rev: number; tabs: string }

// ---- What a chat is told.

export const WORKSPACE_MARK = '[Workspace of this task';

/**
 * How to read the workspace and change it through the Journal's API: for OpenClaw's chats and coding sessions alike.
 * `origin` is where the Journal is from where the reader runs: loopback on this machine (OpenClaw's chats), the
 * tailnet address for a coding session on another device (same-origin.ts journalOriginFor).
 */
export function workspaceApiHelp(taskId: string, origin = 'http://127.0.0.1:3000'): string[] {
  const api = `${origin.replace(/\/+$/, '')}/api/tasks/workspace`;
  const file = `/tmp/workspace-${taskId.slice(0, 8)}.json`;
  return [
    'Read the workspace as it stands (his latest edits included) before you change it:',
    `curl -s '${api}?id=${taskId}'`,
    'Change it by writing the JSON body to a file and posting the file, so quotes survive the shell:',
    `curl -s -X POST ${api} -H 'Content-Type: application/json' --data-binary @${file}`,
    `{"taskId":"${taskId}","action":"block","block":{...}}          replace the block that has this id, or add it when none has`,
    `{"taskId":"${taskId}","action":"write","blocks":[...]}          replace all the blocks, in this order`,
    `{"taskId":"${taskId}","action":"remove-block","id":"<block id>"}`,
    `{"taskId":"${taskId}","action":"open-tab","url":"https://..."}  add a web page as a tab of the workspace`,
    `{"taskId":"${taskId}","action":"close-tab","url":"https://..."} take off a tab that was added (the task’s own links stay)`,
    `{"taskId":"${taskId}","action":"page-state","id":"<file block id of a page>","state":{...}}  replace what he filled in on a page (put marks back, or reset when he asks); his state is under "pages" in the read`,
  ];
}


/** How the workspace works and how to read and change it. Said once per chat. */
function workspaceRules(taskId: string): string[] {
  const { blocks, body, text } = workLimits;
  return [
    'You are in the chat of this task’s workspace in the Journal. He sees the workspace beside this chat: one tab per real file of the task (a "file" block: a PDF shown page by page as it is, with what he will say under each page; a document; an image), a Work tab (the other blocks, which he works in: a doc, a checklist, a letter and so on) and one tab per web page of the task, shown in your browser.',
    'The Work tab is where the work for this task lives, and you and he work in the same copy. When he asks you to write, draft, fill in, fix or continue something that is in the Work tab or belongs there (the slides, the outline, the letter, the answers), put it INTO the Work tab, then say in a line or two what you changed. Never leave the work only in this chat, and never only in a file of your own. He sees your change within a few seconds, without reloading. This needs no asking: it is what he asks for when he asks for the work.',
    'A draft to react to may be shown in the chat first when he asks for options or a proposal; once he says go ahead, it goes into the Work tab.',
    ...workspaceApiHelp(taskId),
    'The answer is the workspace after the change; "problems" names anything that was dropped or cut, so read it. Keep what he wrote unless he asks you to change it: change the block you are working on ("block") rather than rewriting all of them, and keep a block’s id when you change it.',
    `Blocks, each {"kind":"...","id":"<short stable name>",...}, at most ${blocks}: doc (label?, body: markdown, at most ${body} characters) · checklist (label?, body: "- [ ]" / "- [x]" lines) · letter (to, subject, body) · problem (label?, prompt, given?, work) · fields (label?, items: [{label, value, needs?, hint?}]) · choices (prompt, options: [{title, detail?, points?}], picked?) · slides (items: [{title, body?, notes?}], at: the slide to show) · timer (label, seconds, steps?) · reading (title, by?, href?, excerpt?). A slide’s body and notes, a problem’s prompt and a field’s value hold at most ${text} characters each. No bracketed fill-in slots like [Insert quote]: write the real thing or leave the line open.`,
    `- file (path: inside ~/.openclaw/workspace, label?, notes?: what he will say, one string per page, at most ${fileLimits.note} characters each): a real file, shown as it is.`,
    `A file block whose path ends in .html is a page of your own making (any HTML, CSS, JavaScript) run for him in a tab: right for something he DOES there (a practice exam to take, a quiz, a calculator, something to explore), not for something he only reads. Before you write one, read the rules: curl -s 'http://127.0.0.1:3000/api/tasks/workspace/page-help?id=${taskId}'`,
    'When the work is a file (a deck exported to PDF, a document to upload), the file is the work. Make or change the file itself in your workspace folder, keep its path, and have a "file" block for it: he then sees the real pages, and a file you write again is shown again within a few seconds. Do not copy a file’s content into slides, a doc or any other block, and remove a block that only repeats a file. What he will say on each page goes in the file block’s "notes", not in a second file he cannot see. Give the file’s full path in your answer and in the task’s Progress too.',
  ];
}

const ON_FILE = 'He is on the tab of this file';
const ON_PAGE = 'He is on the tab of a page';

const who = (by: WorkWriter | null) => (by === 'openclaw' ? 'last written by you, from a chat' : by === 'you' ? 'last written by him' : 'still as the brief started it');

/** What he did on the page he is on since this chat last looked (its events after the chat's cursor), and when. */
export interface PageNews { events: PageEvent[]; skipped: number; now: Date }

/** Where he is in the workspace, in words: the tab he is on and what "this" means there. */
function whereLines(view: WorkspaceView, on: ChatSurfaceRef | null, news?: PageNews): string[] {
  const file = on?.kind === 'file' ? view.work?.blocks.find((block) => block.kind === 'file' && block.id === on.block) : undefined;
  const page = file ? view.pages.find((each) => each.block === file.id) : undefined;
  if (on?.kind === 'web' && on.url) return [`He is on the tab of this page, open in your browser: ${on.label && on.label !== on.url ? `"${on.label}" ` : ''}${on.url} . When he says "this page", he means that tab: use your browser tool on it.`];
  if (on?.kind === 'file' && file?.kind === 'file' && page) {
    return [
      `${ON_PAGE} you made, running in the tab: ~/.openclaw/workspace/${file.path} (file block "${file.id}"). When he says "this page" or "this", he means that page: to change it, rewrite the file itself and keep its path (what he filled in is kept apart from the file, and stays).`,
      ...pageStateLines(page, `http://127.0.0.1:3000/api/tasks/workspace?id=${view.taskId}`),
      ...(news ? pageEventLines(news, news.now) : []),
    ];
  }
  if (on?.kind === 'file' && file?.kind === 'file') return [`${ON_FILE}, shown as it is: ~/.openclaw/workspace/${file.path}${on.page ? `, page ${on.page}` : ''} (file block "${file.id}"). When he says "this page", "this slide" or "this", he means ${on.page ? 'that page of ' : ''}that file: change the file itself and keep its path.`];
  if (view.work) return [`He is on the Work tab ("${view.work.title}"). When he says "this", "the slides", "the doc" or "the draft", he means what is in it.`];
  return ['He is on the Work tab, and nothing has been started in it yet. A "write" starts it.'];
}

/** The workspace as it stands, in words and JSON. */
function workspaceState(view: WorkspaceView, on: ChatSurfaceRef | null, news?: PageNews): string[] {
  const lines = whereLines(view, on, news);
  if (view.tabs.length > 0) lines.push('Web tabs:', ...view.tabs.map((tab) => `- ${tab.label}: ${tab.url}${tab.pasted ? ' (added)' : ''}`));
  if (view.work) {
    lines.push(`Work tab blocks now (version ${view.work.rev}, ${who(view.work.by)}):`, JSON.stringify(view.work.blocks));
    if (view.work.briefBlocks) lines.push('The task’s brief was filled again since and holds a different version of these blocks; he has not taken it. The Work tab above is the one that counts.');
  }
  return lines;
}

/**
 * What goes in front of a chat turn about the workspace. `tell` is how much: 'rules' the first time a chat hears
 * of the workspace (how it works, then how it stands), 'state' when it has changed since the chat's last turn,
 * 'where' when nothing changed (only the tab he is on, when that is a web page, a file or a page OpenClaw made, and
 * for a page what he has filled in on it). On a page, `news` is what he did on it since this chat last looked.
 */
export function workspaceBrief(view: WorkspaceView, tell: 'rules' | 'state' | 'where', on: ChatSurfaceRef | null, news?: PageNews): string {
  if (tell === 'where') {
    const unchanged = `${WORKSPACE_MARK}: nothing in it changed since your last turn.`;
    if (on?.kind === 'file') {
      const here = whereLines(view, on, news);
      return here[0]?.startsWith(ON_PAGE) || here[0]?.startsWith(ON_FILE) ? `${unchanged} ${here.join('\n')}]` : '';
    }
    if (on?.kind !== 'web' || !on.url) return '';
    return `${unchanged} ${whereLines(view, on)[0]}]`;
  }
  const head = tell === 'rules' ? `${WORKSPACE_MARK}, in the Journal.` : `${WORKSPACE_MARK}: it changed since your last turn (he worked in it, or its tabs changed). As it stands now:`;
  return [head, ...(tell === 'rules' ? workspaceRules(view.taskId) : []), ...workspaceState(view, on, news)].join('\n') + ']';
}

// ---- What a chat may change.

export type WorkspaceOp =
  | { action: 'write'; blocks: unknown }
  | { action: 'block'; block: unknown }
  | { action: 'remove-block'; id: string };

/**
 * The Work tab's blocks after OpenClaw's change, read as carefully as any blocks (parseBlocks): what could not be
 * kept is named in `problems`. An error when the change would leave nothing it asked for.
 */
export function applyWorkspaceOp(current: WorkBlock[], op: WorkspaceOp): { blocks: WorkBlock[]; problems: string[] } | { error: string; problems: string[] } {
  if (op.action === 'remove-block') {
    if (!current.some((block) => block.id === op.id)) return { error: `No block has the id ${JSON.stringify(op.id)}. The blocks are: ${current.map((b) => b.id).join(', ') || 'none'}.`, problems: [] };
    return { blocks: current.filter((block) => block.id !== op.id), problems: [] };
  }
  if (op.action === 'write') {
    if (!Array.isArray(op.blocks)) return { error: '"blocks" must be a list of blocks.', problems: [] };
    const read = parseBlocks(op.blocks);
    if (read.blocks.length === 0) return { error: 'None of the blocks could be kept.', problems: read.problems };
    return read;
  }
  const one = parseBlocks([op.block]);
  const block = one.blocks[0];
  if (!block) return { error: 'The block could not be kept.', problems: one.problems };
  const at = current.findIndex((have) => have.id === block.id);
  const next = at >= 0 ? current.map((have, index) => (index === at ? block : have)) : [...current, block];
  // The whole list is read again: the limits on how many blocks and how much text hold for the result.
  const all = parseBlocks(next);
  if (!all.blocks.some((have) => have.id === block.id)) return { error: 'The block does not fit: the Work tab is full.', problems: [...one.problems, ...all.problems] };
  return { blocks: all.blocks, problems: [...one.problems, ...all.problems.filter((p) => !one.problems.includes(p))] };
}

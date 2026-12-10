import { expect, type AppCheck, type Doors, type Screen } from '../kit/checks';

// A task's workspace (/?task=<id>) with two files OpenClaw showed, each a tab. Zooming the email draft's tab (its +
// button, or Ctrl and the wheel over it) draws its text bigger, while the tab bar and the other file's tab keep
// their size, and the draft keeps its zoom when he comes back to it.

/** Two notes OpenClaw shows in the task's workspace, each a tab. */
const FILES = [
  { id: 'email-draft', path: 'rent-receipt/email-draft.md', text: 'Hello,\n\nCould you send me the November rent receipt?\n\nThank you,\nAdamya\n' },
  { id: 'lease-notes', path: 'rent-receipt/lease-notes.md', text: '# Lease notes\n\nRent is due on the first; receipts come from the Maple Court office.\n' },
];

/** A task with two files shown in its workspace; its id. */
async function taskWithTwoFiles(d: Doors): Promise<string> {
  const { taskId } = await d.post('/api/tasks/add', { task: 'Get the November rent receipt', listType: 'have-to-do', dueDate: d.today(5) });
  for (const file of FILES) {
    await d.agentFile(file.path, file.text);
    await d.post('/api/tasks/workspace', { taskId, action: 'block', block: { kind: 'file', id: file.id, path: file.path } });
  }
  return taskId;
}

/** How tall the first line of the tab showing now is drawn, in px: what grows when the tab is zoomed. */
const lineHeight = async (s: Screen) => {
  const [line] = await s.boxes('.srw-surface .srf-doc article p, .srw-surface .srf-doc article h1');
  expect(line, 'The file’s tab shows no text.');
  return line.height;
};
/** The tab bar's height, which no tab's zoom may change. */
const barHeight = async (s: Screen) => (await s.boxes('.srw-tablist'))[0]?.height ?? 0;

async function showTab(s: Screen, name: string) {
  await s.press(`css=.srw-tablist [role="tab"]:has-text("${name}")`);
  await s.see(`css=.srw-tablist [role="tab"][aria-selected="true"]:has-text("${name}")`);
}

/** Zooms the email draft's tab in with `zoomIn`; only that tab may grow, and it stays zoomed when he comes back to it. */
async function zoomsOnlyThatTab(d: Doors, zoomIn: (s: Screen) => Promise<void>) {
  const taskId = await taskWithTwoFiles(d);
  const s = await d.screen(`/?task=${taskId}`);
  await s.see('css=.srw-tablist');
  const tabs = (await s.boxes('.srw-tablist [role="tab"]')).map((tab) => tab.text);
  const [draft, notes] = ['email-draft.md', 'lease-notes.md'];
  expect(tabs.some((tab) => tab.includes(draft)) && tabs.some((tab) => tab.includes(notes)),
    `The workspace does not show both files as tabs (it shows ${tabs.join(', ')}).`);
  await showTab(s, notes);
  const notesBefore = await lineHeight(s);
  await showTab(s, draft);
  const [draftBefore, bar] = [await lineHeight(s), await barHeight(s)];
  await zoomIn(s);
  const draftZoomed = await lineHeight(s);
  expect(draftZoomed > draftBefore * 1.15, 'Zooming the email draft’s tab in did not draw it bigger.');
  expect(Math.abs(await barHeight(s) - bar) <= 1, 'Zooming one tab also zoomed the workspace around it.');
  await showTab(s, notes);
  expect(Math.abs(await lineHeight(s) - notesBefore) <= 1, 'Zooming the email draft’s tab also zoomed the lease notes’ tab.');
  await showTab(s, draft);
  expect(Math.abs(await lineHeight(s) - draftZoomed) <= 1, 'The email draft’s tab lost its zoom when you came back to it.');
}

export default {
  result: 'tasks.workspace-zoom',
  ways: {
    async 'he presses + twice on the email draft’s tab'(d) {
      await zoomsOnlyThatTab(d, async (s) => {
        await s.press('css=[aria-label="Zoom this tab in"]');
        await s.press('css=[aria-label="Zoom this tab in"]');
      });
    },
    async 'he holds Ctrl and turns the wheel over the email draft'(d) {
      await zoomsOnlyThatTab(d, async (s) => {
        for (let i = 0; i < 4; i++) await s.wheel(-100, { ctrl: true, at: '.srw-surface' });
      });
    },
  },
} satisfies AppCheck;

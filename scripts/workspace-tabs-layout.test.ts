// How the tabs of a task's workspace are arranged (src/lib/workspace-tabs-layout.ts): his order over the order they
// come in by themselves, closing, opening again, and two sides side by side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_TABS_LAYOUT, moveTab, nextAfterClose, placeTabs, ratioWithin, readClosedTabs, readTabsLayout, revealTab, settleTabs, showTab, splitTab,
  tabsLayoutToStore, viewTabs, withGone, type TabsLayout,
} from '../src/lib/workspace-tabs-layout.ts';

const layout = (patch: Partial<TabsLayout> = {}): TabsLayout => ({ ...EMPTY_TABS_LAYOUT, shown: {}, gone: [], ...patch });
const first = (keys: string[]) => keys[0] ?? null;

test('with nothing saved the tabs come in their own order', () => {
  assert.deepEqual(placeTabs(['file:a', 'work', 'web:x'], []), ['file:a', 'work', 'web:x']);
});

test('his order holds, and a new tab comes after the tab it follows by itself', () => {
  assert.deepEqual(placeTabs(['file:a', 'work', 'web:x'], ['web:x', 'file:a', 'work']), ['web:x', 'file:a', 'work']);
  // A new file between file:a and work by itself lands right after file:a in his order.
  assert.deepEqual(placeTabs(['file:a', 'file:b', 'work', 'web:x'], ['web:x', 'file:a', 'work']), ['web:x', 'file:a', 'file:b', 'work']);
  // A new tab that leads by itself leads.
  assert.deepEqual(placeTabs(['sheet:overview', 'work', 'web:x'], ['web:x', 'work']), ['sheet:overview', 'web:x', 'work']);
  // A tab that is gone is dropped from the order.
  assert.deepEqual(placeTabs(['work'], ['web:gone', 'work']), ['work']);
});

test('what was kept is read back carefully', () => {
  assert.deepEqual(readTabsLayout(null), layout());
  assert.deepEqual(readTabsLayout('nonsense'), layout());
  const kept = readTabsLayout({ order: ['a', 3, 'a', 'b'], side: ['b'], ratio: 7, shown: { left: 'a', right: 'b' }, active: 'right', gone: [{ url: 'javascript:x' }, { url: 'https://example.com/p', label: 'P' }] });
  assert.deepEqual(kept.order, ['a', 'b']);
  assert.deepEqual(kept.side, ['b']);
  assert.equal(kept.ratio, 0.85);
  assert.deepEqual(kept.shown, { left: 'a', right: 'b' });
  assert.equal(kept.active, 'right');
  assert.deepEqual(kept.gone, [{ url: 'https://example.com/p', label: 'P' }]);
  // Without a split the tab he last showed is not brought back: the task opens where it opens by itself.
  assert.deepEqual(readTabsLayout({ shown: { left: 'a' }, active: 'right' }).shown, {});
  assert.equal(readTabsLayout({ shown: { left: 'a' }, active: 'right' }).active, 'left');
  assert.deepEqual(readClosedTabs(['work', 'work', 4, 'https://example.com/a']), ['work', 'https://example.com/a']);
});

test('one side shows his choice, else where the task opens by itself', () => {
  const open = ['file:a', 'work', 'web:x'];
  const opening = (keys: string[]) => (keys.includes('work') ? 'work' : first(keys));
  assert.equal(viewTabs(layout(), open, true, opening).groups[0]!.shown, 'work');
  const view = viewTabs(showTab(layout(), 'web:x'), open, true, opening);
  assert.equal(view.split, false);
  assert.deepEqual(view.groups.map((g) => g.keys), [open]);
  assert.equal(view.groups[0]!.shown, 'web:x');
  // Every tab closed: nothing to show.
  assert.equal(viewTabs(layout(), [], true, opening).groups[0]!.shown, null);
});

test('open to the side, then the split folds when a side has no tab left', () => {
  const all = ['file:a', 'work', 'web:x'];
  const split = splitTab(showTab(layout(), 'work'), all, all, 'web:x', 'right', 'work');
  assert.deepEqual(split.side, ['web:x']);
  assert.deepEqual(split.shown, { left: 'work', right: 'web:x' });
  assert.equal(split.active, 'right');
  const view = viewTabs(split, all, true, first);
  assert.equal(view.split, true);
  assert.deepEqual(view.groups.map((g) => [g.group, g.keys, g.shown]), [['left', ['file:a', 'work'], 'work'], ['right', ['web:x'], 'web:x']]);
  // Too narrow for two sides: one strip with every tab, showing the side he was in.
  const narrow = viewTabs(split, all, false, first);
  assert.equal(narrow.split, false);
  assert.equal(narrow.wanted, true);
  assert.deepEqual(narrow.groups[0]!.keys, all);
  assert.equal(narrow.groups[0]!.shown, 'web:x');
  // The right side's only tab closes: one side again, and what opens next opens there.
  const folded = settleTabs(split, ['file:a', 'work']);
  assert.deepEqual(folded.side, []);
  assert.equal(folded.active, 'left');
  assert.deepEqual(revealTab(folded, 'web:y', false, false).side, []);
});

test('a tab dropped on the left edge stays left and the others go right', () => {
  const all = ['file:a', 'work', 'web:x'];
  const split = splitTab(layout(), all, all, 'web:x', 'left', 'file:a');
  assert.deepEqual(split.side, ['file:a', 'work']);
  assert.deepEqual(split.shown, { left: 'web:x', right: 'file:a' });
});

test('dragging a tab along its strip and over to the other side', () => {
  const all = ['file:a', 'work', 'web:x', 'web:y'];
  const moved = moveTab(layout(), all, all, 'web:y', 'left', 'file:a');
  assert.deepEqual(moved.order, ['web:y', 'file:a', 'work', 'web:x']);
  // To the end of its side.
  assert.deepEqual(moveTab(layout(), all, all, 'file:a', 'left', null).order, ['work', 'web:x', 'web:y', 'file:a']);
  // Over to the right side, which has web:x: it lands after web:x; the left side, which showed it, shows its neighbour.
  const split = layout({ side: ['web:x'], shown: { left: 'work', right: 'web:x' } });
  const over = moveTab(split, all, all, 'work', 'right', null);
  assert.deepEqual(over.side, ['web:x', 'work']);
  assert.deepEqual(over.order, ['file:a', 'web:x', 'work', 'web:y']);
  assert.equal(over.shown.right, 'work');
  assert.equal(over.shown.left, 'web:y');
  assert.equal(over.active, 'right');
});

test('a tab shown from outside opens on its side, or on the side he is in', () => {
  const split = layout({ side: ['web:x'], shown: { left: 'work', right: 'web:x' }, active: 'right' });
  // An open tab on the left shows there.
  assert.deepEqual(revealTab(split, 'file:a', true, true).shown, { left: 'file:a', right: 'web:x' });
  // A new page joins the right side, where he is.
  const added = revealTab(split, 'web:new', false, true);
  assert.deepEqual(added.side, ['web:x', 'web:new']);
  assert.equal(added.shown.right, 'web:new');
  // From the left side it would open on the left.
  assert.deepEqual(revealTab({ ...split, active: 'left' }, 'web:new', false, true).side, ['web:x']);
});

test('closing the tab that shows moves to its neighbour', () => {
  assert.equal(nextAfterClose(['a', 'b', 'c'], 'b', ['b']), 'c');
  assert.equal(nextAfterClose(['a', 'b', 'c'], 'c', ['c']), 'b');
  assert.equal(nextAfterClose(['a', 'b', 'c'], 'a', ['a', 'b']), 'c');
  assert.equal(nextAfterClose(['a'], 'a', ['a']), null);
});

test('the split keeps each side wide enough', () => {
  assert.equal(ratioWithin(0.1, 1000), 0.36);
  assert.equal(ratioWithin(0.95, 1000), 0.64);
  assert.equal(ratioWithin(0.5, 1000), 0.5);
  assert.equal(ratioWithin(0.9, 600), 0.5);
});

test('what is kept is small, and a pasted page closed twice is listed once', () => {
  assert.deepEqual(tabsLayoutToStore(layout({ order: ['a'] })), { order: ['a'] });
  assert.deepEqual(Object.keys(tabsLayoutToStore(layout({ side: ['b'], shown: { right: 'b' }, ratio: 0.4 }))).sort(), ['active', 'order', 'ratio', 'shown', 'side']);
  const gone = withGone(withGone([], { url: 'https://a.com/', label: 'A' }), { url: 'https://a.com/', label: 'A again' });
  assert.deepEqual(gone, [{ url: 'https://a.com/', label: 'A again' }]);
});

// How he arranged the tabs of a task's workspace: their order, which of them he put on the right side of a split
// (two tabs seen at once, each side with its own strip of tabs), how wide the left side is, which tab each side
// shows and which side he was last in. Kept in this browser, one entry per task. The tabs he closed are kept
// apart, under the key the workspace has always used for them (sr-closed-tabs:<task>): a web link's page key, or
// a tab's own key for the others (the work, a file, a step).
// Pure: no React and no storage here, so the workspace and the tests share it. The workspace says which tabs
// there are (in the order it would put them by itself); this says where each one goes.

export type TabGroup = 'left' | 'right';

/** A page he pasted and then closed: gone from the task, still in the Closed list to open again. */
export interface GonePage { url: string; label: string }

export interface TabsLayout {
  /** The tabs in the order he left them. Tabs that are not here (new ones) go where they would go by themselves. */
  order: string[];
  /** The tabs on the right side of the split. Empty: one side, no split. */
  side: string[];
  /** How much of the room the left side takes, when there are two. */
  ratio: number;
  /** The tab each side shows, once he chose one. */
  shown: Partial<Record<TabGroup, string>>;
  /** The side he was last in: what opens from outside (a chat's link, a step, a pasted page) shows there. */
  active: TabGroup;
  /** Pages he pasted and closed, the last first. */
  gone: GonePage[];
}

export const EMPTY_TABS_LAYOUT: TabsLayout = { order: [], side: [], ratio: 0.5, shown: {}, active: 'left', gone: [] };
export const tabsLayoutKey = (taskId: string) => `sr-ws-tabs:${taskId}`;
export const closedTabsKey = (taskId: string) => `sr-closed-tabs:${taskId}`;
/** The narrowest a side of the split may be; with less room the two sides share one strip until there is room. */
export const GROUP_MIN = 360;
const MAX_KEYS = 200;
const MAX_GONE = 12;

const strings = (raw: unknown, max = MAX_KEYS): string[] => {
  const out: string[] = [];
  for (const item of Array.isArray(raw) ? raw : []) if (typeof item === 'string' && item !== '' && item.length < 2100 && !out.includes(item)) out.push(item);
  return out.slice(-max);
};
const group = (raw: unknown): TabGroup | null => (raw === 'left' || raw === 'right' ? raw : null);
export const otherGroup = (side: TabGroup): TabGroup => (side === 'left' ? 'right' : 'left');
const clampRatio = (value: number) => Math.min(0.85, Math.max(0.15, value));

/**
 * What was kept, read back carefully: anything that is not what it should be is left out. The tab each side
 * showed comes back only with a split: one side alone opens where the task would open by itself, as it always has.
 */
export function readTabsLayout(raw: unknown): TabsLayout {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ...EMPTY_TABS_LAYOUT, shown: {}, gone: [] };
  const stored = raw as Record<string, unknown>;
  const side = strings(stored.side);
  const shownRaw = typeof stored.shown === 'object' && stored.shown !== null ? stored.shown as Record<string, unknown> : {};
  const shown: Partial<Record<TabGroup, string>> = {};
  if (side.length > 0) {
    if (typeof shownRaw.left === 'string' && shownRaw.left) shown.left = shownRaw.left;
    if (typeof shownRaw.right === 'string' && shownRaw.right) shown.right = shownRaw.right;
  }
  const gone: GonePage[] = [];
  for (const item of Array.isArray(stored.gone) ? stored.gone : []) {
    if (typeof item !== 'object' || item === null) continue;
    const { url, label } = item as Record<string, unknown>;
    if (typeof url === 'string' && /^https?:\/\//i.test(url) && url.length < 2100 && !gone.some((g) => g.url === url)) gone.push({ url, label: typeof label === 'string' ? label.slice(0, 200) : url });
  }
  return {
    order: strings(stored.order),
    side,
    ratio: typeof stored.ratio === 'number' && Number.isFinite(stored.ratio) ? clampRatio(stored.ratio) : 0.5,
    shown,
    active: side.length > 0 ? group(stored.active) ?? 'left' : 'left',
    gone: gone.slice(0, MAX_GONE),
  };
}

/** The closed list read back: the keys, the last closed last. */
export function readClosedTabs(raw: unknown): string[] {
  return strings(raw, 60);
}

/**
 * The tabs in his order. `natural` is every tab there is, in the order the workspace puts them by itself; `saved`
 * is the order he left. A tab he placed keeps its place among the others he placed; a tab he never placed (a new
 * file, a new step) comes right after the tab it follows by itself, or first when it leads. With nothing saved
 * this is `natural` exactly.
 */
export function placeTabs(natural: string[], saved: string[]): string[] {
  const live = new Set(natural);
  const out = saved.filter((key, i) => live.has(key) && saved.indexOf(key) === i);
  const placed = new Set(out);
  natural.forEach((key, i) => {
    if (placed.has(key)) return;
    // After the nearest tab before it (by itself) that is already placed; first when there is none.
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const index = out.indexOf(natural[j]!);
      if (index !== -1) { at = index + 1; break; }
    }
    out.splice(at, 0, key);
    placed.add(key);
  });
  return out;
}

/** The side a tab is on. */
export const groupOf = (layout: TabsLayout, key: string): TabGroup => (layout.side.includes(key) ? 'right' : 'left');

export interface TabsView {
  /** Two sides drawn, each with its own strip. */
  split: boolean;
  /** Two sides are wanted (each has a tab), whether or not there is room to draw them. */
  wanted: boolean;
  /** One entry per side drawn: its tabs in order and the one it shows (null: no tab is open). */
  groups: { group: TabGroup; keys: string[]; shown: string | null }[];
  /** The side he is in. With one side drawn, the side of the tab that is showing. */
  active: TabGroup;
}

/**
 * What is drawn. `open` is the open tabs in his order; `room` says whether two sides fit (not on a phone, and
 * each side at least GROUP_MIN wide); `fallback` picks the tab a side shows when he has not chosen one there (the
 * task's own opening tab when it is on that side, else its first).
 */
export function viewTabs(layout: TabsLayout, open: string[], room: boolean, fallback: (keys: string[], side: TabGroup) => string | null): TabsView {
  const side = new Set(layout.side);
  const left = open.filter((key) => !side.has(key));
  const right = open.filter((key) => side.has(key));
  const wanted = left.length > 0 && right.length > 0;
  const pick = (keys: string[], want: string | undefined, of: TabGroup) => (want !== undefined && keys.includes(want) ? want : fallback(keys, of));
  if (wanted && room) {
    return {
      split: true, wanted, active: layout.active,
      groups: [{ group: 'left', keys: left, shown: pick(left, layout.shown.left, 'left') }, { group: 'right', keys: right, shown: pick(right, layout.shown.right, 'right') }],
    };
  }
  // One strip with every open tab. It shows what the side he was in showed, else what the other side showed.
  const first = layout.shown[layout.active], second = layout.shown[otherGroup(layout.active)];
  const shown = first !== undefined && open.includes(first) ? first : second !== undefined && open.includes(second) ? second : fallback(open, 'left');
  return { split: false, wanted, active: shown !== null && wanted ? groupOf(layout, shown) : 'left', groups: [{ group: 'left', keys: open, shown }] };
}

/** He chose a tab: its side shows it, and that is the side he is in. */
export function showTab(layout: TabsLayout, key: string): TabsLayout {
  const at = groupOf(layout, key);
  return { ...layout, shown: { ...layout.shown, [at]: key }, active: at };
}

/**
 * A tab is to be shown from outside the strip (a link in a chat, a step, a page he pasted, one he opens again from
 * the Closed list). `open` says whether it is an open tab now. An open tab shows on its side; one that is not (new,
 * or opened again) joins the side he is in while there are two sides, else the one side there is.
 */
export function revealTab(layout: TabsLayout, key: string, open: boolean, split: boolean): TabsLayout {
  if (open || layout.side.includes(key)) return showTab(layout, key);
  if (split && layout.active === 'right') return showTab({ ...layout, side: [...layout.side, key] }, key);
  return showTab({ ...layout, side: layout.side.filter((k) => k !== key) }, key);
}

/**
 * After a tab closed or moved: two sides only while each has an open tab. When one side is left with none, the
 * split folds into one side and the side list is cleared, so what opens next opens on the one side.
 */
export function settleTabs(layout: TabsLayout, open: string[]): TabsLayout {
  const side = new Set(layout.side);
  const right = open.filter((key) => side.has(key));
  const left = open.filter((key) => !side.has(key));
  if (right.length > 0 && left.length > 0) return layout;
  const keep = [layout.shown[layout.active], layout.shown.left, layout.shown.right].find((key) => key !== undefined && open.includes(key));
  return { ...layout, side: [], active: 'left', shown: keep !== undefined ? { left: keep } : {} };
}

/** The tab a strip shows when the one it showed closes (with `closing`): the nearest open one after it, else before it. */
export function nextAfterClose(keys: string[], shown: string, closing: readonly string[]): string | null {
  const at = keys.indexOf(shown);
  const after = at === -1 ? keys : keys.slice(at + 1), before = at === -1 ? [] : keys.slice(0, at).reverse();
  return [...after, ...before].find((key) => !closing.includes(key)) ?? null;
}

/**
 * A tab dragged to a side's strip: `before` is the tab it lands in front of (null: the end of that side). The order
 * written is the whole order (`all`, every tab in his order, open or closed), so a closed tab keeps its place.
 * `open` is the open tabs in his order: a side the tab leaves shows its neighbour instead.
 */
export function moveTab(layout: TabsLayout, all: string[], open: string[], key: string, to: TabGroup, before: string | null): TabsLayout {
  const from = groupOf(layout, key);
  const side = to === 'right' ? (layout.side.includes(key) ? layout.side : [...layout.side, key]) : layout.side.filter((k) => k !== key);
  const order = all.filter((k) => k !== key);
  let at: number;
  if (before !== null && before !== key && order.includes(before)) at = order.indexOf(before);
  else {
    // The end of that side: after its last tab.
    const inside = new Set(side);
    let last = -1;
    order.forEach((k, i) => { if ((to === 'right') === inside.has(k)) last = i; });
    at = last === -1 ? order.length : last + 1;
  }
  order.splice(at, 0, key);
  const shown = { ...layout.shown, [to]: key };
  if (from !== to && layout.shown[from] === key) {
    const fromKeys = open.filter((k) => (from === 'right') === layout.side.includes(k));
    const next = nextAfterClose(fromKeys, key, [key]);
    if (next !== null) shown[from] = next;
    else delete shown[from];
  }
  return { ...layout, order, side, shown, active: to };
}

/**
 * A tab put on a side of its own: dropped on the left or right edge of the one side there is, or "Open to the
 * side". To the right, it alone goes right. To the left, it stays left and every other open tab goes right.
 * `shownBefore` is the tab the one side showed: the side the others are on keeps showing it.
 */
export function splitTab(layout: TabsLayout, all: string[], open: string[], key: string, to: TabGroup, shownBefore: string | null = null): TabsLayout {
  if (to === 'right') {
    const moved = moveTab(layout, all, open, key, 'right', null);
    // The left side shows what the one side showed, or the tab next to the one that went.
    const leftKeys = open.filter((k) => k === key || !moved.side.includes(k));
    const left = shownBefore !== null && shownBefore !== key && leftKeys.includes(shownBefore) ? shownBefore : nextAfterClose(leftKeys, key, [key]);
    return { ...moved, side: [key], shown: { ...(left !== null ? { left } : {}), right: key }, active: 'right' };
  }
  const others = open.filter((k) => k !== key);
  const right = shownBefore !== null && others.includes(shownBefore) ? shownBefore : others[0];
  return { ...layout, side: others, shown: { left: key, ...(right !== undefined ? { right } : {}) }, active: 'left' };
}

/** He dragged the line between the two sides. */
export const withRatio = (layout: TabsLayout, ratio: number): TabsLayout => ({ ...layout, ratio: clampRatio(ratio) });

/** The left side's share, kept so each side is at least `min` wide in `width`. */
export function ratioWithin(ratio: number, width: number, min = GROUP_MIN): number {
  if (width <= 0) return 0.5;
  const lo = Math.min(0.5, min / width);
  return Math.min(1 - lo, Math.max(lo, ratio));
}

/** A pasted page he closed, put first in the Closed list (once). */
export function withGone(gone: GonePage[], page: GonePage): GonePage[] {
  return [page, ...gone.filter((g) => g.url !== page.url)].slice(0, MAX_GONE);
}

/** What is kept: no more than it takes. */
export function tabsLayoutToStore(layout: TabsLayout): Record<string, unknown> {
  return {
    order: layout.order.slice(-MAX_KEYS),
    ...(layout.side.length > 0 ? { side: layout.side, shown: layout.shown, active: layout.active } : {}),
    ...(layout.ratio !== 0.5 ? { ratio: Math.round(layout.ratio * 1000) / 1000 } : {}),
    ...(layout.gone.length > 0 ? { gone: layout.gone } : {}),
  };
}

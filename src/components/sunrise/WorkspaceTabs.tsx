'use client';

// The strip of tabs over a side of a task's workspace, the menus that come off it, and dragging a tab: along its
// strip to move it, onto the other side's strip or surface to move it there, or onto the edge of the one surface to
// open it beside the others. Its looks are the workspace's (the srw- rules in TaskPane.tsx); what each tab is and
// what pressing it does is the workspace's too. A phone has the strip and its menus, and no dragging.
import React from 'react';
import type { TabGroup } from '@/lib/workspace-tabs-layout';

export interface StripTab {
  key: string;
  label: string;
  tag?: string | undefined;
  /** The tag is green: the step is done. */
  ok?: boolean | undefined;
  title?: string | undefined;
  /** What OpenClaw is doing about it, as far as the chats say. */
  state?: 'working' | 'answered' | undefined;
  /** A web page's × always shows; the others' show on the tab that is showing, or under the pointer. */
  web?: boolean | undefined;
}

/** Where a dragged tab would land. */
export type DropTarget =
  | { kind: 'strip'; group: TabGroup; before: string | null; x: number }
  | { kind: 'edge'; group: TabGroup }
  | { kind: 'into'; group: TabGroup };

export interface TabDrag { key: string; label: string; x: number; y: number; target: DropTarget | null }

/**
 * Dragging a tab with a mouse or pen. It starts once the pointer has moved a few pixels (a press that does not move is
 * a click); while it is held near either end of a strip that has more tabs than fit, the strip scrolls. `edges`
 * says whether a tab may be dropped on the edge of the one surface to open beside it (there is room for two). The
 * workspace finds its strips (`[data-tabstrip]`, their tabs `[data-tabkey]`) and surfaces (`[data-dropzone]`)
 * under `root`.
 */
export function useTabDrag({ root, edges, groupOf, onDrop }: {
  root: React.RefObject<HTMLElement | null>;
  edges: boolean;
  groupOf: (key: string) => TabGroup;
  onDrop: (key: string, target: DropTarget) => void;
}) {
  const [drag, setDrag] = React.useState<TabDrag | null>(null);
  const live = React.useRef({ edges, groupOf, onDrop });
  live.current = { edges, groupOf, onDrop };
  const stop = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => stop.current?.(), []);

  const start = React.useCallback((key: string, label: string, event: React.PointerEvent) => {
    if (event.button !== 0 || event.pointerType === 'touch' || !root.current) return;
    stop.current?.();
    const host = root.current;
    const from = { x: event.clientX, y: event.clientY };
    let on = false, x = from.x, y = from.y, frame = 0;
    let target: DropTarget | null = null;
    const find = (): DropTarget | null => {
      for (const strip of host.querySelectorAll<HTMLElement>('[data-tabstrip]')) {
        const box = strip.getBoundingClientRect();
        if (x < box.left - 4 || x > box.right + 4 || y < box.top - 10 || y > box.bottom + 8) continue;
        const group = strip.dataset.group as TabGroup;
        const tabs = [...strip.querySelectorAll<HTMLElement>('[data-tabkey]')];
        for (const tab of tabs) {
          const r = tab.getBoundingClientRect();
          if (x < r.left + r.width / 2) return { kind: 'strip', group, before: tab.dataset.tabkey ?? null, x: tab.offsetLeft };
        }
        const last = tabs[tabs.length - 1];
        return { kind: 'strip', group, before: null, x: last ? last.offsetLeft + last.offsetWidth : 0 };
      }
      const zones = [...host.querySelectorAll<HTMLElement>('[data-dropzone]')];
      for (const zone of zones) {
        const box = zone.getBoundingClientRect();
        if (x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
        const group = zone.dataset.group as TabGroup;
        if (zones.length > 1) return group === live.current.groupOf(key) ? null : { kind: 'into', group };
        if (!live.current.edges) return null;
        const edge = Math.max(80, Math.min(220, box.width * 0.28));
        if (x > box.right - edge) return { kind: 'edge', group: 'right' };
        if (x < box.left + edge) return { kind: 'edge', group: 'left' };
        return null;
      }
      return null;
    };
    // Held near an end of a strip with more tabs than fit, the strip moves along.
    const roll = () => {
      frame = 0;
      if (!on) return;
      for (const strip of host.querySelectorAll<HTMLElement>('[data-tabstrip]')) {
        const box = strip.getBoundingClientRect();
        if (y < box.top - 10 || y > box.bottom + 8 || strip.scrollWidth <= strip.clientWidth + 1) continue;
        const by = x < box.left + 36 ? -8 : x > box.right - 36 ? 8 : 0;
        if (by !== 0) { strip.scrollLeft += by; frame = window.requestAnimationFrame(roll); }
      }
    };
    const move = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
      if (!on) {
        if (Math.hypot(x - from.x, y - from.y) < 6) return;
        on = true;
        host.classList.add('tab-dragging');
      }
      e.preventDefault();
      target = find();
      setDrag({ key, label, x, y, target });
      if (!frame) frame = window.requestAnimationFrame(roll);
    };
    const end = (drop: boolean) => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('keydown', key_, true);
      window.cancelAnimationFrame(frame);
      host.classList.remove('tab-dragging');
      stop.current = null;
      if (!on) return;
      setDrag(null);
      // The press that ended a drag is not a click on whatever it was let go over.
      const swallow = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
      if (drop && target) live.current.onDrop(key, target);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    // Escape puts the tab back where it was.
    const key_ = (e: KeyboardEvent) => { if (e.key === 'Escape' && on) { e.preventDefault(); e.stopPropagation(); end(false); } };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('keydown', key_, true);
    stop.current = () => end(false);
  }, [root]);

  return { drag, start };
}

/** A tab strip: the tabs of one side, in his order, and what goes at its end (the zoom, the + button). */
export function TabStrip({ group, tabs, shown, dim, phone, drag, onSelect, onClose, onMenu, onDragStart, label, children }: {
  group: TabGroup;
  tabs: StripTab[];
  shown: string | null;
  /** The other side is the one he is in: the tab this side shows is drawn quieter. */
  dim?: boolean;
  phone?: boolean;
  drag: TabDrag | null;
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
  onMenu: (key: string, at: { x: number; y: number }) => void;
  onDragStart?: ((key: string, label: string, event: React.PointerEvent) => void) | undefined;
  label: string;
  children?: React.ReactNode;
}) {
  const list = React.useRef<HTMLDivElement>(null);
  // With more tabs than fit, the one that is showing is brought into view, and stays there as the room changes.
  React.useEffect(() => {
    const el = list.current;
    if (!el) return;
    const bring = () => {
      const tab = el.querySelector<HTMLElement>('[aria-selected=true]')?.parentElement;
      if (!tab) return;
      // A tab wider than the room shows its start, not its end.
      if (tab.offsetLeft < el.scrollLeft || tab.offsetWidth >= el.clientWidth) el.scrollLeft = tab.offsetLeft;
      else if (tab.offsetLeft + tab.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = tab.offsetLeft + tab.offsetWidth - el.clientWidth;
    };
    bring();
    if (typeof ResizeObserver === 'undefined') return;
    // The room changes with the window; the tab itself changes when its page's title arrives.
    const watch = new ResizeObserver(bring);
    watch.observe(el);
    const on = el.querySelector<HTMLElement>('[aria-selected=true]')?.parentElement;
    if (on) watch.observe(on);
    return () => watch.disconnect();
  }, [shown, tabs.length]);
  // With more tabs than fit, a mouse wheel over them moves them sideways (and not the page under them).
  React.useEffect(() => {
    const el = list.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1 || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      el.scrollLeft += event.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const menuAt = (button: HTMLElement) => {
    const box = button.getBoundingClientRect();
    return { x: box.left + 8, y: box.bottom + 2 };
  };
  const keyDown = (tab: StripTab) => (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      // The caret stays on the strip: on the tab that was next to it.
      const all = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role=tab]') ?? [])];
      const at = all.indexOf(event.currentTarget);
      const next = all[at + 1] ?? all[at - 1];
      onClose(tab.key);
      if (next) window.requestAnimationFrame(() => { if (next.isConnected) next.focus(); });
      return;
    }
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) { event.preventDefault(); onMenu(tab.key, menuAt(event.currentTarget)); return; }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const all = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role=tab]') ?? [])];
      const at = all.indexOf(event.currentTarget);
      const to = all[at + (event.key === 'ArrowRight' ? 1 : -1)];
      if (to) { event.preventDefault(); to.focus(); }
    }
  };
  const target = drag?.target?.kind === 'strip' && drag.target.group === group ? drag.target : null;

  return (
    <div className="srw-tabs">
      <div ref={list} className="srw-tablist" role="tablist" aria-label={label} data-tabstrip="" data-group={group}>
        {tabs.map((tab) => {
          const on = tab.key === shown;
          return (
            <span key={tab.key} role="presentation" data-tabkey={tab.key}
              className={`srw-tabwrap closes${tab.web ? '' : ' soft'}${on ? ' on' : ''}${dim && on ? ' dim' : ''}${drag?.key === tab.key ? ' lifted' : ''}`}>
              <button type="button" role="tab" className="srw-tab" aria-selected={on} title={tab.title} onClick={() => onSelect(tab.key)}
                onPointerDown={onDragStart && !phone ? (event) => onDragStart(tab.key, tab.label, event) : undefined}
                onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
                onAuxClick={(event) => { if (event.button === 1) { event.preventDefault(); onClose(tab.key); } }}
                onContextMenu={(event) => { event.preventDefault(); onMenu(tab.key, event.button === 2 || event.clientX ? { x: event.clientX, y: event.clientY } : menuAt(event.currentTarget)); }}
                onKeyDown={keyDown(tab)}>
                {tab.tag && <small className={tab.ok ? 'srw-ok' : undefined}>{tab.tag}</small>}
                <span>{tab.label}</span>
                {tab.state && <i className={`srw-dot ${tab.state}`} role="img" aria-label={tab.state === 'working' ? 'OpenClaw is working on this' : 'OpenClaw answered'} />}
              </button>
              <button type="button" className="srw-tabx" tabIndex={tab.web ? 0 : -1} onClick={() => onClose(tab.key)} aria-label={`Close ${tab.label}`}
                title="Close this tab (or middle-click it). It stays in the + menu under Closed.">×</button>
            </span>
          );
        })}
        {target && <i className="srw-mark" aria-hidden="true" style={{ left: target.x }} />}
      </div>
      {children}
    </div>
  );
}

export type MenuEntry =
  | { label: string; onPick: () => void; disabled?: boolean | undefined; tag?: string | undefined; hint?: string | undefined }
  | { heading: string }
  | { rule: true };

/**
 * A small menu: a tab's (right-click, the menu key, Shift+F10) or the + button's. The arrow keys move along it,
 * Enter picks, Escape or a press anywhere else closes it. `at` is where it opens, in the page's coordinates; it is
 * drawn inside `root`, kept within it.
 */
export function TabMenu({ at, entries, label, root, onClose }: {
  at: { x: number; y: number };
  entries: MenuEntry[];
  label: string;
  root: React.RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  const [place, setPlace] = React.useState<{ left: number; top: number } | null>(null);
  const opener = React.useRef<Element | null>(typeof document === 'undefined' ? null : document.activeElement);
  const close = React.useRef(onClose);
  close.current = onClose;
  React.useLayoutEffect(() => {
    const host = root.current, el = box.current;
    if (!host || !el) return;
    const r = host.getBoundingClientRect();
    const left = Math.max(6, Math.min(at.x - r.left, r.width - el.offsetWidth - 6));
    const below = at.y - r.top;
    const top = below + el.offsetHeight > r.height - 6 ? Math.max(6, below - el.offsetHeight - 4) : below;
    setPlace({ left, top });
  }, [at.x, at.y, root]);
  // Once it is placed (and so can take the caret), its first row has it: the arrow keys go on from there.
  const placed = place !== null;
  React.useEffect(() => {
    if (placed) box.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not(:disabled)')?.focus({ preventScroll: true });
  }, [placed]);
  React.useEffect(() => {
    // The button that opened it toggles it itself (data-menu-owner).
    const away = (event: Event) => {
      if (event.target instanceof Element && (box.current?.contains(event.target) || event.target.closest('[data-menu-owner]'))) return;
      close.current();
    };
    const blur = () => close.current();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close.current();
        if (opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
      } else if (event.key === 'Tab') close.current();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', blur);
    };
  }, []);
  const arrows = (event: React.KeyboardEvent) => {
    const items = [...(box.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? [])];
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const to = event.key === 'ArrowDown' ? items[(at + 1) % items.length] : event.key === 'ArrowUp' ? items[(at - 1 + items.length) % items.length]
      : event.key === 'Home' ? items[0] : event.key === 'End' ? items[items.length - 1] : null;
    if (to) { event.preventDefault(); to.focus(); }
  };
  return (
    <div ref={box} className="srw-menu" role="menu" aria-label={label} onKeyDown={arrows}
      style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}>
      {entries.map((entry, i) => ('heading' in entry
        ? <p key={i} className="hd" role="presentation">{entry.heading}</p>
        : 'rule' in entry ? <hr key={i} role="separator" />
        : (
          <button key={i} type="button" role="menuitem" disabled={entry.disabled} title={entry.hint}
            onClick={() => { close.current(); entry.onPick(); }}>
            {entry.tag && <small>{entry.tag}</small>}
            <span>{entry.label}</span>
          </button>
        )))}
    </div>
  );
}

// One chart of an experiment's runs, drawn on a canvas you can move around in (RunCharts.tsx mounts one per chart).
// It owns its DOM inside a host element: the title with "lower is better", "Reset view" (only once moved) and
// "Adjust"; the line that says why it is drawn this way; the folded Adjust row; the key; the plot; the caption.
// What it draws is lib/experiments/chart-view.ts's: every chart starts in the settings its own data calls for.
//
// Moving around: drag pans, Shift-drag zooms on a box, double-click resets. Ctrl/⌘ with the wheel (a pinch on a
// trackpad) zooms at the pointer: over the numbers on the left only the values, over the steps under the plot only
// the steps. Two fingers on a trackpad pan: sideways always, up and down only once the values are zoomed (otherwise
// the page scrolls), and a swipe that began on the page stays the page's. Two fingers on a screen pan and pinch.
// Arrow keys, + − and 0 do the same from the keyboard. Pointing reads every line at that step; pressing a line pins it.
// The charts of one band (a ChartGroup) share the steps in view and the step pointed at.
//
// No React here, and nothing touches window or document until a chart is made, except one keydown listener (below).
import type { MonitorChart } from '@/lib/experiments/launches';
import {
  PICKED, SLOTS, WARM, at, bestSettings, clockDay, clockTicks, clockTime, compact, fitY, linTicks, logTicks, median, reason, remodel, say, shortNames, traits, yModes, yName,
  type Line, type Model, type Settings, type Traits, type YMode,
} from '@/lib/experiments/chart-view';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const log10 = Math.log10;

export interface CaptionLink { run: string; href: string; label: string }
/** The plot's left and right margins inside its canvas, for what is drawn under it on the same axis. */
export const PLOT_LEFT = 50, PLOT_RIGHT = 10;
/** More rows for the box that reads the step pointed at: a heading, then a square swatch, a name and a value each. */
export interface TipExtras { title: string; rows: { colour: string; name: string; value: string }[] }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string | null, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function button(cls: string | null, text: string, title?: string): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (title) b.title = title;
  return b;
}

// ---- What the charts of one band share

/** The charts of one band: the steps in view (as x values), the step pointed at, and who owns a trackpad swipe. */
export class ChartGroup {
  readonly engines = new Set<ChartEngine>();
  xr: [number, number] | null = null;
  cursor: { from: ChartEngine | null; x: number } | null = null;   // `from` is null when something beside the charts points (HardwareBands)
  /** What else is drawn with the band's charts and follows their view and the step pointed at. */
  readonly watchers = new Set<() => void>();
  wheel: { at: number; owner: ChartEngine | 'page' | null } = { at: 0, owner: null };
  private watching = false;

  join(engine: ChartEngine): void {
    this.engines.add(engine);
    if (!this.watching) { window.addEventListener('wheel', this.onWheel, { capture: true, passive: true }); this.watching = true; }
  }
  leave(engine: ChartEngine): void {
    this.engines.delete(engine);
    if (this.cursor?.from === engine) this.cursor = null;
    if (this.wheel.owner === engine) this.wheel.owner = null;
    if (this.engines.size === 0 && this.watching) { window.removeEventListener('wheel', this.onWheel, { capture: true }); this.watching = false; }
  }
  drawAll(except?: ChartEngine): void { this.engines.forEach((c) => { if (c !== except) c.draw(); }); this.watchers.forEach((fn) => fn()); }
  // One swipe is one owner: it ends a quarter of a second after its last wheel event. One that starts on a chart of
  // this band is decided by that chart; one that starts anywhere else is the page's until it ends.
  private onWheel = (e: WheelEvent) => {
    const now = performance.now();
    if (now - this.wheel.at > 250) this.wheel.owner = [...this.engines].some((c) => c.canvas === e.target) ? null : 'page';
    this.wheel.at = now;
  };
}

// ---- Ctrl/⌘ with + − 0 over a chart zoom the chart, not the workspace tab.
// The task workspace (sunrise/TaskPane.tsx) zooms its tab on Ctrl/⌘ + − 0 from a keydown listener on window in the
// capture phase, which runs before anything on the chart can. Listeners on the same target run in the order they were
// added, so this one is added when this module loads (before any workspace has mounted) and, when the pointer is over a
// chart or a chart has the focus, it zooms that chart and stops the event there (stopImmediatePropagation).
// A hot reload swaps the function behind the listener, not the listener, so it stays first.
const live = new Set<ChartEngine>();
function routeKey(e: KeyboardEvent): void {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (!['+', '=', '-', '_', '0'].includes(e.key)) return;
  const focus = typeof document !== 'undefined' ? document.activeElement : null;
  const engine = [...live].find((c) => focus && c.plot.contains(focus)) ?? [...live].find((c) => c.over);
  if (!engine || !engine.movable()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  engine.keyZoom(e.key);
}
// ---- The theme. The canvas reads its colours from the --xc- tokens when it draws, and the dark theme is a class on
// <html> (ThemeProvider.tsx): one observer, while any chart is on screen, redraws them all when that class turns dark
// or light.
let themeWatch: MutationObserver | null = null;
function watchTheme(): void {
  if (themeWatch || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
  const html = document.documentElement;
  let dark = html.classList.contains('dark');
  themeWatch = new MutationObserver(() => {
    if (html.classList.contains('dark') === dark) return;
    dark = !dark;
    live.forEach((c) => c.draw());
  });
  themeWatch.observe(html, { attributes: true, attributeFilter: ['class'] });
}
function unwatchTheme(): void {
  if (live.size > 0 || !themeWatch) return;
  themeWatch.disconnect();
  themeWatch = null;
}

type KeyHub = { route: (e: KeyboardEvent) => void };
if (typeof window !== 'undefined') {
  const holder = window as unknown as { __chartKeys?: KeyHub };
  if (!holder.__chartKeys) {
    const hub: KeyHub = { route: routeKey };
    window.addEventListener('keydown', (e) => hub.route(e), true);
    holder.__chartKeys = hub;
  }
  holder.__chartKeys.route = routeKey;
}

type Hover = { px: number; py: number; u: number; near: string | null };
type Drag =
  | { pinch: true; d0: number; mx: number; my: number; v: View; lift: boolean }
  | { pinch?: false; x0: number; y0: number; x: number; y: number; v: View; box: boolean; moved: boolean };
type View = { ua: number; ub: number; va: number; vb: number };
type Geo = { l: number; t: number; r: number; b: number; w: number; h: number };

export class ChartEngine {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly plot: HTMLDivElement;
  private readonly group: ChartGroup;
  private readonly title: HTMLHeadingElement;
  private readonly good: HTMLElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly adjustBtn: HTMLButtonElement;
  private readonly adjust: HTMLDivElement;
  private readonly why: HTMLParagraphElement;
  private readonly key: HTMLDivElement;
  private readonly flatBox: HTMLDivElement;
  private readonly none: HTMLDivElement;
  private readonly tip: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private readonly caption: HTMLElement;
  private readonly ac = new AbortController();
  private observer: ResizeObserver | null = null;

  private chart: MonitorChart | null = null;
  private linksKey = '';
  private t: Traits | null = null;
  private st: Settings | null = null;
  private adjusted = false;            // the person changed a setting: a new reading keeps it
  private model: Model | null = null;
  private hidden = new Set<string>();
  private pinned: string | null = null;
  private hover: Hover | null = null;
  private keyHover: string | null = null;
  private yv: [number, number] | null = null;   // the y range in view on the axis' own scale; null fits what is in view
  private drag: Drag | null = null;
  private pointers = new Map<number, [number, number]>();
  private geo: Geo = { l: PLOT_LEFT, t: 10, r: PLOT_RIGHT, b: 26, w: 0, h: 0 };
  private syncs: (() => void)[] = [];
  private frame = 0;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private dead = false;
  over = false;                        // the pointer is over the plot
  /** What else to say about the x pointed at, under the lines' values (a clock chart's "running then"). */
  extras: ((x: number) => TipExtras | null) | null = null;

  constructor(host: HTMLElement, group: ChartGroup) {
    this.group = group;
    const fig = this.root = el('figure', 'xc');
    const head = el('div', 'xc-head');
    this.title = el('h5');
    this.good = el('small');
    const right = el('div', 'xc-right');
    this.resetBtn = button('xc-link', 'Reset view', 'Back to the whole chart (double-click, or 0)');
    this.resetBtn.hidden = true;
    this.resetBtn.onclick = () => this.reset();
    this.adjustBtn = button('xc-link', 'Adjust');
    this.adjustBtn.setAttribute('aria-expanded', 'false');
    this.adjustBtn.onclick = () => this.fold(!this.adjust.hidden);
    right.append(this.resetBtn, this.adjustBtn);
    head.append(this.title, this.good, right);
    this.why = el('p', 'xc-why');
    this.adjust = el('div', 'xc-adjust');
    this.adjust.hidden = true;
    this.key = el('div', 'xc-key');
    // A value that never moves, as a number.
    this.flatBox = el('div', 'xc-flat');
    this.none = el('div', 'xw-chart-none', 'No points yet.');
    this.plot = el('div', 'xc-plot');
    this.plot.tabIndex = 0;
    this.plot.setAttribute('role', 'img');
    this.canvas = el('canvas');
    this.tip = el('div', 'xc-tip');
    this.tip.hidden = true;
    this.toast = el('div', 'xc-toast');
    this.plot.append(this.canvas, this.tip, this.toast);
    this.caption = el('figcaption');
    fig.append(head, this.why, this.adjust, this.key, this.flatBox, this.none, this.plot, this.caption);
    host.append(fig);
    live.add(this);
    watchTheme();
    group.join(this);
    this.listen();
    if (typeof ResizeObserver !== 'undefined') { this.observer = new ResizeObserver(() => this.draw()); this.observer.observe(this.plot); }
    document.fonts?.ready.then(() => this.draw()).catch(() => {});
  }

  /**
   * A new reading of the chart. The same chart (same key) keeps what the person did: the view, the lines hidden or
   * pinned, and the settings changed under Adjust. A different chart starts over.
   */
  update(chart: MonitorChart, links: CaptionLink[] = []): void {
    if (this.dead) return;
    const linksKey = JSON.stringify(links);
    if (chart === this.chart && linksKey === this.linksKey) return;
    const same = this.chart?.key === chart.key;
    if (!same) { this.hidden.clear(); this.pinned = null; this.yv = null; this.adjusted = false; this.hover = null; this.fold(true); }
    this.chart = chart;
    this.linksKey = linksKey;
    const t = this.t = traits(chart), best = bestSettings(chart, t);
    this.st = same && this.adjusted && this.st ? this.keep(this.st, best, t) : best;
    const empty = chart.series.length === 0, asNumber = !empty && t.flat !== null;
    this.title.textContent = chart.title;
    this.good.textContent = chart.good === 'down' ? 'lower is better' : chart.good === 'up' ? 'higher is better' : '';
    this.good.hidden = !chart.good;
    this.why.textContent = empty ? '' : reason(chart, t, best);
    this.why.hidden = empty;
    this.adjustBtn.hidden = empty || asNumber;
    if (empty || asNumber) { this.fold(true); this.resetBtn.hidden = true; }
    this.buildAdjust();
    this.buildFlat(asNumber);
    this.none.hidden = !empty;
    this.plot.hidden = this.key.hidden = empty || asNumber;
    this.caption.replaceChildren(chart.caption);
    if (links.length) {
      const box = el('span', 'xw-wb');
      for (const link of links) { const a = el('a', null, `${link.label} ↗`); a.href = link.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.title = link.run; box.append(a); }
      this.caption.append(' ', box);
    }
    if (empty || asNumber) { this.model = null; this.key.replaceChildren(); this.tip.hidden = true; return; }
    this.remodel();
    if (this.hover) this.point(this.hover.px, this.hover.py);
  }

  /** Remove the chart, its listeners and its observer. */
  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.ac.abort();
    window.removeEventListener('wheel', this.onWindowWheel, { capture: true });
    this.over = false;
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.toastTimer);
    live.delete(this);
    unwatchTheme();
    this.group.leave(this);
    this.group.drawAll();
    this.root.remove();
  }

  /** Whether there is a plot to move: not while it waits for points or shows a number. */
  movable(): boolean { return this.model !== null && !this.plot.hidden; }

  /** The settings the person chose, still possible with the new reading; what is no longer possible starts as the best. */
  private keep(st: Settings, best: Settings, t: Traits): Settings {
    const out = { ...st };
    if (!yModes(this.chart!, t).includes(out.y)) out.y = best.y;
    if (out.by != null) out.by = t.factor ? t.factor.index : null;
    if (out.group && !t.groupable) out.group = false;
    return out;
  }
  private fold(shut: boolean): void {
    this.adjust.hidden = shut;
    this.adjustBtn.setAttribute('aria-expanded', String(!shut));
    this.adjustBtn.textContent = shut ? 'Adjust' : 'Done';
  }
  private sync(): void { this.syncs.forEach((fn) => fn()); }
  /** A choice under Adjust: it is kept through new readings. */
  private choose(change: (st: Settings) => void): void {
    if (!this.st) return;
    change(this.st);
    this.adjusted = true;
    this.sync();
    this.remodel();
  }

  // ---- The parts around the plot

  private buildAdjust(): void {
    const chart = this.chart!, t = this.t!;
    this.syncs = [];
    const pick = <V>(label: string, options: [V, string, string?][], get: () => V, set: (v: V) => void) => {
      const box = el('div', 'xc-group xc-pick');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', label);
      box.append(el('span', null, label));
      const buttons = options.map(([value, text, title]) => {
        const b = button(null, text, title);
        b.onclick = () => this.choose(() => set(value));
        box.append(b);
        return [value, b] as const;
      });
      this.syncs.push(() => buttons.forEach(([value, b]) => b.setAttribute('aria-pressed', String(get() === value))));
      return box;
    };
    const st = () => this.st!;
    const names: Record<YMode, [string, string?]> = {
      lin: ['Linear'], log: ['Log'],
      rel: ['× reference', 'Each value as a multiple of the reference line: 1 is equal to it'],
      gap: ['Above best', 'The distance to the lowest value any run reached, on a log axis'],
    };
    const parts: HTMLElement[] = [
      pick<YMode>('Y axis', yModes(chart, t).map((m) => [m, ...names[m]] as [YMode, string, string?]), () => st().y, (v) => { st().y = v; this.yv = null; }),
    ];
    if (!chart.clock) parts.push(pick('X axis', [[false, 'Linear'], [true, 'Log']], () => st().xlog, (v) => { st().xlog = v; this.yv = null; }));
    const f = t.factor;
    if (t.groupable || f) {
      const lines: [boolean | 'by', string, string?][] = [[false, 'Every run']];
      if (t.groupable) lines.push([true, 'One per setting', 'The median of each setting\'s seeds']);
      if (f) lines.push(['by', `Coloured by ${f.short || f.word}`, `Every run, coloured by ${f.word}`]);
      parts.push(pick('Lines', lines, () => (st().by != null ? 'by' : st().group), (v) => {
        st().by = v === 'by' && f ? f.index : null; st().group = v === true; st().band = false;
        this.hidden.clear(); this.pinned = null; this.yv = null;
      }));
    }
    const sm = el('label', 'xc-group'), range = el('input');
    range.type = 'range'; range.min = '0'; range.max = '0.95'; range.step = '0.05';
    range.oninput = () => this.choose((s) => { s.smooth = +range.value; });
    sm.append(el('span', null, 'Smoothing'), range);
    parts.push(sm);
    this.syncs.push(() => { range.value = String(st().smooth); });
    this.adjust.replaceChildren(...parts);
    this.sync();
  }
  private buildFlat(on: boolean): void {
    this.flatBox.replaceChildren();
    this.flatBox.hidden = !on;
    const chart = this.chart!, flat = this.t!.flat;
    if (!on || !flat) return;
    const unit = (chart.title.match(/\(([^)]+)\)\s*$/) ?? [null, ''])[1], num = (v: number) => `${compact(v)}${unit ? ` ${unit}` : ''}`;
    const item = (text: string, label: string, cls?: string) => { const d = el('div', cls); d.append(el('b', null, text), el('span', null, label)); this.flatBox.append(d); };
    if (flat.same) item(num(flat.items[0].value), chart.series.length > 1 ? 'on every run, at every step' : 'at every step');
    else { const short = shortNames(flat.items.map((i) => i.name)); flat.items.forEach((i, k) => item(num(i.value), short[k] || i.name)); }
    for (const m of chart.marks) item(num(m.y), m.label, 'ref');
  }
  private remodel(): void {
    this.model = remodel(this.chart!, this.t!, this.st!);
    this.buildKey();
    this.draw();
  }
  private shown(): Line[] { return this.model ? this.model.lines.filter((l) => !this.hidden.has(l.name)) : []; }
  private toggle(names: string[], b: HTMLButtonElement): void {
    const off = names.every((n) => this.hidden.has(n));
    names.forEach((n) => { if (off) this.hidden.delete(n); else this.hidden.add(n); });
    b.classList.toggle('off', !off);
    this.draw();
  }
  private keyButton(names: string[], lit: string, text: string, title: string, swatch: string, dash = false): void {
    const b = button(null, '', title);
    b.replaceChildren(el('i', dash ? 'dash' : null), text);
    b.style.setProperty('--c', swatch);
    if (names.every((n) => this.hidden.has(n))) b.classList.add('off');
    b.onclick = () => this.toggle(names, b);
    b.onpointerenter = () => { this.keyHover = lit; this.draw(); };
    b.onpointerleave = () => { this.keyHover = null; this.draw(); };
    this.key.append(b);
  }
  /** The key: the names of the lines with a colour, then the baseline's dashed swatch. Pressing one hides it. */
  private buildKey(): void {
    this.key.replaceChildren();
    const lines = this.model?.lines ?? [], chart = this.chart!, f = this.t?.factor;
    const base = () => {
      const l = lines.find((x) => x.base);
      if (l) this.keyButton([l.name], l.name, l.short, `${l.short}${l.n > 1 ? `: the mean of its ${l.n} seeds` : ''}. Press to hide or show it.`, 'var(--xc-ink)', true);
    };
    if (f && lines.some((l) => l.tag !== null)) {
      f.values.forEach((value, slot) => {
        const members = lines.filter((l) => l.tag === value);
        if (members.length === 0) return;
        this.keyButton(members.map((l) => l.name), `tag:${value}`, f.label(value), `${members.length} runs with ${f.word} ${value.slice(f.short.length)}. Press to hide or show them.`, `var(--xc-s${slot + 1})`);
      });
      base();
      this.key.append(el('span', null, `every run, coloured by ${f.word}`));
      return;
    }
    for (const l of lines.filter((x) => !x.base && (x.slot >= 0 || x.name === this.pinned))) {
      this.keyButton([l.name], l.name, l.short, `${l.name}${l.n > 1 ? `, ${l.n} seeds` : ''}. Press to hide or show it.`, l.slot >= 0 ? `var(--xc-s${l.slot + 1})` : 'var(--xc-ink)');
    }
    base();
    const rest = lines.filter((l) => !l.base && l.slot < 0).length;
    if (rest > 0) this.key.append(el('span', null, `the ${PICKED} ${chart.good === 'down' ? 'lowest' : 'highest'} now · ${rest} more in grey`));
  }

  // ---- The view: which steps and which values are in sight

  /** The whole chart: where its lines begin and end, or the stretch a clock chart says it shows. */
  private whole(): [number, number] { const m = this.model!; return this.chart?.clock?.span ?? [m.u0, m.u1]; }
  /** The x values in view, for what is drawn under the plot on the same axis; null while there is no plot. */
  xView(): [number, number] | null { if (!this.movable()) return null; const [a, b] = this.ur(), sc = this.model!.scale; return [sc.ix(a), sc.ix(b)]; }
  private ur(): [number, number] {
    const m = this.model!, xr = this.group.xr, [u0, u1] = this.whole();
    if (!xr) return [u0, u1];
    const a = this.st!.xlog ? log10(Math.max(xr[0], 10 ** m.u0 / 10)) : xr[0], b = m.scale.fx(xr[1]);
    return b > a ? [a, b] : [u0, u1];
  }
  private setUr(a: number, b: number): void {
    const m = this.model!, [u0, u1] = this.whole(), full = u1 - u0, span = clamp(b - a, full * 1e-5, full * 3), mid = clamp((a + b) / 2, u0, u1);
    this.group.xr = [m.scale.ix(mid - span / 2), m.scale.ix(mid + span / 2)];
    this.group.drawAll();
  }
  private fit(ua: number, ub: number): [number, number] { return fitY(this.model!, this.st!, this.chart!.marks, this.shown(), ua, ub); }
  private view(): View { const [ua, ub] = this.ur(); const [va, vb] = this.yv ?? this.fit(ua, ub); return { ua, ub, va, vb }; }
  private moved(): boolean { return this.yv !== null || this.group.xr !== null; }
  private reset(): void { this.yv = null; this.group.xr = null; this.group.drawAll(); }
  private zoomAt(px: number, py: number, fx: number, fy: number): void {
    const { ua, ub, va, vb } = this.view(), g = this.geo, m = this.model!;
    const cu = ua + (ub - ua) * clamp((px - g.l) / g.w, 0, 1), cv = vb - (vb - va) * clamp((py - g.t) / g.h, 0, 1);
    if (fy !== 1) {
      const full = this.fit(m.u0, m.u1), most = (full[1] - full[0]) * 6, a = cv - (cv - va) * fy, b = cv + (vb - cv) * fy;
      if (b - a <= most && b - a > 1e-9) this.yv = [a, b];
    }
    if (fx !== 1) this.setUr(cu - (cu - ua) * fx, cu + (ub - cu) * fx); else this.draw();
  }
  /** Two fingers moved by (dx, dy) pixels: the steps follow, and the values too once the y axis has been zoomed. */
  private panBy(dx: number, dy: number): void {
    const { ua, ub, va, vb } = this.view(), g = this.geo;
    if (dy && this.yv) { const dv = -dy / g.h * (vb - va); this.yv = [va + dv, vb + dv]; }
    const du = dx / g.w * (ub - ua);
    if (dx) this.setUr(ua + du, ub + du); else this.draw();
  }
  private zoomBy(f: number): void { const g = this.geo; this.zoomAt(g.l + g.w / 2, g.t + g.h / 2, f, this.yv ? f : 1); }
  /** Ctrl/⌘ with + − 0 over this chart (see routeKey). */
  keyZoom(key: string): void {
    if (key === '+' || key === '=') this.zoomBy(0.7);
    else if (key === '-' || key === '_') this.zoomBy(1 / 0.7);
    else if (key === '0') this.reset();
  }

  // ---- Drawing

  draw(): void {
    if (this.frame || this.dead) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.paint(); });
  }
  private paint(): void {
    const width = this.plot.clientWidth, m = this.model, chart = this.chart, st = this.st;
    if (width < 40 || !m || !chart || !st || this.plot.hidden) return;
    const cs = getComputedStyle(this.root), tok = (name: string) => cs.getPropertyValue(name).trim();
    const dpr = window.devicePixelRatio || 1, height = Math.round(clamp(width * 0.4, 220, 340));
    const g = this.geo = { l: PLOT_LEFT, t: 10, r: PLOT_RIGHT, b: 26, w: 0, h: 0 };
    g.w = width - g.l - g.r; g.h = height - g.t - g.b;
    const c = this.canvas, ctx = c.getContext('2d');
    if (!ctx) return;
    if (c.width !== Math.round(width * dpr) || c.height !== Math.round(height * dpr)) { c.width = Math.round(width * dpr); c.height = Math.round(height * dpr); c.style.height = `${height}px`; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height);
    const ink = tok('--xc-ink'), dim = tok('--xc-dim'), rule = tok('--xc-rule'), bg = tok('--xc-bg'), other = tok('--xc-other');
    const colourOf = (l: Line) => (l.slot >= 0 ? tok(`--xc-s${l.slot + 1}`) : other);
    const { ua, ub, va, vb } = this.view(), sc = m.scale;
    const X = (u: number) => g.l + g.w * (u - ua) / (ub - ua), Y = (v: number) => g.t + g.h * (vb - v) / (vb - va);
    ctx.font = `11px ${tok('--mono') || 'ui-monospace, monospace'}`; ctx.textBaseline = 'middle';
    // A few gridlines and their numbers
    const yt = st.y === 'lin' ? linTicks(va, vb) : logTicks(va, vb, yName(st.y));
    const clock = chart.clock;
    const xt = clock && !st.xlog ? clockTicks(ua, ub, width < 560 ? 4 : 6) : st.xlog ? logTicks(ua, ub, compact) : linTicks(ua, ub, 4);
    ctx.lineWidth = 1; ctx.strokeStyle = rule; ctx.fillStyle = dim; ctx.textAlign = 'right';
    let lastY = Infinity;
    for (const t of yt) {
      const y = Y(t.v); if (y < g.t - 1 || y > g.t + g.h + 1) continue;
      ctx.beginPath(); ctx.moveTo(g.l, Math.round(y) + 0.5); ctx.lineTo(g.l + g.w, Math.round(y) + 0.5); ctx.stroke();
      if (lastY - y >= 16) { ctx.fillText(t.label, g.l - 8, y); lastY = y; }
    }
    ctx.textAlign = 'center';
    let lastX = -Infinity;
    for (const t of xt) {
      const x = X(t.v); if (x < g.l - 1 || x > g.l + g.w + 1) continue;
      const w = ctx.measureText(t.label).width, at0 = clamp(x, g.l + w / 2, g.l + g.w - w / 2);
      if (at0 - w / 2 < lastX + 14) continue;
      ctx.fillText(t.label, at0, g.t + g.h + 14); lastX = at0 + w / 2;
    }

    ctx.save(); ctx.beginPath(); ctx.rect(g.l, g.t, g.w, g.h); ctx.clip();
    const lit = this.pinned ?? this.hover?.near ?? this.keyHover ?? null;
    const edge = (v: number) => clamp(Y(v), g.t - 60, g.t + g.h + 60);
    // A clock chart's line breaks where nothing was read for a while.
    const gap = clock && !st.xlog ? clock.gap : Infinity;
    const path = (pts: [number, number][]) => { ctx.beginPath(); pts.forEach(([u, v], i) => { if (i && u - pts[i - 1][0] <= gap) ctx.lineTo(X(u), edge(v)); else ctx.moveTo(X(u), edge(v)); }); };
    const shown = this.shown(), coloured = shown.filter((l) => l.slot >= 0), many = coloured.length > SLOTS;
    const on = (l: Line) => lit !== null && (l.name === lit || (l.tag !== null && `tag:${l.tag}` === lit));
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // The spread of a setting's seeds: for the line pointed at, or for all of them when there are few
    for (const l of shown) {
      if (!l.lo || !l.hi || !(on(l) || (st.band && !lit && !l.base))) continue;
      ctx.globalAlpha = on(l) ? 0.14 : 0.1; ctx.fillStyle = l.slot >= 0 ? colourOf(l) : ink;
      ctx.beginPath(); l.hi.forEach(([u, v], i) => { if (i) ctx.lineTo(X(u), edge(v)); else ctx.moveTo(X(u), edge(v)); });
      for (let i = l.lo.length - 1; i >= 0; i -= 1) ctx.lineTo(X(l.lo[i][0]), edge(l.lo[i][1]));
      ctx.closePath(); ctx.fill();
    }
    // The grey ones, the raw curve behind a few smoothed ones, then the ones with a colour
    for (const l of shown) { if (l.slot >= 0 || l.base || on(l)) continue; ctx.globalAlpha = lit ? 0.2 : 0.42; ctx.strokeStyle = other; ctx.lineWidth = 1; path(l.pts); ctx.stroke(); }
    if (st.smooth > 0 && coloured.length <= 4) for (const l of coloured) { if (!l.raw || (st.smooth >= 0.8 && !on(l))) continue; ctx.globalAlpha = lit && !on(l) ? 0.06 : 0.2; ctx.strokeStyle = colourOf(l); ctx.lineWidth = 1; path(l.raw); ctx.stroke(); }
    for (const l of coloured) { if (on(l)) continue; ctx.globalAlpha = lit ? (many ? 0.16 : 0.28) : many ? 0.8 : 1; ctx.strokeStyle = colourOf(l); ctx.lineWidth = many ? 1.3 : 1.8; path(l.pts); ctx.stroke(); }
    ctx.globalAlpha = 1;
    // The baseline: dashed, in ink, over the runs
    for (const l of shown) { if (!l.base || on(l)) continue; ctx.globalAlpha = lit ? 0.35 : 0.85; ctx.strokeStyle = ink; ctx.lineWidth = 1.8; ctx.setLineDash([6, 4]); path(l.pts); ctx.stroke(); ctx.setLineDash([]); }
    ctx.globalAlpha = 1;
    for (const top of shown.filter(on)) { ctx.strokeStyle = top.slot >= 0 ? colourOf(top) : ink; ctx.lineWidth = top.name === lit ? 2.6 : 1.6; if (top.base) ctx.setLineDash([6, 4]); path(top.pts); ctx.stroke(); ctx.setLineDash([]); }
    // Reference lines
    const halo = (text: string, x: number, y: number) => { ctx.lineWidth = 4; ctx.strokeStyle = bg; ctx.strokeText(text, x, y); ctx.fillStyle = dim; ctx.fillText(text, x, y); };
    // The label sits where the curves are not: on the left when lower is better (curves end near the line on the right).
    const markLeft = chart.good !== 'up';
    ctx.textAlign = markLeft ? 'left' : 'right';
    for (const mark of chart.marks) {
      if (st.y !== 'lin' && !sc.yOk(mark.y)) continue;
      const y = Y(sc.fy(mark.y));
      if (y < g.t || y > g.t + g.h) continue;
      ctx.strokeStyle = dim; ctx.lineWidth = 1; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(g.l, Math.round(y) + 0.5); ctx.lineTo(g.l + g.w, Math.round(y) + 0.5); ctx.stroke(); ctx.setLineDash([]);
      halo(mark.label, markLeft ? g.l + 6 : g.l + g.w - 4, y - 8 < g.t + 6 ? y + 9 : y - 8);
    }
    // A clock chart's events: the same dotted rule, upright, its word beside it low in the plot (stepping up when two are close).
    if (clock && !st.xlog) {
      ctx.textAlign = 'right';
      let lastX = -Infinity, row = 0;
      for (const event of clock.events) {
        if (event.x < ua || event.x > ub) continue;
        const x = Math.round(X(event.x)) + 0.5, w = ctx.measureText(event.label).width;
        ctx.strokeStyle = dim; ctx.lineWidth = 1; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(x, g.t); ctx.lineTo(x, g.t + g.h); ctx.stroke(); ctx.setLineDash([]);
        row = x - w - 8 < lastX ? row + 1 : 0;
        const left = x - w - 8 < g.l;
        ctx.textAlign = left ? 'left' : 'right';
        halo(event.label, left ? x + 5 : x - 5, g.t + g.h - 10 - (row % 4) * 14);
        lastX = x;
      }
    }
    // What left the top of this view, said once, quietly
    const warm = m.u0 + WARM * (m.u1 - m.u0);
    let above = 0;
    for (const l of shown) { if (l.pts.some(([u, v]) => u >= ua && u <= ub && u >= warm && v > vb)) above += 1; }
    if (above > 0) { ctx.textAlign = 'left'; halo(`↑ ${above} above this view`, g.l + 6, g.t + 9); }
    // The step under the pointer, here or on another chart
    const cursor = this.group.cursor;
    const cursorU = this.hover ? this.hover.u : cursor && cursor.from !== this ? sc.fx(cursor.x) : NaN;
    if (Number.isFinite(cursorU) && cursorU >= ua && cursorU <= ub) {
      const x = Math.round(X(cursorU)) + 0.5;
      ctx.strokeStyle = dim; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, g.t); ctx.lineTo(x, g.t + g.h); ctx.stroke();
      if (this.hover) for (const l of shown) {
        if (!l.base && (many ? l.name !== lit : l.slot < 0 && l.name !== lit)) continue;
        const v = at(l.pts, cursorU); if (!Number.isFinite(v)) continue;
        ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, Y(v), 5, 0, 7); ctx.fill();
        ctx.fillStyle = l.slot >= 0 ? colourOf(l) : ink; ctx.beginPath(); ctx.arc(x, Y(v), 3, 0, 7); ctx.fill();
      }
    }
    const d = this.drag;
    if (d && !d.pinch && d.box) {
      ctx.fillStyle = ink; ctx.globalAlpha = 0.07; ctx.fillRect(Math.min(d.x0, d.x), Math.min(d.y0, d.y), Math.abs(d.x - d.x0), Math.abs(d.y - d.y0)); ctx.globalAlpha = 1;
      ctx.strokeStyle = dim; ctx.lineWidth = 1; ctx.strokeRect(Math.min(d.x0, d.x) + 0.5, Math.min(d.y0, d.y) + 0.5, Math.abs(d.x - d.x0), Math.abs(d.y - d.y0));
    }
    ctx.restore();
    this.resetBtn.hidden = !this.moved();
    this.plot.setAttribute('aria-label', `${chart.title}: ${m.lines.length} lines against ${this.xName()}. Arrow keys move, plus and minus zoom, zero resets.`);
  }
  private xName(): string { return this.chart!.clock ? 'time' : this.chart!.x.split('/').pop() || 'step'; }

  // ---- The pointer

  private listen(): void {
    const c = this.canvas, signal = this.ac.signal;
    const where = (e: { clientX: number; clientY: number }): [number, number] => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('pointerdown', (e) => {
      if (!this.movable() || (e.button !== 0 && e.pointerType === 'mouse')) return;
      c.setPointerCapture(e.pointerId);
      const [x, y] = where(e);
      this.pointers.set(e.pointerId, [x, y]);
      const v = this.view();
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.drag = { pinch: true, d0: Math.hypot(a[0] - b[0], a[1] - b[1]), mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, v, lift: false };
        this.hover = null; this.tip.hidden = true;
      } else this.drag = { x0: x, y0: y, x, y, v, box: e.shiftKey, moved: false };
    }, { signal });
    c.addEventListener('pointermove', (e) => {
      if (!this.movable()) return;
      const [x, y] = where(e), g = this.geo, d = this.drag;
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, [x, y]);
      if (d?.pinch) {
        if (this.pointers.size !== 2) return;
        const [a, b] = [...this.pointers.values()], f = clamp(d.d0 / Math.max(8, Math.hypot(a[0] - b[0], a[1] - b[1])), 0.05, 20);
        const cu = d.v.ua + (d.v.ub - d.v.ua) * (d.mx - g.l) / g.w, ua = cu - (cu - d.v.ua) * f, ub = cu + (d.v.ub - cu) * f;
        // The two fingers' midpoint carries the chart with it: sideways always, up and down once it has clearly moved that way.
        const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, du = (d.mx - cx) / g.w * (ub - ua);
        if (Math.abs(cy - d.my) > 12) d.lift = true;
        if (d.lift) { const dv = (cy - d.my) / g.h * (d.v.vb - d.v.va); this.yv = [d.v.va + dv, d.v.vb + dv]; }
        this.setUr(ua + du, ub + du);
        return;
      }
      if (d) {
        d.x = x; d.y = y;
        if (!d.moved && Math.hypot(x - d.x0, y - d.y0) > 4) { d.moved = true; this.plot.classList.add('grab'); this.hover = null; this.tip.hidden = true; this.share(null); }
        if (d.moved && !d.box) {
          const du = (d.x0 - x) / g.w * (d.v.ub - d.v.ua), dv = (y - d.y0) / g.h * (d.v.vb - d.v.va);
          // A finger moves the steps only, so the page can still scroll under it.
          if (e.pointerType !== 'touch') this.yv = [d.v.va + dv, d.v.vb + dv];
          this.setUr(d.v.ua + du, d.v.ub + du);
        } else if (d.moved) this.draw();
        return;
      }
      if (e.pointerType === 'touch') return;
      this.point(x, y);
    }, { signal });
    const up = (e: PointerEvent) => {
      const d = this.drag;
      this.pointers.delete(e.pointerId);
      if (!d || !this.movable()) { this.drag = null; return; }
      if (d.pinch) { if (this.pointers.size < 2) this.drag = null; return; }
      this.drag = null; this.plot.classList.remove('grab');
      const g = this.geo;
      if (d.box && d.moved && Math.abs(d.x - d.x0) > 6 && Math.abs(d.y - d.y0) > 6) {
        const U = (px: number) => d.v.ua + (d.v.ub - d.v.ua) * clamp((px - g.l) / g.w, 0, 1), V = (py: number) => d.v.vb - (d.v.vb - d.v.va) * clamp((py - g.t) / g.h, 0, 1);
        this.yv = [V(Math.max(d.y0, d.y)), V(Math.min(d.y0, d.y))];
        this.setUr(U(Math.min(d.x0, d.x)), U(Math.max(d.x0, d.x)));
      } else if (!d.moved) {
        // A press on a line pins it; a press on nothing lets it go. A finger's press reads the step.
        if (e.pointerType === 'touch') this.point(d.x, d.y);
        else { const near = this.hover?.near ?? null; this.pinned = near && near !== this.pinned ? near : null; this.buildKey(); }
        this.draw();
      } else this.draw();
    };
    c.addEventListener('pointerup', up, { signal });
    c.addEventListener('pointercancel', up, { signal });
    c.addEventListener('pointerenter', () => {
      this.over = true;
      // Ctrl/⌘ with the wheel must reach the chart before the workspace's tab zoom, which listens in the capture phase
      // on its container: a capture listener on window runs before it. Only while the pointer is here, so scrolling
      // elsewhere never waits on this.
      window.addEventListener('wheel', this.onWindowWheel, { capture: true, passive: false });
    }, { signal });
    c.addEventListener('pointerleave', () => {
      this.over = false;
      window.removeEventListener('wheel', this.onWindowWheel, { capture: true });
      if (this.drag) return;
      this.hover = null; this.tip.hidden = true; this.share(null); this.draw();
    }, { signal });
    c.addEventListener('dblclick', () => { if (this.movable()) this.reset(); }, { signal });
    // Two fingers on the screen belong to the chart, not to the page's scroll.
    const two = (e: TouchEvent) => { if (e.touches.length >= 2 && e.cancelable) e.preventDefault(); };
    c.addEventListener('touchstart', two, { passive: false, signal });
    c.addEventListener('touchmove', two, { passive: false, signal });
    // In case the pointer came over the chart without a pointerenter (the page scrolled it under a still pointer).
    c.addEventListener('wheel', (e) => { this.wheel(e); }, { passive: false, signal });
    this.plot.addEventListener('keydown', (e) => {
      if (!this.movable() || e.ctrlKey || e.metaKey || e.altKey) return;
      const { ua, ub, va, vb } = this.view(), su = (ub - ua) * 0.12, sv = (vb - va) * 0.12;
      if (e.key === 'ArrowLeft') this.setUr(ua - su, ub - su); else if (e.key === 'ArrowRight') this.setUr(ua + su, ub + su);
      else if (e.key === 'ArrowUp') { this.yv = [va + sv, vb + sv]; this.draw(); } else if (e.key === 'ArrowDown') { this.yv = [va - sv, vb - sv]; this.draw(); }
      else if (e.key === '+' || e.key === '=') this.zoomBy(0.7); else if (e.key === '-' || e.key === '_') this.zoomBy(1 / 0.7);
      else if (e.key === '0' || e.key === 'Escape') this.reset(); else return;
      e.preventDefault();
    }, { signal });
  }
  private onWindowWheel = (e: WheelEvent) => {
    if (e.target !== this.canvas) return;
    if (this.wheel(e)) e.stopPropagation();
  };
  /** A wheel event over the plot. True when the chart took it (and the page and the workspace must not). */
  private wheel(e: WheelEvent): boolean {
    if (!this.movable() || e.defaultPrevented) return false;
    if (!(e.ctrlKey || e.metaKey)) {
      // Two fingers on a trackpad move the chart. Sideways always does; up and down does once the chart's y axis is zoomed,
      // and otherwise scrolls the page. A swipe that began on the page stays the page's while it lasts.
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1, dx = e.deltaX * unit, dy = e.deltaY * unit;
      const w = this.group.wheel;
      if (w.owner === null) w.owner = Math.abs(dx) > Math.abs(dy) || this.yv ? this : 'page';
      const owner = w.owner;
      if (owner === 'page') return false;
      e.preventDefault();
      owner.swipe(dx, dy);
      return true;
    }
    e.preventDefault();
    const [x, y] = ((r) => [e.clientX - r.left, e.clientY - r.top])(this.canvas.getBoundingClientRect()), g = this.geo;
    const f = Math.exp(clamp(e.deltaY, -240, 240) * (e.ctrlKey && Math.abs(e.deltaY) < 30 ? 0.012 : 0.0018));
    // Over the numbers on the left only the values zoom; over the steps under the plot only the steps.
    const onY = x < g.l, onX = y > g.t + g.h;
    this.zoomAt(x, y, onY ? 1 : f, onX ? 1 : f);
    if (!onY && !onX) this.point(x, y);
    return true;
  }
  private swipe(dx: number, dy: number): void {
    if (!this.movable()) return;
    this.hover = null; this.tip.hidden = true;
    this.panBy(dx, dy);
  }
  /** A short note over the plot, gone after a second and a half. */
  hint(text: string): void {
    this.toast.textContent = text; this.toast.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.classList.remove('on'), 1500);
  }
  private share(x: number | null): void {
    this.group.cursor = x === null ? null : { from: this, x };
    this.group.drawAll(this);
  }
  /** The pointer is at (px, py): the step under it, the line nearest it, and the lines' values there. */
  private point(px: number, py: number): void {
    const m = this.model, chart = this.chart, st = this.st;
    if (!m || !chart || !st) return;
    const g = this.geo, { ua, ub, va, vb } = this.view();
    if (px < g.l || px > g.l + g.w || py < g.t || py > g.t + g.h) { this.hover = null; this.tip.hidden = true; this.share(null); this.draw(); return; }
    const u = ua + (ub - ua) * (px - g.l) / g.w;
    const rows = this.shown().map((l) => ({ l, v: at(l.pts, u) })).filter((r) => Number.isFinite(r.v));
    let near: string | null = null, best = 22;
    for (const r of rows) { const dist = Math.abs(g.t + g.h * (vb - r.v) / (vb - va) - py); if (dist < best) { best = dist; near = r.l.name; } }
    this.hover = { px, py, u, near };
    this.share(m.scale.ix(u));
    const lit = this.pinned ?? near, f = this.t?.factor;
    rows.sort((a, b) => (chart.good === 'up' ? b.v - a.v : a.v - b.v));
    // The lines with a colour, and the one pointed at.
    const tagged = rows.some((r) => r.l.tag !== null);
    const list = tagged ? rows.filter((r) => r.l.base || r.l.name === lit) : rows.filter((r) => r.l.slot >= 0 || r.l.base || r.l.name === lit);
    const clock = chart.clock, x = m.scale.ix(u), unit = clock ? ` ${clock.unit}` : '';
    const nodes: HTMLElement[] = [el('div', 'xc-at', clock ? `${clockDay(x)}, ${clockTime(x)}` : `${this.xName()} ${Math.round(x).toLocaleString('en-US')}`)];
    const row = (swatch: string, name: string, value: string, cls = '', dash = false) => {
      const r = el('div', `xc-row${cls}`), sw = el('i', dash ? 'dash' : null);
      sw.style.setProperty('--c', swatch);
      r.append(sw, el('span', null, name), el('b', null, value));
      nodes.push(r);
    };
    if (tagged && f) f.values.forEach((value, slot) => {
      const vs = rows.filter((r) => r.l.tag === value).map((r) => r.v).sort((a, b) => a - b);
      if (vs.length) row(`var(--xc-s${slot + 1})`, `${f.label(value)} · median of ${vs.length}`, say(st.y, m.scale, median(vs)));
    });
    for (const r of list) row(r.l.slot >= 0 ? `var(--xc-s${r.l.slot + 1})` : 'var(--xc-ink)', r.l.short, `${say(st.y, m.scale, r.v)}${unit}`, r.l.name === lit ? ' near' : '', r.l.base);
    const more = this.extras?.(x) ?? null;
    if (more) {
      nodes.push(el('div', 'xc-at xc-more', more.title));
      for (const extra of more.rows) {
        const r = el('div', 'xc-row'), sw = el('i', 'sq');
        sw.style.setProperty('--c', extra.colour);
        r.append(sw, el('span', null, extra.name), el('b', null, extra.value));
        nodes.push(r);
      }
    }
    this.tip.replaceChildren(...nodes); this.tip.hidden = false;
    const tw = this.tip.offsetWidth, th = this.tip.offsetHeight, W = this.plot.clientWidth, H = this.plot.clientHeight;
    this.tip.style.left = `${px + 16 + tw > W ? Math.max(0, px - 16 - tw) : px + 16}px`;
    this.tip.style.top = `${clamp(py - th / 2, 0, Math.max(0, H - th))}px`;
    this.draw();
  }
}

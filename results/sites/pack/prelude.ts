// The helpers every site's cuts may call (results/sites/<site>/recipes.ts), defined in the captured page before its
// cut runs (results/sites/pack/build.ts). Canvas has its own copy with its course frame (results/sites/canvas/recipes.ts).
//
// Slots: S(name) a value, H(name) HTML, and blocks around elements: each(...), when(...), unless(...), either(...).
// A cut ends with finish(rules) (the whole page) or fragment(element) (a part the fake puts into a page itself).
export const BASE_PRELUDE = String.raw`
window.S = (n) => '\u0001' + n + '\u0002';
window.H = (n) => '\u0003' + n + '\u0002';
window.$ = (s, r) => (r || document).querySelector(s);
window.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
window.mark = (t) => document.createComment('\u0004' + t + '\u0005');
window.el = (x, r) => (typeof x === 'string' ? $(x, r) : x);
/** Sets the text of an element to a slot. */
window.text = (x, n, r) => { const e = el(x, r); if (e) e.textContent = S(n); return e; };
window.attr = (x, a, n, r) => { const e = el(x, r); if (e) e.setAttribute(a, S(n)); return e; };
window.html = (x, n, r) => { const e = el(x, r); if (e) e.innerHTML = H(n); return e; };
window.drop = (s, r) => $$(s, r).forEach((e) => e.remove());
/** Wraps nodes (one, or a run of siblings first..last) in a block. */
window.wrap = (first, open, close, last) => { first.before(mark(open)); (last || first).after(mark(close)); };
window.when = (x, n, r, last) => { const e = el(x, r); if (e) wrap(e, '#if ' + n, '/if', last); return e; };
window.unless = (x, n, r, last) => { const e = el(x, r); if (e) wrap(e, '#unless ' + n, '/unless', last); return e; };
/** a when n, else b (b is moved right after a). */
window.either = (a, b, n) => { a.after(b); const start = mark('#if ' + n), end = mark('/if'); a.before(start); a.after(mark('else')); b.after(end); return [start, end]; };
/** Keeps the first of the items, drops the others, and repeats it once per item of the list n. */
window.each = (items, n) => { const [first, ...rest] = items.filter(Boolean); if (!first) return null; rest.forEach((e) => e.remove()); wrap(first, '#each ' + n, '/each'); return first; };
/** Replaces the text of every text node under e matching re by a slot. */
window.textSlot = (e, re, n) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) if (re.test(t.data)) t.data = t.data.replace(re, S(n)); };
/** Every attribute value and text under root that contains the text real: that text replaced by the slot. */
window.swap = (root, real, n) => {
  if (!real) return;
  for (const e of [root, ...$$('*', root)]) for (const a of Array.from(e.attributes)) if (a.value.includes(real)) e.setAttribute(a.name, a.value.split(real).join(S(n)));
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) if (t.data.includes(real)) t.data = t.data.split(real).join(S(n));
};
/** The text of an element with its leading/trailing space kept, the words a slot. */
window.words = (e, n) => { if (!e) return; const t = e.textContent; e.textContent = t.replace(/\S[\s\S]*\S|\S/, S(n)); };
/** Makes a node from HTML. */
window.node = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
/** Stray template marks in the page's own text never reach the template. */
window.scrub = () => { const w = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) if (t.data.includes('{{')) t.data = t.data.replace(/\{\{/g, '{​{'); };
/** The build's swaps (his user id...) applied to the HTML: numbers only where no digit touches them. */
window.applySwaps = (h) => { for (const [real, n] of window.SWAPS || []) h = /^\d+$/.test(real) ? h.replace(new RegExp('(^|[^0-9])' + real + '(?![0-9])', 'g'), (m, p) => p + S(n)) : h.split(real).join(S(n)); return h; };
window.marks = (h) => h.replace(/\u0004([^\u0005]*)\u0005/g, '{{$1}}').replace(/\u0001([^\u0002]*)\u0002/g, '{{$1}}').replace(/\u0003([^\u0002]*)\u0002/g, '{{{$1}}}');
/** An element as a template part of its own (filled and put into a page by the fake). */
window.fragment = (e) => marks(applySwaps(e.outerHTML));
/** The template: the DOM as HTML, its slots and blocks written out. */
window.finish = (rules) => {
  if (rules) { const st = document.createElement('style'); st.setAttribute('data-results', 'cssom'); st.textContent = rules; document.head.append(st); }
  return marks(applySwaps('<!DOCTYPE html>\n' + document.documentElement.outerHTML));
};
`;

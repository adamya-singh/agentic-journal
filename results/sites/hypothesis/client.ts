// The pages of the fake Hypothesis (./index.ts) and the scripts that make them behave as the real ones do, written here
// (none of Hypothesis's code): the LMS launch page that frames the reading and answers the sidebar's config request,
// the PDF viewer on lms-via.hypothes.is with the client's host side (text layer, highlights, the floating toolbar, the
// sidebar's frame and edge toolbar), and the sidebar app on hypothes.is (cards, tabs, threads, the editor, the API).
// Their markup copies the real one's names: element names, data-testid, aria labels, titles and texts as seen.

import { RENDER_JS } from '../pack/render-js';
import { ADDER_SKIN_CSS, SHELL_SKIN_CSS, SIDEBAR_SKIN_CSS, VIA_SKIN_CSS, fill, sidebarSkin, viaSkin } from './skin';

const safe = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');


/** The LMS app's launch page: its config, the via frame, /api/sync and via_url, and the sidebar's config answer. */
export const LMS_PAGE = (config: object) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hypothesis</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;height:100%;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:14px}
#app{height:100%;display:flex;flex-direction:column}iframe.grow{border:0;width:100%;flex-grow:1;display:block}
.modal-bg{position:fixed;inset:0;background:#808080;display:flex;align-items:center;justify-content:center}
.modal{background:#fff;border:2px solid #4b1fbf;border-radius:4px;width:576px}.modal h2{color:#d00032;font-size:18px;margin:0;padding:12px;border-bottom:1px solid #ddd;font-weight:500}
.modal .body{padding:12px}.modal .actions{display:flex;justify-content:flex-end;padding:0 12px 12px}.modal button{background:#595959;color:#fff;border:0;border-radius:3px;padding:8px}</style></head>
<body><div id="app"><iframe allow="autoplay; clipboard-write *; fullscreen" class="w-full grow border" title="Course content with Hypothesis annotation viewer"></iframe></div>
<script type="application/json" class="js-config">${safe(config)}</script>
<script>
(function () {
  var cfg = JSON.parse(document.querySelector('.js-config').textContent);
  try { history.replaceState(null, '', '/app/basic-lti-launch'); } catch (e) {}
  function call(path, method, body) {
    return fetch(path, { method: method || 'GET', headers: { Authorization: cfg.authToken, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (!r.ok) throw new Error('Failed to fetch.'); return r.json(); });
  }
  function fail(message) {
    document.getElementById('app').innerHTML = '<div class="modal-bg"><div class="modal" role="dialog" aria-labelledby="err-title"><h2 id="err-title">Something went wrong</h2>' +
      '<div class="body"><p>' + message + '</p><p>There was a problem fetching this Hypothesis assignment.</p></div><div class="actions"><button type="button" onclick="location.reload()">Try again</button></div></div></div>';
  }
  call(cfg.syncApi, 'POST', { resource_link_id: cfg.resourceLinkId, course_id: cfg.course, assignment_id: cfg.assignment })
    .then(function () { return call(cfg.viaUrlApi); })
    .then(function (r) { document.querySelector('#app iframe').src = r.via_url; })
    .catch(function (e) { fail(e.message); });
  window.addEventListener('message', function (e) {
    var m = e.data;
    if (m && m.jsonrpc === '2.0' && m.method === 'requestConfig' && e.source) e.source.postMessage({ jsonrpc: '2.0', id: m.id, result: cfg.hypothesisClient }, e.origin);
  });
})();
</script></body></html>`;

export interface ViaData {
  title: string;
  fingerprint: string;
  uri: string;
  sidebar: string;
  pages: { label: string; lines: string[]; picture: string[] | null }[];
}

const VIA_STYLE = `
html,body{margin:0;height:100%;overflow:hidden;font-family:sans-serif;background:#d4d4d7}
#outerContainer{position:absolute;inset:0;right:428px}
#outerContainer.sidebar-closed{right:0}
#toolbarContainer{height:32px;background:#f9f9fa;border-bottom:1px solid #b8b8b8;box-shadow:0 1px 0 rgba(0,0,0,.08)}
#toolbarViewer{display:flex;align-items:center;height:32px;padding:0 4px;font-size:12px;color:#181818}
#toolbarViewerLeft,#toolbarViewerRight,#toolbarViewerMiddle{display:flex;align-items:center;gap:2px}
#toolbarViewerMiddle{margin:0 auto}
.toolbarButton{border:0;background:none;min-width:28px;height:28px;border-radius:2px;cursor:pointer;font-size:14px;color:#181818}
.toolbarButton:hover{background:#ddd}
.toolbarField{width:40px;height:22px;border:1px solid #bbb;border-radius:2px;text-align:right;padding:0 4px;margin:0 4px}
.toolbarLabel{padding:0 4px}
#scaleSelect{height:24px;border:1px solid #bbb;border-radius:2px;background:#e8e8ea}
#viewerContainer{position:absolute;top:33px;bottom:0;left:0;right:0;overflow:auto;outline:none}
.pdfViewer{padding:8px 0 40px}
.pdfViewer .page{position:relative;margin:1px auto 10px;background:#fff;border:9px solid transparent;background-clip:content-box;box-shadow:0 0 0 1px #c8c8c8;box-sizing:content-box}
.canvasWrapper{position:absolute;inset:0;overflow:hidden}
.canvasWrapper canvas{display:block}
.textLayer{position:absolute;inset:0;line-height:1;font-family:Georgia,"Times New Roman",serif;color:#1d1d1d}
.textLayer span{position:absolute;white-space:pre;font-size:16px;cursor:text}
.textLayer ::selection{background:rgba(0,90,200,.3)}
.textLayer .endOfContent{display:none}
hypothesis-highlight{background:rgba(255,255,60,.4);cursor:pointer}
hypothesis-highlight hypothesis-highlight{background:rgba(206,206,60,.4)}
body:not(.hypothesis-highlights-always-on) hypothesis-highlight{background:transparent}
hypothesis-highlight.is-focused{background:rgba(156,230,255,.6)}
`;

const SIDEBAR_SHELL_STYLE = `
:host{all:initial}
.sidebar-container{position:fixed;top:0;bottom:0;right:0;width:428px;z-index:2147483647;display:flex;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif}
.sidebar-container.collapsed{right:-405px}
.edge{width:23px;background:#f2f2f2;display:flex;flex-direction:column;align-items:flex-end;padding-top:0;border-left:1px solid #dbdbdb}
.edge button{width:30px;height:30px;margin:6px -6px 0 0;border:1px solid #dbdbdb;border-radius:3px;background:#fff;color:#737373;cursor:pointer;font-size:13px;box-shadow:0 1px 1px rgba(0,0,0,.1)}
.edge button.toggle{height:40px;margin-top:0;border-radius:0 0 0 3px;border-top:0;border-right:0;box-shadow:none}
.edge button[aria-pressed="true"]{color:#202020}
.sidebar-frame{border:0;flex:1;height:100%;background:#ececec}
`;

const ADDER_STYLE = `
:host{all:initial}
.adder{position:fixed;z-index:2147483647;display:flex;background:#fff;border:1px solid #dbdbdb;border-radius:4px;box-shadow:0 2px 6px rgba(0,0,0,.25);font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:12px;color:#595959;user-select:none}
.adder[hidden]{display:none}
.adder button{border:0;background:none;cursor:pointer;color:#595959;padding:10px 8px;display:flex;flex-direction:column;align-items:center;gap:4px;font-size:12px}
.adder button:hover{color:#202020}
.adder .divider{border-right:1px solid #dbdbdb;margin:6px}
.adder .count{background:#595959;color:#fff;border-radius:2px;padding:1px 4px;font-weight:bold}
.adder .icon{font-size:14px;line-height:1}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
`;

/** The reading in the PDF viewer, with the Hypothesis client's host side; in the real viewer's clothes with the pack. */
export function VIA_PAGE(data: ViaData): string {
  const skin = viaSkin();
  if (!skin) return VIA_PLAIN(data);
  return fill(skin.page, {
    title: data.title, numPages: String(data.pages.length),
    hosts: `<hypothesis-sidebar></hypothesis-sidebar><hypothesis-adder></hypothesis-adder><style>${VIA_SKIN_CSS}</style>`
      + `<script>window.RESULTS_SKIN=${safe({ sidebar: skin.sidebar, adder: skin.adder })}</script>${VIA_SCRIPT(data)}`,
  });
}

const VIA_PLAIN = (data: ViaData) => `<!doctype html><html dir="ltr" lang="en"><head><meta charset="utf-8"><title>PDF.js viewer</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><style>${VIA_STYLE}</style></head>
<body tabindex="1" class="hypothesis-highlights-always-on">
<div id="outerContainer"><div id="mainContainer">
<div class="toolbar"><div id="toolbarContainer"><div id="toolbarViewer">
<div id="toolbarViewerLeft"><button id="sidebarToggle" class="toolbarButton" title="Toggle Sidebar" aria-expanded="false" aria-controls="sidebarContainer">&#9776;</button>
<button id="viewFind" class="toolbarButton" title="Find in Document" aria-expanded="false" aria-controls="findbar">&#128269;</button>
<button class="toolbarButton pageUp" title="Previous Page" id="previous">&#8593;</button><button class="toolbarButton pageDown" title="Next Page" id="next">&#8595;</button>
<input type="number" id="pageNumber" class="toolbarField pageNumber" title="Page" value="1" size="4" min="1" max="${data.pages.length}" autocomplete="off"><span id="numPages" class="toolbarLabel">of ${data.pages.length}</span></div>
<div id="toolbarViewerMiddle"><button id="zoomOut" class="toolbarButton zoomOut" title="Zoom Out">&minus;</button><button id="zoomIn" class="toolbarButton zoomIn" title="Zoom In">+</button>
<select id="scaleSelect" title="Zoom"><option value="auto" selected>Automatic Zoom</option><option value="page-actual">Actual Size</option><option value="page-fit">Page Fit</option><option value="page-width">Page Width</option></select></div>
<div id="toolbarViewerRight"><button id="presentationMode" class="toolbarButton presentationMode" title="Switch to Presentation Mode">&#9654;</button><button id="openFile" class="toolbarButton openFile" title="Open File">&#128194;</button>
<button id="print" class="toolbarButton print" title="Print">&#128424;</button><button id="download" class="toolbarButton download" title="Download">&#11015;</button><button id="secondaryToolbarToggle" class="toolbarButton" title="Tools" aria-expanded="false">&#187;</button></div>
</div></div></div>
<div id="viewerContainer" tabindex="0"><div id="viewer" class="pdfViewer has-transparent-text-layer"></div></div>
</div></div>
<hypothesis-sidebar></hypothesis-sidebar><hypothesis-adder></hypothesis-adder>
${VIA_SCRIPT(data)}</body></html>`;

const SHOW_PART = '<span class="show-part" hidden style="display:flex"><span class="divider"></span><button type="button" data-component="Button" aria-label="Show (s)" title="Show (s)"><span class="count">0</span><span data-testid="adder-button-label">Show</span></button></span>';

const VIA_SCRIPT = (data: ViaData) => `<script type="application/json" id="reading">${safe(data)}</script>
<script>
(function () {
${RENDER_JS}
  var data = JSON.parse(document.getElementById('reading').textContent);
  var viewer = document.getElementById('viewer');
  var container = document.getElementById('viewerContainer');
  var LINE = 22, TOP = 70, LEFT = 86, WIDTH = 762;
  // Each page's lines (no blank ones) and where each line starts in the page's text (lines joined by one space).
  var pages = data.pages.map(function (p, i) {
    var lines = [], starts = [], at = 0, rows = [], row = 0;
    p.lines.forEach(function (l) { if (l === '') { row += 1; return; } lines.push(l); starts.push(at); rows.push(row); at += l.length + 1; row += 1; });
    return { index: i, label: p.label, lines: lines, starts: starts, rows: rows, text: lines.join(' '), picture: p.picture, rowsTotal: Math.max(row, (p.picture || []).length), rendered: false, el: null };
  });
  var docOffsets = []; var acc = 0; pages.forEach(function (p) { docOffsets.push(acc); acc += p.text.length + 1; });
  var anchors = {}; // id -> { page, start, end }
  var focused = null;

  pages.forEach(function (p) {
    var el = document.createElement('div');
    el.className = 'page'; el.setAttribute('data-page-number', String(p.index + 1)); el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Page ' + (p.index + 1));
    el.setAttribute('data-loaded', 'true');
    var h = Math.max(1000, TOP + p.rowsTotal * LINE + 90);
    el.style.width = WIDTH + 'px'; el.style.height = h + 'px';
    var wrap = document.createElement('div'); wrap.className = 'canvasWrapper';
    var canvas = document.createElement('canvas'); canvas.width = WIDTH; canvas.height = h; canvas.style.width = WIDTH + 'px'; canvas.style.height = h + 'px';
    wrap.appendChild(canvas);
    var layer = document.createElement('div'); layer.className = 'textLayer';
    el.appendChild(wrap); el.appendChild(layer);
    var foot = document.createElement('div'); foot.setAttribute('aria-hidden', 'true');
    foot.style.cssText = 'position:absolute;bottom:30px;left:0;right:0;text-align:center;font:12px Georgia,serif;color:#555';
    foot.textContent = p.label; el.appendChild(foot);
    viewer.appendChild(el); p.el = el; p.layer = layer;
    if (p.picture) {
      var ctx = canvas.getContext('2d'); ctx.fillStyle = '#f4f1e8'; ctx.fillRect(0, 0, WIDTH, h);
      ctx.fillStyle = '#2a2a2a'; ctx.font = '16px Georgia, serif';
      p.picture.forEach(function (line, n) { ctx.fillText(line, LEFT, TOP + 16 + n * LINE); });
    }
  });

  function coverage(p) {
    var marks = [];
    Object.keys(anchors).forEach(function (id) { var a = anchors[id]; if (a.page === p.index) marks.push({ id: id, s: a.start, e: a.end }); });
    return marks;
  }
  function renderLayer(p) {
    var marks = coverage(p);
    var html = '';
    p.lines.forEach(function (line, i) {
      var s = p.starts[i], e = s + line.length, cuts = [0, line.length];
      marks.forEach(function (m) { if (m.s < e && m.e > s) { cuts.push(Math.max(0, m.s - s)); cuts.push(Math.min(line.length, m.e - s)); } });
      cuts = cuts.filter(function (c, k, all) { return all.indexOf(c) === k; }).sort(function (a, b) { return a - b; });
      var inner = '';
      for (var k = 0; k + 1 < cuts.length; k++) {
        var a = cuts[k], b = cuts[k + 1]; if (a === b) continue;
        var piece = esc(line.slice(a, b));
        var on = marks.filter(function (m) { return m.s < s + b && m.e > s + a; });
        if (!on.length) inner += piece;
        else {
          var open = '', close = '';
          on.forEach(function (m) { open += '<hypothesis-highlight class="hypothesis-highlight" data-annotation="' + m.id + '"' + (focused === m.id ? ' data-focused="true"' : '') + '>'; close += '</hypothesis-highlight>'; });
          inner += open + piece + close;
        }
      }
      html += '<span role="presentation" dir="ltr" style="left:' + LEFT + 'px;top:' + (TOP + p.rows[i] * LINE) + 'px">' + inner + '</span><br role="presentation">';
    });
    p.layer.innerHTML = html + '<div class="endOfContent"></div>';
    p.rendered = true;
  }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function selectionPage() {
    var sel = getSelection(); if (!sel || !sel.rangeCount) return -1;
    var n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    var pg = n && n.closest && n.closest('.page'); return pg ? Number(pg.getAttribute('data-page-number')) - 1 : -1;
  }
  // As the real viewer does, only the pages near the view keep a text layer.
  function updateLayers() {
    var top = container.scrollTop, bottom = top + container.clientHeight, keep = selectionPage(), current = 0;
    pages.forEach(function (p) {
      var y = p.el.offsetTop, h = p.el.offsetHeight;
      var near = y + h > top - h * 0.6 && y < bottom + h * 0.6;
      if (y <= top + container.clientHeight / 3) current = p.index;
      if (near && !p.rendered) renderLayer(p);
      if (!near && p.rendered && p.index !== keep) { p.layer.innerHTML = ''; p.rendered = false; }
    });
    var input = document.getElementById('pageNumber'); if (document.activeElement !== input) input.value = String(current + 1);
    app._page = current + 1;
  }
  var ticking = false;
  container.addEventListener('scroll', function () { if (ticking) return; ticking = true; requestAnimationFrame(function () { ticking = false; updateLayers(); }); });
  function scrollToPage(n) { var p = pages[n - 1]; if (!p) return; container.scrollTop = p.el.offsetTop - 8; updateLayers(); }
  document.getElementById('previous').onclick = function () { scrollToPage(Math.max(1, app._page - 1)); };
  document.getElementById('next').onclick = function () { scrollToPage(Math.min(pages.length, app._page + 1)); };
  document.getElementById('pageNumber').onchange = function (e) { scrollToPage(Number(e.target.value) || 1); };

  var app = {
    initialized: true, _page: 1, url: data.uri,
    get pagesCount() { return pages.length; },
    get page() { return this._page; }, set page(n) { scrollToPage(n); },
    pdfDocument: {
      numPages: pages.length, fingerprints: [data.fingerprint, null], fingerprint: data.fingerprint,
      getPage: function (n) {
        var p = pages[n - 1]; if (!p) return Promise.reject(new Error('Invalid page request.'));
        return Promise.resolve({ pageNumber: n, getTextContent: function () { return Promise.resolve({ items: p.lines.map(function (l) { return { str: l, hasEOL: true }; }), styles: {} }); } });
      },
      getMetadata: function () { return Promise.resolve({ info: { Title: data.title }, metadata: null, contentDispositionFilename: null }); },
    },
    pdfViewer: {
      get pagesCount() { return pages.length; },
      get currentPageNumber() { return app._page; }, set currentPageNumber(n) { scrollToPage(n); },
      scrollPageIntoView: function (o) { scrollToPage(o && o.pageNumber || 1); },
      getPageView: function (i) { var p = pages[i]; return p ? { div: p.el, textLayer: p.rendered ? { div: p.layer } : null, id: i + 1 } : null; },
    },
  };
  window.PDFViewerApplication = app;
  updateLayers();

  // ---------------------------------------------------------------- the selection, in the page's text
  function lineIndexOf(span) { var all = span.parentElement.querySelectorAll(':scope > span'); return Array.prototype.indexOf.call(all, span); }
  function offsetIn(p, node, offset) {
    var layer = p.layer;
    if (node === layer) {
      var child = layer.childNodes[offset];
      while (child && !(child.nodeType === 1 && child.tagName === 'SPAN')) child = child.nextSibling;
      if (!child) return p.text.length;
      return p.starts[lineIndexOf(child)];
    }
    var el = node.nodeType === 1 ? node : node.parentElement;
    var span = el.closest('.textLayer > span');
    if (!span) return null;
    var i = lineIndexOf(span), count = 0;
    var walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
    if (node.nodeType === 1) {
      var stop = node.childNodes[offset] || null, t;
      while ((t = walker.nextNode())) { if (stop && (stop === t || stop.contains(t))) break; if (!node.contains(t)) continue; count += t.length; }
      var before = 0, w2 = document.createTreeWalker(span, NodeFilter.SHOW_TEXT), t2;
      while ((t2 = w2.nextNode())) { if (node.contains(t2)) break; before += t2.length; }
      return p.starts[i] + before + count;
    }
    var t3; while ((t3 = walker.nextNode())) { if (t3 === node) break; count += t3.length; }
    return p.starts[i] + count + offset;
  }
  function currentTarget() {
    var sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    var r = sel.getRangeAt(0);
    var a = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    var b = r.endContainer.nodeType === 1 ? r.endContainer : r.endContainer.parentElement;
    var pa = a && a.closest('.page'), pb = b && b.closest('.page');
    if (!pa || pa !== pb) return null;
    var p = pages[Number(pa.getAttribute('data-page-number')) - 1];
    if (!p.rendered || !p.lines.length) return null;
    var s = offsetIn(p, r.startContainer, r.startOffset), e = offsetIn(p, r.endContainer, r.endOffset);
    if (s === null || e === null) return null;
    while (s < e && /\\s/.test(p.text[s])) s++;
    while (e > s && /\\s/.test(p.text[e - 1])) e--;
    if (e <= s) return null;
    var exact = p.text.slice(s, e).replace(/\\s+/g, ' ');
    return { page: p.index, start: s, end: e, rect: r.getBoundingClientRect(), selector: [
      { type: 'TextPositionSelector', start: docOffsets[p.index] + s, end: docOffsets[p.index] + e },
      { type: 'TextQuoteSelector', exact: exact, prefix: p.text.slice(Math.max(0, s - 32), s), suffix: p.text.slice(e, e + 32) },
      { type: 'PageSelector', index: p.index, label: p.label },
    ] };
  }

  // ---------------------------------------------------------------- the sidebar's frame and edge toolbar
  var sidebarEl = document.querySelector('hypothesis-sidebar');
  var shell = sidebarEl.attachShadow({ mode: 'open' });
  shell.innerHTML = T ? renderT(T.sidebar, { src: data.sidebar }) + '<style>${SHELL_SKIN_CSS}</style>' : '<style>${SIDEBAR_SHELL_STYLE.replace(/\n/g, '')}</style><div class="sidebar-container" id="sidebar-container"><div class="edge" data-testid="sidebar-edge"><div data-testid="toolbar-container">' +
    '<button type="button" class="toggle" aria-label="Annotation sidebar" aria-expanded="true" aria-controls="sidebar-container" title="Annotation sidebar">&#8250;</button>' +
    '<button type="button" aria-label="Show highlights" aria-pressed="true" title="Show highlights">&#9673;</button>' +
    '<button type="button" aria-label="New page note" data-testid="text-annotation" title="New page note">&#9998;</button>' +
    '<div class="sr-only" role="status" data-testid="toolbar-status" style="position:absolute;width:1px;height:1px;overflow:hidden">Highlights visible</div></div></div>' +
    '<iframe src="' + data.sidebar.replace(/"/g, '&quot;') + '" title="Hypothesis annotation viewer" class="sidebar-frame" allow="fullscreen; clipboard-write"></iframe></div>';
  var frame = shell.querySelector('iframe');
  var outer = document.getElementById('outerContainer');
  var toggle = shell.querySelector('[aria-label="Annotation sidebar"]');
  function setOpen(open) {
    var box = shell.getElementById('sidebar-container');
    box.classList.toggle(T ? 'sidebar-collapsed' : 'collapsed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    if (T) { box.style.marginLeft = open ? '-428px' : ''; document.body.style.width = open ? 'calc(100% - 461px)' : 'calc(100% - 33px)'; }
    else outer.classList.toggle('sidebar-closed', !open);
  }
  if (T) setOpen(true);
  toggle.onclick = function () { setOpen(this.getAttribute('aria-expanded') !== 'true'); };
  shell.querySelector('[aria-label="Show highlights"]').onclick = function () {
    var on = this.getAttribute('aria-pressed') !== 'true'; this.setAttribute('aria-pressed', String(on));
    this.setAttribute('aria-label', on ? 'Show highlights' : 'Show highlights'); document.body.classList.toggle('hypothesis-highlights-always-on', on);
    shell.querySelector('[data-testid="toolbar-status"]').textContent = on ? 'Highlights visible' : 'Highlights hidden';
  };
  shell.querySelector('[data-testid="text-annotation"]').onclick = function () { setOpen(true); send({ hyp: 'createAnnotation', pageNote: true, target: [{ source: data.uri }] }); };
  function send(m) { frame.contentWindow && frame.contentWindow.postMessage(m, 'https://hypothes.is'); }
  window.addEventListener('message', function (e) {
    if (e.origin !== 'https://hypothes.is' || !e.data || !e.data.hyp) return;
    var m = e.data;
    if (m.hyp === 'hello') send({ hyp: 'documentInfo', uri: data.uri, title: data.title, fingerprint: data.fingerprint });
    if (m.hyp === 'anchor') {
      var orphans = [];
      (m.annotations || []).forEach(function (a) {
        var found = locate(a.exact, a.page);
        if (found) anchors[a.id] = found; else orphans.push(a.id);
      });
      redraw();
      send({ hyp: 'anchored', orphans: orphans, pages: Object.keys(anchors).reduce(function (o, id) { o[id] = anchors[id].page; return o; }, {}) });
    }
    if (m.hyp === 'unanchor') { delete anchors[m.id]; redraw(); }
    if (m.hyp === 'scrollTo' && anchors[m.id]) { focused = m.id; var p = pages[anchors[m.id].page]; container.scrollTop = p.el.offsetTop + TOP - 60; updateLayers(); redraw(); }
    if (m.hyp === 'openSidebar') setOpen(true);
  });
  function locate(exact, page) {
    if (!exact) return null;
    var want = exact.replace(/\\s+/g, ' ').trim();
    var order = pages.map(function (p) { return p.index; });
    if (typeof page === 'number') order = [page].concat(order.filter(function (i) { return i !== page; }));
    for (var k = 0; k < order.length; k++) {
      var p = pages[order[k]]; var at = p.text.indexOf(want);
      if (at >= 0) return { page: p.index, start: at, end: at + want.length };
    }
    return null;
  }
  function redraw() { pages.forEach(function (p) { if (p.rendered && p.index !== selectionPage()) renderLayer(p); }); }

  // ---------------------------------------------------------------- the floating toolbar
  var adderEl = document.querySelector('hypothesis-adder');
  var adder = adderEl.attachShadow({ mode: 'open' });
  adder.innerHTML = T ? renderT(T.adder, { showPart: ${JSON.stringify(SHOW_PART)} }) + '<style>${ADDER_SKIN_CSS}</style>' : '<style>${ADDER_STYLE.replace(/\n/g, '')}</style><div class="adder" data-component="AdderToolbar" dir="ltr" hidden><div class="group" style="display:flex">' +
    '<button type="button" data-component="Button" aria-label="Annotate (a)" title="Annotate (a)"><span class="icon">&#10077;</span><span data-testid="adder-button-label">Annotate</span></button>' +
    '<button type="button" data-component="Button" aria-label="Highlight (h)" title="Highlight (h)"><span class="icon">&#9646;</span><span data-testid="adder-button-label">Highlight</span></button>' +
    '<span class="show-part" hidden style="display:flex"><span class="divider"></span><button type="button" data-component="Button" aria-label="Show (s)" title="Show (s)"><span class="count">0</span><span data-testid="adder-button-label">Show</span></button></span>' +
    '</div><div class="sr-only"><span aria-live="polite" aria-atomic="true" role="status" data-testid="annotation-count-announce"></span></div></div>';
  var box = adder.querySelector('.adder');
  // As the real toolbar does, pressing it keeps the selection.
  box.addEventListener('mousedown', function (e) { e.preventDefault(); });
  var pending = null;
  function overlapping(t) { return Object.keys(anchors).filter(function (id) { var a = anchors[id]; return a.page === t.page && a.start < t.end && a.end > t.start; }); }
  function showAdder() {
    var t = currentTarget(); pending = t;
    if (!t) { box.hidden = true; return; }
    var over = overlapping(t);
    var showPart = adder.querySelector('.show-part'); showPart.hidden = !over.length; showPart.style.display = over.length ? 'flex' : 'none';
    adder.querySelector('.count').textContent = String(over.length);
    adder.querySelector('[data-testid="annotation-count-announce"]').textContent = over.length ? over.length + ' annotations for this selection.' : '';
    box.hidden = false;
    var x = Math.max(4, t.rect.left + t.rect.width / 2 - 70), y = t.rect.top - 62;
    if (y < 4) y = t.rect.bottom + 8;
    box.style.left = x + 'px'; box.style.top = y + 'px';
  }
  var timer = null;
  document.addEventListener('selectionchange', function () { clearTimeout(timer); timer = setTimeout(showAdder, 100); });
  document.addEventListener('mouseup', function () { clearTimeout(timer); timer = setTimeout(showAdder, 10); });
  function create(highlight) {
    var t = pending || currentTarget(); if (!t) return;
    setOpen(true);
    send({ hyp: 'createAnnotation', highlight: !!highlight, page: t.page, target: [{ source: data.uri, selector: t.selector }] });
    getSelection().removeAllRanges(); box.hidden = true; pending = null;
  }
  adder.querySelector('[aria-label="Annotate (a)"]').onclick = function () { create(false); };
  adder.querySelector('[aria-label="Highlight (h)"]').onclick = function () { create(true); };
  adder.querySelector('[aria-label="Show (s)"]').onclick = function () { var t = pending || currentTarget(); if (t) { setOpen(true); send({ hyp: 'show', ids: overlapping(t) }); } };
  document.addEventListener('keydown', function (e) {
    if (box.hidden || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
    if (e.key === 'a') { e.preventDefault(); create(false); }
    if (e.key === 'h') { e.preventDefault(); create(true); }
    if (e.key === 'Escape') box.hidden = true;
  });
  document.addEventListener('click', function (e) {
    var h = e.target && e.target.closest && e.target.closest('hypothesis-highlight');
    if (h && getSelection().isCollapsed) { setOpen(true); send({ hyp: 'show', ids: [h.getAttribute('data-annotation')] }); }
  });
})();
</script>`;

const SIDEBAR_STYLE = `
*{box-sizing:border-box}
html,body{margin:0;background:#ececec;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:13px;color:#202020}
.top-bar{position:sticky;top:0;z-index:5;height:40px;background:#fff;border-bottom:1px solid #dbdbdb;display:flex;align-items:center;padding:0 9px;gap:6px}
.top-bar-content{display:flex;align-items:center;gap:4px;font-weight:bold;font-size:14px;flex:1;min-width:0;white-space:nowrap;overflow:hidden}
.logo{display:inline-block;width:16px;height:16px;background:#202020;color:#fff;font:bold 11px/16px sans-serif;text-align:center;border-radius:2px}
.top-bar button{border:0;background:none;cursor:pointer;color:#595959;font-size:15px;padding:4px;border-radius:3px}
.top-bar button:hover{color:#202020}
.menu{position:absolute;right:6px;top:38px;background:#fff;border:1px solid #dbdbdb;box-shadow:0 1px 4px rgba(0,0,0,.2);border-radius:3px;z-index:20;min-width:150px}
.menu [role=menuitem],.menu [role=menuitemradio]{display:block;width:100%;text-align:left;border:0;background:#fff;padding:10px 12px;font-size:14px;color:#202020;cursor:pointer}
.menu [role=menuitem][aria-disabled=true]{color:#737373;cursor:default}
.menu [role=menuitem]:hover:not([aria-disabled=true]),.menu [role=menuitemradio]:hover{background:#f2f2f2}
main{padding:9px 9px 60px 9px}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.tabs{display:flex;gap:20px;padding:8px 6px 10px}
.tabs [role=tab]{border:0;background:none;font-size:14px;color:#595959;cursor:pointer;padding:0}
.tabs [role=tab][aria-selected=true]{color:#202020;font-weight:bold}
.tabs sup{font-size:10px;margin-left:2px}
.search{margin:0 0 10px}.search input{width:100%;padding:6px;border:1px solid #dbdbdb;border-radius:3px}
ul.threads{list-style:none;margin:0;padding:0}
ul.threads > li{margin-bottom:12px}
.card{background:#fff;border:1px solid #dbdbdb;border-radius:4px;padding:12px;box-shadow:0 1px 1px rgba(0,0,0,.1)}
.card:hover{box-shadow:0 1px 4px rgba(0,0,0,.2)}
article{display:flex;flex-direction:column;gap:12px}
article header .row{display:flex;align-items:center}
article h3{margin:0;font-size:13px;font-weight:bold}
article header .when{margin-left:auto;color:#737373;font-size:13px}
article header .page{color:#737373;font-size:13px;margin-top:2px;display:block}
blockquote{margin:0;border-left:3px solid #dbdbdb;padding:0 12px;color:#737373;font-style:italic;font-size:13px;line-height:1.4}
[data-testid=excerpt-container]{position:relative;overflow:hidden}
[data-testid=excerpt-container].collapsed{max-height:60px}
.more{border:0;background:none;color:#bd1c2b;cursor:pointer;font-size:12px;padding:0;align-self:flex-end}
[data-testid=markdown-text] p{margin:0 0 8px;line-height:1.45}
[data-testid=markdown-text] p:last-child{margin-bottom:0}
footer.actions{display:flex;align-items:center}
footer.actions .replies{border:0;background:none;color:#bd1c2b;text-decoration:underline;cursor:pointer;padding:0;font-size:13px}
footer.actions .bar{margin-left:auto;display:flex;gap:6px}
footer.actions .bar button{border:0;background:none;color:#737373;font-size:15px;cursor:pointer;padding:4px}
.children{margin:8px 0 0 10px;border-left:1px dashed #dbdbdb;padding-left:10px;display:flex;flex-direction:column;gap:12px}
.editor-toolbar{display:flex;align-items:center;gap:2px;border:1px solid #dbdbdb;border-bottom:0;border-radius:3px 3px 0 0;padding:4px 6px}
.editor-toolbar button{border:0;background:none;cursor:pointer;color:#595959;font-size:12px;padding:3px 5px}
.editor-toolbar .right{margin-left:auto;display:flex;align-items:center;gap:6px}
textarea{width:100%;min-height:100px;border:1px solid #dbdbdb;border-radius:0 0 3px 3px;padding:6px;font:13px/1.4 "Helvetica Neue",Helvetica,Arial,sans-serif;resize:vertical}
textarea:focus{outline:2px solid #59a7e8}
.tags input{width:100%;padding:8px;border:1px solid #dbdbdb;border-radius:3px;font-size:13px}
.publish{display:flex;gap:8px;align-items:center;position:relative}
.publish .split{display:flex}
.publish [data-testid=publish-control-button]{background:#595959;color:#fff;border:0;border-radius:3px 0 0 3px;padding:10px 12px;font-weight:bold;cursor:pointer;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.publish [data-testid=publish-control-button]:disabled{opacity:.6;cursor:default}
.publish [data-testid=menu-toggle-button]{background:#595959;color:#fff;border:0;border-left:1px solid #737373;border-radius:0 3px 3px 0;padding:0 10px;cursor:pointer}
.publish [data-testid=cancel-button]{background:#f2f2f2;border:0;border-radius:3px;padding:10px 12px;font-weight:bold;color:#595959;cursor:pointer}
.publish .menu{top:auto;bottom:42px;left:0;right:auto}
.toasts{position:fixed;top:48px;left:9px;right:9px;z-index:30;list-style:none;margin:0;padding:0}
.toasts li{background:#fff;border:1px solid #d7373a;border-left:28px solid #d7373a;border-radius:3px;padding:10px;margin-bottom:6px;color:#d7373a;font-weight:bold;box-shadow:0 1px 4px rgba(0,0,0,.2)}
.toasts li.ok{border-color:#00a36d;color:#202020}
.dialog-bg{position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:40}
.dialog{background:#fff;border-radius:4px;padding:16px;width:320px}.dialog h2{margin:0 0 10px;font-size:16px}.dialog .row{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
.dialog button{padding:8px 12px;border-radius:3px;border:0;cursor:pointer}.dialog .danger{background:#d7373a;color:#fff}
.empty{color:#737373;text-align:center;padding:20px}
`;

/** The sidebar app (hypothes.is/app.html); in the real app's clothes with the pack. */
export function SIDEBAR_PAGE(): string {
  const skin = sidebarSkin();
  if (!skin) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hypothesis</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><style>${SIDEBAR_STYLE}</style></head>
<body><div id="root" data-testid="hypothesis-app"></div>
${SIDEBAR_SCRIPT}</body></html>`;
  }
  return fill(skin.page, { app: `<div id="root"></div><style>${SIDEBAR_SKIN_CSS}</style><script>window.RESULTS_SKIN=${safe(skin.parts)}</script>${SIDEBAR_SCRIPT}` });
}

const SIDEBAR_SCRIPT = `<script>
(function () {
${RENDER_JS}
  var hash = /config=([^&]*)/.exec(location.hash); var appCfg = {}; try { appCfg = JSON.parse(decodeURIComponent(hash ? hash[1] : '{}')); } catch (e) {}
  var host = window.parent;
  var S = { token: null, me: null, groups: [], group: null, label: '', anns: [], orphans: {}, pages: {}, tab: 'annotation', expanded: {}, drafts: [], sort: 'location',
    menu: null, toasts: [], heights: {}, version: {}, query: '', searchOpen: false, doc: null, loaded: false, open: {} };
  var root = document.getElementById('root');
  function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function api(path, opts) {
    opts = opts || {}; var headers = opts.headers || {};
    if (S.token) headers.Authorization = 'Bearer ' + S.token;
    if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
    return fetch('https://hypothes.is/api/' + path, { method: opts.method || 'GET', headers: headers, body: opts.body }).then(function (r) {
      if (!r.ok) { var err = new Error('HTTP ' + r.status); err.status = r.status; throw err; }
      return r.json();
    });
  }
  // The config from the LMS page (two frames up), as requestConfigFromFrame says.
  var gotConfig = new Promise(function (resolve) {
    window.addEventListener('message', function (e) { if (e.data && e.data.jsonrpc === '2.0' && e.data.id === 'cfg') resolve(e.data.result); });
    var ask = function () { try { window.parent.parent.postMessage({ jsonrpc: '2.0', method: 'requestConfig', id: 'cfg' }, (appCfg.requestConfigFromFrame || {}).origin || '*'); } catch (e) {} };
    ask(); setTimeout(ask, 800);
  });
  var gotDoc = new Promise(function (resolve) {
    window.addEventListener('message', function (e) { if (e.data && e.data.hyp === 'documentInfo') resolve(e.data); });
    host.postMessage({ hyp: 'hello' }, '*'); setTimeout(function () { host.postMessage({ hyp: 'hello' }, '*'); }, 600);
  });
  window.addEventListener('message', function (e) {
    var m = e.data; if (!m || !m.hyp) return;
    if (m.hyp === 'createAnnotation') newDraft(m);
    if (m.hyp === 'anchored') { (m.orphans || []).forEach(function (id) { S.orphans[id] = true; }); Object.assign(S.pages, m.pages || {}); render(); }
    if (m.hyp === 'show') { S.tab = 'annotation'; S.focus = m.ids; render(); var el = document.querySelector('[data-thread="' + (m.ids || [])[0] + '"]'); if (el) el.scrollIntoView(); }
  });

  function short(name) { return name.length > 25 ? name.slice(0, 25) + '\\u2026' : name; }
  function quoteOf(a) { var sel = ((a.target || [])[0] || {}).selector || []; for (var i = 0; i < sel.length; i++) if (sel[i].type === 'TextQuoteSelector') return sel[i].exact; return null; }
  function pageOf(a) { var sel = ((a.target || [])[0] || {}).selector || []; for (var i = 0; i < sel.length; i++) if (sel[i].type === 'PageSelector') return sel[i]; return null; }
  function posOf(a) { var sel = ((a.target || [])[0] || {}).selector || []; for (var i = 0; i < sel.length; i++) if (sel[i].type === 'TextPositionSelector') return sel[i].start; return 1e12; }
  function isReply(a) { return !!(a.references && a.references.length); }
  function kindOf(a) { if (isReply(a)) return 'reply'; if (!quoteOf(a)) return 'note'; if (S.orphans[a.id]) return 'orphan'; return 'annotation'; }
  function mine(a) { return S.me && a.user === S.me.userid; }
  function children(id) { return S.anns.filter(function (a) { return a.references && a.references[a.references.length - 1] === id; }).sort(function (x, y) { return x.created < y.created ? -1 : 1; }); }
  function descendants(id) { var out = 0; children(id).forEach(function (c) { out += 1 + descendants(c.id); }); return out; }
  function when(iso) { var d = new Date(iso); return { short: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    long: d.toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    label: d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }; }
  function markdown(text) { return String(text || '').split(/\\n{2,}/).map(function (p) { return '<p>' + esc(p).replace(/\\n/g, '<br>') + '</p>'; }).join(''); }

  function threads() {
    var list = S.anns.filter(function (a) { return !isReply(a) && kindOf(a) === S.tab; });
    if (S.query) { var q = S.query.toLowerCase(); list = list.filter(function (a) { return (a.text + ' ' + (quoteOf(a) || '') + ' ' + a.user_info.display_name).toLowerCase().indexOf(q) >= 0; }); }
    if (S.sort === 'location') list.sort(function (x, y) { return posOf(x) - posOf(y) || (x.created < y.created ? -1 : 1); });
    if (S.sort === 'newest') list.sort(function (x, y) { return x.created < y.created ? 1 : -1; });
    if (S.sort === 'oldest') list.sort(function (x, y) { return x.created < y.created ? -1 : 1; });
    var drafts = S.drafts.filter(function (d) { return !d.parent && (d.pageNote ? 'note' : 'annotation') === S.tab; });
    return drafts.map(function (d) { return { draft: d }; }).concat(list.map(function (a) { return { ann: a }; }));
  }

  // ------------------------------------------------------------------ cards
  var MORE = T ? renderT(T.more, { expanded: 'false', label: 'More' }) : '';
  function excerpt(inner, long) {
    return '<div data-testid="excerpt-container" class="' + (long ? 'collapsed' : '') + '"><div data-testid="excerpt-content">' + inner + '</div>' +
      '<div data-testid="excerpt-expand" role="presentation" title="Show the full excerpt"></div></div>' + (long ? '<button type="button" class="more" data-act="more">More</button>' : '');
  }
  function cardHtml(a, depth) {
    var w = when(a.created), q = quoteOf(a), page = pageOf(a), name = a.user_info.display_name;
    var label = (isReply(a) ? 'Reply by ' : 'Annotation by ') + name + ' on ' + w.label;
    var editing = S.drafts.filter(function (d) { return d.edit === a.id; })[0];
    if (T) {
      var nT = depth === 0 ? descendants(a.id) : 0, qLong = !!q && q.length > 160, tLong = !!a.text && a.text.length > 420;
      return renderT(isReply(a) ? T.reply : T.article, {
        label: label, id: a.id, name: name, date: w.short, dateLong: w.long, page: page && !isReply(a) ? 'p. ' + page.label : '',
        quote: q && !isReply(a) ? q : '', quoteClass: qLong ? 'collapsed' : '', quoteMore: qLong ? MORE : '',
        text: !editing && a.text ? markdown(a.text) : '', textClass: tLong ? 'collapsed' : '', textMore: tLong ? MORE : '',
        editor: editing ? editorHtml(editing) : '', footer: !editing, mine: mine(a),
        repliesText: nT ? (S.expanded[a.id] ? 'Hide replies (' : 'Show replies (') + nT + ')' : '',
      });
    }
    var html = '<article aria-label="' + esc(label) + '" data-id="' + a.id + '"><header><div class="row"><div><h3>' + esc(name) + '</h3></div>' +
      '<div class="when"><span data-testid="timestamp-created" title="' + esc(w.long) + '">' + esc(w.short) + '</span></div></div>' +
      (page && !isReply(a) ? '<div data-testid="extended-header-info"><span class="page" data-testid="page-number">p. ' + esc(page.label) + '</span></div>' : '') + '</header>';
    if (q && !isReply(a)) html += excerpt('<div dir="auto" class="StyledText"><blockquote>' + esc(q) + '</blockquote></div>', q.length > 160);
    if (editing) html += editorHtml(editing);
    else if (a.text) html += excerpt('<div dir="auto" class="StyledText"><div data-testid="markdown-text">' + markdown(a.text) + '</div></div>', a.text.length > 420);
    if (!editing) {
      var n = depth === 0 ? descendants(a.id) : 0;
      html += '<footer class="actions">' + (n ? '<button type="button" class="replies" data-act="replies">' + (S.expanded[a.id] ? 'Hide replies (' : 'Show replies (') + n + ')</button>' : '') +
        '<div class="bar" data-testid="annotation-action-bar">' + (mine(a) ? '<button type="button" aria-label="Edit" title="Edit" data-act="edit">&#9998;</button><button type="button" aria-label="Delete" title="Delete" data-act="delete">&#128465;</button>' : '') +
        '<button type="button" aria-label="Reply" title="Reply" data-act="reply">&#8617;</button></div></footer>';
    }
    html += '</article>';
    return html;
  }
  function editorHtml(d) {
    var tools = [['Bold (Ctrl-B)', 'B'], ['Italic (Ctrl-I)', 'I'], ['Quote (Ctrl-Q)', '\\u201d'], ['Insert link (Ctrl-L)', '\\u{1F517}'], ['Insert image (Ctrl-G)', '\\u{1F5BC}'],
      ['Insert math (LaTeX is supported)', '\\u03a3'], ['Numbered list (Ctrl-O)', '1.'], ['Bulleted list (Ctrl-U)', '\\u2022'], ['Mention', '@']];
    var label = d.private ? 'Only Me' : short(S.label);
    if (T) {
      var shareMenu = S.menu === 'share-' + d.key ? '<div class="menu" role="menu"><button type="button" role="menuitemradio" aria-checked="' + !d.private + '" data-act="group">' + esc(S.label) + '</button>' +
        '<button type="button" role="menuitemradio" aria-checked="' + !!d.private + '" data-act="private">Only me</button></div>' : '';
      var off = !(d.text.trim() || d.highlight) || d.saving;
      return renderT(T.editor, { key: d.key, text: d.text, label: label, shareOpen: String(S.menu === 'share-' + d.key), shareMenu: shareMenu, publishClass: 'publish' })
        .replace('data-act="post"', 'data-act="post"' + (off ? ' disabled' : ''));
    }
    return '<div data-testid="annotation-editor"><div class="editor-toolbar" data-testid="markdown-toolbar" role="toolbar" aria-label="Markdown editor toolbar">' +
      tools.map(function (t, i) { return '<button type="button" data-component="IconButton" aria-label="' + t[0] + '" title="' + t[0] + '" tabindex="' + (i ? -1 : 0) + '">' + t[1] + '</button>'; }).join('') +
      '<div class="right"><a href="https://web.hypothes.is/help/formatting-annotations-with-markdown/" target="_blank" title="Formatting help" aria-label="Formatting help" tabindex="-1">?</a>' +
      '<button type="button" tabindex="-1" data-act="preview">Preview</button></div></div>' +
      '<div><textarea aria-label="Enter comment" placeholder="Enter comment" dir="auto" data-draft="' + d.key + '">' + esc(d.text) + '</textarea></div></div>' +
      '<div class="tags"><ul aria-label="Annotation tags"></ul><input data-component="Input" placeholder="Add new tags" autocomplete="off" aria-label="Add tags" role="combobox" type="text" aria-expanded="false"></div>' +
      '<div class="publish"><div class="split"><button type="button" data-component="Button" data-testid="publish-control-button" data-act="post"' + (d.text.trim() || d.highlight ? '' : ' disabled') + (d.saving ? ' disabled' : '') +
      ' aria-label="Post to ' + esc(label) + '" title="Post to ' + esc(label) + '">Post to ' + esc(label) + '</button>' +
      '<div data-testid="menu-container"><button type="button" aria-expanded="' + (S.menu === 'share-' + d.key) + '" aria-haspopup="true" data-testid="menu-toggle-button" data-act="share" aria-label="Change annotation sharing setting" title="Change annotation sharing setting">&#9662;</button></div></div>' +
      (S.menu === 'share-' + d.key ? '<div class="menu" role="menu"><button type="button" role="menuitemradio" aria-checked="' + !d.private + '" data-act="group">' + esc(S.label) + '</button>' +
        '<button type="button" role="menuitemradio" aria-checked="' + !!d.private + '" data-act="private">Only me</button></div>' : '') +
      '<button type="button" data-component="Button" data-testid="cancel-button" data-act="cancel">&#10005; Cancel</button></div>';
  }
  function draftCardHtml(d) {
    var w = when(new Date().toISOString()), name = S.me ? S.me.user_info.display_name : '';
    var kind = d.parent ? 'New reply by ' : d.pageNote ? 'New page note by ' : 'New annotation by ';
    var page = d.pageInfo;
    if (T) {
      return renderT(d.parent ? T.reply : T.article, { label: kind + name + ' on ' + w.label, id: '', name: name, date: '', page: page ? 'p. ' + page.label : '',
        quote: d.quote || '', quoteClass: '', quoteMore: '', text: '', editor: editorHtml(d), footer: false, mine: false, repliesText: '' })
        .replace('<article ', '<article data-draft-card="' + d.key + '" ');
    }
    return '<article aria-label="' + esc(kind + name + ' on ' + w.label) + '" data-draft-card="' + d.key + '"><header><div class="row"><div><h3>' + esc(name) + '</h3></div></div>' +
      (page ? '<div data-testid="extended-header-info"><span class="page" data-testid="page-number">p. ' + esc(page.label) + '</span></div>' : '') + '</header>' +
      (d.quote ? excerpt('<div dir="auto" class="StyledText"><blockquote>' + esc(d.quote) + '</blockquote></div>', d.quote.length > 160) : '') +
      editorHtml(d) + '<footer></footer></article>';
  }
  function threadHtml(item) {
    if (T) {
      if (item.draft) return renderT(T.thread, { article: draftCardHtml(item.draft), children: '' });
      var ta = item.ann, drafts = S.drafts.filter(function (d) { return d.parent === ta.id || (d.parent && S.expanded[ta.id] && isIn(d.parent, ta.id)); });
      var kids = (S.expanded[ta.id] ? childrenHtml(ta.id) : '') + drafts.map(function (d) { return renderT(T.child, { article: draftCardHtml(d), children: '' }); }).join('');
      return renderT(T.thread, { article: cardHtml(ta, 0), children: kids ? renderT(T.children, { items: kids }) : '' });
    }
    if (item.draft) return '<div class="card" data-testid="thread-card">' + draftCardHtml(item.draft) + '</div>';
    var a = item.ann, html = '<div class="card" data-testid="thread-card" data-thread="' + a.id + '"><div data-testid="thread-container">' + cardHtml(a, 0);
    var replyDrafts = S.drafts.filter(function (d) { return d.parent === a.id || (d.parent && S.expanded[a.id] && isIn(d.parent, a.id)); });
    if (S.expanded[a.id] || replyDrafts.length) {
      html += '<div class="children">';
      if (S.expanded[a.id]) html += childrenHtml(a.id);
      replyDrafts.forEach(function (d) { html += draftCardHtml(d); });
      html += '</div>';
    }
    return html + '</div></div>';
  }
  function isIn(id, root) { var a = S.anns.filter(function (x) { return x.id === id; })[0]; return !!a && (a.id === root || (a.references || []).indexOf(root) >= 0); }
  function childrenHtml(id) {
    if (T) return children(id).map(function (c) { var deeper = childrenHtml(c.id); return renderT(T.child, { article: cardHtml(c, 1), children: deeper ? renderT(T.children, { items: deeper }) : '' }); }).join('');
    return children(id).map(function (c) { return '<div data-testid="thread-container">' + cardHtml(c, 1) + childrenHtml(c.id) + '</div>'; }).join('');
  }

  // ------------------------------------------------------------------ the page
  function counts() {
    var c = { annotation: 0, note: 0, orphan: 0 };
    S.anns.forEach(function (a) { if (!isReply(a)) c[kindOf(a)] += 1; });
    return c;
  }
  function topBar() {
    var name = S.me ? S.me.user_info.display_name : '';
    return '<header class="top-bar" data-testid="top-bar"><div class="top-bar-content" data-testid="top-bar-content"><svg class="logo" role="img" aria-label="Hypothesis" viewBox="0 0 16 16" width="16" height="16"><rect width="16" height="16" rx="2" fill="#202020"></rect><text x="3" y="12" font-size="10" font-weight="bold" fill="#fff">h.</text></svg><span>' + esc(short(S.label)) + '</span></div>' +
      '<button type="button" aria-label="Show search panel" title="Show search panel" aria-pressed="' + S.searchOpen + '" data-act="search">&#128269;</button>' +
      '<button type="button" aria-label="Sort by ' + S.sort + '" title="Sort by ' + S.sort + '" aria-expanded="' + (S.menu === 'sort') + '" data-act="sort">&#8645;</button>' +
      '<button type="button" aria-label="Show share panel" title="Show share panel" data-act="noop">&#8682;</button>' +
      '<button type="button" aria-label="Show help panel" title="Show help panel" data-act="noop">?</button>' +
      '<div data-testid="user-menu"><button type="button" aria-label="' + esc(name) + '" title="' + esc(name) + '" aria-expanded="' + (S.menu === 'user') + '" aria-haspopup="true" data-act="user">&#128100;</button></div>' +
      (S.menu === 'user' ? '<div class="menu" role="menu"><div role="menuitem" aria-disabled="true">' + esc(name) + '</div><button type="button" role="menuitem" data-act="noop">Open notebook</button><button type="button" role="menuitem" data-act="noop">Keyboard shortcuts</button></div>' : '') +
      (S.menu === 'sort' ? '<div class="menu" role="menu">' + ['newest', 'oldest', 'location'].map(function (k) { return '<button type="button" role="menuitemradio" aria-checked="' + (S.sort === k) + '" data-act="sortby" data-key="' + k + '">' + k.charAt(0).toUpperCase() + k.slice(1) + '</button>'; }).join('') + '</div>' : '') +
      '</header>';
  }
  function menusHtml() {
    var name = S.me ? S.me.user_info.display_name : '';
    return (S.menu === 'user' ? '<div class="menu" role="menu"><div role="menuitem" aria-disabled="true">' + esc(name) + '</div><button type="button" role="menuitem" data-act="noop">Open notebook</button><button type="button" role="menuitem" data-act="noop">Keyboard shortcuts</button></div>' : '') +
      (S.menu === 'sort' ? '<div class="menu" role="menu">' + ['newest', 'oldest', 'location'].map(function (k) { return '<button type="button" role="menuitemradio" aria-checked="' + (S.sort === k) + '" data-act="sortby" data-key="' + k + '">' + k.charAt(0).toUpperCase() + k.slice(1) + '</button>'; }).join('') + '</div>' : '');
  }
  function emptyHtml() { return S.loaded && !threads().length ? '<div class="empty">There are no ' + (S.tab === 'note' ? 'page notes' : S.tab === 'orphan' ? 'orphans' : 'annotations') + ' in this group.</div>' : ''; }
  function frame() {
    var c = counts();
    var tabs = [['annotation', 'Annotations', 'Annotations'], ['note', 'Page notes', 'Page Notes']];
    if (c.orphan) tabs.push(['orphan', 'Orphans', 'Orphans']);
    if (T) {
      root.innerHTML = renderT(T.shell, {
        shortLabel: short(S.label), name: S.me ? S.me.user_info.display_name : '', searchOpen: String(S.searchOpen), sort: S.sort, sortOpen: String(S.menu === 'sort'),
        userOpen: String(S.menu === 'user'), menus: menusHtml(), status: c.annotation + ' annotations, ' + c.note + ' notes', toastsClass: 'toasts', threadsClass: 'threads',
        tabs: tabs.map(function (t) { return { selected: S.tab === t[0], aria: t[1] + ' (' + c[t[0]] + ' available)', id: t[0] + '-tab', key: t[0], text: t[2], count: String(c[t[0]]) }; }),
        search: S.searchOpen ? '<div class="search"><input type="text" aria-label="Search annotations" placeholder="Search annotations" value="' + esc(S.query) + '" data-act="query"></div>' : '',
        panelId: S.tab + '-panel', empty: emptyHtml(),
      });
      scroller().addEventListener('scroll', onScroll);
      drawToasts(); drawList(true);
      return;
    }
    root.innerHTML = topBar() + '<ul class="toasts" aria-live="polite"></ul><main><h2 class="sr-only">Annotations</h2>' +
      '<div class="sr-only" role="status">' + c.annotation + ' annotations, ' + c.note + ' notes</div>' +
      (S.searchOpen ? '<div class="search"><input type="text" aria-label="Search annotations" placeholder="Search annotations" value="' + esc(S.query) + '" data-act="query"></div>' : '') +
      '<div class="tabs" role="tablist">' + tabs.map(function (t) { var n = c[t[0]]; return '<button type="button" role="tab" aria-selected="' + (S.tab === t[0]) + '" aria-label="' + t[1] + ' (' + n + ' available)" data-act="tab" data-key="' + t[0] + '">' + t[2] + '<sup>' + n + '</sup></button>'; }).join('') + '</div>' +
      '<div role="tabpanel"><div class="top-spacer"></div><ul class="threads"></ul><div class="bottom-spacer"></div>' + (S.loaded && !threads().length ? '<div class="empty">There are no ' + (S.tab === 'note' ? 'page notes' : S.tab === 'orphan' ? 'orphans' : 'annotations') + ' in this group.</div>' : '') + '</div></main>';
    drawToasts(); drawList(true);
  }
  // The thread list scrolls in the app's own scroll root, as the real one's does (the plain page: the window).
  function scroller() { return T ? root.querySelector('.js-thread-list-scroll-root') || root.firstElementChild : null; }
  function getY() { var sc = scroller(); return sc ? sc.scrollTop : window.scrollY; }
  function setY(y) { var sc = scroller(); if (sc) sc.scrollTop = y; else window.scrollTo(0, y); }
  function viewH() { var sc = scroller(); return sc ? sc.clientHeight : window.innerHeight; }
  function contentY(el) { var sc = scroller(); return el.getBoundingClientRect().top + (sc ? sc.scrollTop - sc.getBoundingClientRect().top : window.scrollY); }
  function render() { var y = getY(); frame(); setY(y); drawList(true); }
  // Only the threads near the view are in the page, as the real sidebar's list does.
  var rendered = {};
  function drawList(force) {
    var ul = root.querySelector('.threads'); if (!ul) return;
    var items = threads(), top = getY() - 900, bottom = getY() + viewH() + 900;
    var y = contentY(root.querySelector('.top-spacer')), first = -1, last = -1, before = 0, after = 0;
    items.forEach(function (it, i) {
      var key = it.draft ? 'd' + it.draft.key : it.ann.id, h = S.heights[key] || 230;
      var keep = it.draft || (it.ann && (S.drafts.some(function (d) { return d.edit === it.ann.id || (d.parent && isIn(d.parent, it.ann.id)); })));
      if ((y + h >= top && y <= bottom) || keep) { if (first < 0) first = i; last = i; }
      else if (first < 0) before += h + 12; else after += h + 12;
      y += h + 12;
    });
    root.querySelector('.top-spacer').style.height = before + 'px';
    root.querySelector('.bottom-spacer').style.height = after + 'px';
    var want = first < 0 ? [] : items.slice(first, last + 1);
    var keys = want.map(function (it) { return it.draft ? 'd' + it.draft.key : it.ann.id; });
    if (!force && keys.join() === Object.keys(rendered).join()) return;
    var html = '';
    want.forEach(function (it, i) { html += T ? renderT(T.item, { id: it.ann ? it.ann.id : 'draft-' + it.draft.key, key: keys[i], body: threadHtml(it) }) : '<li data-key="' + keys[i] + '">' + threadHtml(it) + '</li>'; });
    var active = document.activeElement && document.activeElement.getAttribute('data-draft');
    var caret = active ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    ul.innerHTML = html;
    rendered = {}; keys.forEach(function (k) { rendered[k] = true; });
    ul.querySelectorAll(':scope > [data-key]').forEach(function (li) { S.heights[li.getAttribute('data-key')] = li.offsetHeight; });
    if (active) { var t = ul.querySelector('[data-draft="' + active + '"]'); if (t) { t.focus(); t.setSelectionRange(caret[0], caret[1]); } }
  }
  var ticking = false;
  function onScroll() { if (ticking) return; ticking = true; requestAnimationFrame(function () { ticking = false; drawList(false); }); }
  window.addEventListener('scroll', onScroll);
  function toast(text, ok) { S.toasts.push({ text: text, ok: ok, at: Date.now() }); drawToasts(); setTimeout(function () { S.toasts.shift(); drawToasts(); }, 6000); }
  function drawToasts() {
    var ul = root.querySelector('.toasts'); if (!ul) return;
    ul.innerHTML = S.toasts.map(function (t) { return '<li role="status" class="' + (t.ok ? 'ok' : '') + '"><strong>' + (t.ok ? 'Success' : 'Error') + '</strong> ' + esc(t.text) + '</li>'; }).join('');
  }

  // ------------------------------------------------------------------ drafts and saving
  var nextKey = 1;
  function findDraft(key) { return S.drafts.filter(function (d) { return String(d.key) === String(key); })[0]; }
  function newDraft(m) {
    var t = m.target || [], sel = (t[0] || {}).selector || [], q = null, page = null;
    sel.forEach(function (s) { if (s.type === 'TextQuoteSelector') q = s.exact; if (s.type === 'PageSelector') page = s; });
    var d = { key: nextKey++, target: t, quote: q, pageInfo: page, pageNote: !!m.pageNote, text: '', private: !!m.highlight, highlight: !!m.highlight };
    S.tab = d.pageNote ? 'note' : 'annotation';
    if (m.highlight) { save(d); return; }
    S.drafts.push(d); setY(0); render();
    var ta = root.querySelector('[data-draft="' + d.key + '"]'); if (ta) ta.focus();
  }
  function save(d) {
    d.saving = true;
    var body;
    if (d.edit) {
      api('annotations/' + d.edit, { method: 'PATCH', json: { text: d.text, tags: [] } }).then(function (a) {
        S.anns = S.anns.map(function (x) { return x.id === a.id ? a : x; }); S.drafts = S.drafts.filter(function (x) { return x !== d; }); render();
      }).catch(function () { d.saving = false; toast('Saving annotation failed'); render(); });
      return;
    }
    var read = d.private ? [S.me.userid] : ['group:' + S.group];
    body = { group: S.group, permissions: { read: read }, references: d.parent ? d.references : [], tags: [], target: d.parent ? [{ source: S.doc.uri }] : d.target,
      text: d.text, uri: S.doc.uri, document: { title: [S.doc.title], documentFingerprint: S.doc.fingerprint } };
    api('annotations', { method: 'POST', json: body }).then(function (a) {
      S.anns.push(a); S.drafts = S.drafts.filter(function (x) { return x !== d; });
      if (d.parent) S.expanded[d.root] = true;
      var q = quoteOf(a); if (q) host.postMessage({ hyp: 'anchor', annotations: [{ id: a.id, exact: q, page: (pageOf(a) || {}).index }] }, '*');
      render();
    }).catch(function () { d.saving = false; toast('Saving annotation failed'); render(); });
  }
  function act(el) {
    var what = el.getAttribute('data-act');
    var card = el.closest('[data-draft-card]'), article = el.closest('article[data-id]');
    var d = card ? findDraft(card.getAttribute('data-draft-card')) : null;
    if (!d && el.closest('[data-testid=annotation-editor], .publish')) { var ta = el.closest('article').querySelector('textarea'); d = ta && findDraft(ta.getAttribute('data-draft')); }
    var a = article ? S.anns.filter(function (x) { return x.id === article.getAttribute('data-id'); })[0] : null;
    if (what === 'tab') { S.tab = el.getAttribute('data-key'); S.menu = null; setY(0); render(); }
    else if (what === 'user' || what === 'sort') { S.menu = S.menu === what ? null : what; render(); }
    else if (what === 'sortby') { S.sort = el.getAttribute('data-key'); S.menu = null; render(); }
    else if (what === 'search') { S.searchOpen = !S.searchOpen; if (!S.searchOpen) S.query = ''; render(); }
    else if (what === 'noop') { S.menu = null; render(); }
    else if (what === 'more') {
      var box = el.previousElementSibling; var on = box.classList.toggle('collapsed'); el.textContent = on ? 'More' : 'Less';
      if (el.hasAttribute('aria-expanded')) { el.setAttribute('aria-expanded', String(!on)); el.setAttribute('aria-label', el.textContent); el.setAttribute('title', el.textContent); }
    }
    else if (what === 'replies' && a) { S.expanded[a.id] = !S.expanded[a.id]; render(); }
    else if (what === 'reply' && a) {
      var rootId = (a.references && a.references[0]) || a.id;
      S.expanded[rootId] = true;
      S.drafts.push({ key: nextKey++, parent: a.id, root: rootId, references: (a.references || []).concat([a.id]), text: '', private: false });
      render();
    }
    else if (what === 'edit' && a) { S.drafts.push({ key: nextKey++, edit: a.id, text: a.text, private: false }); render(); }
    else if (what === 'delete' && a) {
      var bg = document.createElement('div'); bg.className = 'dialog-bg';
      bg.innerHTML = '<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="del-t"><h2 id="del-t">Delete annotation?</h2><p>Are you sure you want to delete this annotation?</p>' +
        '<div class="row"><button type="button" data-x="no">Cancel</button><button type="button" class="danger" data-x="yes">Delete</button></div></div>';
      document.body.appendChild(bg);
      bg.onclick = function (e) {
        var x = e.target.getAttribute('data-x'); if (!x) return; bg.remove();
        if (x === 'yes') api('annotations/' + a.id, { method: 'DELETE' }).then(function () {
          S.anns = S.anns.filter(function (y) { return y.id !== a.id; }); host.postMessage({ hyp: 'unanchor', id: a.id }, '*'); render();
        }).catch(function () { toast('Deleting annotation failed'); });
      };
    }
    else if (what === 'share' && d) { S.menu = S.menu === 'share-' + d.key ? null : 'share-' + d.key; render(); }
    else if ((what === 'group' || what === 'private') && d) { d.private = what === 'private'; S.menu = null; render(); }
    else if (what === 'cancel' && d) { S.drafts = S.drafts.filter(function (x) { return x !== d; }); S.menu = null; render(); }
    else if (what === 'post' && d && !el.disabled) { S.menu = null; save(d); render(); }
    else if (what === 'preview') {}
  }
  root.addEventListener('click', function (e) { var el = e.target.closest('[data-act]'); if (el && el.tagName !== 'INPUT') act(el);
    var art = e.target.closest('article[data-id]'); if (art && !el) host.postMessage({ hyp: 'scrollTo', id: art.getAttribute('data-id') }, '*'); });
  root.addEventListener('input', function (e) {
    var t = e.target;
    if (t.getAttribute('data-draft')) {
      var d = findDraft(t.getAttribute('data-draft')); if (!d) return; d.text = t.value;
      var b = t.closest('article').querySelector('[data-testid=publish-control-button]'); if (b) b.disabled = !d.text.trim() || !!d.saving;
    }
    if (t.getAttribute('data-act') === 'query') { S.query = t.value; drawList(true); }
  });

  // ------------------------------------------------------------------ start
  Promise.all([gotConfig, gotDoc]).then(function (got) {
    var cfg = got[0], doc = got[1], svc = (cfg.services || [])[0] || {};
    S.doc = doc; S.group = (svc.groups || [])[0];
    var form = 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + encodeURIComponent(svc.grantToken || '');
    return fetch('https://hypothes.is/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form }).then(function (r) { return r.json(); })
      .then(function (t) { S.token = t.access_token; return api('profile/groups?expand=organization&expand=scopes'); })
      .then(function (groups) { S.groups = groups; var g = groups.filter(function (x) { return x.id === S.group; })[0]; S.label = g ? g.name : ''; return api('profile?authority=lms.hypothes.is'); })
      .then(function (me) {
        S.me = me; frame();
        var uris = 'uri=' + encodeURIComponent('urn:x-pdf:' + doc.fingerprint) + '&uri=' + encodeURIComponent(doc.uri);
        var base = 'search?sort=created&order=asc&_separate_replies=false&group=' + encodeURIComponent(S.group) + '&' + uris;
        function page(limit, after) {
          return api(base.replace('search?', 'search?limit=' + limit + '&') + (after ? '&search_after=' + encodeURIComponent(after) : '')).then(function (r) {
            S.anns = S.anns.concat(r.rows);
            if (r.rows.length === limit) return page(200, r.rows[r.rows.length - 1].created);
          });
        }
        return page(50, null);
      })
      .then(function () {
        S.loaded = true;
        host.postMessage({ hyp: 'anchor', annotations: S.anns.filter(function (a) { return !isReply(a) && quoteOf(a); }).map(function (a) { return { id: a.id, exact: quoteOf(a), page: (pageOf(a) || {}).index }; }) }, '*');
        render();
        return api('groups/' + encodeURIComponent(S.group) + '/members?page%5Bnumber%5D=1&page%5Bsize%5D=100');
      });
  }).catch(function () { root.innerHTML = '<div class="empty">Unable to load annotations</div>'; });
})();
</script>`;

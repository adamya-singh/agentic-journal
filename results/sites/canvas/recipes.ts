// How the fake Canvas's templates are cut from the real pages (results/sites/pack/build.ts runs these inside each
// captured page, scripts stripped, nothing reachable): which parts are slots the fake fills (./skin.ts names them),
// which repeat, and what goes (his data, trackers, other schools' tools). This file holds selectors and slot names
// only; the markup itself stays in the private pack.
//
// Slots: S(name) a value, H(name) HTML, and blocks around elements: each(...), when(...), unless(...), either(...).
import * as fs from 'fs';
import * as path from 'path';
import type { Recipes } from '../pack/build';

/** The helpers every cut may call, defined in the page. */
const prelude = String.raw`
window.S = (n) => '\u0001' + n + '\u0002';
window.H = (n) => '\u0003' + n + '\u0002';
window.$ = (s, r) => (r || document).querySelector(s);
window.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const mark = (t) => document.createComment('\u0004' + t + '\u0005');
const el = (x, r) => (typeof x === 'string' ? $(x, r) : x);
/** Sets the text of an element (or each match) to a slot. */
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
/** Every id (or other attribute) holding a number: the number replaced by a slot. */
window.numberAttrs = (root, n) => { for (const e of $$('[id],[aria-controls],[aria-describedby],[for],[data-item-id]', root)) for (const a of ['id', 'aria-controls', 'aria-describedby', 'for', 'data-item-id']) { const v = e.getAttribute(a); if (v && /\d{4,}/.test(v)) e.setAttribute(a, v.replace(/\d{4,}/, S(n))); } };

/** The page frame of Canvas: head, global navigation, crumbs, course menu. */
window.shell = (url) => {
  const courseId = (/\/courses\/(\d+)/.exec(url) || [])[1];
  // The course's name, as the title gives it ("Modules: 2026FA - NAME 01:960:486:02"), is a slot wherever it shows.
  const named = /(?:^|: )([^:]*?\d{2}:\d{3}:\d{3}(?::\d+)*)\s*$/.exec(document.title);
  if (named && courseId) swap(document.body, named[1].trim(), 'course.name');
  document.title = S('title');
  // Module navigation at the foot of a module item: filled by the fake (a fragment of its own).
  const seqFoot = $('.module-sequence-footer');
  if (seqFoot) { const box = seqFoot.closest('#sequence_footer, #module_sequence_footer') || seqFoot.parentElement; for (const a of ['data-course-id', 'data-asset-id', 'data-asset-type']) box.removeAttribute(a); box.innerHTML = ''; box.append(H('sequence')); }
  drop('link[rel=manifest], link[rel=alternate], meta[name=sentry-trace], link[href*="pendo"], link[href*="ciditools"], link[href*="googleapis"], style#_pendo-style, noscript, iframe#post_message_forwarding, iframe[src*="pendo"]');
  drop('#page_view_id, #nav-tray-portal > *, .pendo, [id^=pendo], #rs_tooltip, .ally-helper-hidden-accessible');
  drop('[class*="Pendo"], #_pendo_g_, ._pendo-badge');
  // Tooltips the page had open or kept in portals at the end of the body (they repeat titles), and teachers' hidden forms.
  $$('[role=tooltip]').forEach((t) => { const host = t.closest('body > span, body > div'); if (host && !host.id.startsWith('application')) host.remove(); else t.textContent = ''; });
  $$('select#module_list option, select.module_list option').forEach((o) => { if (o.value) o.remove(); });
  // Stray template marks in his text never reach the template.
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let t;
  while ((t = w.nextNode())) if (t.data.includes('{{')) t.data = t.data.replace(/\{\{/g, '{​{');
  // Global navigation: his name, unread counts.
  attr('#global_nav_profile_link img', 'alt', 'user.name');
  attr('#global_nav_profile_link img', 'src', 'user.avatar');
  const inbox = $('#global_nav_conversations_link .menu-item__badge');
  if (inbox) { textSlot(inbox, /\d+ unread messages\./, 'inboxUnreadText'); textSlot(inbox, /^\d+$/, 'inboxUnread'); when(inbox.firstElementChild || inbox, 'inboxUnread'); }
  const mob = $('#mobile-header .mobile-header-title');
  if (mob) { const d = $$('div', mob); if (d[0]) text(d[0], 'mobileTitle'); if (d[1]) text(d[1], 'mobileSubtitle'); else if (d[0]) d[0].after(...[]); }
  // Breadcrumbs: a link per crumb but the current page's.
  const crumbs = $$('#breadcrumbs ol > li');
  const oldStyle = crumbs[0] && $('i.icon-home', crumbs[0]);
  if (oldStyle && crumbs.length >= 2) {
    // Canvas's older crumbs (Files): the dashboard icon kept, then a link per crumb, the last marked current.
    const current = crumbs[crumbs.length - 1]; crumbs.slice(1, -1).forEach((c) => c.remove());
    const other = current.cloneNode(true); other.removeAttribute('aria-current'); current.before(other);
    for (const c of [other, current]) { const a = $('a', c); a.setAttribute('href', S('url')); text($('.ellipsible', a) || a, 'label'); }
    const [s0, s1] = either(current, other, 'last'); wrap(s0, '#each crumbs', '/each', s1);
  } else if (crumbs.length >= 2) {
    const [linked, current] = [crumbs[0], crumbs[crumbs.length - 1]];
    crumbs.slice(1, -1).forEach((c) => c.remove());
    for (const c of [linked, current]) { c.setAttribute('style', 'max-width: ' + S('crumbWidth') + ';'); text($('.css-1p1uj7k-truncateText > span, [data-cid=TruncateText] > span', c) || c, 'label'); }
    for (const c of [linked, current]) $$('[aria-label]', c).forEach((x) => x.setAttribute('aria-label', S('label')));
    const a = $('a', linked); if (a) a.setAttribute('href', S('href'));
    const sep = $('svg', linked); if (sep && !$('svg', current)) current.append(sep.cloneNode(true));
    unless($('svg', linked), 'last'); unless($('svg', current), 'last');
    const [s0, s1] = either(linked, current, 'href'); wrap(s0, '#each crumbs', '/each', s1);
  }
  // The course menu: one link per tab, the active one marked.
  const tabs = $$('#section-tabs > li');
  if (tabs.length) {
    const active = tabs.find((li) => $('a.active', li)) || tabs[0];
    const plain = tabs.find((li) => li !== active && !$('.nav-badge', li) && !$('.nav-icon', li)) || tabs[1];
    for (const li of [active, plain]) { const a = $('a', li); a.id = S('key') + '-link'; a.setAttribute('href', S('href')); a.textContent = S('label'); a.className = S('key') + (li === active ? ' active' : ''); }
    tabs.filter((li) => li !== active && li !== plain).forEach((li) => li.remove());
    const [t0, t1] = either(active, plain, 'active'); wrap(t0, '#each tabs', '/each', t1);
  }
  text('#section-tabs-header-subtitle', 'course.term');
  return courseId;
};


/** The build's swaps (his user id...) applied to the HTML: numbers only where no digit touches them. */
window.applySwaps = (h) => { for (const [real, n] of window.SWAPS || []) h = /^\d+$/.test(real) ? h.replace(new RegExp('(^|[^0-9])' + real + '(?![0-9])', 'g'), (m, p) => p + S(n)) : h.split(real).join(S(n)); return h; };
/** An element as a template part of its own (filled and put into a page by the fake). */
window.fragment = (e, courseId) => {
  let h = applySwaps(e.outerHTML);
  if (courseId) h = h.replace(new RegExp('(^|[^0-9])' + courseId + '(?![0-9])', 'g'), (m, p) => p + S('course.id'));
  return h.replace(/\u0004([^\u0005]*)\u0005/g, '{{$1}}').replace(/\u0001([^\u0002]*)\u0002/g, '{{$1}}').replace(/\u0003([^\u0002]*)\u0002/g, '{{{$1}}}');
};
/** A captured icon (Instructure's SVG icons, by name, from any captured page) as a node with the given class. */
window.icon = (name, cls) => { const t = document.createElement('template'); t.innerHTML = (window.ICONS || {})[name] || ''; const e = t.content.firstElementChild; if (e && cls) e.setAttribute('class', cls); return e; };
/** Sets every attribute value under root that contains the text real to the slot (the text replaced). */
window.swap = (root, real, n) => {
  if (!real) return;
  for (const e of [root, ...$$('*', root)]) for (const a of Array.from(e.attributes)) if (a.value.includes(real)) e.setAttribute(a.name, a.value.split(real).join(S(n)));
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) if (t.data.includes(real)) t.data = t.data.split(real).join(S(n));
};
/** The text of an element with its leading/trailing space kept, the words a slot. */
window.words = (e, n) => { if (!e) return; const t = e.textContent; e.textContent = t.replace(/\S[\s\S]*\S|\S/, S(n)); };

/** The To Do list (dashboard, course home). */
window.todoCut = () => {
  const list = $('#planner-todosidebar-item-list'); if (!list) return;
  // The item whose line under it has the most parts (so its delimiter is seen) is the one kept.
  const rowOf = (li) => $$('ul[data-testid=ToDoSidebarItem__InformationRow] > li', li).length;
  const items = $$(':scope > li', list).sort((x, y) => rowOf(y) - rowOf(x));
  const it = each(items, 'todo');
  const old = $('svg.ToDoSidebarItem__Icon', it); const cls = old && old.getAttribute('class');
  if (old) { for (const [name, flag] of [['IconAssignment', 'isAssignment'], ['IconAnnouncement', 'isAnnouncement'], ['IconQuiz', 'isQuiz'], ['IconDiscussion', 'isDiscussion'], ['IconCalendarMonth', 'isEvent']]) { const ic = icon(name, cls); if (ic) { old.before(ic); when(ic, flag); } } old.remove(); }
  const a = $('.ToDoSidebarItem__Title a', it); a.setAttribute('href', S('href')); a.setAttribute('aria-label', S('label'));
  const tt = $('[data-cid=TruncateText] > span, [class*=truncateText] > span', a); if (tt) tt.textContent = S('title');
  const ctx = $('.ToDoSidebarItem__Info > span', it); if (ctx) ctx.textContent = S('context');
  const info = $$('ul[data-testid=ToDoSidebarItem__InformationRow] > li', it);
  if (info.length) {
    const li = each([...new Set([info.find((x) => $('span', x)) || info[0], ...info])], 'info');
    const delim = $('span', li); const t = Array.from(li.childNodes).find((n) => n.nodeType === 3);
    if (t) t.data = S('text'); else li.prepend(S('text'));
    if (delim) when(delim, 'more');
  }
  const dismiss = $('.ToDoSidebarItem__Close [class*=screenReaderContent]', it); if (dismiss) dismiss.textContent = 'Dismiss ' + S('title');
  const more = list.parentElement.querySelector(':scope > div button, :scope > div > button'); if (more) when(more.parentElement, 'todoMore');
  // Nothing for now: kept when the list is empty.
  const box = list.parentElement; const none = document.createElement('div'); none.className = 'ToDoSidebar__empty'; none.textContent = 'Nothing for now';
  list.after(none); either(list, none, 'todo');
};
/** Recent Feedback. */
window.feedbackCut = () => {
  const box = $('.recent_feedback'); if (!box) return;
  const ul = $('ul.right-side-list', box); const items = $$(':scope > li', ul);
  const ev = items.find((li) => li.classList.contains('event'));
  if (ev) {
    const it = each(items.filter((li) => li.classList.contains('event')), 'feedback');
    attr($('a', it), 'href', 'href'); words($('.event-details__title', it), 'title'); words($('.event-details__context', it), 'context'); text($('strong', it), 'score');
    items.filter((li) => !li.classList.contains('event')).forEach((li) => li.remove());
    const none = document.createElement('li'); none.innerHTML = '<small> Nothing for now </small>'; it.nextSibling.after(none);
    unless(none, 'feedback');
  } else if (items[0]) {
    // No feedback on the captured page: Canvas's own item markup (as the dashboard shows it), repeated per item.
    const ev = document.createElement('li'); ev.className = 'event';
    ev.innerHTML = ' <a data-track-category="dashboard" data-track-label="recent feedback" class="recent_feedback_icon"> <i class="icon-check"></i> <div class="event-details"> <b class="event-details__title recent_feedback_title"></b> <p class="event-details__context"></p> <p><strong></strong></p> </div> <div class="clear"></div> </a> <div class="clear"></div> ';
    items[0].before(ev); attr($('a', ev), 'href', 'href'); words($('b', ev), 'title'); $('b', ev).textContent = ' ' + S('title') + ' ';
    $('.event-details__context', ev).textContent = ' ' + S('context') + ' '; text($('strong', ev), 'score');
    wrap(ev, '#each feedback', '/each'); unless(items[0], 'feedback');
  }
};
/** The modules list (course home, Modules). */
window.modulesCut = () => {
  drop('.progression, #context_module_progressions > *');
  const mods = $$('#context_modules > .context_module');
  const m = each(mods, 'modules'); if (!m) return;
  const realId = m.getAttribute('data-module-id');
  swap(m, realId, 'id');
  m.setAttribute('aria-label', S('name'));
  m.className = m.className.replace(/\b(completed|started|locked|unlocked)\b/g, '').trim();
  $$('.name, h2.screenreader-only', m).forEach((n) => { if (!n.closest('.context_module_item')) n.textContent = S('name'); });
  $$('.ig-header-title', m).forEach((h) => { h.setAttribute('aria-label', S('name') + ' toggle module visibility'); h.setAttribute('title', S('name')); });
  const idSpan = $('.ig-header-admin span.id', m); if (idSpan) idSpan.textContent = S('id');
  const ul = $('ul.context_module_items', m);
  const items = $$(':scope > li', ul);
  const pick = items.find((li) => li.classList.contains('assignment')) || items[0];
  items.filter((li) => li !== pick).forEach((li) => li.remove());
  const it = pick; wrap(it, '#each items', '/each');
  const iid = (/context_module_item_(\d+)/.exec(it.id) || [])[1]; if (iid) swap(it, iid, 'id');
  it.className = 'context_module_item student-view ' + S('typeClass') + ' indent_0 rendered';
  const ti = $('.type_icon', it); ti.setAttribute('title', S('typeLabel')); text($('.type_icon .screenreader-only', it), 'typeLabel');
  const a = $('a.item_link', it); a.setAttribute('title', S('title')); a.setAttribute('href', S('href')); a.textContent = ' ' + S('title') + ' ';
  const lt = $('.locked_title', it); if (lt) { lt.setAttribute('title', S('title')); lt.textContent = S('title'); }
  const plain = document.createElement('span'); plain.className = 'title'; plain.textContent = S('title'); a.after(plain); either(a, plain, 'href');
  drop('a.rspkr_dr_link', it);
  // ReadSpeaker's docReader link after a document (Rutgers adds it in the page): to the fake's own copy of the file.
  const rs = document.createElement('a'); rs.className = 'rspkr_dr_link external'; rs.setAttribute('target', '_blank');
  rs.setAttribute('href', 'https://docreader.readspeaker.com/docreader/?cid=8909&lang=en_us&url=' + S('docUrl'));
  rs.innerHTML = '<span class="rsbtn_btnlabel" data-rslang="content:drlisten">Open this document with ReadSpeaker docReader</span> <span class="rsicn rsicn-listen-icon"></span>';
  a.after(rs); when(rs, 'docUrl');
  const due = $('.due_date_display', it); if (due) { due.textContent = S('due'); when(due, 'due'); }
  const pts = $('.points_possible_display', it); if (pts) { pts.textContent = S('points'); when(pts, 'points'); }
};
/** A friendly date (a time element with its desktop and phone spans) made a slot. */
window.dateSlot = (e, n) => { if (!e) return; const sr = $('[class*=screenReaderContent]', e); if (sr) sr.textContent = S(n); const t = $('time', e); if (t) { t.setAttribute('datetime', S(n + 'Iso')); t.setAttribute('title', S(n)); } $$('.visible-desktop, .hidden-desktop', e).forEach((x) => { x.textContent = S(n); }); };

/** The template: the DOM as HTML, its slots and blocks written out, his course id made the course's. */
window.finish = (courseId, rules) => {
  if (rules) { const st = document.createElement('style'); st.setAttribute('data-emotion', 'css'); st.textContent = rules; document.head.append(st); }
  let h = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
  h = applySwaps(h);
  if (courseId) h = h.replace(new RegExp('(^|[^0-9])' + courseId + '(?![0-9])', 'g'), (m, p) => p + S('course.id'));
  return h.replace(/\u0004([^\u0005]*)\u0005/g, '{{$1}}').replace(/\u0001([^\u0002]*)\u0002/g, '{{$1}}').replace(/\u0003([^\u0002]*)\u0002/g, '{{{$1}}}');
};
`;

/** A cut: the shell, then the page's own part, then the template. */
const page = (body: string) => `const courseId = shell(url);\n${body}\nreturn finish(courseId, rules);`;

const kinds: Recipes['kinds'] = {
  dashboard: {
    cut: page(String.raw`
      $$('.ic-notification__message h2, .ic-notification__title').forEach(() => {});
      const cards = $$('#DashboardCard_Container .ic-DashboardCard');
      const card = each([...new Set(cards.filter((c) => !$('.ic-DashboardCard__header_image', c)).concat(cards))], 'cards');
      const id = (/\/courses\/(\d+)/.exec($('a.ic-DashboardCard__link', card).getAttribute('href')) || [])[1];
      swap(card, id, 'id');
      const name = card.getAttribute('aria-label'); swap(card, name, 'name');
      for (const n of $$('*', card)) for (const c of Array.from(n.childNodes)) if (c.nodeType === 3 && c.data.includes(name)) c.data = c.data.split(name).join(S('name'));
      const sub = $('.ic-DashboardCard__header-subtitle', card); sub.setAttribute('title', S('code')); sub.textContent = S('code');
      const term = $('.ic-DashboardCard__header-term', card); term.setAttribute('title', S('term')); term.textContent = S('term');
      const hero = $('.ic-DashboardCard__header_hero', card); hero.setAttribute('style', 'background-color: ' + S('color') + ';');
      $$('.ic-DashboardCard__action-badge', card).forEach((b) => { text($('.unread_count', b), 'unread'); when(b, 'unread'); });
      $$('.ic-DashboardCard__action-badge', card).slice(1).forEach((b) => b.remove());
      todoCut(); feedbackCut();
    `),
  },
  calendar: {
    cut: page(String.raw`
      // The month grids (the big one and the mini calendar) are drawn by the fake's script from its events.
      const main = $('#calendar-app .fc-day-grid'); if (main) { main.innerHTML = ''; main.id = 'results-month'; }
      const mini = $('#minical .fc-day-grid'); if (mini) { mini.innerHTML = ''; mini.id = 'results-minical'; }
      $$('.fc-scroller').forEach((s) => s.style.removeProperty('height'));
      const title = $('.navigation_title_text'); if (title) { title.textContent = S('monthTitle'); title.setAttribute('aria-label', S('monthTitle') + ' click to change'); }
      const mh = $('#minical .fc-center h2'); if (mh) mh.textContent = S('monthTitle');
      $$('.agenda-wrapper').forEach((a) => { a.innerHTML = ''; });
      // His calendars' colours (a rule per course, by its id): the fake's courses get theirs.
      const colours = $('#calendar_color_style_overrides'); if (colours) html(colours, 'colorStyles');
      const lis = $$('#calendars-context-list > li'); const li = each(lis, 'calendars');
      if (li) { const real = li.getAttribute('data-context'); swap(li, real, 'context'); const label = $('label', li); const name = label.textContent.trim(); swap(li, name, 'name'); }
      drop('#undated-events-section .undated_event, #other-calendars-list > li');
    `),
  },
  courses: {
    cut: page(String.raw`
      for (const table of $$('table.course-list-table')) {
        const rows = $$('tbody > tr', table);
        const r = each(rows, table.id === 'my_courses_table' || table === $$('table.course-list-table')[0] ? 'courses' : 'past');
        if (!r) continue;
        const fav = $('.course-list-favoritable', r); const id = fav && fav.getAttribute('data-course-id'); const name = fav && fav.getAttribute('data-course-name');
        if (id) swap(r, id, 'id'); if (name) swap(r, name, 'name');
        words($('.screenreader-only', r), 'favoriteText');
        const a = $('th a', r); a.setAttribute('title', S('name')); words($('span.name', a), 'name');
        words($('.course-list-term-column', r), 'term');
      }
    `),
  },
  'course-home': {
    cut: page(String.raw`modulesCut(); todoCut(); feedbackCut();`),
  },
  modules: { cut: page(String.raw`modulesCut();`) },
  assignments: {
    cut: page(String.raw`
      const groups = $$('#ag-list > ul > li.item-group-condensed');
      const g = each(groups, 'groups');
      g.setAttribute('data-view', S('view')); g.setAttribute('style', S('style'));
      const ag = $('.assignment_group', g);
      ag.id = 'assignment_group_' + S('key'); ag.setAttribute('data-id', S('key'));
      const tog = $('.element_toggler', g);
      tog.setAttribute('aria-controls', 'assignment_group_' + S('key') + '_assignments'); tog.setAttribute('aria-label', S('name') + ' toggle assignment visibility');
      [...tog.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).forEach((n) => { n.data = ' ' + S('name') + ' '; });
      $('.assignment-list', g).id = 'assignment_group_' + S('key') + '_assignments';
      const row = each($$('li.assignment', g), 'rows');
      numberAttrs(row, 'id');
      $('a.ig-title', row).setAttribute('href', S('url')); $('a.ig-title', row).textContent = ' ' + S('title') + ' ';
      const icon = $('.ig-type-icon i', row); icon.className = S('icon');
      text($('.ig-type-icon .screenreader-only', row), 'typeLabel');
      const date = (sel, pre) => {
        const d = $(sel, row); if (!d) return;
        const label = $('[class*="-text"]', d); if (label) label.textContent = S(pre + 'Label');
        const sr = $('[class*=screenReaderContent]', d); if (sr) sr.textContent = S(pre + 'Time');
        const time = $('time', d);
        if (time) { time.setAttribute('datetime', S(pre + 'Iso')); time.setAttribute('title', S(pre + 'Time')); $$('span', time).forEach((x) => { x.textContent = S(pre + 'Time'); }); when(time.parentElement, pre + 'Time'); }
        when(d, pre + 'Label');
      };
      date('.assignment-date-available', 'avail');
      date('.assignment-date-due', 'due');
      const score = $('.js-score', row);
      text($('.score-display', score), 'scoreDisplay');
      const grade = $('.grade-display', score);
      if (grade) { grade.textContent = ' ' + S('gradeDisplay') + ' '; when(grade.previousSibling, 'gradeDisplay', null, grade); }
      text($('.screenreader-only', score), 'scoreText');
    `),
  },
  assignment: {
    from: 'assignment-both',
    cut: page(String.raw`
      const show = $('#assignment_show');
      words($('h1.title', show), 'title');
      const btn = $('.submit_assignment_link', show); btn.textContent = S('button'); when(btn, 'button');
      const facts = $$('ul.student-assignment-overview > li', show);
      const f = each(facts, 'facts'); text($('.title', f), 'label'); html($('.value', f), 'value');
      const desc = $('.description.user_content', show); html(desc, 'description'); desc.setAttribute('data-resource-id', S('id'));
      when(desc, 'showDescription');
      const lock = document.createTextNode(' ' + S('lockText') + ' '); const clears = $$(':scope > div.clear', show); (clears[0] || desc).after(lock);
      $$(':scope > div', show).filter((d) => $('.timestamp', d)).forEach((d) => { text($('.timestamp', d), 'timestamp'); text($('.due_date_string', d), 'dueDateString'); text($('.due_time_string', d), 'dueTimeString'); });
      const sub = $('#submit_assignment');
      sub.setAttribute('data-asset_string', 'assignment_' + S('id'));
      const tabs = $$('#submit_assignment_tabs > ul > li');
      tabs.forEach((li) => { const a = $('a', li); if (a.classList.contains('submit_online_text_entry_option')) when(li, 'takesText'); else if (a.classList.contains('submit_online_upload_option')) when(li, 'takesFile'); else when(li, 'takesFile'); });
      for (const form of $$('form.submit_assignment_form', sub)) {
        form.setAttribute('action', S('action'));
        const tok = $('input[name=authenticity_token]', form); if (tok) tok.setAttribute('value', 'results-token');
        if (form.id === 'submit_online_text_entry_form') when(form, 'takesText');
        else if (form.id === 'submit_online_upload_form') {
          when(form, 'takesFile');
          // The file goes in a plain field the fake reads (Canvas uploads it first, by its API).
          const drop = $('input[type=file]', form); if (drop) { drop.setAttribute('name', 'attachments[0][uploaded_data]'); drop.id = 'attachment_uploaded_data'; }
        } else form.remove();
      }
      when(sub, 'submittable');
      const aside = $('#sidebar_content'); if (aside) html(aside, 'sidebar');
      const seq = $('#sequence_footer'); if (seq) { seq.removeAttribute('data-course-id'); html(seq, 'sequence'); }
      drop('#rubrics');
    `),
  },
  'assignment-sidebar': {
    from: 'assignment-locked',
    cut: String.raw`
      const courseId = (/\/courses\/(\d+)/.exec(url) || [])[1];
      const d = $('#sidebar_content .details');
      const head = $('.header', d); const ic = $('i', head); ic.className = S('icon'); [...head.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).forEach((n) => { n.data = ' ' + S('status') + ' '; }); when(head, 'status');
      const time = $('.content > span', d); time.textContent = ' ' + S('submittedAt') + ' ';
      const a = $('.content a', d); a.setAttribute('href', S('detailsUrl'));
      const mod = $('.content .module', d);
      const g = $('div', mod); if (g) { g.firstChild.data = 'Grade: ' + S('grade') + ' '; text($('span', g), 'possible'); }
      when(mod, 'grade');
      return fragment(d, courseId);
    `,
  },
  'assignment-sequence': {
    from: 'assignment-text',
    cut: String.raw`
      const courseId = (/\/courses\/(\d+)/.exec(url) || [])[1];
      const f = $('#sequence_footer .module-sequence-footer') || $('.module-sequence-footer');
      const prev = $('.module-sequence-footer-button--previous', f); const next = $('.module-sequence-footer-button--next', f);
      if (prev) { attr($('a', prev), 'href', 'prev'); when(prev, 'prev'); }
      if (next) { attr($('a', next), 'href', 'next'); when(next, 'next'); }
      const pad = document.createElement('div'); pad.append(f);
      return fragment(f, courseId);
    `,
  },
  quiz: {
    cut: page(String.raw`
      words($('#quiz_title'), 'title');
      const facts = $$('#quiz_student_details > li'); const f = each(facts, 'facts'); text($('.title', f), 'label'); html($('.value', f), 'value');
      html($('#quiz_show .description.user_content'), 'description');
      const lock = $('#quiz_show .lock_explanation'); if (lock) { words(lock, 'lockText'); when(lock, 'lockText'); }
      const hist = $('#quiz-submission-version-table'); if (hist) when(hist, 'attempts');
      if (hist) { const tr = $('tbody tr', hist); attr($('a', tr), 'href', 'attemptUrl'); words($('td span:not(.screenreader-only)', tr), 'attemptTime'); const sc = $$('td span:not(.screenreader-only)', tr); if (sc[1]) words(sc[1], 'attemptScore'); }
      const res = $('.quiz-submission'); if (res) { const v = $('.score_value', res); if (v) { v.textContent = S('score'); v.nextSibling.data = ' out of ' + S('points') + ' '; } when(res, 'attempts'); }
      // Take the Quiz, as Canvas shows it on an open quiz (seen only as markup: no open quiz was captured).
      const take = document.createElement('div'); take.id = 'take_quiz_link_wrapper'; take.className = 'take_quiz_button';
      take.innerHTML = '<a href="' + S('takeUrl') + '" id="take_quiz_link" class="btn btn-primary" data-method="post">Take the Quiz</a>';
      (lock || $('#quiz_show .description')).after(take); when(take, 'takeUrl');
      const seq = $('#sequence_footer'); if (seq) html(seq, 'sequence');
    `),
  },
  quizzes: {
    cut: page(String.raw`
      const groups = $$('.item-group-condensed').filter((g) => $('li.quiz', g));
      const g = groups[0]; groups.slice(1).forEach((x) => x.remove());
      const row = each($$('li.quiz', g), 'quizzes');
      numberAttrs(row, 'id'); attr($('a.ig-title', row), 'href', 'url'); $('a.ig-title', row).textContent = ' ' + S('title') + ' ';
      const av = $('.date-available', row); if (av) { const l = $('.default-dates span', av) || $('span', av); if (l) l.textContent = S('availLabel'); when(av, 'availLabel'); }
      const du = $('.date-due', row); if (du) { dateSlot(du, 'due'); const fd = $('[data-testid=friendly-date-time] > span', du); if (fd) fd.textContent = S('due'); when(du, 'due'); }
      const more = $$('.ig-details > .ig-details__item:not(.date-available):not(.date-due)', row); if (more[0]) more[0].textContent = S('points'); if (more[1]) more[1].textContent = S('questions');
    `),
  },
  announcements: {
    cut: page(String.raw`
      const rows = $$('.ic-announcement-row'); const r = each(rows, 'announcements');
      if (r) {
        const av = $('[role=img]', r); if (av) { for (const k of ['name', 'alt', 'aria-label']) av.setAttribute(k, S('author')); const im = $('img', av); if (im) im.setAttribute('alt', S('author')); const ini = $('span', av); if (ini) ini.textContent = S('initials'); }
        attr($('a.ic-item-row__content-link', r), 'href', 'url');
        const h3 = $('h3', r); const unread = $('span', h3); h3.innerHTML = ''; if (unread) { h3.append(unread); when(unread, 'unread'); } h3.append(S('title'));
        const sec = $('.ic-section-tooltip', r); if (sec) { const inner = $('span span span span', sec) || sec; const t = inner.lastElementChild; if (t) t.textContent = S('courseName'); }
        html($('.ic-announcement-row__content', r), 'preview');
        words($('.ic-item-row__meta-content-timestamp p', r), 'posted');
      }
    `),
  },
  announcement: {
    cut: page(String.raw`
      const t = $('[data-testid=discussion-topic-container]');
      $$('[data-testid=discussion-entry-container], [data-testid=discussion-root-entry-container] ~ *', document).forEach((e) => { if (!t.contains(e)) e.remove(); });
      const post = $('[aria-label^="Post by"]', t); if (post) post.setAttribute('aria-label', 'Post by ' + S('author') + ' from ' + S('postedIso'));
      const av = $('[data-testid=author_avatar]', t); if (av) { av.setAttribute('name', S('author')); const ini = $('span', av); if (ini) ini.textContent = S('initials'); }
      const an = $('[data-testid=author_name] a', t); if (an) { an.textContent = S('author'); an.setAttribute('href', S('authorUrl')); }
      $$('[data-student_id]', t).forEach((e) => { e.setAttribute('data-student_id', '1'); });
      $$('[data-authorid]', t).forEach((e) => { e.setAttribute('data-authorid', '1'); });
      const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (/^Posted /.test(n.data.trim())) n.data = 'Posted ' + S('posted');
      const h1 = $('[data-testid=message_title]', t); if (h1) { const spans = $$('span', h1).filter((x) => !x.children.length); if (spans[0]) spans[0].textContent = 'Discussion Topic: ' + S('title'); if (spans[1]) spans[1].textContent = S('title'); }
      html($('.userMessage .user_content', t), 'body'); $('.userMessage .user_content', t).setAttribute('data-resource-id', S('id'));
    `),
  },
  discussion: {
    cut: page(String.raw`
      const t = $('[data-testid=discussion-topic-container]');
      $$('[data-testid=discussion-entry-container]').forEach((e) => e.remove());
      const info = $('[data-testid=graded-discussion-info]', t);
      if (info) { const w = document.createTreeWalker(info, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const v = n.data.trim(); if (/^Due /.test(v)) n.data = 'Due ' + S('due'); else if (/^Available /.test(v)) n.data = S('availability'); else if (/points? possible/.test(v)) n.data = S('pointsText'); } }
      const post = $('[aria-label^="Post by"]', t); if (post) post.setAttribute('aria-label', 'Post by ' + S('author') + ' from ' + S('postedIso'));
      const w2 = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); let n2; while ((n2 = w2.nextNode())) { if (/^\d+ Replies/.test(n2.data.trim())) n2.data = S('replies'); }
      const h1 = $('[data-testid=message_title]', t); if (h1) { const spans = $$('span', h1).filter((x) => !x.children.length); if (spans[0]) spans[0].textContent = 'Discussion Topic: ' + S('title'); if (spans[1]) spans[1].textContent = S('title'); }
      html($('.userMessage .user_content', t), 'body'); $('.userMessage .user_content', t).setAttribute('data-resource-id', S('id'));
    `),
  },
  discussions: {
    cut: page(String.raw`
      const rows = $$('.ic-discussion-row').map((r) => r.closest('[data-testid^=discussion-row], li') || r);
      const r = each(rows, 'discussions');
      if (r) {
        const a = $('a[data-testid^=discussion-link]', r); a.setAttribute('data-testid', 'discussion-link-' + S('id')); a.setAttribute('href', S('url')); $$('span', a).forEach((x) => { if (!x.children.length) x.textContent = S('title'); });
        const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n;
        while ((n = w.nextNode())) { const v = n.data.trim(); if (/unread repl/.test(v)) n.data = S('unreadText'); else if (/total repl/.test(v)) n.data = S('totalText'); else if (/^Last post at/.test(v)) n.data = S('lastPost'); else if (/^(Available until|No longer available|Not available until)/.test(v)) n.data = S('availability'); else if (/^Due /.test(v)) n.data = 'Due ' + S('due'); else if (/^\d+$/.test(v) && n.parentElement.className.includes('unread-count')) n.data = S('unread'); else if (/^\d+$/.test(v) && n.parentElement.className.includes('total-count')) n.data = S('total'); }
        numberAttrs(r, 'id');
      }
    `),
  },
  page: {
    cut: page(String.raw`
      const c = $('.show-content'); c.setAttribute('data-resource-id', S('id'));
      const h1 = $('h1.page-title', c); const mount = $('#todo-date-mount-point', c);
      c.innerHTML = ''; h1.textContent = S('title'); c.append(h1); if (mount) c.append(mount); c.append(H('body'));
      const seq = $('#sequence_footer'); if (seq) html(seq, 'sequence');
    `),
  },
  pages: {
    cut: page(String.raw`
      const rows = $$('table.wiki-page-table tbody > tr'); const r = each(rows, 'pages');
      if (r) {
        numberAttrs(r, 'id'); const a = $('a.wiki-page-link', r); a.setAttribute('href', S('url')); a.textContent = S('title');
        const mob = $$('.mobile-column span', r); if (mob[0]) mob[0].textContent = 'Created: ' + S('created'); if (mob[1]) mob[1].textContent = 'Edited: ' + S('edited'); if (mob[2]) mob[2].textContent = 'By ' + S('by');
        const cells = $$('td', r); if (cells[1]) words($('div', cells[1]), 'created');
        if (cells[2]) { const d = $('div[role=text]', cells[2]); if (d) { d.firstChild.data = ' ' + S('edited') + ' '; const by = $('.hide-overflow', d); if (by) by.textContent = ' By ' + S('by') + ' '; } }
      }
    `),
  },
  files: {
    cut: page(String.raw`
      const crumb = $('[aria-label="You are here:"] b'); if (crumb) crumb.textContent = S('folderLabel');
      const rows = $$('tbody tr[data-testid=table-row]');
      const folder = rows.find((r) => /^Folder /.test($('label', r).textContent.trim()));
      const file = rows.find((r) => !/^Folder /.test($('label', r).textContent.trim()));
      rows.filter((r) => r !== folder && r !== file).forEach((r) => r.remove());
      for (const r of [folder, file].filter(Boolean)) {
        const isFile = r === file;
        $$('label span', r).filter((x) => !x.children.length && x.textContent.trim()).forEach((x) => { x.textContent = (isFile ? S('typeName') + ' ' : 'Folder ') + S('name'); });
        const a = $('td[data-testid=table-cell-name] a', r); a.setAttribute('data-testid', S('name')); a.setAttribute('href', S('href'));
        $$('span', a).filter((x) => !x.children.length && x.textContent.trim()).forEach((x) => { x.textContent = S('name'); });
        for (const k of ['created_at', 'updated_at']) { const c = $('td[data-testid=table-cell-' + k + ']', r); if (c) { const v = $('.visible-desktop', c); if (v) v.textContent = S(k === 'created_at' ? 'created' : 'modified'); const h = $('.hidden-desktop', c); if (h) h.textContent = S(k === 'created_at' ? 'createdShort' : 'modifiedShort'); } }
        const mb = $('td[data-testid=table-cell-modified_by]', r); if (mb) mb.innerHTML = '';
        const sz = $('td[data-testid=table-cell-size] span', r); if (sz) sz.textContent = S('size');
        $$('td[data-testid=table-cell-actions] [class*=screenReaderContent]', r).forEach((x) => { x.textContent = 'Actions for "' + S('name') + '"'; });
        $$('[id^=Checkbox___]', r).forEach((x) => { x.id = 'Checkbox___row' + S('key'); }); $$('label[for^=Checkbox___]', r).forEach((x) => x.setAttribute('for', 'Checkbox___row' + S('key')));
      }
      if (folder && file) { const [s0, s1] = either(file, folder, 'isFile'); wrap(s0, '#each rows', '/each', s1); }
      else if (file || folder) wrap(file || folder, '#each rows', '/each');
    `),
  },
  file: {
    from: 'file-pdf',
    cut: page(String.raw`
      const c = $('#content');
      text($('h2', c), 'name');
      const dl = $('a[download]', c); dl.setAttribute('href', S('downloadUrl')); dl.textContent = 'Download ' + S('name');
      const rs = $('a.rspkr_dr_link', c); if (rs) rs.setAttribute('href', 'https://docreader.readspeaker.com/docreader/?cid=8909&lang=en_us&url=' + S('downloadUrlEncoded'));
      const box = dl.parentElement.parentElement; for (const n of Array.from(box.childNodes)) if (n.nodeType === 3 && /\(/.test(n.data)) n.data = ' (' + S('size') + ') ';
      const prev = $('#doc_preview', c);
      if (prev) {
        for (const a of ['data-canvadoc_session_url', 'data-attachment_name', 'data-attachment_id', 'data-mimetype', 'data-attachment_view_inline_ping_url']) prev.setAttribute(a, S({ 'data-canvadoc_session_url': 'previewUrl', 'data-attachment_name': 'name', 'data-attachment_id': 'id', 'data-mimetype': 'mime', 'data-attachment_view_inline_ping_url': 'pingUrl' }[a]));
        const f = $('iframe', prev); f.setAttribute('aria-label', 'File preview for ' + S('name')); f.setAttribute('src', S('previewUrl'));
        when(prev, 'previewUrl');
        const none = document.createElement('div'); none.innerHTML = '<p>' + S('noPreview') + '</p>'; prev.after(none); unless(none, 'previewUrl');
      }
      const seq = $('#sequence_footer'); if (seq) { for (const a of ['data-course-id', 'data-asset-id']) seq.removeAttribute(a); html(seq, 'sequence'); }
    `),
  },
  syllabus: {
    cut: page(String.raw`
      html($('#course_syllabus, #content > .user_content'), 'syllabus');
      drop('#course_syllabus_details');
      const rows = $$('#syllabusTableBody > tr'); const r = each(rows, 'rows');
      if (r) {
        const aid = (/related-assignment_(\d+)/.exec(r.className) || [])[1];
        r.className = 'date detail_list ' + S('passed') + ' events_' + S('dateKey') + ' syllabus_assignment related-assignment_' + S('id');
        const th = $('th', r); th.setAttribute('data-date', S('dateKey')); th.textContent = ' ' + S('day') + ' ';
        const name = $('td.name', r); text($('.screenreader-only', name), 'typeLabel'); $('i', name).className = S('icon'); attr($('a', name), 'href', 'url'); text($('a', name), 'title');
        const m = $('.tooltip-time-mount', r); if (m) { m.setAttribute('data-datetime', S('iso')); m.setAttribute('data-time-text', S('time')); const b = $('button', m); b.textContent = 'due by ' + S('time'); when(m, 'time'); }
        void aid;
      }
    `),
  },
  grades: {
    cut: page(String.raw`
      const h1 = $('h1.ic-Action-header__Heading'); if (h1) h1.textContent = 'Grades for ' + S('user.name');
      const pillNode = $('#grades_summary td.status .submission-missing-pill'); const pill = pillNode ? pillNode.outerHTML : '';
      const rows = $$('#grades_summary tbody > tr'); const assignmentRows = rows.filter((r) => r.classList.contains('student_assignment') && r.id.startsWith('submission_'));
      rows.filter((r) => !assignmentRows.includes(r)).forEach((r) => r.remove());
      const r = each(assignmentRows, 'rows');
      const aid = r.id.replace('submission_', ''); swap(r, aid, 'id');
      r.className = 'student_assignment ' + S('state') + ' editable';
      const a = $('th.title a', r); a.setAttribute('href', S('url')); a.textContent = S('title'); text($('th.title .context', r), 'group');
      words($('td.due', r), 'due'); words($('td.submitted', r), 'submitted');
      const status = $('td.status', r); status.innerHTML = ' ';
      if (pill) {
        // The status pill as the real page draws a missing one; a late one the same with its word (not seen live).
        const t = document.createElement('template'); t.innerHTML = pill + pill.replace('submission-missing-pill', 'submission-late-pill').replace('>missing<', '>late<');
        const [missing, late] = Array.from(t.content.children); status.append(missing, late, ' '); when(missing, 'missing'); when(late, 'late');
      }
      const g = $('span.grade', r); const last = Array.from(g.childNodes).filter((n) => n.nodeType === 3 && n.data.trim()).pop(); if (last) last.data = ' ' + S('score') + ' ';
      const of = g.nextElementSibling; if (of) of.textContent = '/ ' + S('points');
      for (const k of ['original_points', 'original_score', 'what_if_score', 'submission_status']) { const e = $('.' + k, r); if (e) e.textContent = ' ' + S(k) + ' '; }
      const gid = $('.assignment_group_id', r); if (gid) gid.textContent = S('groupId');
      const ad = $('td.asset_processors_cell', r); if (ad) { ad.setAttribute('data-assignment-name', S('title')); ad.setAttribute('data-submission-id', S('submissionId')); }
      const dot = $('.unread_dot', r); if (dot) dot.remove();
      numberAttrs(r, 'id');
      const sel = $$('select, input[role=combobox]').find((x) => /Course/.test((x.closest('label') || {}).textContent || '')); if (sel && sel.tagName === 'INPUT') { sel.setAttribute('value', S('course.name')); sel.setAttribute('title', S('course.name')); }
      $$('tr.group_total, tr.final_grade').forEach((x) => x.remove());
      // The right side: the total, and the group weights when the course weights its groups.
      const total = $('#student-grades-right-content .final_grade .grade'); if (total) total.textContent = S('total');
      const weights = $('#assignments-not-weighted [aria-label="Assignment Weights"]');
      if (weights) { const wr = $$('tbody > tr', weights); const w = each(wr.slice(0, -1), 'weights'); if (w) { text($('th', w), 'name'); text($('td', w), 'weight'); } when(weights, 'weights'); }
    `),
  },
  'not-found': { cut: page('') },
  error: {
    from: 'not-found',
    cut: page(String.raw`
      const h = $('[data-testid=not-found-page] h1'); if (h) h.textContent = 'Sorry, Something Broke';
      const p = $('[data-testid=not-found-page] h1 + span span, [data-testid=not-found-page] span[wrap]'); if (p) p.textContent = 'Something went wrong loading this page. Please try again later.';
      const e = $('.ic-Error-page h1'); if (e) e.textContent = 'Page Error';
    `),
  },
  landing: {
    cut: String.raw`
      document.title = 'Home - Canvas';
      drop('script, noscript, iframe, link[href*="googletagmanager"]');
      return finish(null, rules);
    `,
  },
  cas: {
    cut: String.raw`
      drop('script, noscript, iframe');
      const f = $('form#fm1'); if (f) f.setAttribute('action', S('action'));
      $$('input[name=execution]').forEach((i) => i.setAttribute('value', 'e1s2-results'));
      const err = document.createElement('div'); err.setAttribute('role', 'alert'); err.className = 'alert alert-danger banner banner-danger'; err.innerHTML = '<span>Invalid credentials.</span>';
      const first = f && (f.querySelector('section, div') || f.firstElementChild); if (first) { first.before(err); when(err, 'wrong'); }
      return finish(null, rules);
    `,
  },
};

/** The names, titles and ids of his that the captures show: from the API answers the pages fetched. */
function privateWords(captures: string): string[] {
  const words = new Set<string>();
  const add = (v: unknown) => { if (typeof v === 'string' || typeof v === 'number') words.add(String(v)); };
  const visit = (v: unknown, key = ''): void => {
    if (Array.isArray(v)) v.forEach((x) => visit(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) visit(x, k);
    else if (/^(name|title|display_name|short_name|sortable_name|course_code|user_name|context_name|filename|login_id|email|primary_email|original_name)$/.test(key)) add(v);
    else if (/^(id|course_id|user_id|assignment_id|context_id)$/.test(key) && typeof v === 'number' && v > 9999) add(v);
  };
  for (const kind of fs.readdirSync(captures)) {
    const meta = path.join(captures, kind, 'meta.json');
    if (!fs.existsSync(meta)) continue;
    const m = JSON.parse(fs.readFileSync(meta, 'utf-8')) as { title?: string; url: string };
    for (const id of m.url.match(/\d{5,}/g) ?? []) words.add(id);
    const html = fs.readFileSync(path.join(captures, kind, 'content.html'), 'utf-8');
    for (const x of html.matchAll(/"(?:display_name|short_name|course_code|sortable_name|context_name|user_name)":"([^"]{4,80})"/g)) words.add(x[1]);
    for (const x of html.matchAll(/alt="([^"]{4,60})"/g)) if (/^[A-Z][A-Za-z]+ [A-Z]/.test(x[1])) words.add(x[1]);
  }
  // Answers of the API read beside the pages (api/ in the captures), when present.
  const api = path.join(captures, 'api');
  if (api && fs.existsSync(api)) {
    for (const f of fs.readdirSync(api, { recursive: true }) as string[]) {
      if (!f.endsWith('.json')) continue;
      try {
        let v = JSON.parse(fs.readFileSync(path.join(api, f), 'utf-8'));
        if (v && typeof v === 'object' && typeof v.body === 'string') v = JSON.parse(v.body);
        visit(v);
      } catch {}
    }
  }
  const ui = /^(Assignments?|Announcements?|Discussions?|Quizzes|Quiz|Files?|Modules?|Pages?|Grades|People|Syllabus|Home|Calendar|Inbox|Dashboard|Account|Help|History|Course|Courses|Student|Teacher|Homework|Labs?|Exams?|Imported Assignments|Week \d+|Unpublished|Points|Untitled|Notes|Lectures?|Project|Readings?|Additional Comments|Mastery Connect)$/i;
  // A single plain word ("Final") is everyone's; a name, a title of several words, a code or an id is his.
  return [...words].map((w) => w.trim()).filter((w) => w.length >= 5 && !ui.test(w) && (/\s|\d|[:_.-]/.test(w) || /^[A-Z][a-z]+[A-Z]/.test(w)));
}

/** His user id and name, from the API's answer about him (api/ in the captures). */
function swaps(captures: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  try {
    const self = JSON.parse(fs.readFileSync(path.join(captures, 'api', '_api_v1_users_self.json'), 'utf-8'));
    const me = typeof self.body === 'string' ? JSON.parse(self.body) : self;
    if (me.id) out.push([String(me.id), 'user.id']);
    for (const k of ['name', 'short_name', 'sortable_name']) if (me[k]) out.push([me[k], 'user.name']);
  } catch {}
  // The submissions address names his id too (/submissions/<id>), whichever answer gave it.
  for (const kind of fs.readdirSync(captures)) {
    const f = path.join(captures, kind, 'content.html');
    if (!fs.existsSync(f)) continue;
    const m = /\/submissions\/(\d{4,})/.exec(fs.readFileSync(f, 'utf-8'));
    if (m && !out.some(([real]) => real === m[1])) out.push([m[1], 'user.id']);
  }
  return out;
}

const recipes: Recipes = {
  swaps,
  assetHosts: {
    'du11hjcvx0uqb.cloudfront.net': /^\/dist\//,
    // Canvas's own images (icons, the default avatar), never a person's picture (/images/thumbnails, /images/users).
    'rutgers.instructure.com': /^\/images\/(icons|messages|svg-icons|404|assignments)\b|^\/images\/[\w.-]+\.(svg|png|gif)$/,
    'instructure-uploads.s3.amazonaws.com': /^\/account_\d+\//,
    'prod.ally.ac': /^\/static\/.*\.css$/,
    'cdn-na.readspeaker.com': /\.(css|png|svg|gif|woff2?)$/,
    // The sign-in's own looks: the CAS page's styles and icon font, the public landing page's WordPress theme and its fonts.
    'cas.rutgers.edu': /^\/(css|webjars|images|js)\/.*\.(css|woff2?|ttf|svg|png|jpg|gif)$/,
    'canvas.rutgers.edu': /^\/(wp-content|ru-assets|wp-includes)\/.*\.(css|woff2?|ttf|svg|png|jpe?g|gif|webp)$/,
    'fonts.googleapis.com': /^\/css2?$/,
    'fonts.gstatic.com': /\.woff2?$/,
    'ka-p.fontawesome.com': /\.(css|woff2?)$/,
    'cdnjs.cloudflare.com': /^\/ajax\/libs\/font-awesome\/.*\.(css|woff2?)$/,
  },
  kinds,
  prelude,
  privateWords,
};

export default recipes;
